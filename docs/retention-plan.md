# Data retention plan

Remedage stores identifiable patient and staff data across four PostgreSQL
databases (`meddocs`, `ptmanage`, `remedage_scheduler`, `platform`). This plan
defines what is kept, for how long, and how it is removed. It is a working
document — confirm the periods with the hospital's compliance officer before
treating them as policy.

## Data categories

| Category | Examples | Owner service |
| --- | --- | --- |
| Patient demographics and clinical notes | names, DOB, contact details, intake, treatment history, workflow notes | PtManage |
| Patient documents | content snapshots of MedDocs flows run per patient | PtManage |
| Reusable documentation definitions | system and hospital-private templates and workflows | MedDocs |
| Schedule data | events, categories, templates, reminder preferences | Scheduler |
| Identity and access | platform users, hospital memberships, service grants, sessions, audit events | Platform API |
| Messaging metadata | reminder deliveries, queued/sent/failed status (no message bodies) | Scheduler |

## Retention defaults

- **Active patient records:** retained while the patient relationship is active.
- **Final patient documents:** immutable; retained for the life of the patient
  record plus the statutory period required for the hospital's jurisdiction
  (commonly 6–10 years for clinical records — set per deployment).
- **Archived patient documents:** retained with the patient record; archiving
  hides them from active lists but does not delete them.
- **Platform sessions:** expire after 8 hours absolute / 30 minutes idle
  (enforced in `platform_sessions`).
- **Platform audit events:** retained for at least 1 year; they contain actor,
  action, resource IDs, and JSON details but no clinical content.
- **Scheduler message deliveries:** retained 90 days after `sent_at` /
  `updated_at`, then eligible for purge.
- **Database backups:** see `docs/backup-restore.md`; backup retention should
  not exceed the longest clinical retention period.

## Deletion and disposal

- Patient deletion is not currently exposed in the UI. When a deletion
  workflow is added it must remove or anonymize PtManage patient rows, their
  `patient_documents`, and the matching Scheduler `patients` /
  `patient_external_identifiers` rows, and record the action in
  `platform_audit_events`.
- Decommissioning a hospital: revoke service grants, disable memberships and
  `hospitals.is_active`, then purge that hospital's rows per service after the
  retention period. Never delete by matching names — use hospital IDs and
  stable patient IDs only.
- Local development databases contain synthetic data only; volumes may be
  deleted freely (`docker compose down -v`) because they hold no real records.

## Review cadence

Review this plan at least annually and whenever a hospital's retention
obligations change. Update the periods above, the backup schedule in
`docs/backup-restore.md`, and any purge jobs together.
