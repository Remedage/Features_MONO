"""PostgreSQL connection pool for the versioned MedDocs schema."""

from __future__ import annotations

import json
import os
from typing import Final

import asyncpg


DATABASE_URL_ENV: Final = "DATABASE_URL"
TEMPLATES_TABLE: Final = "templates"
CUSTOMIZED_TEMPLATES_TABLE: Final = "customized_templates"
WORKFLOWS_TABLE: Final = "workflows"
AUDIT_EVENTS_TABLE: Final = "audit_events"

_pool: asyncpg.Pool | None = None


def get_database() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("PostgreSQL is not connected. Apply Alembic migrations before starting the API.")
    return _pool


async def _configure_connection(connection: asyncpg.Connection) -> None:
    await connection.set_type_codec("json", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")
    await connection.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def connect_to_postgres(database_url: str | None = None) -> asyncpg.Pool:
    """Connect to the service database without creating or altering its schema."""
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
    except BaseException:
        await pool.close()
        raise
    _pool = pool
    return pool


async def close_postgres_connection() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
    _pool = None
