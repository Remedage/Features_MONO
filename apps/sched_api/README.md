# Remedage Scheduler API

FastAPI backend for authenticated patient and appointment scheduling. PostgreSQL is the source of truth. Patient, category, template, and event endpoints require an authenticated account and scope queries to the selected workspace. Existing account-owned records are preserved as that account's workspace data.

## Local configuration

1. Install PostgreSQL and create an application role plus separate development and test databases. Keep the connection string in `backend/.env` or the process environment; never commit it.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to the local development database. The example expects PostgreSQL on `127.0.0.1:55432`.
3. Apply the schema from `backend/`:

   ```bash
   cd backend
   uv run alembic upgrade head
   ```

4. Create the first administrator. The script prompts for an email and password without echoing the password or placing it in shell history:

   ```bash
   uv run --project backend python backend/create_admin.py
   ```

   The administrator is created with default schedule categories and templates. Open public registration is disabled, and no default password is shipped.

## Run the API

From the repository root:

```bash
uv run --project backend fastapi dev backend/main.py --port 8002
```

The frontend calls `http://localhost:8002` by default. Set `FRONTEND_ORIGINS` to the exact development frontend origin if it differs from `http://localhost:5173`.

For local Windows development using the project-local PostgreSQL cluster:

```powershell
& 'C:\Program Files\PostgreSQL\19\bin\pg_ctl.exe' -D backend/.postgres-data -o '-p 55432 -h 127.0.0.1' start
```

Stop it after development with:

```powershell
& 'C:\Program Files\PostgreSQL\19\bin\pg_ctl.exe' -D backend/.postgres-data stop -m fast
```

The local cluster and its credentials are ignored by Git. The service listens on loopback only.

## Authentication and data handling

- Passwords use Argon2id hashes. Administrators can provision accounts directly, and workspace owners can create seven-day invitation links. Public signup without a valid invitation is disabled.
- Google sign-in uses Google Identity Services. The browser renders Google's button, and the backend validates the double-submit CSRF token and verifies Google's ID token before linking its stable subject to an already provisioned active account. It does not auto-create accounts.
- Browser sessions use opaque, server-side records. Only a SHA-256 digest of each session token is stored.
- Session cookies are HttpOnly and SameSite=Lax. State-changing requests also require a CSRF token.
- Every account begins with a private workspace. Workspace owners can rename it, invite team members, and remove members. Users can switch among their own and shared workspaces; every API request checks active membership. Existing owner IDs remain the storage scope, so a shared workspace maps to its owner's existing patient and schedule records.
- Invitation tokens are stored as hashes. New invitees set a password through the one-time link; existing users sign in with the invited email and accept it. The backend does not email invitation links, so share them through an approved channel.
- CORS allows only the configured frontend origins.
- Appointments store local date, local time, IANA time zone, DST fold, and corresponding UTC instants. Ambiguous and nonexistent daylight-saving times are handled explicitly.
- Events can omit their category and event type. Patient assignment remains required, and events continue to use the source IANA time zone.
- Use synthetic or anonymized patient data in development and tests. The API does not log patient or medication payloads.
- Set `APP_ENV=production` behind HTTPS so session cookies use the Secure flag and interactive API docs are disabled.

## Patient connectors

The signed-in scheduler UI imports CSV and JSON files. CSV headers must include
`external_id` and `display_name`; normalized JSON can be an array of records or
an object with a `patients` array. FHIR R4 Bundles can be selected as JSON.
Imports accept at most 500 patients and the UI previews the names before saving.

A locally hosted project can push normalized records to
`POST /api/connectors/patients/import`:

```json
{
  "source_id": "local-ehr",
  "patients": [
    {"external_id": "patient-123", "display_name": "Synthetic Patient"}
  ]
}
```

The request needs a scheduler login session and the `X-CSRF-Token` returned by
`GET /api/auth/session`. The backend connector call is server-to-server, so
browser CORS rules do not apply. Keep the session credentials in the local
project's server environment; never place them in browser code or `VITE_*`
variables. The FHIR endpoint is `POST /api/connectors/patients/fhir` with
`source_id` and a FHIR R4 `bundle` in the request body.

Use a stable `source_id` for each connected system. The scheduler stores that
source's external patient ID and uses it for repeat-import updates. Patient
imports currently keep only the display name; raw FHIR bundles and other
demographics are discarded. Different source IDs are not automatically merged
by matching names.

## Automated email reminders

Email reminders are off by default. A care team member must save the patient's
email address and record the patient's consent in the Messages view. The
automation setting supports a lead time from 1 to 720 hours and schedules from
the event's stored instant while formatting the appointment time in its IANA
time zone. The email uses a generic appointment reminder and omits the event
title, notes, and medication or procedure details.

Configure a backend-only SMTP relay before enabling automation. Keep its actual
credentials in `backend/.env` or the process environment; do not commit them.
Required environment settings are:

```dotenv
MESSAGE_DELIVERY_ENABLED=true
SMTP_HOST=your-smtp-host
SMTP_PORT=587
SMTP_FROM_EMAIL=reminders@example.org
SMTP_STARTTLS=true
SMTP_USE_SSL=false
```

`SMTP_USERNAME` and `SMTP_PASSWORD` are optional as a pair when the relay uses
another authentication method. For implicit TLS, set `SMTP_USE_SSL=true`,
`SMTP_STARTTLS=false`, and the relay's TLS port. A deployment also needs an
approved sender address/domain and a reachable relay. For stronger protection
against duplicate email after a worker crash, select a relay that supports
idempotency keys; the current SMTP adapter sends a stable Message-ID but SMTP
does not guarantee deduplication.

Run the delivery worker as a separate backend process:

```bash
uv run --project backend python backend/message_worker.py
```

The worker polls every 30 seconds and sends only queued, due reminders when
both the server switch and the account's automation setting are enabled. It
rechecks consent immediately before sending and retries failures at most three
times. A local SMTP sink is useful for development; use synthetic patients.

This first release supports email only. SMS needs patient phone numbers and
separately recorded SMS consent, an SMS gateway/provider and its backend-only
credentials, approved message copy, and a provider-specific adapter. No SMS is
sent by the scheduler today.

## Google sign-in setup

Create a Google OAuth client with the **Web application** type. Add `http://localhost:5173` as an authorized JavaScript origin and `http://localhost:8002/api/auth/google/login` as an authorized redirect URI. The client ID is public; set it as `GOOGLE_AUTH` in `backend/.env`:

```dotenv
GOOGLE_AUTH=your-web-client-id.apps.googleusercontent.com
```

The login page reads this public client ID from the backend's `/api/auth/google/config` endpoint. The login URI must exactly match the URI registered with Google. Restart the API after changing `.env`. Provision the user's account in the scheduler before they use Google sign-in.

Google's [Sign In with Google button guide](https://developers.google.com/identity/gsi/web/guides/display-button) describes the browser flow. The backend uses Google's [`verify_oauth2_token`](https://google-auth.readthedocs.io/en/latest/reference/google.oauth2.id_token.html) helper to validate the returned ID token.

## Checks

Syntax check from the repository root:

```bash
uv run --project backend python -m py_compile backend/main.py
```

The focused API tests use only the separate `remedage_scheduler_test` database. Set `DATABASE_URL` to that database, apply the migration, then run pytest:

```powershell
$env:DATABASE_URL = (Get-Content backend/.env | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -Last 1).Substring('DATABASE_URL='.Length).Replace('/remedage_scheduler', '/remedage_scheduler_test')
Push-Location backend
uv run alembic upgrade head
uv run pytest
Pop-Location
Remove-Item Env:DATABASE_URL
```

The test fixture refuses to run unless the selected database is exactly `remedage_scheduler_test`.
