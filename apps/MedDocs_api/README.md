# MedDocs backend

## Quick Start

Create a backend `.env` and configure:

- `DATABASE_URL` with the server-side PostgreSQL connection string.
- `GOOGLE_CLIENT_ID` with the Google OAuth web client ID used by the frontend.
- `MEDDOCS_ALLOWED_ORIGINS` optionally; it defaults to the local Vite origins.

Never put `DATABASE_URL` or other database credentials in frontend environment variables.

```bash
uv run fastapi dev
```

Visit http://localhost:8000

The API creates its PostgreSQL tables and seeds the built-in system templates when PostgreSQL is configured. Signed-in users can save and list private template definitions through `/api/me/templates`; the server derives ownership from a verified Google ID token. Only field definitions, table columns, and optional table row labels are persisted. Entered form values and image uploads are not sent to the backend.

Signed-in users can also create, list, and fetch their own reusable workflows through `/api/me/workflows`. A workflow stores its name, description, ordered system/private template references, and owner derived from the verified token. Private template references are validated against that owner before saving. Workflow data contains no entered clinical values or images.

The frontend completes Google sign-in and sends the resulting ID token as a bearer token. `GET /api/auth/me` verifies that token and returns its Google subject; protected routes use the same verified identity to scope user-owned data. Authentication is stateless: the frontend signs out by discarding its ID token, so the backend does not provide a separate password, session, or logout endpoint.

The API starts even when PostgreSQL is temporarily unavailable. The backend retries its initial connection and idempotent system-template seeding in the background, with a capped backoff; database-backed requests return `503` until available. Persistent DNS, network, or credential problems still require correcting the backend configuration.

The PostgreSQL schema is created automatically at startup. Existing MongoDB records are not copied by this application change; migrate any records that must be retained separately before switching production traffic.

Run the focused backend tests with:

```bash
uv run python -m unittest discover -s tests
```

In Google Cloud Console, configure the OAuth web client with the frontend's JavaScript origins (for local development, `http://localhost:5173` and `http://127.0.0.1:5173`). Use the same client ID for frontend `VITE_GOOGLE_CLIENT_ID` and backend `GOOGLE_CLIENT_ID`.
