# PtManage API

PtManage is the canonical source for patient identities and records. Its
separate PostgreSQL database contains hospital-scoped patient, treatment, and
patient-document records.

## Local setup

Copy `.env.example` to `.env` and set `DATABASE_URL`, `PLATFORM_API_URL`, and
`PLATFORM_SERVICE_KEY`. This key must match the `ptmanage` platform service
key. `SCHEDULER_SERVICE_KEY` must match the Scheduler platform key; Scheduler
uses it with the patient's portal session to request the minimal ID and display
name reference. `MEDDOCS_API_URL` points to the local MedDocs API.

Run `uv run alembic upgrade head` before starting the API. For all services,
`node scripts/migrate.mjs` applies each migration in sequence. The API has no
local login setup; users sign in at the project portal. Every patient request
checks central identity, hospital membership, service grant, role, and CSRF for
writes. PostgreSQL row-level security also scopes patient records to the
authorized hospital.

## MedDocs patient documents

PtManage obtains hospital-authorized reusable flows from MedDocs. Starting a
flow creates a patient-specific draft that snapshots the flow ID, flow version,
and entered content. Drafts can be edited and finalized. Final documents are
immutable; corrections create a linked version. Archive preserves the record.

## Scanned intake

Staff can send a JPEG, PNG, or WebP image to `POST
/api/patients/intake-scan` (maximum 12 MB). The endpoint suggests labeled fields
for staff review and does not create a patient record. The local API needs a
working Surya inference backend.

Patient summaries are returned for browser print/PDF and local Word `.docx`
export. The API does not generate or store export files. Use synthetic or
anonymized records during development and keep the API bound to localhost.
