import uuid
from datetime import date, datetime, time, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Table,
    Text,
    Time,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


event_patients = Table(
    'event_patients',
    Base.metadata,
    Column('event_id', Uuid(as_uuid=True), ForeignKey('scheduled_events.id', ondelete='CASCADE'), primary_key=True),
    Column('patient_id', Uuid(as_uuid=True), ForeignKey('patients.id', ondelete='CASCADE'), primary_key=True),
)
Index('ix_event_patients_patient_id', event_patients.c.patient_id)


class User(Base):
    __tablename__ = 'users'

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    google_subject: Mapped[str | None] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class Workspace(Base):
    __tablename__ = 'workspaces'
    __table_args__ = (UniqueConstraint('owner_user_id', name='uq_workspaces_owner_user_id'),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    owner_user_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class WorkspaceMembership(Base):
    __tablename__ = 'workspace_memberships'
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'member')", name='ck_workspace_memberships_role'),
        Index('ix_workspace_memberships_user_id', 'user_id'),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('workspaces.id', ondelete='CASCADE'), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    role: Mapped[str] = mapped_column(String(16), default='member', nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class WorkspaceInvitation(Base):
    __tablename__ = 'workspace_invitations'
    __table_args__ = (
        Index('ix_workspace_invitations_workspace_email', 'workspace_id', 'invited_email'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('workspaces.id', ondelete='CASCADE'), nullable=False)
    invited_email: Mapped[str] = mapped_column(String(320), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    created_by_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='RESTRICT'), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginSessionRecord(Base):
    __tablename__ = 'login_sessions'

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    workspace_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('workspaces.id', ondelete='CASCADE'), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    csrf_token: Mapped[str] = mapped_column(String(43))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user: Mapped[User] = relationship()


class Patient(Base):
    __tablename__ = 'patients'
    __table_args__ = (Index('ix_patients_owner_name', 'owner_id', 'display_name'),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320))
    email_consent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class PatientExternalIdentifier(Base):
    __tablename__ = 'patient_external_identifiers'
    __table_args__ = (
        UniqueConstraint('owner_id', 'source_id', 'external_id', name='uq_patient_external_source_id'),
        Index('ix_patient_external_identifiers_patient_id', 'patient_id'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    patient_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('patients.id', ondelete='CASCADE'), nullable=False)
    source_id: Mapped[str] = mapped_column(String(80), nullable=False)
    external_id: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ReminderPreference(Base):
    __tablename__ = 'reminder_preferences'
    __table_args__ = (CheckConstraint('lead_hours BETWEEN 1 AND 720', name='ck_reminder_preferences_lead_hours'),)

    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    automation_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    lead_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class MessageDelivery(Base):
    __tablename__ = 'message_deliveries'
    __table_args__ = (
        CheckConstraint("channel IN ('email')", name='ck_message_deliveries_channel'),
        CheckConstraint("status IN ('queued', 'sent', 'failed', 'cancelled')", name='ck_message_deliveries_status'),
        CheckConstraint('attempts BETWEEN 0 AND 3', name='ck_message_deliveries_attempts'),
        UniqueConstraint('event_id', 'patient_id', 'channel', name='uq_message_delivery_event_patient_channel'),
        Index('ix_message_deliveries_owner_status_scheduled', 'owner_id', 'status', 'scheduled_at'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    event_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), ForeignKey('scheduled_events.id', ondelete='SET NULL'))
    patient_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('patients.id', ondelete='CASCADE'), nullable=False)
    channel: Mapped[str] = mapped_column(String(16), default='email', nullable=False)
    recipient_address: Mapped[str | None] = mapped_column(String(320))
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default='queued', nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_error: Mapped[str | None] = mapped_column(String(160))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class ScheduleCategory(Base):
    __tablename__ = 'schedule_categories'
    __table_args__ = (
        UniqueConstraint('owner_id', 'name', name='uq_schedule_categories_owner_name'),
        CheckConstraint("color ~ '^#[0-9A-Fa-f]{6}$'", name='ck_schedule_categories_hex_color'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    name: Mapped[str] = mapped_column(String(48), nullable=False)
    color: Mapped[str] = mapped_column(String(7), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ScheduleTemplate(Base):
    __tablename__ = 'schedule_templates'
    __table_args__ = (
        UniqueConstraint('owner_id', 'name', name='uq_schedule_templates_owner_name'),
        CheckConstraint("kind IN ('appointment', 'procedure', 'medication')", name='ck_schedule_templates_kind'),
        CheckConstraint('duration_minutes BETWEEN 5 AND 1440', name='ck_schedule_templates_duration'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    category_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('schedule_categories.id', ondelete='RESTRICT'))
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ScheduledEvent(Base):
    __tablename__ = 'scheduled_events'
    __table_args__ = (
        CheckConstraint("kind IN ('appointment', 'procedure', 'medication')", name='ck_scheduled_events_kind'),
        CheckConstraint('duration_minutes BETWEEN 5 AND 1440', name='ck_scheduled_events_duration'),
        CheckConstraint('fold IN (0, 1)', name='ck_scheduled_events_fold'),
        Index('ix_scheduled_events_owner_start', 'owner_id', 'starts_at'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), index=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[str] = mapped_column(String(500), default='', nullable=False)
    kind: Mapped[str | None] = mapped_column(String(24))
    category_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), ForeignKey('schedule_categories.id', ondelete='RESTRICT'))
    local_date: Mapped[date] = mapped_column(Date, nullable=False)
    local_time: Mapped[time] = mapped_column(Time, nullable=False)
    time_zone: Mapped[str] = mapped_column(String(64), nullable=False)
    fold: Mapped[int] = mapped_column(SmallInteger, default=0, nullable=False)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    created_by_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('users.id', ondelete='RESTRICT'), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    patients: Mapped[list[Patient]] = relationship(secondary=event_patients)
    category: Mapped[ScheduleCategory | None] = relationship()
