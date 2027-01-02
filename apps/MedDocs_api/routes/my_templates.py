"""Authenticated endpoints for a user's private template definitions."""

from __future__ import annotations

import re
import secrets
from datetime import datetime
from uuid import UUID, uuid4

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from auth import AuthenticatedUser, require_authenticated_user
from db import CUSTOMIZED_TEMPLATES_TABLE, TEMPLATES_TABLE, get_database
from schema import (
    CustomizedTemplateCreate,
    CustomizedTemplatePublic,
    TemplateKind,
    TemplateStatus,
    TemplateVisibility,
    utc_now,
)


router = APIRouter(prefix="/api/me/templates", tags=["my templates"])


def _get_available_database() -> asyncpg.Pool:
    """Provide configured persistence to the signed-in My Templates endpoints."""
    try:
        return get_database()
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Private template storage is unavailable until the backend database is configured.",
        ) from exc


def _template_slug(title: str) -> str:
    """Build a readable unique identifier for a saved template shown in My Templates."""
    base_slug = re.sub(r"[^a-z0-9]+", "-", title.casefold()).strip("-") or "template"
    suffix = secrets.token_hex(4)
    return f"{base_slug[:90].rstrip('-')}-{suffix}"


def _public_template(record: dict) -> CustomizedTemplatePublic:
    """Shape a saved database record for the My Templates and template-entry screens."""
    return CustomizedTemplatePublic(
        id=str(record["id"]),
        slug=record["slug"],
        title=record["title"],
        category=record["category"],
        description=record["description"],
        sections=record["sections"],
        tags=record["tags"],
        based_on_template_id=str(record["based_on_template_id"]),
        based_on_version=record["based_on_version"],
        version=record["version"],
        kind=record.get("kind") or TemplateKind.GENERAL,
        created_at=record["created_at"],
        updated_at=record["updated_at"],
    )


@router.get("", response_model=list[CustomizedTemplatePublic])
async def list_my_templates(
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
    kind: TemplateKind | None = None,
) -> list[CustomizedTemplatePublic]:
    """Supply the signed-in My Templates page with structures owned by the verified user."""

    database = _get_available_database()
    parameters: list[object] = [current_user.hospital_id]
    kind_filter = ""
    if kind is not None:
        parameters.append(kind.value)
        kind_filter = f" AND kind = ${len(parameters)}"
    records = await database.fetch(
        f"""
        SELECT id, slug, title, category, description, sections, tags, kind,
               based_on_template_id, based_on_version, version, created_at, updated_at
        FROM {CUSTOMIZED_TEMPLATES_TABLE}
        WHERE hospital_id = $1{kind_filter}
        ORDER BY updated_at DESC
        LIMIT 100
        """,
        *parameters,
    )
    return [_public_template(record) for record in records]


async def save_customized_template(
    template: CustomizedTemplateCreate,
    current_user: AuthenticatedUser,
    kind: TemplateKind,
) -> CustomizedTemplatePublic:
    """Persist a private template draft of the given kind for the verified hospital."""

    database = _get_available_database()
    system_template = await database.fetchrow(
        f"""
        SELECT version
        FROM {TEMPLATES_TABLE}
        WHERE id = $1 AND visibility = $2 AND status = $3
        """,
        template.based_on_template_id,
        TemplateVisibility.SYSTEM.value,
        TemplateStatus.PUBLISHED.value,
    )
    if system_template is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source template not found.")

    now: datetime = utc_now()
    document = template.model_dump(mode="python")
    record_id = uuid4()
    slug = _template_slug(template.title)
    values = (
        record_id,
        slug,
        template.title,
        template.category,
        template.description,
        [section.model_dump(mode="json") for section in template.sections],
        template.tags,
        UUID(str(template.based_on_template_id)),
        system_template["version"],
        current_user.hospital_id,
        current_user.subject,
        1,
        TemplateVisibility.PRIVATE.value,
        TemplateStatus.DRAFT.value,
        kind.value,
        now,
        now,
    )

    try:
        await database.execute(
            f"""
            INSERT INTO {CUSTOMIZED_TEMPLATES_TABLE} (
                id, slug, title, category, description, sections, tags,
                based_on_template_id, based_on_version, hospital_id, owner_id, version,
                visibility, status, kind, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
            """,
            *values,
        )
    except asyncpg.UniqueViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A template with this identifier already exists. Please try saving again.",
        ) from exc

    return CustomizedTemplatePublic(
        id=str(record_id),
        slug=slug,
        title=document["title"],
        category=document["category"],
        description=document["description"],
        sections=template.sections,
        tags=template.tags,
        based_on_template_id=str(template.based_on_template_id),
        based_on_version=system_template["version"],
        version=1,
        kind=kind,
        created_at=now,
        updated_at=now,
    )


@router.post("", response_model=CustomizedTemplatePublic, status_code=status.HTTP_201_CREATED)
async def save_my_template(
    template: CustomizedTemplateCreate,
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> CustomizedTemplatePublic:
    """Save the template designer's structure only, deriving ownership from the verified token."""

    return await save_customized_template(template, current_user, TemplateKind.GENERAL)
