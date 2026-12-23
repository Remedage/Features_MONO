from typing import Annotated
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import CurrentIdentity
from db import get_db
from messaging.scheduling import sync_patient_reminders
from models import Patient
from schema import PatientContactUpdate, PatientCreate, PatientRead


router = APIRouter(prefix='/api/patients', tags=['patients'])
db_dependency = Annotated[Session, Depends(get_db)]


@router.get('', response_model=list[PatientRead])
def list_patients(identity: CurrentIdentity, db: db_dependency) -> list[Patient]:
    return list(db.scalars(
        select(Patient)
        .where(Patient.hospital_id == identity.hospital_id)
        .order_by(Patient.display_name, Patient.id)
    ).all())


@router.post('', response_model=PatientRead, status_code=status.HTTP_201_CREATED)
def create_patient(payload: PatientCreate, identity: CurrentIdentity, db: db_dependency) -> Patient:
    patient = Patient(hospital_id=identity.hospital_id, display_name=payload.display_name)
    db.add(patient)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='Patient could not be created.') from error
    db.refresh(patient)
    return patient


@router.put('/{patient_id}/contact', response_model=PatientRead)
def update_patient_contact(
    patient_id: UUID,
    payload: PatientContactUpdate,
    identity: CurrentIdentity,
    db: db_dependency,
) -> Patient:
    patient = db.scalar(select(Patient).where(
        Patient.id == patient_id,
        Patient.hospital_id == identity.hospital_id,
    ))
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Patient was not found.')

    consent_reaffirmed = payload.email_consent and (
        not patient.email_consent or patient.email != payload.email
    )
    patient.email = payload.email
    patient.email_consent = payload.email_consent
    if consent_reaffirmed:
        patient.email_consent_at = datetime.now(timezone.utc)
    db.flush()
    sync_patient_reminders(db, patient)
    db.commit()
    db.refresh(patient)
    return patient
