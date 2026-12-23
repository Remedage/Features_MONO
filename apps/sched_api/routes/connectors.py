import json
import os
from typing import Annotated
from urllib.error import HTTPError, URLError
from urllib.request import Request as URLRequest, urlopen
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi import Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from auth import CurrentIdentity
from db import get_db
from models import Patient, PatientExternalIdentifier
from schema import PatientImportItem, PatientImportResult


router = APIRouter(prefix='/api/connectors/patients', tags=['patient connectors'])
db_dependency = Annotated[Session, Depends(get_db)]


def _request_ptmanage_references(request: Request, limit: int = 500, offset: int = 0) -> list[dict]:
    ptmanage_url = os.getenv('PTMANAGE_API_URL', '').strip().rstrip('/')
    service_key = os.getenv('PLATFORM_SERVICE_KEY', '').strip()
    raw_session = request.cookies.get('remedage_platform_session')
    if not ptmanage_url or not service_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail='PtManage integration is not configured.')
    if not raw_session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Sign in through the project portal.')

    remote_request = URLRequest(
        f'{ptmanage_url}/internal/integrations/scheduler/patients?limit={limit}&offset={offset}',
        headers={
            'Authorization': f'Bearer {service_key}',
            'Cookie': f'remedage_platform_session={raw_session}',
            'Accept': 'application/json',
        },
    )
    try:
        with urlopen(remote_request, timeout=10) as response:
            result = json.loads(response.read())
    except HTTPError as error:
        if error.code in (401, 403):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Scheduler access to PtManage patients is not valid.') from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail='PtManage patient references are unavailable.') from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail='PtManage patient references are unavailable.') from error
    if not isinstance(result, list):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail='PtManage returned an invalid patient-reference response.')
    return result


@router.post('/sync', response_model=PatientImportResult)
def sync_ptmanage_patients(request: Request, identity: CurrentIdentity, db: db_dependency) -> PatientImportResult:
    """Refresh Scheduler's minimal references from canonical PtManage patient IDs."""
    imported: list[PatientImportItem] = []
    offset = 0
    page_size = 500
    while True:
        page = _request_ptmanage_references(request, limit=page_size, offset=offset)
        try:
            imported.extend(PatientImportItem(external_id=record['id'], display_name=record['display_name']) for record in page)
        except (KeyError, TypeError, ValueError) as error:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail='PtManage returned an invalid patient reference.') from error
        if len(page) < page_size:
            break
        offset += page_size
    return _import_patients('ptmanage', imported, identity.hospital_id, db)


def _import_patients(
    source_id: str,
    imports: list[PatientImportItem],
    hospital_id: UUID,
    db: Session,
) -> PatientImportResult:
    external_ids = [patient.external_id for patient in imports]
    existing_rows = db.execute(
        select(PatientExternalIdentifier, Patient)
        .join(Patient, Patient.id == PatientExternalIdentifier.patient_id)
        .where(
            PatientExternalIdentifier.hospital_id == hospital_id,
            PatientExternalIdentifier.source_id == source_id,
            PatientExternalIdentifier.external_id.in_(external_ids),
            Patient.hospital_id == hospital_id,
        )
    ).all()
    existing_by_external_id: dict[str, tuple[PatientExternalIdentifier, Patient]] = {}
    for identifier, patient in sorted(existing_rows, key=lambda row: (row[0].created_at, str(row[0].id))):
        existing_by_external_id.setdefault(identifier.external_id, (identifier, patient))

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

        patient = Patient(hospital_id=hospital_id, display_name=record.display_name)
        db.add(patient)
        db.flush()
        db.add(PatientExternalIdentifier(
            hospital_id=hospital_id,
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
