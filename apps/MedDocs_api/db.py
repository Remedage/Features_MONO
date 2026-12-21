"""PostgreSQL connection and relational schema setup for MedDocs."""

from __future__ import annotations

import json
import os
from typing import Final

import asyncpg


DATABASE_URL_ENV: Final = "DATABASE_URL"

TEMPLATES_TABLE: Final = "templates"
CUSTOMIZED_TEMPLATES_TABLE: Final = "customized_templates"
WORKFLOWS_TABLE: Final = "workflows"
DOCUMENTS_TABLE: Final = "documents"
AUDIT_EVENTS_TABLE: Final = "audit_events"

_pool: asyncpg.Pool | None = None


def get_database() -> asyncpg.Pool:
    """Return the pool used by marketplace, private-library, and workflow API routes."""

    if _pool is None:
        raise RuntimeError("PostgreSQL is not connected. Call connect_to_postgres() during application startup.")
    return _pool


async def _configure_connection(connection: asyncpg.Connection) -> None:
    """Decode JSON columns for template and workflow payloads returned to API handlers."""
    await connection.set_type_codec(
        "json",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )
    await connection.set_type_codec(
        "jsonb",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )


async def connect_to_postgres(database_url: str | None = None) -> asyncpg.Pool:
    """Connect the API to PostgreSQL, verify reachability, and prepare its page-backed data tables."""

    global _pool

    connection_uri = database_url or os.getenv(DATABASE_URL_ENV)
    if not connection_uri:
        raise RuntimeError(f"{DATABASE_URL_ENV} must be configured on the backend")
    if connection_uri.startswith("postgresql+asyncpg://"):
        connection_uri = connection_uri.replace("postgresql+asyncpg://", "postgresql://", 1)

    await close_postgres_connection()
    pool = await asyncpg.create_pool(dsn=connection_uri, init=_configure_connection)
    try:
        await pool.fetchval("SELECT 1")
        await ensure_schema(pool)
    except BaseException:
        await pool.close()
        raise

    _pool = pool
    return pool


async def close_postgres_connection() -> None:
    """Close the shared API database pool during application shutdown."""

    global _pool

    if _pool is not None:
        await _pool.close()
    _pool = None


async def ensure_schema(pool: asyncpg.Pool) -> None:
    """Create marketplace, private-template, workflow, and planned document/audit storage."""

    await pool.execute(
        """
        CREATE TABLE IF NOT EXISTS templates (
            id UUID PRIMARY KEY,
            slug VARCHAR(100) NOT NULL UNIQUE,
            title VARCHAR(160) NOT NULL,
            category VARCHAR(160) NOT NULL,
            description VARCHAR(1000) NOT NULL,
            sections JSONB NOT NULL,
            tags JSONB NOT NULL DEFAULT '[]'::jsonb,
            visibility VARCHAR(20) NOT NULL,
            status VARCHAR(20) NOT NULL,
            owner_id VARCHAR(128),
            version INTEGER NOT NULL CHECK (version >= 1),
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        );

        CREATE INDEX IF NOT EXISTS template_marketplace_lookup
            ON templates (visibility, status, category);

        CREATE TABLE IF NOT EXISTS customized_templates (
            id UUID PRIMARY KEY,
            slug VARCHAR(100) NOT NULL,
            title VARCHAR(160) NOT NULL,
            category VARCHAR(160) NOT NULL,
            description VARCHAR(1000) NOT NULL,
            sections JSONB NOT NULL,
            tags JSONB NOT NULL DEFAULT '[]'::jsonb,
            based_on_template_id UUID NOT NULL REFERENCES templates(id),
            based_on_version INTEGER NOT NULL CHECK (based_on_version >= 1),
            owner_id VARCHAR(128) NOT NULL,
            version INTEGER NOT NULL CHECK (version >= 1),
            visibility VARCHAR(20) NOT NULL,
            status VARCHAR(20) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL,
            UNIQUE (owner_id, slug)
        );

        CREATE INDEX IF NOT EXISTS custom_templates_by_owner
            ON customized_templates (owner_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS custom_templates_by_source
            ON customized_templates (based_on_template_id);

        CREATE TABLE IF NOT EXISTS workflows (
            id UUID PRIMARY KEY,
            owner_id VARCHAR(128) NOT NULL,
            title VARCHAR(160) NOT NULL,
            description VARCHAR(1000) NOT NULL DEFAULT '',
            steps JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        );

        CREATE INDEX IF NOT EXISTS workflows_by_owner_recent
            ON workflows (owner_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS documents (
            id UUID PRIMARY KEY,
            owner_id VARCHAR(128) NOT NULL,
            title VARCHAR(160) NOT NULL,
            template_id UUID NOT NULL REFERENCES templates(id),
            customized_template_id UUID REFERENCES customized_templates(id),
            template_version INTEGER NOT NULL CHECK (template_version >= 1),
            sections JSONB NOT NULL,
            status VARCHAR(20) NOT NULL,
            completed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        );

        CREATE INDEX IF NOT EXISTS documents_by_owner_recent
            ON documents (owner_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS documents_by_owner_status
            ON documents (owner_id, status, updated_at DESC);
        CREATE INDEX IF NOT EXISTS documents_by_template
            ON documents (template_id);

        CREATE TABLE IF NOT EXISTS audit_events (
            id UUID PRIMARY KEY,
            actor_id VARCHAR(128) NOT NULL,
            action VARCHAR(80) NOT NULL,
            resource_type VARCHAR(32) NOT NULL,
            resource_id UUID NOT NULL,
            occurred_at TIMESTAMPTZ NOT NULL,
            details JSONB NOT NULL DEFAULT '{}'::jsonb
        );

        CREATE INDEX IF NOT EXISTS audit_by_resource
            ON audit_events (resource_type, resource_id, occurred_at DESC);
        CREATE INDEX IF NOT EXISTS audit_by_actor_recent
            ON audit_events (actor_id, occurred_at DESC);
        """
    )
