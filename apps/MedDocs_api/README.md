# MedDocs API

MedDocs stores built-in system templates and hospital-private reusable template
and workflow definitions. It does not store patient-entered document content.
PtManage requests an authorized expanded workflow and owns each patient-specific
document instance.

## Local setup

Copy `.env.example` to `.env` and set `DATABASE_URL`, `PLATFORM_API_URL`, and
`PLATFORM_SERVICE_KEY`. The service key must match the `meddocs` entry in the
platform API's `PLATFORM_SERVICE_KEYS`. Set `MEDDOCS_ALLOWED_ORIGINS` when
running the API separately; the root launcher configures the selected origin.

Apply schema migrations explicitly before starting the API:

```bash
uv run alembic upgrade head
uv run fastapi dev main.py
```

The API seeds the built-in system templates idempotently after connecting. Each
protected request checks the platform session and MedDocs grant. Custom
templates and workflows are scoped by hospital, with the author stored
separately from the hospital owner.

Run the focused tests with:

```bash
uv run python -m unittest discover -s tests
```

Use synthetic or anonymized data only. Keep the API bound to localhost during
development.
