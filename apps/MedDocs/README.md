# MedDocs

## Development

For the full monorepo, run `node scripts/migrate.mjs` after starting the local
databases, then run `node scripts/dev.mjs` from the repository root. For this
frontend alone, use `npm ci` and `npm run dev`; set `VITE_API_BASE_URL` and
`VITE_PLATFORM_API_URL` only when the API addresses differ from the defaults.
Frontend environment variables are public configuration and must not contain
secrets.

Users sign in through the project portal. MedDocs API requests use its shared
HttpOnly portal session and a server-side platform service credential.

## Reusable documentation flows

System templates are read-only sources. A hospital can use one directly or
create a private editable copy. Its staff can reuse hospital workflows across
that hospital's PtManage patients. MedDocs stores flow definitions and
references only; PtManage stores each patient's entered content and document
lifecycle.

Text and image values entered in MedDocs' standalone entry screens remain in
the browser session. Use PtManage to save a patient-specific document.
