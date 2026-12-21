"""Public read-only API for published system templates."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, status

from db import TEMPLATES_TABLE, get_database
from schema import TemplatePublic

router = APIRouter(prefix="/api/templates", tags=["templates"])


def _public_template(record: dict) -> TemplatePublic:
    """Remove storage-only fields before returning a template to the marketplace or editors."""
    return TemplatePublic(
        id=str(record["id"]),
        slug=record["slug"],
        title=record["title"],
        category=record["category"],
        description=record["description"],
        sections=record["sections"],
        tags=record["tags"],
        version=record["version"],
    )


def _get_available_database():
    """Provide catalog storage to the marketplace and template-detail routes."""
    try:
        return get_database()
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Template catalog is unavailable until the backend database is configured.",
        ) from exc


@router.get("", response_model=list[TemplatePublic])
async def list_system_templates(
    category: str | None = Query(default=None, min_length=1, max_length=100),
    q: str | None = Query(default=None, min_length=1, max_length=100),
) -> list[TemplatePublic]:
    """Power the template-library search and category filters with published system templates."""

    database = _get_available_database()
    conditions = ["visibility = 'system'", "status = 'published'"]
    parameters: list[str] = []
    if category:
        parameters.append(category)
        conditions.append(f"category = ${len(parameters)}")
    if q:
        parameters.append(q.strip().casefold())
        parameter = f"${len(parameters)}"
        conditions.append(
            f"position({parameter} in lower(title || ' ' || category || ' ' || description || ' ' || tags::text)) > 0"
        )

    records = await database.fetch(
        f"""
        SELECT id, slug, title, category, description, sections, tags, version
        FROM {TEMPLATES_TABLE}
        WHERE {" AND ".join(conditions)}
        ORDER BY title
        LIMIT 100
        """,
        *parameters,
    )
    return [_public_template(record) for record in records]


@router.get("/{slug}", response_model=TemplatePublic)
async def get_system_template(slug: str) -> TemplatePublic:
    """Supply one published structure to template customization and document-entry screens."""

    database = _get_available_database()
    record = await database.fetchrow(
        f"""
        SELECT id, slug, title, category, description, sections, tags, version
        FROM {TEMPLATES_TABLE}
        WHERE slug = $1 AND visibility = 'system' AND status = 'published'
        """,
        slug,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    return _public_template(record)
