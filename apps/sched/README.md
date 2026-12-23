# Remedage Care Schedule

A React and TypeScript interface for coordinating patient visits, procedures, and medication reminders. Schedule data is served by the protected FastAPI backend and persisted in PostgreSQL.

## Features

- Current-month date grid that opens a selected date in its hourly schedule, with day, week, and upcoming views
- Patient assignment and patient-specific schedule filters
- Color-coded categories and reusable event templates
- IANA time-zone display with explicit daylight-saving handling
- Sign-in through the project portal's HttpOnly session; no local registration
- Idempotent patient-reference sync from PtManage

## Run locally

For the full monorepo, run `node scripts/dev.mjs` from the repository root. It
finds open loopback ports, starts the API and frontend, and prints the selected
URLs. To run only this frontend, use:

```bash
npm ci
npm run dev
```

When running the frontend by itself, set `VITE_API_BASE_URL` to the API URL.
Frontend environment variables are public configuration only; never put
credentials or secrets in `VITE_*` variables.

Use synthetic or anonymized patient data in local development and tests.

## Frontend checks

```bash
npm run lint
npm run build
```
