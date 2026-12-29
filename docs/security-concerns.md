# Remedage security concerns

This document identifies security concerns for the current Remedage project
and the controls required before production patient-data use. It is a risk
register, not a certification or guarantee.

## Security objective

Protect hospital tenant boundaries, staff identities, patient records,
clinical documents, schedules, reminders, inventory, audit events, backups,
and service credentials across a multi-service platform.

The core rule is:

> A UI link, hidden button, or dashboard card is not authorization.

Every feature API must authenticate the portal session and enforce the active
hospital, service grant, role, and requested action on every protected query
and mutation.

## Current controls already present

### Identity and session

- Auth0 OIDC Authorization Code with PKCE is the intended sign-in path.
- The platform API acts as a backend-for-frontend; OIDC tokens stay server-side.
- The browser receives an opaque HttpOnly portal session cookie.
- Session cookies use `SameSite=Lax`; production requires `Secure`.
- The platform session has an 8-hour absolute lifetime and 30-minute idle
  timeout.
- Writes require a CSRF token.
- The local development session bypass is gated by development environment,
  an explicit bypass flag, and a loopback client.
- Feature APIs validate the shared session through the platform API using
  server-only service credentials.

### Tenant and role enforcement

- The platform registry owns hospitals, memberships, service grants, roles,
  and active-hospital selection.
- `platform_superadmin` is the approved provider role and only role assigner
  in the first iteration.
- `doctor_nurse` is read/write; `admin` is read-only.
- The platform session's active hospital is the tenant boundary.
- Feature APIs use a hospital context for database operations.
- PtManage database row-level security uses the hospital authorized by central
  introspection.
- Scheduler patient references are keyed by hospital, source ID, and external
  ID.
- MedDocs custom flows are hospital-private; PtManage owns patient-specific
  document instances.

### Data exchange

- PtManage is the canonical patient source.
- Scheduler receives only a stable PtManage patient ID and display name.
- Cross-service calls are server-to-server or server-side integration paths.
- Scheduler patient sync is idempotent and keyed by stable IDs.
- Future external imports require explicit source IDs and hospital mapping;
  name-only matching is prohibited.
- Browser-to-database access is not part of the architecture.

### Storage and operations

- PostgreSQL services use separate databases and Alembic migrations.
- Production encryption/TLS requirements are documented.
- Logical backups are documented for the platform and feature databases.
- Restore and restore-drill procedures are documented.
- Retention defaults and deletion considerations are documented.
- Secret rotation guidance is documented.
- Development databases are intended to contain synthetic/anonymized data
  only.
- API docs are disabled in Scheduler production mode.

## Critical open concerns

### 1. Production Auth0 configuration and tenant security

**Risk:** a misconfigured production OIDC application can permit redirect
attacks, incorrect callback routing, account linking mistakes, or an
overly broad login flow.

**Required controls**

- register the exact production HTTPS callback and origin URLs;
- use a production Auth0 tenant/application with a confidential client;
- protect the client secret in a secret manager;
- validate issuer, audience, nonce/state, and PKCE behavior;
- define account linking and email-verification policy;
- establish Auth0 tenant backup/recovery and administrator MFA;
- monitor Auth0 administrator and login activity.

**Release gate:** production OIDC configuration is approved and tested.

### 2. Tenant isolation defects

**Risk:** a missing `hospital_id` predicate, wrong active-hospital context,
cross-hospital join, or stale authorization can disclose another hospital's
patient, schedule, inventory, or document data.

**Required controls**

- every patient/schedule/document/inventory query and mutation includes the
  authorized hospital context;
- feature APIs reject a missing or inconsistent hospital context;
- database RLS or equivalent predicates enforce tenant scope;
- authorization is checked again after hospital switching;
- cross-hospital denial tests use synthetic records in both hospitals;
- export, summary, search, print, document, and bulk endpoints are tested;
- service credentials cannot be used to select an arbitrary hospital.

**Release gate:** automated cross-hospital denial tests pass for every feature.

### 3. Role and permission drift

**Risk:** the UI may show a control while the API accepts a prohibited action,
or a new endpoint may omit role/action checks.

**Required controls**

- centralize permission/action names where practical;
- require a role/action check in each protected route;
- deny by default for unknown roles or service codes;
- test `doctor_nurse`, `admin`, `platform_superadmin`, revoked grants, and
  missing grants;
- test read-only `admin` on create/update/delete/finalize/archive actions;
- review every new endpoint against the permission matrix.

**Release gate:** endpoint-by-endpoint authorization matrix is approved.

### 4. Session revocation and credential rotation

**Risk:** revoked users or changed grants may retain access until session
expiry; service credentials may be leaked or not rotated.

**Required controls**

- revoke sessions on account disable or security events;
- define grant-change propagation and maximum stale authorization time;
- rotate service credentials through a secret manager;
- support overlapping old/new service keys during rotation;
- log credential rotation without logging secret values;
- invalidate or replace portal sessions after privileged role changes;
- test logout, revocation, hospital switch, and grant removal.

**Release gate:** revocation and rotation runbooks are tested.

### 5. CSRF, cookie, and browser security

**Risk:** CSRF, cookie theft, XSS, unsafe CORS, or browser token exposure
could allow unauthorized writes or session abuse.

**Required controls**

- keep session cookies `HttpOnly`, `Secure`, `SameSite=Lax`, host/path
  scoped, and use exact production origins;
- require CSRF for every state-changing request;
- use constant-time CSRF comparison;
- set CSP, frame-ancestors, HSTS, nosniff, referrer-policy, and permissions
  policy at the reverse proxy;
- prohibit wildcard production CORS;
- sanitize rendered clinical text and document content;
- avoid storing OIDC tokens or session secrets in browser storage;
- use dependency scanning and browser security tests.

**Release gate:** browser security headers and CSRF/CORS tests pass.

### 6. Encryption and transport

**Risk:** patient data may travel over plain HTTP or be readable from
unencrypted volumes/backups.

**Required controls**

- TLS 1.2+; TLS 1.3 preferred;
- HTTPS for browser/API and public endpoints;
- exact certificate and HSTS configuration;
- loopback/internal-only API binding or an internal network;
- encrypted PostgreSQL volumes or managed encrypted storage;
- encrypted backup dumps before leaving the trusted boundary;
- encrypted server-to-server traffic when crossing hosts;
- encrypted secrets and database credentials in a secret manager.

**Release gate:** TLS, storage encryption, backup encryption, and internal
service traffic are verified.

### 7. Clinical data leakage through logs and errors

**Risk:** patient names, clinical notes, IDs, tokens, or SQL details may
appear in application logs, error responses, monitoring, screenshots, or
support tickets.

**Required controls**

- redact clinical and identifying fields from logs;
- never log session cookies, OIDC tokens, service keys, or client secrets;
- use structured error codes, not database details;
- redact support/export diagnostics;
- restrict log access and retention;
- define a no-clinical-content rule for monitoring;
- test logs for patient names and secrets after representative requests.

**Release gate:** log/redaction review passes on all APIs.

### 8. Backup, restore, and ransomware recovery

**Risk:** a backup is incomplete, encrypted with a lost key, restored to the
wrong database, or destroyed with the live system.

**Required controls**

- daily logical backups and higher frequency before high-risk changes;
- immutable/off-site copies;
- encryption with separately managed keys;
- quarterly restore drills;
- restore to a scratch database, not live;
- verify row counts and cross-service identifiers;
- test point-in-time recovery where required;
- keep a runbook for partial restore and service cutover;
- use a 3-2-1-style backup posture adapted to the deployment.

**Release gate:** a restore drill succeeds and recovery objectives are
approved.

### 9. Retention, deletion, and correction

**Risk:** patient deletion, correction, archive, or anonymization may leave
copies in another service, backup, audit event, export, or reminder queue.

**Required controls**

- approve jurisdiction-specific clinical retention periods;
- implement patient deletion/anonymization workflow with stable IDs;
- remove/anonymize PtManage patients and documents;
- remove/anonymize matching Scheduler references;
- retain or anonymize audit events according to policy;
- define behavior for backups and immutable movement ledger records;
- keep final documents immutable and corrections auditable;
- test deletion/anonymization across all services.

**Release gate:** retention/deletion policy and cross-service purge test pass.

### 10. Reminders and external messaging

**Risk:** a reminder could disclose patient information to the wrong address,
use stale consent, send duplicate messages, or be mistaken for proof of care.

**Required controls**

- require verified contact details and recorded consent;
- use generic reminder content with minimal identifying data;
- validate destination address before queueing;
- make queueing and delivery safe to retry;
- store message body outside the current metadata-only model only with
  approval;
- protect provider API keys;
- monitor failed/duplicate deliveries;
- define opt-out and revocation behavior;
- test timezone/DST and lead-time behavior.

**Release gate:** reminder privacy and delivery tests pass.

### 11. Stock safety and immutable ledger

**Risk:** an incorrect adjustment, batch issue, write-off, or equipment status
could create unsafe clinical supply decisions or conceal inventory loss.

**Required controls**

- require `doctor_nurse` write access for stock mutations;
- enforce hospital scope for every item/batch/asset/movement;
- preserve immutable movement records;
- validate batch expiry and first-expiry-first-out behavior;
- prevent negative stock where policy requires it;
- require reason for adjustment/write-off;
- audit actor and timestamp;
- test concurrent issue/adjust operations;
- define reconciliation and correction workflow.

**Release gate:** stock mutation/concurrency tests and reconciliation process
pass.

### 12. External imports and source-ID mapping

**Risk:** name matching or a bad mapping file can merge unrelated patients,
assign records to the wrong hospital, or overwrite canonical IDs.

**Required controls**

- use explicit source IDs and hospital/workspace mapping;
- review mapping artifacts before import;
- validate source format and IDs;
- report unmapped, duplicate, and conflicting rows;
- make imports retry-safe;
- never match patients by name alone;
- preserve source IDs without replacing PtManage stable IDs;
- perform imports through an authenticated server-side restricted path;
- test rollback and partial failure.

**Release gate:** reviewed import runbook and synthetic import test pass.

### 13. Dependency and supply-chain risk

**Risk:** vulnerable frontend/backend packages, compromised build tooling,
malicious package scripts, or stale containers may introduce exploitation.

**Required controls**

- lock dependencies and review dependency updates;
- run vulnerability scanning for npm and Python dependencies;
- scan container images;
- use signed/approved base images;
- remove unused dependencies and debug tools;
- protect CI secrets and build runners;
- verify provenance and build artifacts;
- patch critical vulnerabilities promptly.

**Release gate:** dependency/container scan has no unresolved critical issue.

### 14. Availability and denial of service

**Risk:** large searches, exports, document images, sync calls, or repeated
login/session requests can exhaust APIs or databases.

**Required controls**

- enforce request/body/file size limits;
- paginate searches and movement lists;
- rate-limit login, session, sync, and expensive endpoints;
- add database query limits and indexes;
- set upstream and downstream timeouts;
- use circuit breakers/retries with bounded backoff;
- monitor API/database saturation;
- define graceful degradation for reminder/sync failures.

**Release gate:** load and abuse tests meet approved thresholds.

### 15. Audit and incident response

**Risk:** the platform cannot explain who accessed or changed a record,
cannot detect compromise, or cannot respond within the required time.

**Required controls**

- log authentication, grant changes, hospital switch, access denial,
  document finalize/archive/correction, patient delete/anonymize, stock
  movement, reminder send/failure, and admin changes;
- keep actor, hospital, action, resource ID, timestamp, and outcome;
- do not put clinical content in audit details;
- protect audit records from ordinary staff modification;
- centralize logs and alert on anomalies;
- define incident severity, containment, notification, evidence preservation,
  and recovery;
- test tabletop incident response.

**Release gate:** audit coverage and incident-response tabletop pass.

## Security test matrix

Before production:

- cross-hospital read/write denial for every feature;
- missing/revoked grant denial;
- `admin` read-only enforcement;
- `doctor_nurse` write enforcement;
- superadmin-only role assignment;
- hospital switch and active-hospital consistency;
- session expiry, idle timeout, logout, revocation, and CSRF;
- OIDC callback/state/PKCE and account-linking tests;
- CORS/origin and browser security headers;
- XSS and unsafe document-content rendering;
- file/image upload limits and content validation;
- SQL/RLS tenant predicates;
- idempotent patient sync;
- external import conflict/rollback;
- reminder consent/contact/timezone/DST;
- stock concurrency and batch issue;
- backup restore and ransomware recovery;
- dependency/container scan;
- rate limit and large-request abuse;
- log redaction and secret leakage;
- audit coverage and incident tabletop.

## Security ownership

The project owner is responsible for approving the production security model.
The hospital is responsible for staff authorization and local policy. A
qualified security professional should perform an independent threat model,
penetration test, and privacy/regulatory review before patient data is exposed
over a network.

This document should be reviewed:

- before every production release;
- after a security incident;
- after a major architecture or integration change;
- at least annually; and
- whenever a hospital's regulatory obligations change.
