"""Authenticated endpoints for a user's reusable template workflows."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID, uuid4

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from auth import AuthenticatedUser, require_authenticated_user
from db import CUSTOMIZED_TEMPLATES_TABLE, TEMPLATES_TABLE, WORKFLOWS_TABLE, get_database
from schema import (
    TemplateStatus,
    TemplateVisibility,
    WorkflowCreate,
    WorkflowPublic,
    WorkflowTemplateType,
    utc_now,
)
from routes.my_templates import _public_template as _public_customized_template
from routes.templates import _public_template as _public_system_template


router = APIRouter(prefix="/api/me/workflows", tags=["my workflows"])


def _get_available_database() -> asyncpg.Pool:
    """Provide configured persistence to the signed-in workflow endpoints."""
    try:
        return get_database()
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Workflow storage is unavailable until the backend database is configured.",
        ) from exc


def _public_workflow(record: dict) -> WorkflowPublic:
    """Shape an owner-scoped record for the My Workflows and workflow-use screens."""
    return WorkflowPublic(
        id=str(record["id"]),
        title=record["title"],
        description=record["description"],
        steps=record["steps"],
        version=record["version"],
        created_at=record["created_at"],
        updated_at=record["updated_at"],
    )


@router.get("", response_model=list[WorkflowPublic])
async def list_my_workflows(
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> list[WorkflowPublic]:
    """Supply My Workflows with the signed-in user's reusable workflow definitions."""

    database = _get_available_database()
    records = await database.fetch(
        f"""
        SELECT id, title, description, steps, version, created_at, updated_at
        FROM {WORKFLOWS_TABLE}
        WHERE hospital_id = $1
        ORDER BY updated_at DESC
        LIMIT 100
        """,
        current_user.hospital_id,
    )
    return [_public_workflow(record) for record in records]


@router.get("/{workflow_id}/expanded")
async def get_expanded_workflow(
    workflow_id: str,
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> dict:
    """Return the hospital workflow and its approved template definitions for PtManage."""
    try:
        record_id = UUID(workflow_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found.") from exc
    database = _get_available_database()
    record = await database.fetchrow(
        f"""
        SELECT id, title, description, steps, version, created_at, updated_at
        FROM {WORKFLOWS_TABLE}
        WHERE id = $1 AND hospital_id = $2
        """,
        record_id,
        current_user.hospital_id,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found.")
    templates = []
    for step in record["steps"]:
        if step["template_type"] == WorkflowTemplateType.SYSTEM.value:
            template = await database.fetchrow(
                f"""
                SELECT id, slug, title, category, description, sections, tags, version
                FROM {TEMPLATES_TABLE}
                WHERE slug = $1 AND visibility = $2 AND status = $3
                """,
                step["template_id"],
                TemplateVisibility.SYSTEM.value,
                TemplateStatus.PUBLISHED.value,
            )
        else:
            try:
                template_id = UUID(step["template_id"])
            except (ValueError, TypeError):
                template_id = None
            template = None if template_id is None else await database.fetchrow(
                f"""
                SELECT id, slug, title, category, description, sections, tags, kind, version,
                       based_on_template_id, based_on_version, created_at, updated_at
                FROM {CUSTOMIZED_TEMPLATES_TABLE}
                WHERE id = $1 AND hospital_id = $2 AND visibility = $3
                """,
                template_id,
                current_user.hospital_id,
                TemplateVisibility.PRIVATE.value,
            )
        if template is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="A workflow template is unavailable.")
        templates.append(
            _public_system_template(template)
            if step["template_type"] == WorkflowTemplateType.SYSTEM.value
            else _public_customized_template(template)
        )
    return {"workflow": _public_workflow(record), "templates": templates}


@router.get("/{workflow_id}", response_model=WorkflowPublic)
async def get_my_workflow(
    workflow_id: str,
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> WorkflowPublic:
    """Load a selected workflow for its use page only when the caller owns it."""

    try:
        record_id = UUID(workflow_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found.") from exc

    database = _get_available_database()
    record = await database.fetchrow(
        f"""
        SELECT id, title, description, steps, version, created_at, updated_at
        FROM {WORKFLOWS_TABLE}
        WHERE id = $1 AND hospital_id = $2
        """,
        record_id,
        current_user.hospital_id,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found.")
    return _public_workflow(record)


@router.post("", response_model=WorkflowPublic, status_code=status.HTTP_201_CREATED)
async def save_my_workflow(
    workflow: WorkflowCreate,
    current_user: AuthenticatedUser = Depends(require_authenticated_user),
) -> WorkflowPublic:
    """Save the workflow builder's ordered references after checking access to every source template."""

    database = _get_available_database()
    for step in workflow.steps:
        if step.template_type == WorkflowTemplateType.SYSTEM:
            source = await database.fetchrow(
                f"""
                SELECT id
                FROM {TEMPLATES_TABLE}
                WHERE slug = $1 AND visibility = $2 AND status = $3
                """,
                step.template_id,
                TemplateVisibility.SYSTEM.value,
                TemplateStatus.PUBLISHED.value,
            )
        else:
            source = None
            try:
                template_id = UUID(step.template_id)
            except ValueError:
                pass
            else:
                source = await database.fetchrow(
                    f"""
                    SELECT id
                    FROM {CUSTOMIZED_TEMPLATES_TABLE}
                    WHERE id = $1 AND hospital_id = $2 AND visibility = $3
                    """,
                    template_id,
                    current_user.hospital_id,
                    TemplateVisibility.PRIVATE.value,
                )
        if source is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more selected templates are unavailable.",
            )

    now: datetime = utc_now()
    record_id = uuid4()
    await database.execute(
        f"""
        INSERT INTO {WORKFLOWS_TABLE} (
            id, hospital_id, owner_id, title, description, steps, version, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
        """,
        record_id,
        current_user.hospital_id,
        current_user.subject,
        workflow.title,
        workflow.description,
        workflow.model_dump(mode="json")["steps"],
        now,
        now,
    )
    return WorkflowPublic(
        id=str(record_id),
        title=workflow.title,
        description=workflow.description,
        steps=workflow.steps,
        version=1,
        created_at=now,
        updated_at=now,
    )
