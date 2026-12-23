# Remedage Scheduler API

FastAPI service for appointment scheduling and minimal patient references.
Scheduler has its own PostgreSQL database and authenticates through the project
portal.

## Local setup

Copy `.env.example` to `.env` and configure `DATABASE_URL`, `PLATFORM_API_URL`,
`PLATFORM_SERVICE_KEY`, and `PTMANAGE_API_URL`. The Scheduler key must match
the `scheduler` entry in the platform API's `PLATFORM_SERVICE_KEYS`. PtManage
also needs the same Scheduler key as `SCHEDULER_SERVICE_KEY` for the internal
patient-reference endpoint.

After starting the local database stack, apply migrations explicitly:

```bash
uv run alembic upgrade head
uv run fastapi dev main.py
```

For the full monorepo, use `node scripts/migrate.mjs` before
`node scripts/dev.mjs`. Local accounts and passwords are retired. The platform
session's active hospital is the tenant boundary for all schedule data; there
is no separate workspace membership check.

## Patient references

Use **Sync from PtManage** in Scheduler to refresh patient references from the
canonical patient records. The backend requests only each stable PtManage ID
and display name, then upserts them using source ID `ptmanage` and the stable
ID. Repeating a sync is safe. Scheduler does not receive treatment or other
clinical details and does not match by patient name.

Future external imports must first pass through a reviewed mapping into
PtManage. Never use patient names as identifiers. Use synthetic or anonymized
data during development and tests.
