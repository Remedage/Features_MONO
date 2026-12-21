# Remedage Care Schedule

A React and TypeScript interface for coordinating patient visits, procedures, and medication reminders. Schedule data is served by the protected FastAPI backend and persisted in PostgreSQL.

## Features

- Current-month date grid that opens a selected date in its hourly schedule, with day, week, and upcoming views
- Patient assignment and patient-specific schedule filters
- Color-coded categories and reusable event templates
- IANA time-zone display with explicit daylight-saving handling
- Sign-in through an HttpOnly backend session; no public registration

## Run locally

Start PostgreSQL and the API using the instructions in `backend/README.md`, then run the frontend from this directory:

```bash
npm ci
npm run dev
```

The API base defaults to `http://localhost:8002`. To use another API origin, set `VITE_API_BASE_URL` and add the exact frontend origin to the backend's `FRONTEND_ORIGINS`. Frontend environment variables are public configuration only; never put credentials or secrets in `VITE_*` variables.

Use synthetic or anonymized patient data in local development and tests.

## Frontend checks

```bash
npm run lint
npm run build
```
