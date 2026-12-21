"""FastAPI routes for patient intake, workflow documentation, and treatments."""

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import hmac
import json
import os
from urllib.parse import urlencode
from urllib.request import Request as URLRequest, urlopen
from uuid import uuid4

from fastapi import Cookie, Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from psycopg.errors import UniqueViolation

if __package__:
    from .function.function import OCRUnavailableError, extract_patient_fields_from_image
    from .auth_security import hash_password, hash_session_token, new_session_token, verify_password
else:  # Also support `fastapi dev backend/main.py` from the project root.
    from function.function import OCRUnavailableError, extract_patient_fields_from_image
    from auth_security import hash_password, hash_session_token, new_session_token, verify_password

if __package__:
    from .db import (
        create_initial_user,
        create_session,
        create_patient,
        create_treatment,
        delete_session,
        get_user_by_email,
        get_user_by_google_sub,
        get_user_for_session,
        initial_account_exists,
        link_google_identity,
        get_patient,
        initialize_database,
        list_patients,
        list_treatments,
        update_patient,
        update_workflow,
    )
    from .schema import (
        PatientCreate,
        PatientRead,
        PatientSummary,
        PatientUpdate,
        AuthLoginRequest,
        AuthSetupRequest,
        AuthStatus,
        AuthUserRead,
        PatientScanRead,
        TreatmentCreate,
        TreatmentRead,
        WorkflowUpdate,
    )
else:  # Also support `fastapi dev backend/main.py` from the project root.
    from db import (
        create_initial_user,
        create_session,
        create_patient,
        create_treatment,
        delete_session,
        get_user_by_email,
        get_user_by_google_sub,
        get_user_for_session,
        initial_account_exists,
        link_google_identity,
        get_patient,
        initialize_database,
        list_patients,
        list_treatments,
        update_patient,
        update_workflow,
    )
    from schema import (
        PatientCreate,
        PatientRead,
        PatientSummary,
        PatientUpdate,
        AuthLoginRequest,
        AuthSetupRequest,
        AuthStatus,
        AuthUserRead,
        PatientScanRead,
        TreatmentCreate,
        TreatmentRead,
        WorkflowUpdate,
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize PostgreSQL tables before the dashboard and API begin serving."""
    initialize_database()
    yield


app = FastAPI(
    title="Patient Management API",
    description="Patient reception, treatment workflow, and treatment summary records.",
    version="1.0.0",
    lifespan=lifespan,
)

SESSION_COOKIE_NAME = "ptmanage_session"
SESSION_DURATION = timedelta(days=7)
SESSION_COOKIE_SECURE = os.getenv("AUTH_COOKIE_SECURE", "false").strip().lower() == "true"
GOOGLE_STATE_COOKIE_NAME = "ptmanage_google_state"
GOOGLE_STATE_DURATION = 600
GOOGLE_AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
GOOGLE_CALLBACK_URI = os.getenv(
    "GOOGLE_REDIRECT_URI",
    "http://localhost:8001/api/auth/google/callback",
).strip()
AUTH_FRONTEND_URL = os.getenv("PATIENT_FRONTEND_URL", "http://localhost:51404/").strip()

cors_origins = [
    origin.strip()
    for origin in os.getenv("PATIENT_CORS_ORIGINS", "http://localhost:51404").split(",")
    if origin.strip()
]
MAX_SCAN_UPLOAD_BYTES = 12 * 1024 * 1024
ALLOWED_SCAN_MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp", "application/octet-stream"}
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type"],
)


def _public_user(user: dict) -> dict:
    """Remove private account fields before returning user data to the sign-in UI."""
    return {
        "id": user["id"],
        "display_name": user["display_name"],
        "email": user["email"],
        "created_at": user["created_at"],
    }


def _set_session_cookie(response: Response, user: dict) -> None:
    """Create the server session and attach its HttpOnly cookie to the browser."""
    token = new_session_token()
    expires_at = datetime.now(timezone.utc) + SESSION_DURATION
    create_session(user["id"], hash_session_token(token), expires_at)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=int(SESSION_DURATION.total_seconds()),
        expires=expires_at,
        path="/api",
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )


def require_authenticated_user(
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> dict:
    """Guard patient and account endpoints used by authenticated application pages."""
    user = get_user_for_session(hash_session_token(session_token)) if session_token else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to continue")
    return _public_user(user)


def _google_credentials() -> tuple[str, str]:
    """Load Google OAuth credentials for the sign-in page's Google action."""
    client_id = os.getenv("GOOGLE_AUTH", "").strip()
    client_secret = os.getenv("CLIENT_SEC", "").strip()
    if not client_id or not client_secret or not GOOGLE_CALLBACK_URI:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not configured",
        )
    return client_id, client_secret


def _google_json_request(
    url: str,
    *,
    form_data: dict[str, str] | None = None,
    access_token: str | None = None,
) -> dict:
    """Exchange Google OAuth data and fetch the signed-in profile."""
    headers = {"Accept": "application/json"}
    body = None
    if form_data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded"
        body = urlencode(form_data).encode("utf-8")
    if access_token is not None:
        headers["Authorization"] = f"Bearer {access_token}"
    request = URLRequest(url, data=body, headers=headers)
    with urlopen(request, timeout=10) as response:
        result = json.loads(response.read())
    if not isinstance(result, dict):
        raise ValueError("Google returned an invalid response")
    return result


def _google_auth_error(error_code: str) -> RedirectResponse:
    """Return Google sign-in failures to the AuthPage with a displayable error code."""
    response = RedirectResponse(
        f"{AUTH_FRONTEND_URL.rstrip('/')}/login?auth_error={error_code}",
        status_code=status.HTTP_303_SEE_OTHER,
    )
    response.delete_cookie(
        key=GOOGLE_STATE_COOKIE_NAME,
        path="/api/auth/google/callback",
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response


def _resolve_google_user(subject: str, email: str, display_name: str) -> dict:
    """Find or securely link the Google identity permitted to use this workspace."""
    user = get_user_by_google_sub(subject)
    if user is not None:
        return user

    if not initial_account_exists():
        user = {
            "id": str(uuid4()),
            "display_name": display_name,
            "email": email,
            "google_sub": subject,
            "created_at": datetime.now(timezone.utc),
        }
        try:
            create_initial_user(user)
            return user
        except UniqueViolation:
            # Another sign-in may have completed first; resolve it below.
            user = get_user_by_google_sub(subject)
            if user is not None:
                return user

    user = get_user_by_email(email)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This Google account is not authorized for this workspace",
        )
    linked_user = link_google_identity(user["id"], subject)
    if linked_user is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This Google account is not authorized for this workspace",
        )
    return linked_user


@app.get("/", tags=["health"])
def root() -> dict[str, str]:
    """Expose the API welcome message and docs URL for local development."""
    return {"message": "Patient Management API", "docs": "/docs"}


@app.get("/api/health", tags=["health"])
def health() -> dict[str, str]:
    """Provide a lightweight health check for the local API service."""
    return {"status": "ok"}


@app.get("/api/auth/status", response_model=AuthStatus, tags=["auth"])
def auth_status(
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> dict:
    """Tell AuthPage and AuthContext whether setup or sign-in is required."""
    user = get_user_for_session(hash_session_token(session_token)) if session_token else None
    setup_required = not initial_account_exists()
    return {
        "setup_required": setup_required,
        "authenticated": user is not None,
        "user": _public_user(user) if user is not None else None,
    }


@app.get("/api/auth/google", tags=["auth"], name="google_auth_start")
def google_auth_start() -> RedirectResponse:
    """Begin the Google OAuth redirect initiated from the AuthPage."""
    try:
        client_id, _ = _google_credentials()
    except HTTPException:
        return _google_auth_error("unavailable")
    state = new_session_token()
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": GOOGLE_CALLBACK_URI,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "prompt": "select_account",
        }
    )
    response = RedirectResponse(
        f"{GOOGLE_AUTHORIZATION_URL}?{query}",
        status_code=status.HTTP_302_FOUND,
    )
    response.set_cookie(
        key=GOOGLE_STATE_COOKIE_NAME,
        value=state,
        max_age=GOOGLE_STATE_DURATION,
        path="/api/auth/google/callback",
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response


@app.get("/api/auth/google/callback", tags=["auth"], name="google_auth_callback")
def google_auth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> Response:
    """Validate Google's callback, establish a session, and return to the frontend."""
    state_cookie = request.cookies.get(GOOGLE_STATE_COOKIE_NAME)
    if not state or not state_cookie or not hmac.compare_digest(state, state_cookie):
        return _google_auth_error("state")
    if error:
        return _google_auth_error("cancelled")
    if not code:
        return _google_auth_error("provider")

    try:
        client_id, client_secret = _google_credentials()
        tokens = _google_json_request(
            GOOGLE_TOKEN_URL,
            form_data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": GOOGLE_CALLBACK_URI,
                "grant_type": "authorization_code",
            },
        )
        access_token = tokens.get("access_token")
        if not isinstance(access_token, str) or not access_token:
            raise ValueError("Google did not return an access token")
        profile = _google_json_request(GOOGLE_USERINFO_URL, access_token=access_token)
    except HTTPException as error_response:
        error_code = "unavailable" if error_response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE else "provider"
        return _google_auth_error(error_code)
    except (OSError, ValueError):
        return _google_auth_error("provider")

    subject = profile.get("sub")
    email_value = profile.get("email")
    name_value = profile.get("name")
    if (
        not isinstance(subject, str)
        or not subject
        or not isinstance(email_value, str)
        or "@" not in email_value
        or profile.get("email_verified") is not True
    ):
        return _google_auth_error("unverified")

    email = email_value.strip().lower()
    display_name = name_value.strip()[:100] if isinstance(name_value, str) else ""
    display_name = display_name or email.partition("@")[0]
    try:
        user = _resolve_google_user(subject, email, display_name)
    except HTTPException as error_response:
        error_code = "account" if error_response.status_code == status.HTTP_403_FORBIDDEN else "provider"
        return _google_auth_error(error_code)

    response = RedirectResponse(AUTH_FRONTEND_URL, status_code=status.HTTP_303_SEE_OTHER)
    _set_session_cookie(response, user)
    response.delete_cookie(
        key=GOOGLE_STATE_COOKIE_NAME,
        path="/api/auth/google/callback",
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return response


@app.post(
    "/api/auth/setup",
    response_model=AuthUserRead,
    status_code=status.HTTP_201_CREATED,
    tags=["auth"],
)
def setup_initial_account(data: AuthSetupRequest, response: Response) -> dict:
    """Create the first practice administrator from the AuthPage setup form."""
    if initial_account_exists():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Initial account setup has already been completed",
        )
    user = {
        "id": str(uuid4()),
        "display_name": data.display_name,
        "email": data.email,
        "password_hash": hash_password(data.password),
        "created_at": datetime.now(timezone.utc),
    }
    try:
        create_initial_user(user)
    except UniqueViolation as error:
        message = (
            "Initial account setup has already been completed"
            if initial_account_exists()
            else "An account with this email already exists"
        )
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=message) from error
    _set_session_cookie(response, user)
    return _public_user(user)


@app.post("/api/auth/login", response_model=AuthUserRead, tags=["auth"])
def login(data: AuthLoginRequest, response: Response) -> dict:
    """Verify credentials submitted on AuthPage and create a browser session."""
    user = get_user_by_email(data.email)
    if user is None or not verify_password(data.password, user.get("password_hash", "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email or password is incorrect",
        )
    _set_session_cookie(response, user)
    return _public_user(user)


@app.post("/api/auth/logout", tags=["auth"])
def logout(
    response: Response,
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> dict[str, str]:
    """Invalidate the current session and clear the shared navigation cookie."""
    if session_token:
        delete_session(hash_session_token(session_token))
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/api",
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )
    return {"message": "Signed out"}


@app.get("/api/auth/me", response_model=AuthUserRead, tags=["auth"])
def get_current_user(user: dict = Depends(require_authenticated_user)) -> dict:
    """Return the active account profile for authenticated frontend state."""
    return user


@app.post(
    "/api/patients",
    response_model=PatientRead,
    status_code=status.HTTP_201_CREATED,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def add_patient(patient: PatientCreate) -> dict:
    """Create a reception-stage patient record from the Patients page form."""
    return create_patient(patient.model_dump(mode="json"))


@app.post(
    "/api/patients/intake-scan",
    response_model=PatientScanRead,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
async def scan_patient_intake(request: Request) -> dict:
    """Extract suggested intake values from a JPEG, PNG, or WebP document scan."""
    media_type = request.headers.get("content-type", "").split(";", maxsplit=1)[0].strip().lower()
    if media_type and media_type not in ALLOWED_SCAN_MEDIA_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG, or WebP image",
        )

    image_bytes = bytearray()
    async for chunk in request.stream():
        image_bytes.extend(chunk)
        if len(image_bytes) > MAX_SCAN_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="The image must be 12 MB or smaller",
            )

    try:
        fields = await asyncio.to_thread(extract_patient_fields_from_image, bytes(image_bytes))
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        ) from error
    except OCRUnavailableError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Document recognition is unavailable. Check the OCR service configuration.",
        ) from error
    return {"fields": fields}


@app.get(
    "/api/patients",
    response_model=list[PatientRead],
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def search_patients(
    q: str | None = Query(default=None, max_length=200, description="Name, phone, email, or patient ID"),
    limit: int = Query(default=50, ge=1, le=100),
) -> list[dict]:
    """List or search records displayed in the dashboard and Patients page."""
    return list_patients(q, limit)


@app.get(
    "/api/patients/{patient_id}",
    response_model=PatientRead,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def patient_details(patient_id: str) -> dict:
    """Load an individual record for the PatientRecord page."""
    patient = get_patient(patient_id)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return patient


@app.patch(
    "/api/patients/{patient_id}",
    response_model=PatientRead,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def edit_patient(patient_id: str, changes: PatientUpdate) -> dict:
    """Save demographic detail changes submitted from a patient record."""
    values = changes.model_dump(exclude_unset=True, mode="json")
    if "first_name" in values and values["first_name"] is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="first_name cannot be null")
    if "last_name" in values and values["last_name"] is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="last_name cannot be null")
    patient = update_patient(patient_id, values)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return patient


@app.patch(
    "/api/patients/{patient_id}/workflow",
    response_model=PatientRead,
    tags=["workflow"],
    dependencies=[Depends(require_authenticated_user)],
)
def document_workflow(patient_id: str, changes: WorkflowUpdate) -> dict:
    """Save the stage and notes entered in the PatientRecord workflow panel."""
    values = changes.model_dump(exclude_unset=True, mode="json")
    if "stage" in values and values["stage"] is None:
        values.pop("stage")
    patient = update_workflow(patient_id, values)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return patient


@app.post(
    "/api/patients/{patient_id}/treatments",
    response_model=TreatmentRead,
    status_code=status.HTTP_201_CREATED,
    tags=["treatments"],
    dependencies=[Depends(require_authenticated_user)],
)
def add_treatment(patient_id: str, treatment: TreatmentCreate) -> dict:
    """Add a treatment-history entry from the PatientRecord form."""
    if get_patient(patient_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    result = create_treatment(patient_id, treatment.model_dump(mode="json"))
    return result


@app.get(
    "/api/patients/{patient_id}/treatments",
    response_model=list[TreatmentRead],
    tags=["treatments"],
    dependencies=[Depends(require_authenticated_user)],
)
def patient_treatments(patient_id: str) -> list[dict]:
    """Load treatment history for the PatientRecord page and its print summary."""
    if get_patient(patient_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return list_treatments(patient_id)


@app.get(
    "/api/patients/{patient_id}/summary",
    response_model=PatientSummary,
    tags=["treatments"],
    dependencies=[Depends(require_authenticated_user)],
)
def treatment_summary(patient_id: str) -> dict:
    """Return patient and treatment data rendered by the PatientRecord print view."""
    patient = get_patient(patient_id)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return {
        "patient": patient,
        "treatments": list_treatments(patient_id),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
