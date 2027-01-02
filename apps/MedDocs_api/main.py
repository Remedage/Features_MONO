"""FastAPI application entry point for MedDocs."""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import asyncpg
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from db import DATABASE_URL_ENV, close_postgres_connection, connect_to_postgres
from routes.auth import router as auth_router
from routes.lab_templates import router as lab_templates_router
from routes.my_templates import router as my_templates_router
from routes.my_workflows import router as my_workflows_router
from routes.templates import router as templates_router
from seeds import seed_system_templates


load_dotenv(Path(__file__).with_name(".env"))

logger = logging.getLogger(__name__)
INITIAL_RETRY_DELAY_SECONDS = 1
MAX_RETRY_DELAY_SECONDS = 30


async def _connect_and_seed_until_available() -> None:
    """Reconnect and seed the catalog used by the template marketplace after database outages."""

    retry_delay = INITIAL_RETRY_DELAY_SECONDS
    while True:
        try:
            database = await connect_to_postgres()
            await seed_system_templates(database)
            logger.info("PostgreSQL connection and system-template seeding completed.")
            return
        except (asyncpg.PostgresError, OSError, TimeoutError) as exc:
            logger.warning(
                "PostgreSQL is unavailable (%s); retrying in %s seconds.",
                type(exc).__name__,
                retry_delay,
            )
            await asyncio.sleep(retry_delay)
            retry_delay = min(retry_delay * 2, MAX_RETRY_DELAY_SECONDS)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Keep the API available while marketplace/library database setup retries in the background."""

    connection_task: asyncio.Task[None] | None = None
    if os.getenv(DATABASE_URL_ENV):
        connection_task = asyncio.create_task(_connect_and_seed_until_available())
    else:
        logger.warning("DATABASE_URL is not configured; database-backed routes will be unavailable.")

    try:
        yield
    finally:
        if connection_task is not None:
            connection_task.cancel()
            try:
                await connection_task
            except asyncio.CancelledError:
                pass
        await close_postgres_connection()


allowed_origins = [
    origin.strip()
    for origin in os.getenv("MEDDOCS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
app = FastAPI(
    title="MedDocs API",
    description="API for the MedDocs medical documentation composer.",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Accept", "Authorization", "Content-Type", "X-Platform-CSRF"],
)


@app.exception_handler(asyncpg.PostgresError)
async def handle_database_connection_failure(_: Request, exc: asyncpg.PostgresError) -> JSONResponse:
    """Return a safe retry response to marketplace and private-library API callers."""

    logger.warning("PostgreSQL request failed (%s).", type(exc).__name__)
    return JSONResponse(
        status_code=503,
        content={"detail": "Database temporarily unavailable. Please retry the request."},
        headers={"Retry-After": "5"},
    )


app.include_router(templates_router)
app.include_router(auth_router)
app.include_router(my_templates_router)
app.include_router(lab_templates_router)
app.include_router(my_workflows_router)


@app.get("/", tags=["health"])
async def health() -> dict[str, str]:
    """Report API process health independently of the browser-facing pages."""
    return {"service": "MedDocs API", "status": "ok"}
