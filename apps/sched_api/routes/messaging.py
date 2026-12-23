from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from auth import CurrentIdentity
from db import get_db
from messaging.scheduling import sync_hospital_reminders
from models import MessageDelivery, Patient, ReminderPreference, ScheduledEvent
from schema import MessageDeliveryRead, ReminderPreferenceRead, ReminderPreferenceWrite
from settings import email_delivery_resources


router = APIRouter(prefix='/api/messaging', tags=['messaging'])
db_dependency = Annotated[Session, Depends(get_db)]


def _preference_response(db: Session, hospital_id) -> ReminderPreferenceRead:
    preference = db.get(ReminderPreference, hospital_id)
    ready, resources_needed = email_delivery_resources()
    return ReminderPreferenceRead(
        automation_enabled=preference.automation_enabled if preference else False,
        lead_hours=preference.lead_hours if preference else 24,
        delivery_ready=ready,
        resources_needed=resources_needed,
    )


@router.get('/settings', response_model=ReminderPreferenceRead)
def get_messaging_settings(identity: CurrentIdentity, db: db_dependency) -> ReminderPreferenceRead:
    return _preference_response(db, identity.hospital_id)


@router.put('/settings', response_model=ReminderPreferenceRead)
def update_messaging_settings(
    payload: ReminderPreferenceWrite,
    identity: CurrentIdentity,
    db: db_dependency,
) -> ReminderPreferenceRead:
    ready, _ = email_delivery_resources()
    if payload.automation_enabled and not ready:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail='Email delivery resources are not configured on the backend.',
        )

    preference = db.get(ReminderPreference, identity.hospital_id)
    if preference is None:
        preference = ReminderPreference(hospital_id=identity.hospital_id)
        db.add(preference)
    preference.automation_enabled = payload.automation_enabled
    preference.lead_hours = payload.lead_hours
    db.flush()
    sync_hospital_reminders(db, identity.hospital_id)
    db.commit()
    return _preference_response(db, identity.hospital_id)


@router.get('/deliveries', response_model=list[MessageDeliveryRead])
def list_message_deliveries(identity: CurrentIdentity, db: db_dependency) -> list[MessageDeliveryRead]:
    rows = db.execute(
        select(MessageDelivery, Patient, ScheduledEvent.time_zone)
        .join(Patient, Patient.id == MessageDelivery.patient_id)
        .outerjoin(ScheduledEvent, ScheduledEvent.id == MessageDelivery.event_id)
        .where(MessageDelivery.hospital_id == identity.hospital_id)
        .order_by(MessageDelivery.scheduled_at.desc(), MessageDelivery.id)
        .limit(100)
    ).all()
    return [
        MessageDeliveryRead(
            id=delivery.id,
            patient_id=patient.id,
            patient_display_name=patient.display_name,
            channel=delivery.channel,
            status=delivery.status,
            scheduled_at=delivery.scheduled_at,
            sent_at=delivery.sent_at,
            attempts=delivery.attempts,
            time_zone=time_zone,
        )
        for delivery, patient, time_zone in rows
    ]
