from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from models import MessageDelivery, Patient, ReminderPreference, ScheduledEvent, event_patients


def sync_event_reminders(db: Session, event: ScheduledEvent) -> None:
    preference = db.get(ReminderPreference, event.hospital_id)
    now = datetime.now(timezone.utc)
    deliveries = db.scalars(
        select(MessageDelivery).where(
            MessageDelivery.hospital_id == event.hospital_id,
            MessageDelivery.event_id == event.id,
            MessageDelivery.channel == 'email',
        )
    ).all()
    by_patient = {delivery.patient_id: delivery for delivery in deliveries}
    eligible_patients = {
        patient.id: patient
        for patient in event.patients
        if patient.email and patient.email_consent
    }

    should_queue = bool(
        preference
        and preference.automation_enabled
        and event.starts_at > now
    )
    if not should_queue:
        for delivery in deliveries:
            if delivery.status == 'queued':
                _cancel(delivery)
        return

    scheduled_at = event.starts_at - timedelta(hours=preference.lead_hours)
    for patient_id, delivery in by_patient.items():
        if patient_id not in eligible_patients and delivery.status == 'queued':
            _cancel(delivery)

    for patient_id, patient in eligible_patients.items():
        delivery = by_patient.get(patient_id)
        if delivery is None:
            db.add(MessageDelivery(
                hospital_id=event.hospital_id,
                event_id=event.id,
                patient_id=patient_id,
                channel='email',
                recipient_address=patient.email,
                scheduled_at=scheduled_at,
                status='queued',
            ))
        elif delivery.status in {'queued', 'cancelled'}:
            delivery.recipient_address = patient.email
            delivery.scheduled_at = scheduled_at
            delivery.status = 'queued'
            delivery.attempts = 0
            delivery.last_error = None
            delivery.sent_at = None


def sync_patient_reminders(db: Session, patient: Patient) -> None:
    now = datetime.now(timezone.utc)
    events = db.scalars(
        select(ScheduledEvent)
        .join(event_patients, event_patients.c.event_id == ScheduledEvent.id)
        .where(
            ScheduledEvent.hospital_id == patient.hospital_id,
            event_patients.c.patient_id == patient.id,
            ScheduledEvent.starts_at > now,
        )
        .options(selectinload(ScheduledEvent.patients))
    ).unique().all()
    for event in events:
        sync_event_reminders(db, event)


def cancel_event_reminders(db: Session, event_id: UUID, hospital_id: UUID) -> None:
    deliveries = db.scalars(
        select(MessageDelivery).where(
            MessageDelivery.event_id == event_id,
            MessageDelivery.hospital_id == hospital_id,
            MessageDelivery.status == 'queued',
        )
    ).all()
    for delivery in deliveries:
        _cancel(delivery)


def sync_hospital_reminders(db: Session, hospital_id: UUID) -> None:
    now = datetime.now(timezone.utc)
    events = db.scalars(
        select(ScheduledEvent)
        .where(ScheduledEvent.hospital_id == hospital_id, ScheduledEvent.starts_at > now)
        .options(selectinload(ScheduledEvent.patients))
    ).unique().all()
    for event in events:
        sync_event_reminders(db, event)

    preference = db.get(ReminderPreference, hospital_id)
    if preference and not preference.automation_enabled:
        orphaned = db.scalars(
            select(MessageDelivery).where(
                MessageDelivery.hospital_id == hospital_id,
                MessageDelivery.status == 'queued',
            )
        ).all()
        for delivery in orphaned:
            _cancel(delivery)


def _cancel(delivery: MessageDelivery) -> None:
    delivery.status = 'cancelled'
    delivery.recipient_address = None
    delivery.last_error = None
