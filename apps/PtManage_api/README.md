# Backend

The FastAPI application stores authentication, patient records, and treatments in
local PostgreSQL. Configure `DATABASE_URL` in `backend/.env` or in the process
environment. For example:

```env
DATABASE_URL=postgresql://ptmanage:your-local-password@127.0.0.1:5432/ptmanage
```

Create the `ptmanage` database and grant the configured role access before starting
the API. Tables and indexes are created automatically at startup.

## Run locally

From the repository root:

```powershell
uv run --project backend python backend/dev.py
```

The API is available at http://localhost:8001. Set `PORT` to use a different
local port. If PostgreSQL cannot be reached or `DATABASE_URL` is missing,
startup fails with an error.

## Authentication

The first visit to the frontend offers one-time setup for the workspace's initial
administrator. Setup closes after that account is created. Sign-in creates a
seven-day, revocable session; the browser receives it in an HttpOnly cookie and
PostgreSQL stores only the session token hash. Passwords are stored as scrypt
hashes. All patient and treatment endpoints require a valid session.

Authentication routes:

- `GET /api/auth/status` reports whether initial setup is required and whether
  the current browser session is signed in.
- `POST /api/auth/setup` creates the initial administrator once.
- `POST /api/auth/login` signs in and sets the session cookie.
- `POST /api/auth/logout` revokes the current session and clears the cookie.
- `GET /api/auth/me` returns the signed-in account.

Google sign-in is available at `GET /api/auth/google`. It uses the server-side
authorization-code flow, checks the Google OAuth state cookie, confirms the
Google profile has a verified email, and creates the same HttpOnly session used
by password sign-in. The first Google account to sign in can become the initial
workspace administrator. After setup, Google sign-in is limited to an existing
workspace account with a matching verified email; the Google subject is then
linked to that account.

Set `GOOGLE_AUTH` to the Google OAuth web client ID and `CLIENT_SEC` to its
client secret in `backend/.env` (or the process environment). The default
callback URL is `http://localhost:8001/api/auth/google/callback`. Add this exact
URL as an authorized redirect URI in the Google Cloud OAuth client. Set
`GOOGLE_REDIRECT_URI` if the backend uses a different public callback URL. The
successful callback redirects to `http://localhost:51404/`; set
`PATIENT_FRONTEND_URL` when the frontend is served elsewhere. Never expose the
client secret through a `VITE_` frontend variable. Failed Google sign-ins return
to the frontend sign-in page with a short error code that the page turns into a
readable message.

## Scanned intake documents

Signed-in staff can send a JPEG, PNG, or WebP image to
`POST /api/patients/intake-scan` (maximum 12 MB). The endpoint uses Surya OCR to
suggest clearly labeled patient details such as name, date of birth, contact
information, reason for visit, medical history, and allergies. The response is
for the intake form to review; it does not create a patient record. The local
API must have a working Surya inference backend configured for recognition.

PostgreSQL creates `users`, `sessions`, `patients`, and `treatments` tables with
unique account/session indexes and patient/treatment relationships. Keep the
backend bound to localhost for local use. Set `AUTH_COOKIE_SECURE=true` when
serving over HTTPS; its default is suitable only for local HTTP development.

## Data

The PostgreSQL database starts with an empty schema. Existing MongoDB collections
are left untouched, and no records are copied. Use synthetic records while
developing and testing features.
