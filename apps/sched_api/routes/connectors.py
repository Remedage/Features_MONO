from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import CurrentIdentity
from connectors.patients import fhir_bundle_to_patients
from db import get_db
from models import Patient, PatientExternalIdentifier
from schema import PatientFhirImportRequest, PatientImportItem, PatientImportRequest, PatientImportResult


router = APIRouter(prefix='/api/connectors/patients', tags=['patient connectors'])
db_dependency = Annotated[Session, Depends(get_db)]


@router.post('/import', response_model=PatientImportResult)
def import_patients(payload: PatientImportRequest, identity: CurrentIdentity, db: db_dependency) -> PatientImportResult:
    return _import_patients(payload.source_id, payload.patients, identity.owner_id, db)


@router.post('/fhir', response_model=PatientImportResult)
def import_fhir_patients(payload: PatientFhirImportRequest, identity: CurrentIdentity, db: db_dependency) -> PatientImportResult:
    patients = fhir_bundle_to_patients(payload.bundle)
    return _import_patients(payload.source_id, patients, identity.owner_id, db)


def _import_patients(
    source_id: str,
    imports: list[PatientImportItem],
    owner_id: UUID,
    db: Session,
) -> PatientImportResult:
    external_ids = [patient.external_id for patient in imports]
    existing_rows = db.execute(
        select(PatientExternalIdentifier, Patient)
        .join(Patient, Patient.id == PatientExternalIdentifier.patient_id)
        .where(
            PatientExternalIdentifier.owner_id == owner_id,
            PatientExternalIdentifier.source_id == source_id,
            PatientExternalIdentifier.external_id.in_(external_ids),
            Patient.owner_id == owner_id,
        )
    ).all()
    existing_by_external_id = {identifier.external_id: (identifier, patient) for identifier, patient in existing_rows}

    created = 0
    updated = 0
    unchanged = 0
    imported_patients: list[Patient] = []
    for record in imports:
        match = existing_by_external_id.get(record.external_id)
        if match:
            _, patient = match
            if patient.display_name != record.display_name:
                patient.display_name = record.display_name
                updated += 1
            else:
                unchanged += 1
            imported_patients.append(patient)
            continue

        patient = Patient(owner_id=owner_id, display_name=record.display_name)
        db.add(patient)
        db.flush()
        db.add(PatientExternalIdentifier(
            owner_id=owner_id,
            patient_id=patient.id,
            source_id=source_id,
            external_id=record.external_id,
        ))
        imported_patients.append(patient)
        created += 1

    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail='The import conflicted with another patient update. Retry the import.',
        ) from error

    for patient in imported_patients:
        db.refresh(patient)
    return PatientImportResult(
        created=created,
        updated=updated,
        unchanged=unchanged,
        patients=imported_patients,
    )
