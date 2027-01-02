"""Pydantic schemas for MedDocs templates, workflows, and clinical document drafts.

These models validate application data; authorization and access checks must still
be enforced by API routes before reading or writing patient documents.
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from typing import Annotated
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    StringConstraints,
    WithJsonSchema,
    field_validator,
    model_validator,
)


DatabaseId = Annotated[
    UUID,
    PlainSerializer(str, return_type=str, when_used="json"),
    WithJsonSchema({"type": "string", "format": "uuid"}),
]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=20_000)]


def utc_now() -> datetime:
    """Provide timezone-aware timestamps for marketplace, template, and workflow records."""
    return datetime.now(timezone.utc)


class MedDocsModel(BaseModel):
    """Base model for strict API payloads."""

    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=True,
        extra="forbid",
        str_strip_whitespace=True,
    )


class TimestampedModel(MedDocsModel):
    created_at: datetime = Field(default_factory=utc_now)
    updated_at: datetime = Field(default_factory=utc_now)


class TemplateVisibility(StrEnum):
    SYSTEM = "system"
    PRIVATE = "private"


class TemplateStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"
    ARCHIVED = "archived"


class DocumentStatus(StrEnum):
    DRAFT = "draft"
    COMPLETED = "completed"
    ARCHIVED = "archived"


class TemplateFieldType(StrEnum):
    NOTES = "notes"
    TEXT = "text"
    NUMBER = "number"
    DATE = "date"
    TIME = "time"
    TABLE = "table"
    IMAGE = "image"


class TemplateFieldDefinition(MedDocsModel):
    """A field definition only; entered values and uploaded files are excluded."""

    key: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    title: ShortText
    type: TemplateFieldType
    position: int = Field(ge=0, le=500)
    columns: list[ShortText] = Field(default_factory=list, max_length=30)
    row_labels: list[Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def validate_table_structure(self) -> TemplateFieldDefinition:
        """Validate designer table columns and prevent table-only data on other field types."""
        if self.type == TemplateFieldType.TABLE and not self.columns:
            raise ValueError("Table fields must include at least one column")
        if self.type != TemplateFieldType.TABLE and (self.columns or self.row_labels):
            raise ValueError("Only table fields may include columns or row labels")
        return self


class TemplateSection(MedDocsModel):
    """A reusable section definition, without patient-entered content."""

    key: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    title: ShortText
    description: Annotated[str, StringConstraints(max_length=500)] = ""
    required: bool = False
    position: int = Field(ge=0, le=500)
    fields: list[TemplateFieldDefinition] = Field(default_factory=list, max_length=100)

    @field_validator("fields")
    @classmethod
    def field_keys_are_unique(cls, fields: list[TemplateFieldDefinition]) -> list[TemplateFieldDefinition]:
        """Keep field references unambiguous in template designer and document-entry forms."""
        keys = [field.key for field in fields]
        if len(keys) != len(set(keys)):
            raise ValueError("Template field keys must be unique within a section")
        return fields


class TemplateBase(MedDocsModel):
    slug: Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=100)]
    title: ShortText
    category: ShortText
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1_000)]
    sections: list[TemplateSection] = Field(min_length=1, max_length=100)
    tags: list[ShortText] = Field(default_factory=list, max_length=30)

    @field_validator("sections")
    @classmethod
    def section_keys_are_unique(cls, sections: list[TemplateSection]) -> list[TemplateSection]:
        """Keep section references unambiguous across marketplace and editor templates."""
        keys = [section.key for section in sections]
        if len(keys) != len(set(keys)):
            raise ValueError("Template section keys must be unique")
        return sections


class TemplateCreate(TemplateBase):
    """Create a system template or a private template owned by a user."""

    visibility: TemplateVisibility = TemplateVisibility.PRIVATE
    status: TemplateStatus = TemplateStatus.DRAFT
    owner_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)] | None = None
    version: int = Field(default=1, ge=1)

    @model_validator(mode="after")
    def enforce_template_owner(self) -> TemplateCreate:
        """Keep ownership rules consistent when internal code creates system/private templates."""
        if self.visibility == TemplateVisibility.PRIVATE and not self.owner_id:
            raise ValueError("Private templates must have an owner")
        if self.visibility == TemplateVisibility.SYSTEM and self.owner_id is not None:
            raise ValueError("System templates cannot have a user owner")
        return self


class TemplateDocument(TemplateCreate, TimestampedModel):
    id: DatabaseId | None = None


class TemplatePublic(MedDocsModel):
    """Read model for published system templates; omits ownership metadata."""

    id: str
    slug: str
    title: ShortText
    category: ShortText
    description: str
    sections: list[TemplateSection]
    tags: list[str] = Field(default_factory=list)
    version: int = Field(ge=1)


class TemplateKind(StrEnum):
    """Purpose of a private template; lab-test drafts are exposed to LabReport."""

    GENERAL = "general"
    LAB_TEST = "lab_test"


class CustomizedTemplateCreate(MedDocsModel):
    """A client-supplied template definition; owner identity is server-derived."""

    title: ShortText
    category: ShortText
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1_000)]
    sections: list[TemplateSection] = Field(min_length=1, max_length=100)
    tags: list[ShortText] = Field(default_factory=list, max_length=30)
    based_on_template_id: DatabaseId
    kind: TemplateKind = TemplateKind.GENERAL

    @field_validator("sections")
    @classmethod
    def section_keys_are_unique(cls, sections: list[TemplateSection]) -> list[TemplateSection]:
        """Reject duplicate section keys in payloads submitted by the template designer."""
        keys = [section.key for section in sections]
        if len(keys) != len(set(keys)):
            raise ValueError("Template section keys must be unique")
        return sections


class CustomizedTemplateDocument(CustomizedTemplateCreate, TimestampedModel):
    id: DatabaseId | None = None
    slug: Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=100)]
    owner_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
    based_on_version: int = Field(ge=1)
    version: int = Field(default=1, ge=1)
    visibility: TemplateVisibility = TemplateVisibility.PRIVATE
    status: TemplateStatus = TemplateStatus.DRAFT


class CustomizedTemplatePublic(CustomizedTemplateCreate):
    """Response model that deliberately omits the private owner identifier."""

    id: str
    slug: Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=100)]
    based_on_version: int = Field(ge=1)
    version: int = Field(ge=1)
    created_at: datetime
    updated_at: datetime


class WorkflowTemplateType(StrEnum):
    SYSTEM = "system"
    PRIVATE = "private"


class WorkflowStep(MedDocsModel):
    """Reference to a system or owner-scoped private template."""

    template_type: WorkflowTemplateType
    template_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class WorkflowCreate(MedDocsModel):
    """A reusable sequence of template references, without document content."""

    title: ShortText
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1_000)] = ""
    steps: list[WorkflowStep] = Field(min_length=2, max_length=20)


class WorkflowDocument(WorkflowCreate, TimestampedModel):
    id: DatabaseId | None = None
    owner_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]


class WorkflowPublic(WorkflowCreate):
    """Response model that deliberately omits the private owner identifier."""

    id: str
    version: int = Field(ge=1)
    created_at: datetime
    updated_at: datetime


class DocumentSection(MedDocsModel):
    """One section of a composed document. Content is sensitive clinical data."""

    key: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    title: ShortText
    content: LongText = ""
    position: int = Field(ge=0, le=500)


class DocumentCreate(MedDocsModel):
    """Client payload; owner identity must come from authenticated server context."""

    title: ShortText
    template_id: DatabaseId
    customized_template_id: DatabaseId | None = None
    template_version: int = Field(default=1, ge=1)
    sections: list[DocumentSection] = Field(min_length=1, max_length=100)
    status: DocumentStatus = DocumentStatus.DRAFT

    @field_validator("sections")
    @classmethod
    def document_section_keys_are_unique(cls, sections: list[DocumentSection]) -> list[DocumentSection]:
        """Keep section identifiers unique in document-entry payloads for future persistence routes."""
        keys = [section.key for section in sections]
        if len(keys) != len(set(keys)):
            raise ValueError("Document section keys must be unique")
        return sections


class DocumentUpdate(MedDocsModel):
    """Partial update payload for a document already authorized by its route."""

    title: ShortText | None = None
    sections: list[DocumentSection] | None = Field(default=None, min_length=1, max_length=100)
    status: DocumentStatus | None = None

    @model_validator(mode="after")
    def require_an_update(self) -> DocumentUpdate:
        """Require at least one editable value in a future document-update request."""
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        return self


class DocumentRecord(DocumentCreate, TimestampedModel):
    id: DatabaseId | None = None
    owner_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
    completed_at: datetime | None = None


class AuditEvent(MedDocsModel):
    """Metadata-only audit entry; never put document contents or PHI in details."""

    actor_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
    action: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_.-]{1,79}$")]
    resource_type: Annotated[str, StringConstraints(pattern=r"^(template|customized_template|document)$")]
    resource_id: DatabaseId
    occurred_at: datetime = Field(default_factory=utc_now)
    details: dict[str, str | int | bool | None] = Field(default_factory=dict, max_length=20)
