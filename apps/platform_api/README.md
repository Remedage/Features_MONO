# Remedage platform API

This service is the project portal backend and central hospital/service-access
registry. Auth0 handles OIDC sign-in; this API owns platform users,
hospitals, memberships, service grants, sessions, and access audit events. It
does not store patient records.

## Local setup

1. Start the local databases using the instructions in
   [`infra/ui-kitt/README.md`](../../infra/ui-kitt/README.md).
2. Copy `.env.example` to `.env`. Set `PLATFORM_DATABASE_URL`,
   `PLATFORM_BOOTSTRAP_EMAIL`, `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`,
   `AUTH0_CLIENT_SECRET`, and a separate random service key for each API.
   The JSON in `PLATFORM_SERVICE_KEYS` must use the same keys as the feature
   APIs' `PLATFORM_SERVICE_KEY` settings.
3. In the Auth0 dashboard, register the platform API as an application with
   Authorization Code + PKCE, and add the portal's `/auth/callback` redirect
   URI. Invite users through Auth0; the first portal sign-in for
   `PLATFORM_BOOTSTRAP_EMAIL` receives the provider superadmin role.
4. Run the versioned database migration explicitly:

   ```powershell
   uv sync
   uv run alembic upgrade head
   ```

5. Start the complete local app set from the repository root with
   `node scripts/dev.mjs`. This starts the portal's own Vite development server
   and passes its origin to the platform API for credentialed browser requests.
   For a built deployment, run `npm ci && npm run build` in
   `apps/platform_portal/` before starting the API; FastAPI serves the generated
   `dist/` files at its root.

## Identity and service access

- OIDC Authorization Code with PKCE is used against Auth0. Provider tokens
  stay in the backend; browser apps receive only the platform session cookie.
- The platform cookie is host-only, `HttpOnly`, and `SameSite=Lax`; HTTPS
  deployments must set `PLATFORM_SESSION_SECURE=true`. Mutations require the
  session CSRF token.
- Protected feature APIs call `/internal/session/introspect` with their own
  server-only service credential and the platform session token. The registry
  checks active hospital membership, service enablement, role, and action.
- The initial service roles are `doctor_nurse` (read/write) and `admin`
  (read-only). Only the platform superadmin can grant or revoke access.
- Users are managed in Auth0. Portal invitations create or link Auth0
  accounts; activation email delivery uses the Auth0 email provider.

## Local development login

When Auth0 is unavailable, a Vite development build can use a synthetic
local superadmin session. Set `PLATFORM_ENV=development` and
`PLATFORM_DEV_AUTH_BYPASS=true` in this API's ignored `.env`, then restart the
API. The endpoint only accepts requests from loopback clients and creates a
normal expiring platform session for `PLATFORM_DEV_AUTH_EMAIL`. The bypass is
disabled by default. Turn it off before exposing the API to any network or
deploying.

Production must configure `AUTH0_REDIRECT_URI` and `PLATFORM_ALLOWED_ORIGINS`
with the exact portal and feature frontend origins, plus TLS, secret storage,
backups, and patient document retention before serving patient records. See
`docs/production-security.md` and `docs/secret-rotation.md`.
