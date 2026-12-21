"""Request and response models for the patient management API."""

from datetime import date, datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator


class WorkflowStage(StrEnum):
    """Care stages shown in the patient record workflow and dashboard totals."""

    RECEPTION = "reception"
    ASSESSMENT = "assessment"
    TREATMENT = "treatment"
    FOLLOW_UP = "follow_up"
    COMPLETED = "completed"


class AuthEmailFields(BaseModel):
    """Shared validated email payload fields for the sign-in API."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=254)

    @field_validator("email")
    @classmethod
    def normalize_and_validate_email(cls, value: str) -> str:
        """Normalize email addresses before account lookup or creation."""
        normalized = value.strip().lower()
        local, separator, domain = normalized.partition("@")
        if (
            normalized.count("@") != 1
            or not separator
            or not local
            or "." not in domain
            or domain.startswith(".")
            or domain.endswith(".")
            or ".." in domain
            or any(char.isspace() for char in normalized)
        ):
            raise ValueError("Enter a valid email address")
        return normalized


class AuthSetupRequest(AuthEmailFields):
    """Request body accepted when creating the workspace's first administrator."""

    display_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("display_name")
    @classmethod
    def strip_display_name(cls, value: str) -> str:
        """Require a non-empty display name for the shared navigation."""
        value = value.strip()
        if not value:
            raise ValueError("Enter a name")
        return value


class AuthLoginRequest(AuthEmailFields):
    """Credentials submitted by the sign-in form."""

    password: str = Field(min_length=1, max_length=128)


class AuthUserRead(BaseModel):
    """Safe public user fields returned to AuthContext and the app header."""

    id: str
    display_name: str
    email: str
    created_at: datetime


class AuthStatus(BaseModel):
    """Session and setup state used to decide which authentication screen to show."""

    setup_required: bool
    authenticated: bool
    user: AuthUserRead | None = None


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
    workflow_stage: WorkflowStage
    reception_notes: str | None = None
    assessment_notes: str | None = None
    treatment_plan: str | None = None
    follow_up_notes: str | None = None
    completion_notes: str | None = None
    created_at: datetime
    updated_at: datetime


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
    patient_id: str
    created_at: datetime


class PatientSummary(BaseModel):
    """Structured patient and treatment data used to prepare a print summary."""

    patient: PatientRead
    treatments: list[TreatmentRead]
    generated_at: datetime
