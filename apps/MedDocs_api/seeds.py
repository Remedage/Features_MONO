"""Idempotent seeds for MedDocs system templates."""

from __future__ import annotations

import re
from uuid import uuid4

import asyncpg

from db import TEMPLATES_TABLE
from schema import (
    TemplateCreate,
    TemplateFieldDefinition,
    TemplateFieldType,
    TemplateSection,
    TemplateStatus,
    TemplateVisibility,
    utc_now,
)


def _section_key(title: str) -> str:
    """Create stable slugs for sections displayed in the built-in template catalog."""
    return re.sub(r"[^a-z0-9]+", "-", title.casefold()).strip("-")


def _sections(*titles: str) -> list[TemplateSection]:
    """Build ordered, empty section definitions for each built-in marketplace template."""
    return [
        TemplateSection(key=_section_key(title), title=title, position=position)
        for position, title in enumerate(titles)
    ]


SYSTEM_TEMPLATES: tuple[TemplateCreate, ...] = (
    TemplateCreate(
        slug="admission",
        title="Admission sheet",
        category="Patient intake",
        description="Capture essential patient, admission, and next of kin details.",
        sections=_sections(
            "Patient details",
            "Admission details",
            "Next of kin",
            "Initial observations",
        ),
        tags=["admission", "intake", "patient"],
        visibility=TemplateVisibility.SYSTEM,
        status=TemplateStatus.PUBLISHED,
    ),
    TemplateCreate(
        slug="history-and-physical",
        title="History & Physical",
        category="Clinical assessment",
        description="Organize the patient history, review of systems, and examination findings.",
        sections=_sections(
            "Chief concern",
            "History of present illness",
            "Medical history",
            "Review of systems",
            "Physical examination",
            "Assessment and plan",
        ),
        tags=["history", "physical", "assessment"],
        visibility=TemplateVisibility.SYSTEM,
        status=TemplateStatus.PUBLISHED,
    ),
    TemplateCreate(
        slug="medication-administration",
        title="Medication Administration Record",
        category="Medication safety",
        description="Document scheduled medications and each administration clearly.",
        sections=_sections(
            "Patient details",
            "Medication",
            "Dose and route",
            "Scheduled time",
            "Administration record",
            "Notes",
        ),
        tags=["medication", "MAR", "administration"],
        visibility=TemplateVisibility.SYSTEM,
        status=TemplateStatus.PUBLISHED,
    ),
    TemplateCreate(
        slug="progress-note",
        title="Clinical progress note",
        category="Ongoing care",
        description="Record a concise update on a patient's condition, care, and follow-up.",
        sections=_sections("Date and time", "Subjective", "Objective", "Assessment", "Plan"),
        tags=["progress", "clinical", "follow-up"],
        visibility=TemplateVisibility.SYSTEM,
        status=TemplateStatus.PUBLISHED,
    ),
    TemplateCreate(
        slug="laboratory-report",
        title="Laboratory report",
        category="Laboratory",
        description="Record a laboratory test order and its results for a patient.",
        sections=[
            TemplateSection(
                key="patient-details",
                title="Patient details",
                position=0,
                fields=[
                    TemplateFieldDefinition(key="patient-name", title="Patient name", type=TemplateFieldType.TEXT, position=0),
                    TemplateFieldDefinition(key="patient-reference", title="Patient reference / ID", type=TemplateFieldType.TEXT, position=1),
                    TemplateFieldDefinition(key="request-date", title="Request date", type=TemplateFieldType.DATE, position=2),
                ],
            ),
            TemplateSection(
                key="test-request",
                title="Test request",
                position=1,
                fields=[
                    TemplateFieldDefinition(key="order-priority", title="Priority", type=TemplateFieldType.TEXT, position=0),
                    TemplateFieldDefinition(key="requesting-clinician", title="Requesting clinician", type=TemplateFieldType.TEXT, position=1),
                    TemplateFieldDefinition(key="clinical-notes", title="Clinical notes", type=TemplateFieldType.NOTES, position=2),
                ],
            ),
            TemplateSection(
                key="results",
                title="Results",
                position=2,
                fields=[
                    TemplateFieldDefinition(
                        key="test-results",
                        title="Test results",
                        type=TemplateFieldType.TABLE,
                        position=0,
                        columns=["Test", "Result", "Unit", "Reference range", "Flag"],
                        row_labels=["", "", ""],
                    ),
                ],
            ),
            TemplateSection(
                key="interpretation",
                title="Interpretation",
                position=3,
                fields=[
                    TemplateFieldDefinition(key="pathologist-comments", title="Pathologist comments", type=TemplateFieldType.NOTES, position=0),
                ],
            ),
            TemplateSection(
                key="authorization",
                title="Authorization",
                position=4,
                fields=[
                    TemplateFieldDefinition(key="reported-by", title="Reported by", type=TemplateFieldType.TEXT, position=0),
                    TemplateFieldDefinition(key="report-date", title="Report date", type=TemplateFieldType.DATE, position=1),
                    TemplateFieldDefinition(key="signature", title="Signature", type=TemplateFieldType.TEXT, position=2),
                ],
            ),
        ],
        tags=["laboratory", "lab", "results", "report"],
        visibility=TemplateVisibility.SYSTEM,
        status=TemplateStatus.PUBLISHED,
    ),
)


def _template_document(template: TemplateCreate) -> dict:
    """Serialize a built-in template into the database shape consumed by catalog routes."""
    payload = template.model_dump(mode="json", exclude_none=True)
    return payload


async def seed_system_templates(database: asyncpg.Pool) -> None:
    """Populate missing built-in templates shown in the marketplace and used by editors."""

    for template in SYSTEM_TEMPLATES:
        document = _template_document(template)
        await database.execute(
            f"""
            INSERT INTO {TEMPLATES_TABLE} (
                id, slug, title, category, description, sections, tags,
                visibility, status, owner_id, version, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
            ON CONFLICT (slug) DO NOTHING
            """,
            uuid4(),
            document["slug"],
            document["title"],
            document["category"],
            document["description"],
            document["sections"],
            document["tags"],
            document["visibility"],
            document["status"],
            document.get("owner_id"),
            document["version"],
            utc_now(),
        )
