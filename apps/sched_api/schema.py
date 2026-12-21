import re
from datetime import date, datetime, time
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class APIModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserRead(APIModel):
    id: UUID
    email: str
    is_admin: bool


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=1024)

    @field_validator('email')
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', normalized):
            raise ValueError('Enter a valid email address.')
        return normalized


class AuthSessionRead(BaseModel):
    user: UserRead
    csrf_token: str
    workspace_id: UUID


class WorkspaceSwitch(BaseModel):
    workspace_id: UUID


class WorkspaceRead(BaseModel):
    id: UUID
    name: str
    role: Literal['owner', 'member']
    owner_email: str


class WorkspaceMemberRead(BaseModel):
    id: UUID
    email: str
    role: Literal['owner', 'member']


class WorkspaceRename(BaseModel):
    name: str = Field(min_length=1, max_length=120)

    @field_validator('name')
    @classmethod
    def trim_workspace_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError('Workspace name cannot be blank.')
        return normalized


class WorkspaceInvitationCreate(BaseModel):
    email: str = Field(min_length=3, max_length=320)

    @field_validator('email')
    @classmethod
    def normalize_invitation_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', normalized):
            raise ValueError('Enter a valid email address.')
        return normalized


class WorkspaceInvitationRead(BaseModel):
    email: str
    token: str
    expires_at: datetime


class WorkspaceInvitationAccept(BaseModel):
    token: str = Field(min_length=32, max_length=128)
    password: str = Field(min_length=14, max_length=1024)


class WorkspaceInvitationAcceptExisting(BaseModel):
    token: str = Field(min_length=32, max_length=128)


class PatientCreate(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)

    @field_validator('display_name')
    @classmethod
    def trim_display_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError('Patient name cannot be blank.')
        return normalized


class PatientRead(APIModel):
    id: UUID
    display_name: str
    email: str | None
    email_consent: bool
    email_consent_at: datetime | None


class PatientContactUpdate(BaseModel):
    email: str | None = Field(default=None, max_length=320)
    email_consent: bool

    @field_validator('email')
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip().lower()
        if not normalized:
            return None
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', normalized):
            raise ValueError('Enter a valid email address.')
        return normalized

    @model_validator(mode='after')
    def require_email_for_consent(self):
        if self.email_consent and not self.email:
            raise ValueError('An email address is required to record email consent.')
        return self


class PatientImportItem(BaseModel):
    external_id: str = Field(min_length=1, max_length=255)
    display_name: str = Field(min_length=1, max_length=120)

    @field_validator('external_id', 'display_name')
    @classmethod
    def trim_import_text(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError('Import identifiers and patient names cannot be blank.')
        return normalized


class PatientImportRequest(BaseModel):
    source_id: str = Field(min_length=1, max_length=80, pattern=r'^[A-Za-z0-9][A-Za-z0-9._:-]*$')
    patients: list[PatientImportItem] = Field(min_length=1, max_length=500)

    @model_validator(mode='after')
    def unique_external_ids(self):
        external_ids = [patient.external_id for patient in self.patients]
        if len(set(external_ids)) != len(external_ids):
            raise ValueError('Each source identifier can appear only once per import.')
        return self


class PatientFhirImportRequest(BaseModel):
    source_id: str = Field(min_length=1, max_length=80, pattern=r'^[A-Za-z0-9][A-Za-z0-9._:-]*$')
    bundle: dict


class PatientImportResult(BaseModel):
    created: int
    updated: int
    unchanged: int
    patients: list[PatientRead]


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=48)
    color: str = Field(pattern=r'^#[0-9A-Fa-f]{6}$')

    @field_validator('name')
    @classmethod
    def trim_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError('Category name cannot be blank.')
        return normalized


class CategoryRead(APIModel):
    id: UUID
    name: str
    color: str


class TemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=120)
    kind: Literal['appointment', 'procedure', 'medication']
    category_id: UUID
    duration_minutes: int = Field(ge=5, le=1440)

    @field_validator('name', 'title')
    @classmethod
    def trim_template_text(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError('Template name and title cannot be blank.')
        return normalized


class TemplateRead(APIModel):
    id: UUID
    name: str
    title: str
    kind: str
    category_id: UUID
    duration_minutes: int


class EventWrite(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    notes: str = Field(default='', max_length=500)
    kind: Literal['appointment', 'procedure', 'medication'] | None = None
    category_id: UUID | None = None
    local_date: date
    local_time: time
    time_zone: str = Field(min_length=1, max_length=64)
    fold: Literal[0, 1] | None = None
    duration_minutes: int = Field(ge=5, le=1440)
    patient_ids: list[UUID] = Field(min_length=1, max_length=100)

    @field_validator('title')
    @classmethod
    def trim_title(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError('Event title cannot be blank.')
        return normalized

    @field_validator('time_zone')
    @classmethod
    def trim_time_zone(cls, value: str) -> str:
        return value.strip()

    @field_validator('local_time')
    @classmethod
    def require_wall_clock_time(cls, value: time) -> time:
        if value.tzinfo is not None and value.utcoffset() is not None:
            raise ValueError('Provide a local wall-clock time and a separate time_zone.')
        return value.replace(second=0, microsecond=0)

    @field_validator('notes')
    @classmethod
    def trim_notes(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode='after')
    def unique_patient_ids(self):
        if len(set(self.patient_ids)) != len(self.patient_ids):
            raise ValueError('A patient can only be assigned once to an event.')
        return self


class EventRead(BaseModel):
    id: UUID
    title: str
    notes: str
    kind: str | None
    category_id: UUID | None
    local_date: date
    local_time: time
    time_zone: str
    fold: int
    starts_at: datetime
    ends_at: datetime
    duration_minutes: int
    patient_ids: list[UUID]
    patients: list[PatientRead]
    category: CategoryRead | None


class ReminderPreferenceWrite(BaseModel):
    automation_enabled: bool
    lead_hours: int = Field(ge=1, le=720)


class ReminderPreferenceRead(BaseModel):
    automation_enabled: bool
    lead_hours: int
    delivery_ready: bool
    resources_needed: list[str]


class MessageDeliveryRead(BaseModel):
    id: UUID
    patient_id: UUID
    patient_display_name: str
    channel: str
    status: str
    scheduled_at: datetime
    sent_at: datetime | None
    attempts: int
    time_zone: str | None
