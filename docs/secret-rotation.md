# Secret rotation runbook

Secrets in this platform: `AUTH0_CLIENT_SECRET`, database passwords
(`MEDDOCS_DB_PASSWORD`, `PTMANAGE_DB_PASSWORD`, `SCHEDULER_DB_PASSWORD`,
`PLATFORM_DB_PASSWORD`), `PLATFORM_SERVICE_KEYS` (one per service),
`SCHEDULER_SERVICE_KEY`, `PLATFORM_DEV_AUTH_*` (development only), SMTP
credentials for Scheduler messaging, and OCR service credentials for PtManage.

Rotate on a schedule (recommend quarterly, and immediately on suspected
exposure) and after any personnel change with secret access.

## Auth0 client secret

1. In the Auth0 dashboard, rotate the client secret for the platform API's
   application (or create a new secret and update the app to accept both
   during the transition).
2. Update `AUTH0_CLIENT_SECRET` in `apps/platform_api/.env` (or the secret
   store used in production).
3. Restart the platform API. Existing portal sessions are unaffected — the
   secret is only used for the OIDC code exchange and logout URL.
4. Revoke the old secret in Auth0 once the new one is verified with a fresh
   sign-in.

## Database passwords

1. For each Compose database, connect as a superuser and run
   `ALTER USER <user> WITH PASSWORD '<new-password>';`
2. Update the matching `*_DB_PASSWORD` in `infra/ui-kitt/.env` and every
   `DATABASE_URL` / `PLATFORM_DATABASE_URL` in the service `.env` files.
3. Restart the affected API processes and the Compose services
   (`docker compose --env-file infra/ui-kitt/.env -f infra/ui-kitt/docker-compose.yml up -d`).

## Service-to-service keys

`PLATFORM_SERVICE_KEYS` maps service codes to bearer keys; each feature API
holds its own key (`PLATFORM_SERVICE_KEY`, `SCHEDULER_SERVICE_KEY`).

1. Generate a new random key per service (`openssl rand -hex 32` or
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
2. Update the platform API's `PLATFORM_SERVICE_KEYS` JSON and each service's
   key variable together, then restart all APIs. Introspection calls fail
   closed (401) during the gap, so rotate during a maintenance window or
   briefly accept both old and new keys if the platform supported it (it does
   not — coordinate the restart).

## Verification after rotation

- Portal sign-in completes and `/api/session` returns the user.
- Each feature API accepts requests (patient list, schedule load, template
  list) — these exercise the introspection path.
- Scheduler patient sync from PtManage still works if its key changed.
