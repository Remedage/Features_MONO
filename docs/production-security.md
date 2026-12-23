# Production encryption and TLS

Patient data must never cross a network unencrypted. This document defines the
required transport and storage protections for a production deployment.

## Transport (TLS)

- Terminate TLS at a reverse proxy (nginx, Caddy, or a managed load balancer)
  in front of every public endpoint: the platform portal/API and, if exposed,
  the feature APIs. APIs should bind to loopback or an internal interface;
  only the proxy faces the network.
- Require TLS 1.2+ (prefer 1.3), a valid certificate from a public or
  privately trusted CA, and HSTS (`Strict-Transport-Security: max-age=31536000; includeSubDomains`).
- Redirect all HTTP to HTTPS; never serve the portal or APIs over plain HTTP
  outside local development.
- Set `PLATFORM_SESSION_SECURE=true` and `AUTH_COOKIE_SECURE=true` so session
  cookies are only sent over HTTPS. Keep `Secure`, `HttpOnly`, and
  `SameSite=Lax` on all session cookies (already the default in code).
- Configure exact `PLATFORM_ALLOWED_ORIGINS` (and each feature API's CORS
  origin list) to the production frontend origins only — no wildcards.

## Data at rest

- Enable volume encryption on the host or use a managed PostgreSQL service
  with encryption at rest enabled. The Compose development volumes are
  unencrypted and must not hold production data.
- Encrypt backup dumps before they leave the trusted boundary (see
  `docs/backup-restore.md`).
- Database passwords and service keys live only in environment/secret stores —
  never in `VITE_*` variables, repository files, or logs.

## In transit between services

- Browser → API: HTTPS only.
- API → platform introspection: server-to-server over the internal network;
  when crossing hosts, use HTTPS or a private network. Service keys
  (`PLATFORM_SERVICE_KEYS`, `SCHEDULER_SERVICE_KEY`, `MEDDOCS_API_URL`,
  `PTMANAGE_API_URL`) authenticate these calls.
- PtManage → MedDocs workflow lookup forwards the platform session cookie;
  keep `MEDDOCS_API_URL` on an internal address and require the same TLS
  posture if it ever leaves loopback.

## Platform configuration checklist

- `PLATFORM_ENV` is not `development` and `PLATFORM_DEV_AUTH_BYPASS` is unset
  or `false` — the loopback dev-session endpoint must stay disabled.
- Auth0: production tenant with a confidential client, exact
  `AUTH0_REDIRECT_URI`, and rotating `AUTH0_CLIENT_SECRET` (see
  `docs/secret-rotation.md`).
- Disable API docs (`/docs`) in production where supported (Scheduler already
  does this when `APP_ENV=production`).
