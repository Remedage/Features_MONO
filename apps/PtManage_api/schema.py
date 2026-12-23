"""Request and response models for the patient management API."""

from datetime import date, datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class WorkflowStage(StrEnum):
    """Care stages shown in the patient record workflow and dashboard totals."""

    RECEPTION = "reception"
    ASSESSMENT = "assessment"
    TREATMENT = "treatment"
    FOLLOW_UP = "follow_up"
    COMPLETED = "completed"


class PatientFields(BaseModel):
    """Validated patient details used by the intake and patient-record API."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    date_of_birth: date | None = None
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=254)
    address: str | None = Field(default=None, max_length=500)
    emergency_contact: str | None = Field(default=None, max_length=200)
    reason_for_visit: str | None = Field(default=None, max_length=2000)
    medical_history: str | None = Field(default=None, max_length=10000)
    allergies: str | None = Field(default=None, max_length=5000)

    @field_validator("email")
    @classmethod
    def validate_email_shape(cls, value: str | None) -> str | None:
        """Reject obviously malformed contact emails from patient forms."""
        if value is not None and ("@" not in value or value.startswith("@") or value.endswith("@")):
            raise ValueError("Enter a valid email address")
        return value


class PatientCreate(PatientFields):
    """Patient intake payload accepted by POST /api/patients."""

    pass


class PatientScanFields(BaseModel):
    """Optional patient intake values detected in a scanned document."""

    model_config = ConfigDict(extra="forbid")

    first_name: str | None = None
    last_name: str | None = None
    date_of_birth: date | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None
    emergency_contact: str | None = None
    reason_for_visit: str | None = None
    medical_history: str | None = None
    allergies: str | None = None


class PatientScanRead(BaseModel):
    """Suggested patient values returned to the intake form after OCR."""

    fields: PatientScanFields


class PatientUpdate(BaseModel):
    """Partial patient details accepted by the patient-record edit API."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    first_name: str | None = Field(default=None, min_length=1, max_length=80)
    last_name: str | None = Field(default=None, min_length=1, max_length=80)
    date_of_birth: date | None = None
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=254)
    address: str | None = Field(default=None, max_length=500)
    emergency_contact: str | None = Field(default=None, max_length=200)
    reason_for_visit: str | None = Field(default=None, max_length=2000)
    medical_history: str | None = Field(default=None, max_length=10000)
    allergies: str | None = Field(default=None, max_length=5000)

    @field_validator("email")
    @classmethod
    def validate_email_shape(cls, value: str | None) -> str | None:
        """Validate contact email changes made from a patient record."""
        if value is not None and ("@" not in value or value.startswith("@") or value.endswith("@")):
            raise ValueError("Enter a valid email address")
        return value


class WorkflowUpdate(BaseModel):
    """Stage notes and status accepted by the patient-record workflow panel."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    stage: WorkflowStage | None = None
    reception_notes: str | None = Field(default=None, max_length=10000)
    assessment_notes: str | None = Field(default=None, max_length=20000)
    treatment_plan: str | None = Field(default=None, max_length=20000)
    follow_up_notes: str | None = Field(default=None, max_length=10000)
    completion_notes: str | None = Field(default=None, max_length=10000)


class PatientRead(PatientFields):
    """Patient record shape returned to the dashboard and patient pages."""

    id: str
    hospital_id: UUID
    workflow_stage: WorkflowStage
    reception_notes: str | None = None
    assessment_notes: str | None = None
    treatment_plan: str | None = None
    follow_up_notes: str | None = None
    completion_notes: str | None = None
    created_at: datetime
    updated_at: datetime


class PatientReferenceRead(BaseModel):
    """Minimal patient fields shared with Scheduler by stable PtManage ID."""

    id: str
    display_name: str


class TreatmentCreate(BaseModel):
    """Treatment form payload accepted by the patient-record treatment history."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    treatment_date: date = Field(default_factory=date.today)
    diagnosis: str = Field(min_length=1, max_length=5000)
    procedures: str | None = Field(default=None, max_length=10000)
    treatment_plan: str | None = Field(default=None, max_length=20000)
    medications: str | None = Field(default=None, max_length=10000)
    response: str | None = Field(default=None, max_length=10000)
    notes: str | None = Field(default=None, max_length=20000)


class TreatmentRead(TreatmentCreate):
    """Treatment entry shape returned to the patient record and print view."""

    id: str
    hospital_id: UUID
    patient_id: str
    created_at: datetime


class PatientDocumentStatus(StrEnum):
    DRAFT = "draft"
    FINAL = "final"
    ARCHIVED = "archived"


class PatientDocumentCreate(BaseModel):
    """Entered content for a patient-specific run of a verified MedDocs flow."""

    model_config = ConfigDict(extra="forbid")
    flow_id: UUID
    content_snapshot: dict[str, Any] = Field(max_length=1000)


class PatientDocumentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content_snapshot: dict[str, Any] = Field(max_length=1000)


class PatientDocumentRead(BaseModel):
    id: UUID
    hospital_id: UUID
    patient_id: str
    meddocs_flow_id: UUID
    meddocs_flow_version: int
    content_snapshot: dict[str, Any]
    status: PatientDocumentStatus
    version: int
    created_by_user_id: UUID
    updated_by_user_id: UUID
    supersedes_id: UUID | None = None
    archived_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class PatientSummary(BaseModel):
    """Structured patient, treatment, and document data used by the summary export."""

    patient: PatientRead
    treatments: list[TreatmentRead]
    documents: list[PatientDocumentRead]
    generated_at: datetime
