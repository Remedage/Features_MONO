# Remedage future directions and tasks

This roadmap converts the current project architecture and open release gates
into actionable tasks. It is a working plan, not a commitment to delivery
dates.

## Product direction

Remedage should become one coherent, multi-hospital healthcare operations
platform with:

- a central portal for sign-in and service switching;
- hospital-scoped APIs and databases;
- one canonical patient source;
- stable IDs across integrations;
- clear service ownership;
- consistent MedDocs-inspired UI;
- auditable clinical and operational changes;
- and production-grade security, retention, backup, and recovery.

The project should continue to keep feature APIs and databases separate. Shared
contracts should live in documented APIs and stable identifiers, not in
browser-to-database access or undocumented cross-service joins.

## Priority 0: production release blockers

These tasks block production patient-data deployment.

### P0-1. Approve and configure production Auth0

- register exact HTTPS callback/origin URLs;
- configure a production tenant/application;
- protect the confidential client secret;
- approve account linking and email-verification policy;
- enable Auth0 administrator MFA;
- test logout, session revocation, state, nonce, and PKCE;
- define Auth0 tenant backup/recovery.

**Acceptance:** production OIDC login/logout works with exact URLs and no
development bypass.

### P0-2. Complete tenant-isolation verification

- enumerate every protected endpoint;
- verify active-hospital predicates on every query/mutation;
- test cross-hospital read/write denial with synthetic records;
- test missing hospital context and stale active-hospital context;
- verify RLS or equivalent database predicates;
- include search, summary, export, print, document, bulk, and sync endpoints.

**Acceptance:** no synthetic cross-hospital request succeeds; all denial paths
are logged without clinical content.

### P0-3. Complete permission matrix and API enforcement

- map every endpoint to role/action;
- enforce `doctor_nurse`, `admin`, and `platform_superadmin`;
- deny unknown roles/service codes;
- test revoked/missing grants;
- test `admin` read-only on every write/finalize/archive/delete action;
- ensure superadmin-only role assignment.

**Acceptance:** endpoint-by-endpoint authorization matrix is approved and
automated tests cover every action category.

### P0-4. Approve production data protection

- approve TLS 1.2+/1.3, HSTS, exact CORS, and reverse proxy;
- approve encrypted storage and backups;
- approve secret-manager and key rotation;
- approve operational access logging;
- approve backup/recovery objectives;
- approve retention/deletion/anonymization.

**Acceptance:** security/compliance review signs off the production topology,
data flow, and operational access.

### P0-5. Complete backup and restore evidence

- schedule daily logical backups;
- create immutable/off-site copies;
- encrypt backups with separately managed keys;
- perform a scratch restore drill;
- verify row counts and cross-service IDs;
- document partial restore and cutover;
- approve recovery time/objective and recovery point/objective.

**Acceptance:** a restore drill succeeds from an off-site encrypted backup.

### P0-6. Complete incident response and audit coverage

- centralize security/audit logs;
- log auth, grant, hospital switch, denial, document lifecycle, stock
  movement, reminder, and admin events;
- redact clinical content and secrets;
- define incident severity and notification;
- perform a tabletop incident response;
- approve evidence preservation and recovery.

**Acceptance:** incident tabletop and audit coverage review pass.

## Priority 1: platform and identity completion

### P1-1. Harden session revocation and grant propagation

- revoke sessions on account disable/security event;
- define maximum stale authorization after grant change;
- test logout, grant removal, hospital switch, and service revocation;
- support overlapping service-key rotation;
- add session/grant change audit events.

### P1-2. Finish hospital console and creator console workflows

- complete hospital staff invitation and role assignment UX;
- complete creator provisioning and service availability UX;
- add clear pending invitation, expired invitation, and revoked access states;
- add hospital/service assignment audit history;
- prevent a hospital administrator from escalating roles beyond approved
  policy.

### P1-3. Add explicit hospital-switch safety

- confirm all feature APIs use the active hospital from the portal session;
- invalidate/refresh feature API authorization after hospital switch;
- prevent stale browser data from remaining visible;
- test switching between two synthetic hospitals;
- add a visible active-hospital indicator in every feature.

### P1-4. Add account lifecycle management

- invite, activate, suspend, re-enable, and offboard staff;
- revoke all sessions on offboarding;
- remove service grants and memberships safely;
- retain audit history;
- define duplicate identity/email handling.

### P1-5. Add platform API test suite

- test OIDC callback/session behavior;
- test CSRF and cookie flags;
- test hospital membership/grants;
- test superadmin-only role assignment;
- test hospital switch;
- test invitation lifecycle;
- test audit events.

**Acceptance:** platform API tests run against a dedicated synthetic database.

## Priority 1: patient, document, and integration completion

### P1-6. Finish patient deletion/anonymization workflow

- approve legal/clinical deletion policy;
- implement stable-ID deletion/anonymization;
- remove/anonymize PtManage patient and document rows;
- remove/anonymize matching Scheduler references;
- retain or anonymize audit events;
- define behavior for backups and immutable records;
- test cross-service deletion.

### P1-7. Add external import pipeline

- define source format, source IDs, hospital mapping, validation, and review;
- create restricted server-side import path;
- report unmapped/duplicate/conflicting rows;
- make import retry-safe;
- never match patients by name;
- preserve source IDs and PtManage canonical IDs;
- add rollback/partial-failure runbook.

### P1-8. Add patient document lifecycle tests

- test draft edit/finalize/archive/correction;
- test final document immutability;
- test correction lineage;
- test hospital-private flow access;
- test cross-hospital flow denial;
- test missing/invalid MedDocs flow version;
- test content snapshot integrity.

### P1-9. Add patient document export controls

- approve print/PDF and Word export policy;
- watermark or label exported clinical documents;
- define export audit event;
- add export content validation;
- prevent real patient data in local development exports;
- test large documents/images.

### P1-10. Add PtManage automated test suite

- test patient CRUD/search;
- test treatment and workflow updates;
- test summary;
- test MedDocs flow proxy;
- test patient documents;
- test cross-hospital denial;
- test role/action enforcement;
- use dedicated synthetic database.

## Priority 1: Scheduler completion

### P1-11. Harden patient sync and conflict handling

- test retry after partial failure;
- test duplicate source/external ID;
- test hospital mismatch;
- test display-name update;
- test deleted/deactivated PtManage patient;
- define stale reference behavior;
- add sync audit and metrics.

### P1-12. Complete reminder privacy and delivery controls

- require verified contact and consent;
- validate opt-out/revoke;
- use generic minimal-content reminders;
- make queue/delivery retry-safe;
- test duplicate prevention;
- test timezone/DST and lead-time;
- protect provider keys;
- define delivery failure escalation.

### P1-13. Add Scheduler concurrency and load tests

- test simultaneous event edits;
- test large schedule searches;
- test patient assignment filters;
- test reminder queue saturation;
- test sync under load;
- test database query limits.

## Priority 1: StockManager completion

### P1-14. Add stock automated tests

- test item/batch/asset CRUD;
- test receive/issue/adjust/write-off;
- test first-expiry-first-out;
- test batch expiry;
- test equipment status;
- test immutable movement ledger;
- test cross-hospital denial;
- test concurrent issue/adjust.

### P1-15. Add stock reconciliation and correction workflow

- define physical count reconciliation;
- define correction vs adjustment;
- require reason and actor;
- preserve immutable ledger;
- add reconciliation report;
- add investigation for unexplained negative/large movements.

### P1-16. Add stock clinical safety controls

- warn for expired/near-expiry issue;
- require override reason for expired batch;
- validate equipment maintenance/retired status;
- prevent issue of inactive item;
- define minimum/maximum stock policy;
- add low-stock notifications.

## Priority 2: observability and operations

### P2-1. Add centralized observability

- structured logs with correlation IDs;
- API latency/error dashboards;
- database saturation and lock monitoring;
- Auth0/OIDC failure alerts;
- service-key introspection failures;
- cross-service sync failure metrics;
- reminder delivery metrics;
- backup success/failure alerts.

### P2-2. Add API contract and schema checks

- version API contracts;
- generate OpenAPI snapshots;
- detect breaking response/request changes;
- test Pydantic validation;
- add contract tests for PtManage→Scheduler;
- add contract tests for PtManage→MedDocs;
- add contract tests for feature→platform introspection.

### P2-3. Add migration safety checks

- test migrations on a fresh database;
- test upgrade from previous head;
- test downgrade where supported;
- require migration review for tenant/schema changes;
- verify no startup DDL;
- verify migration order in `scripts/migrate.mjs`;
- add a rollback/forward-fix runbook.

### P2-4. Add production deployment automation

- build/publish immutable images;
- deploy through a reviewed pipeline;
- use secret manager;
- configure exact CORS/origins;
- configure TLS/reverse proxy;
- run smoke tests after deploy;
- support rollback;
- protect production database migration step.

### P2-5. Add disaster recovery exercises

- test database restore;
- test service-key rotation;
- test Auth0 outage/degraded login;
- test platform API outage;
- test feature API outage;
- test reminder provider outage;
- test cross-service partial outage;
- approve recovery objectives.

## Priority 2: UX and product coherence

### P2-6. Standardize feature navigation

- common portal/service switch;
- active-hospital indicator;
- consistent error/loading/empty states;
- consistent role/read-only feedback;
- consistent accessibility;
- consistent date/time/time-zone display;
- consistent print/PDF behavior.

### P2-7. Improve accessibility

- keyboard navigation and focus order;
- screen-reader labels and live regions;
- color contrast;
- non-color status cues;
- large text/reflow;
- accessible modal/dialog behavior;
- accessible tables and date/time controls.

### P2-8. Add unified search

- search patients from the portal or a shared command palette;
- preserve hospital scope;
- avoid exposing patient details in portal search;
- use stable patient IDs;
- define role/action;
- keep service-specific search authoritative.

### P2-9. Add unified notifications

- hospital events;
- task due dates;
- reminder failures;
- stock low/expiry alerts;
- grant/revocation notices;
- security alerts;
- notification preferences and opt-out.

### P2-10. Add reporting and analytics

- hospital-level operational dashboards;
- patient workflow funnel;
- schedule utilization;
- reminder delivery;
- stock movement/expiry;
- audit/security summary;
- de-identify/anonymize aggregate analytics;
- prevent clinical detail leakage.

## Priority 3: advanced capabilities

### P3-1. Add FHIR/HL7 or external clinical integration

- approve target standard and source of truth;
- define explicit source IDs/hospital mapping;
- map patient, encounter, medication, observation, and document concepts;
- create server-side adapter;
- validate and audit all imports/exports;
- never match patients by name.

### P3-2. Add mobile/offline support

- define offline data policy;
- encrypt local device data;
- support sync conflict resolution;
- prevent offline patient data on shared devices;
- require re-authentication;
- test interrupted sync.

### P3-3. Add AI-assisted documentation

- require human review;
- prohibit autonomous clinical decision;
- redact/minimize prompt data;
- approve model/provider/data-processing;
- prevent training on patient data;
- log prompt/model/version/outcome without clinical content;
- test hallucination and unsafe suggestion.

### P3-4. Add multi-region and data residency

- define jurisdiction/data residency;
- choose regional database/backup topology;
- test cross-region failover;
- approve cross-border transfer;
- define local legal hold;
- preserve tenant isolation.

### P3-5. Add customer self-service

- hospital account settings;
- staff invitation;
- service grants;
- billing/plan if applicable;
- data export;
- retention request;
- support ticket;
- approval workflow for sensitive changes.

## Task tracking rules

For every roadmap task:

1. confirm the owner and target release;
2. read the identity/patient contract and decision checklist;
3. record any tenant, schema, role, or integration decision before editing;
4. implement the smallest complete change;
5. add focused tests;
6. run lint/build for affected frontends;
7. run focused syntax/API checks for affected backends;
8. use synthetic/anonymized data only;
9. update the contract and operational docs;
10. mark the task complete only after verification.

The current `IMPRO.MD` and `platform-identity-patient-contract.md` should be
updated as tasks move from blocked to implemented. A task is complete only
when implementation, verification, documentation, and release-gate evidence
exist.
