import hashlib
from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import Patient, ScheduleCategory, ScheduledEvent
from schema import EventWrite


def resolve_wall_time(local_date: date, local_time: time, time_zone: str, fold: int | None) -> tuple[datetime, int]:
    try:
        zone = ZoneInfo(time_zone)
    except ZoneInfoNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail='Choose a valid IANA time zone.') from error

    wall_time = datetime.combine(local_date, local_time)
    valid: dict[datetime, int] = {}
    for candidate_fold in (0, 1):
        local = wall_time.replace(tzinfo=zone, fold=candidate_fold)
        instant = local.astimezone(timezone.utc)
        round_trip = instant.astimezone(zone).replace(tzinfo=None)
        if round_trip == wall_time:
            valid.setdefault(instant, candidate_fold)

    candidates = sorted(valid)
    if not candidates:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail='That local time does not exist because clocks move forward in this time zone.',
        )
    if len(candidates) > 1 and fold is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail='That local time occurs twice because clocks move back. Choose the earlier or later occurrence.',
        )

    selected = candidates[0] if fold in (None, 0) else candidates[-1]
    selected_fold = valid[selected]
    return selected, selected_fold


def local_day_boundary(day: date, time_zone: str) -> datetime:
    try:
        zone = ZoneInfo(time_zone)
    except ZoneInfoNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail='Choose a valid IANA time zone.') from error

    midnight = datetime.combine(day, time.min)
    for minute in range(24 * 60):
        local = (midnight + timedelta(minutes=minute)).replace(tzinfo=zone, fold=0)
        instant = local.astimezone(timezone.utc)
        if instant.astimezone(zone).replace(tzinfo=None) == local.replace(tzinfo=None):
            return instant
    raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail='The selected calendar date is not present in that time zone.')


def validate_event_relations(
    db: Session,
    hospital_id: UUID,
    payload: EventWrite,
) -> tuple[list[Patient], ScheduleCategory | None]:
    patients = list(db.scalars(
        select(Patient).where(
            Patient.hospital_id == hospital_id,
            Patient.id.in_(payload.patient_ids),
        )
    ).all())
    if len(patients) != len(payload.patient_ids):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='One or more selected patients were not found.')

    category = db.get(ScheduleCategory, payload.category_id) if payload.category_id is not None else None
    if payload.category_id is not None and (category is None or category.hospital_id != hospital_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Schedule category was not found.')
    return patients, category


def acquire_patient_schedule_locks(db: Session, patient_ids: list[object]) -> None:
    for patient_id in sorted(patient_ids, key=str):
        lock_id = int.from_bytes(hashlib.blake2b(str(patient_id).encode(), digest_size=8).digest(), 'big', signed=True)
        db.execute(text('SELECT pg_advisory_xact_lock(:lock_id)'), {'lock_id': lock_id})
