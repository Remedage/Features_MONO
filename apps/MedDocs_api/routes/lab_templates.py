"""Authenticated endpoints for a hospital's lab-test template drafts.

These drafts are private customized templates tagged ``kind = 'lab_test'`` so the
LabReport platform can offer them when composing laboratory report documents.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from auth import AuthenticatedUser, require_authenticated_user
from routes.my_templates import (
    _get_available_database,
    _public_template,
    save_customized_template,
)
from db import CUSTOMIZED_TEMPLATES_TABLE
from schema import (
    CustomizedTemplateCreate,
    CustomizedTemplatePublic,
    TemplateKind,
)


router = APIRouter(prefix="/api/me/lab-templates", tags=["lab test templates"])


@router.get("", response_model=list[CustomizedTemplatePublic])
async def list_lab_templates(
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> list[CustomizedTemplatePublic]:
    """List the signed-in hospital's lab-test template drafts for the Test section."""

    database = _get_available_database()
    records = await database.fetch(
        f"""
        SELECT id, slug, title, category, description, sections, tags, kind,
               based_on_template_id, based_on_version, version, created_at, updated_at
        FROM {CUSTOMIZED_TEMPLATES_TABLE}
        WHERE hospital_id = $1 AND kind = $2
        ORDER BY updated_at DESC
        LIMIT 100
        """,
        current_user.hospital_id,
        TemplateKind.LAB_TEST.value,
    )
    return [_public_template(record) for record in records]


@router.get("/{template_id}", response_model=CustomizedTemplatePublic)
async def get_lab_template(
    template_id: str,
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> CustomizedTemplatePublic:
    """Return one lab-test draft so LabReport can render its field structure."""

    try:
        record_id = UUID(template_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab test template not found.") from exc

    database = _get_available_database()
    record = await database.fetchrow(
        f"""
        SELECT id, slug, title, category, description, sections, tags, kind,
               based_on_template_id, based_on_version, version, created_at, updated_at
        FROM {CUSTOMIZED_TEMPLATES_TABLE}
        WHERE id = $1 AND hospital_id = $2 AND kind = $3
        """,
        record_id,
        current_user.hospital_id,
        TemplateKind.LAB_TEST.value,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab test template not found.")
    return _public_template(record)


@router.post("", response_model=CustomizedTemplatePublic, status_code=status.HTTP_201_CREATED)
async def save_lab_template(
    template: CustomizedTemplateCreate,
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> CustomizedTemplatePublic:
    """Save a new lab-test draft, always tagged for the LabReport platform."""

    return await save_customized_template(template, current_user, TemplateKind.LAB_TEST)
