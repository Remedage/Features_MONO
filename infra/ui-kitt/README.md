# Local service databases

This Compose file starts the three APIs' local PostgreSQL databases. It binds
only to `127.0.0.1` and keeps each service's data in a separate named volume.
The PostgreSQL 19 image stores data under its version-specific path inside the
mounted `/var/lib/postgresql` volume.

1. Copy `.env.example` to `.env` in this directory and set three local passwords.
2. From the repository root, run `docker compose --env-file infra/ui-kitt/.env -f infra/ui-kitt/docker-compose.yml up -d`.
3. Set each API's `DATABASE_URL` in its own untracked `.env` file:
   - MedDocs: `postgresql://meddocs:<password>@127.0.0.1:5432/meddocs`
   - PtManage: `postgresql://ptmanage:<password>@127.0.0.1:5433/ptmanage`
   - Scheduler: `postgresql+psycopg://scheduler_app:<password>@127.0.0.1:55432/remedage_scheduler`

The scheduler test database `remedage_scheduler_test` is created on first
initialization of its volume. The scheduler test suite must use that database,
never the development database. Initialization scripts run only when a volume
is first created. Preserve volumes when stopping the stack; deleting them erases
local database contents.
