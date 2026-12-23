from datetime import date, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from auth import CurrentIdentity
from db import get_db
from messaging.scheduling import cancel_event_reminders, sync_event_reminders
from models import (
    ScheduleCategory,
    ScheduledEvent,
    ScheduleTemplate,
    Patient,
    event_patients,
)
from scheduling import (
    acquire_patient_schedule_locks,
    local_day_boundary,
    resolve_wall_time,
    validate_event_relations,
)
from schema import (
    CategoryCreate,
    CategoryRead,
    EventRead,
    EventWrite,
    PatientRead,
    TemplateCreate,
    TemplateRead,
)


router = APIRouter(prefix='/api', tags=['schedule'])
db_dependency = Annotated[Session, Depends(get_db)]


def _event_response(event: ScheduledEvent) -> EventRead:
    return EventRead(
        id=event.id,
        title=event.title,
        notes=event.notes,
        kind=event.kind,
        category_id=event.category_id,
        local_date=event.local_date,
        local_time=event.local_time,
        time_zone=event.time_zone,
        fold=event.fold,
        starts_at=event.starts_at,
        ends_at=event.ends_at,
        duration_minutes=event.duration_minutes,
        patient_ids=[patient.id for patient in event.patients],
        patients=[PatientRead.model_validate(patient) for patient in event.patients],
        category=CategoryRead.model_validate(event.category) if event.category else None,
    )


def _event_query():
    return select(ScheduledEvent).options(
        selectinload(ScheduledEvent.patients),
        joinedload(ScheduledEvent.category),
    )


def _check_patient_overlap(
    db: Session,
    hospital_id: UUID,
    payload: EventWrite,
    starts_at: datetime,
    ends_at: datetime,
    exclude_id: UUID | None = None,
) -> None:
    query = (
        select(ScheduledEvent.title)
        .join(event_patients, event_patients.c.event_id == ScheduledEvent.id)
        .where(
            ScheduledEvent.hospital_id == hospital_id,
            ScheduledEvent.starts_at < ends_at,
            ScheduledEvent.ends_at > starts_at,
            event_patients.c.patient_id.in_(payload.patient_ids),
        )
    )
    if exclude_id is not None:
        query = query.where(ScheduledEvent.id != exclude_id)
    conflicting_title = db.scalar(query.limit(1))
    if conflicting_title:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f'This time overlaps “{conflicting_title}” for at least one selected patient.',
        )


def _apply_event(
    event: ScheduledEvent,
    payload: EventWrite,
    patients: list[Patient],
    category: ScheduleCategory | None,
    starts_at: datetime,
    fold: int,
) -> None:
    event.title = payload.title
    event.notes = payload.notes
    event.kind = payload.kind
    event.category_id = payload.category_id
    event.category = category
    event.local_date = payload.local_date
    event.local_time = payload.local_time
    event.time_zone = payload.time_zone
    event.fold = fold
    event.starts_at = starts_at
    event.ends_at = starts_at + timedelta(minutes=payload.duration_minutes)
    event.duration_minutes = payload.duration_minutes
    event.patients = patients


@router.get('/categories', response_model=list[CategoryRead])
def list_categories(identity: CurrentIdentity, db: db_dependency) -> list[ScheduleCategory]:
    return list(db.scalars(
        select(ScheduleCategory)
        .where(ScheduleCategory.hospital_id == identity.hospital_id)
        .order_by(ScheduleCategory.name)
    ).all())


@router.post('/categories', response_model=CategoryRead, status_code=status.HTTP_201_CREATED)
def create_category(payload: CategoryCreate, identity: CurrentIdentity, db: db_dependency) -> ScheduleCategory:
    duplicate = db.scalar(select(ScheduleCategory.id).where(
        ScheduleCategory.hospital_id == identity.hospital_id,
        func.lower(ScheduleCategory.name) == payload.name.casefold(),
    ))
    if duplicate is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='A category with that name already exists.')
    category = ScheduleCategory(hospital_id=identity.hospital_id, name=payload.name, color=payload.color.lower())
    db.add(category)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='A category with that name already exists.') from error
    db.refresh(category)
    return category


@router.get('/templates', response_model=list[TemplateRead])
def list_templates(identity: CurrentIdentity, db: db_dependency) -> list[ScheduleTemplate]:
    return list(db.scalars(
        select(ScheduleTemplate)
        .where(ScheduleTemplate.hospital_id == identity.hospital_id)
        .order_by(ScheduleTemplate.name)
    ).all())


@router.post('/templates', response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
def create_template(payload: TemplateCreate, identity: CurrentIdentity, db: db_dependency) -> ScheduleTemplate:
    duplicate = db.scalar(select(ScheduleTemplate.id).where(
        ScheduleTemplate.hospital_id == identity.hospital_id,
        func.lower(ScheduleTemplate.name) == payload.name.casefold(),
    ))
    if duplicate is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='A template with that name already exists.')
    category = db.get(ScheduleCategory, payload.category_id)
    if category is None or category.hospital_id != identity.hospital_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Schedule category was not found.')
    template = ScheduleTemplate(hospital_id=identity.hospital_id, **payload.model_dump())
    db.add(template)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='A template with that name already exists.') from error
    db.refresh(template)
    return template


@router.get('/events', response_model=list[EventRead])
def list_events(
    identity: CurrentIdentity,
    db: db_dependency,
    start_date: date = Query(),
    end_date: date = Query(),
    time_zone: str = Query(min_length=1, max_length=64),
) -> list[EventRead]:
    if end_date < start_date or (end_date - start_date).days > 92:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail='Choose a date range between 1 and 93 days.')
    starts_at = local_day_boundary(start_date, time_zone)
    ends_at = local_day_boundary(end_date + timedelta(days=1), time_zone)
    events = db.scalars(
        _event_query()
        .where(
            ScheduledEvent.hospital_id == identity.hospital_id,
            ScheduledEvent.starts_at >= starts_at,
            ScheduledEvent.starts_at < ends_at,
        )
        .order_by(ScheduledEvent.starts_at, ScheduledEvent.id)
    ).unique().all()
    return [_event_response(event) for event in events]


@router.post('/events', response_model=EventRead, status_code=status.HTTP_201_CREATED)
def create_event(payload: EventWrite, identity: CurrentIdentity, db: db_dependency) -> EventRead:
    starts_at, fold = resolve_wall_time(payload.local_date, payload.local_time, payload.time_zone, payload.fold)
    ends_at = starts_at + timedelta(minutes=payload.duration_minutes)
    patients, category = validate_event_relations(db, identity.hospital_id, payload)
    acquire_patient_schedule_locks(db, payload.patient_ids)
    _check_patient_overlap(db, identity.hospital_id, payload, starts_at, ends_at)

    event = ScheduledEvent(hospital_id=identity.hospital_id, created_by_id=identity.user_id)
    _apply_event(event, payload, patients, category, starts_at, fold)
    db.add(event)
    db.flush()
    sync_event_reminders(db, event)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='Event could not be saved with those assignments.') from error
    db.refresh(event)
    return _event_response(event)


@router.put('/events/{event_id}', response_model=EventRead)
def update_event(event_id: UUID, payload: EventWrite, identity: CurrentIdentity, db: db_dependency) -> EventRead:
    event = db.scalar(
        _event_query().where(
            ScheduledEvent.id == event_id,
            ScheduledEvent.hospital_id == identity.hospital_id,
        )
    )
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Scheduled event was not found.')

    starts_at, fold = resolve_wall_time(payload.local_date, payload.local_time, payload.time_zone, payload.fold)
    ends_at = starts_at + timedelta(minutes=payload.duration_minutes)
    patients, category = validate_event_relations(db, identity.hospital_id, payload)
    acquire_patient_schedule_locks(db, [patient.id for patient in event.patients] + payload.patient_ids)
    _check_patient_overlap(db, identity.hospital_id, payload, starts_at, ends_at, exclude_id=event.id)

    _apply_event(event, payload, patients, category, starts_at, fold)
    sync_event_reminders(db, event)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='Event could not be updated with those assignments.') from error
    db.refresh(event)
    return _event_response(event)


@router.delete('/events/{event_id}', status_code=status.HTTP_204_NO_CONTENT)
def delete_event(event_id: UUID, identity: CurrentIdentity, db: db_dependency) -> Response:
    event = db.scalar(select(ScheduledEvent).where(
        ScheduledEvent.id == event_id,
        ScheduledEvent.hospital_id == identity.hospital_id,
    ))
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Scheduled event was not found.')
    cancel_event_reminders(db, event.id, identity.hospital_id)
    db.delete(event)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
