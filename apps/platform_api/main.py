from __future__ import annotations

import asyncio
import base64
import hashlib
import ipaddress
import json
import secrets
import urllib.parse
import urllib.error
import urllib.request
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

import jwt
from fastapi import FastAPI, Header, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import db
import settings

SERVICE_CODES = frozenset({"meddocs", "ptmanage", "scheduler", "stock", "lab_report"})
ROLE_CODES = frozenset({"doctor_nurse", "admin"})
_jwks_client: jwt.PyJWKClient | None = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    await db.connect()
    try:
        yield
    finally:
        await db.close()


app = FastAPI(
    title="Remedage Platform API",
    description="Central OIDC session, hospital membership, and service-access registry.",
    version="0.1.0",
    lifespan=lifespan,
)
if settings.ALLOWED_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Platform-CSRF"],
    )


class HospitalCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    slug: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    enabled_services: list[str] = Field(default_factory=lambda: sorted(SERVICE_CODES))
    admin_email: str | None = Field(default=None, max_length=320, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    admin_display_name: str | None = Field(default=None, max_length=160)


class ActiveHospitalUpdate(BaseModel):
    hospital_id: UUID


class ServiceGrantUpdate(BaseModel):
    hospital_id: UUID
    user_id: UUID
    service_code: str
    role_code: str


class HospitalServiceGrantUpdate(BaseModel):
    user_id: UUID
    service_code: str
    role_code: str


class HospitalStaffInvite(BaseModel):
    email: str = Field(min_length=5, max_length=320, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    display_name: str = Field(min_length=2, max_length=160)


class StaffTaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=4000)
    due_at: datetime | None = None


class StaffTaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=4000)
    due_at: datetime | None = None
    status: Literal["open", "completed"] | None = None


class StaffEventCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=4000)
    starts_at: datetime
    ends_at: datetime | None = None


class PlatformUserInvite(BaseModel):
    email: str = Field(min_length=5, max_length=320, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    display_name: str = Field(min_length=2, max_length=160)
    hospital_id: UUID | None = None
    is_hospital_admin: bool = False


class HospitalServiceUpdate(BaseModel):
    is_enabled: bool


class HospitalActiveUpdate(BaseModel):
    is_active: bool


class SessionIntrospection(BaseModel):
    service_code: str
    session_token: str = Field(min_length=32, max_length=512)
    action: Literal["read", "write"] = "read"
    hospital_id: UUID | None = None
    csrf_token: str | None = None


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _pkce_pair() -> tuple[str, str]:
    verifier = _b64url(secrets.token_bytes(48))
    challenge = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    return verifier, challenge


def _form_post(url: str, fields: dict[str, str]) -> dict:
    request = urllib.request.Request(
        url,
        data=urllib.parse.urlencode(fields).encode("utf-8"),
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.loads(response.read())


def _jwks() -> jwt.PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        issuer, _, _ = settings.require_oidc_config()
        _jwks_client = jwt.PyJWKClient(f"{issuer}.well-known/jwks.json", timeout=5)
    return _jwks_client


def _verify_id_token(raw_token: str, expected_nonce: str) -> dict:
    issuer, client_id, _ = settings.require_oidc_config()
    signing_key = _jwks().get_signing_key_from_jwt(raw_token)
    claims = jwt.decode(
        raw_token,
        signing_key.key,
        algorithms=["RS256"],
        audience=client_id,
        issuer=issuer,
        options={"require": ["exp", "iat", "sub", "nonce"]},
    )
    if not secrets.compare_digest(str(claims.get("nonce", "")), expected_nonce):
        raise ValueError("OIDC nonce did not match the login transaction.")
    if not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise ValueError("OIDC subject is missing.")
    return claims


def _session_cookie(response: Response, name: str, value: str, max_age: int, path: str = "/") -> None:
    response.set_cookie(
        key=name,
        value=value,
        max_age=max_age,
        path=path,
        secure=settings.SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )


def _clear_cookie(response: Response, name: str, path: str = "/") -> None:
    response.delete_cookie(
        key=name,
        path=path,
        secure=settings.SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="lax",
    )


async def _write_audit(
    *,
    actor_user_id: UUID | None,
    action_code: str,
    resource_type: str,
    resource_id: UUID | None = None,
    hospital_id: UUID | None = None,
    details: dict | None = None,
) -> None:
    await db.pool().execute(
        """
        INSERT INTO platform_audit_events
            (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        """,
        actor_user_id,
        hospital_id,
        action_code,
        resource_type,
        resource_id,
        json.dumps(details or {}),
    )


async def _get_session(raw_token: str | None, *, touch: bool = True) -> dict | None:
    if not raw_token:
        return None
    statement = """
        SELECT s.id AS session_id, s.user_id, s.csrf_token, s.active_hospital_id, s.expires_at,
               u.email, u.email_verified, u.display_name, u.global_role, u.is_active
        FROM platform_sessions AS s
        JOIN platform_users AS u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND s.idle_expires_at > now()
          AND u.is_active = TRUE
    """
    if touch:
        statement = """
            UPDATE platform_sessions AS s
            SET last_seen_at = now(),
                idle_expires_at = LEAST(s.expires_at, now() + interval '30 minutes')
            FROM platform_users AS u
            WHERE s.token_hash = $1
              AND s.user_id = u.id
              AND s.revoked_at IS NULL
              AND s.expires_at > now()
              AND s.idle_expires_at > now()
              AND u.is_active = TRUE
            RETURNING s.id AS session_id, s.user_id, s.csrf_token, s.active_hospital_id, s.expires_at,
                      u.email, u.email_verified, u.display_name, u.global_role, u.is_active
        """
    row = await db.pool().fetchrow(statement, db.token_hash(raw_token))
    return dict(row) if row else None


async def _require_session(request: Request) -> dict:
    session = await _get_session(request.cookies.get(settings.SESSION_COOKIE_NAME))
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    return session


def _require_csrf(session: dict, token: str | None) -> None:
    if not token or not secrets.compare_digest(token, session["csrf_token"]):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF validation failed.")


async def _require_superadmin(request: Request, csrf_token: str | None = None) -> dict:
    session = await _require_session(request)
    if session["global_role"] != "platform_superadmin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform superadmin access is required.")
    if csrf_token is not None:
        _require_csrf(session, csrf_token)
    return session


async def _require_hospital_admin(request: Request, csrf_token: str | None = None) -> tuple[dict, dict]:
    """Return (session, hospital) when the user administers their active hospital."""
    session = await _require_session(request)
    row = await db.pool().fetchrow(
        """
        SELECT h.id, h.name, h.slug, h.is_active
        FROM hospital_memberships AS m
        JOIN hospitals AS h ON h.id = m.hospital_id
        WHERE m.user_id = $1 AND m.is_active AND m.is_admin AND h.is_active
        ORDER BY m.created_at, m.id
        LIMIT 1
        """,
        session["user_id"],
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Hospital administrator access is required.")
    if csrf_token is not None:
        _require_csrf(session, csrf_token)
    return session, dict(row)


async def _session_hospitals(session: dict) -> list[dict]:
    if session["global_role"] == "platform_superadmin":
        rows = await db.pool().fetch(
            "SELECT id, name, slug, is_active FROM hospitals WHERE is_active ORDER BY lower(name), id"
        )
    else:
        rows = await db.pool().fetch(
            """
            SELECT h.id, h.name, h.slug, h.is_active
            FROM hospitals AS h
            JOIN hospital_memberships AS m ON m.hospital_id = h.id
            WHERE m.user_id = $1 AND m.is_active AND h.is_active
            ORDER BY lower(h.name), h.id
            """,
            session["user_id"],
        )
    hospitals: list[dict] = []
    for row in rows:
        grants = await db.pool().fetch(
            """
            SELECT g.service_code, g.role_code, g.is_enabled, hs.is_enabled AS hospital_service_enabled
            FROM service_grants AS g
            JOIN hospital_services AS hs
              ON hs.hospital_id = g.hospital_id AND hs.service_code = g.service_code
            WHERE g.user_id = $1 AND g.hospital_id = $2
            ORDER BY g.service_code
            """,
            session["user_id"],
            row["id"],
        )
        hospital = dict(row)
        hospital["id"] = str(hospital["id"])
        hospital["services"] = [
            {
                "service_code": grant["service_code"],
                "role_code": grant["role_code"],
                "is_enabled": grant["is_enabled"] and grant["hospital_service_enabled"],
            }
            for grant in grants
            if grant["is_enabled"] and grant["hospital_service_enabled"]
        ]
        if session["global_role"] == "platform_superadmin":
            hospital["services"] = [
                {"service_code": code, "role_code": "platform_superadmin", "is_enabled": True}
                for code in sorted(SERVICE_CODES)
                if await db.pool().fetchval(
                    "SELECT is_enabled FROM hospital_services WHERE hospital_id = $1 AND service_code = $2",
                    row["id"],
                    code,
                )
            ]
        hospitals.append(hospital)
    return hospitals


async def _resolve_active_hospital(session: dict, requested_id: UUID | None = None) -> dict | None:
    hospital_id = requested_id or session["active_hospital_id"]
    if hospital_id is None:
        if session["global_role"] == "platform_superadmin":
            return None
        rows = await db.pool().fetch(
            """
            SELECT h.id, h.name, h.slug
            FROM hospitals AS h
            JOIN hospital_memberships AS m ON m.hospital_id = h.id
            WHERE m.user_id = $1 AND m.is_active AND h.is_active
            ORDER BY h.created_at, h.id
            """,
            session["user_id"],
        )
        if len(rows) == 1:
            hospital_id = rows[0]["id"]
            await db.pool().execute(
                "UPDATE platform_sessions SET active_hospital_id = $2 WHERE id = $1",
                session["session_id"],
                hospital_id,
            )
        else:
            return None
    row = await db.pool().fetchrow(
        "SELECT id, name, slug, is_active FROM hospitals WHERE id = $1",
        hospital_id,
    )
    if row is None or not row["is_active"]:
        return None
    if session["global_role"] != "platform_superadmin":
        allowed = await db.pool().fetchval(
            "SELECT EXISTS(SELECT 1 FROM hospital_memberships WHERE hospital_id = $1 AND user_id = $2 AND is_active)",
            hospital_id,
            session["user_id"],
        )
        if not allowed:
            return None
    return dict(row)


@app.get("/health")
async def health() -> dict[str, str]:
    await db.pool().fetchval("SELECT 1")
    return {"status": "ok"}


def _request_is_loopback(request: Request) -> bool:
    if request.client is None:
        return False
    try:
        return ipaddress.ip_address(request.client.host.split("%", 1)[0]).is_loopback
    except ValueError:
        return False


@app.post("/api/dev/local-session", include_in_schema=False)
async def create_local_dev_session(request: Request) -> JSONResponse:
    if (
        settings.PLATFORM_ENV != "development"
        or not settings.PLATFORM_DEV_AUTH_BYPASS
        or not _request_is_loopback(request)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")

    target_user_id: UUID | None = None
    raw_body = await request.body()
    if raw_body:
        try:
            payload = json.loads(raw_body)
        except json.JSONDecodeError as error:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid request body.") from error
        candidate = payload.get("user_id") if isinstance(payload, dict) else None
        if candidate:
            try:
                target_user_id = UUID(str(candidate))
            except ValueError as error:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid user_id.") from error

    pool = db.pool()
    now = _utc_now()
    raw_session = secrets.token_urlsafe(48)
    csrf_token = secrets.token_urlsafe(32)
    async with pool.acquire() as connection:
        async with connection.transaction():
            if target_user_id is not None:
                user = await connection.fetchrow(
                    "SELECT id FROM platform_users WHERE id = $1 AND is_active",
                    target_user_id,
                )
                if user is None:
                    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
            else:
                user = await connection.fetchrow(
                    """
                    INSERT INTO platform_users
                        (oidc_issuer, oidc_subject, email, email_verified, display_name, global_role)
                    VALUES ('urn:remedage:local-development', 'local-superadmin', $1, TRUE, 'Local Development Admin', 'platform_superadmin')
                    ON CONFLICT (oidc_issuer, oidc_subject) DO UPDATE SET
                        email = EXCLUDED.email,
                        email_verified = TRUE,
                        display_name = EXCLUDED.display_name,
                        global_role = 'platform_superadmin',
                        is_active = TRUE,
                        updated_at = now()
                    RETURNING id
                    """,
                    settings.PLATFORM_DEV_AUTH_EMAIL,
                )
            await connection.execute(
                "UPDATE platform_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
                user["id"],
            )
            await connection.execute(
                """
                INSERT INTO platform_sessions
                    (user_id, token_hash, csrf_token, created_at, last_seen_at, idle_expires_at, expires_at)
                VALUES ($1, $2, $3, $4, $4, $5, $6)
                """,
                user["id"],
                db.token_hash(raw_session),
                csrf_token,
                now,
                now + timedelta(minutes=settings.SESSION_IDLE_MINUTES),
                now + timedelta(hours=settings.SESSION_ABSOLUTE_HOURS),
            )
            await connection.execute(
                """
                INSERT INTO platform_audit_events (actor_user_id, action_code, resource_type, resource_id)
                VALUES ($1, 'local_dev_session_created', 'platform_user', $1)
                """,
                user["id"],
            )

    response = JSONResponse({"active": True, "mode": "local-development"})
    _session_cookie(
        response,
        settings.SESSION_COOKIE_NAME,
        raw_session,
        int(timedelta(hours=settings.SESSION_ABSOLUTE_HOURS).total_seconds()),
    )
    return response


@app.post("/api/dev/users", include_in_schema=False, status_code=status.HTTP_201_CREATED)
async def create_local_dev_user(request: Request) -> dict:
    """Create a local-development staff account without an Auth0 round-trip.

    Development builds only: the account uses the local-development issuer so it
    can sign in through /api/dev/local-session impersonation.
    """
    if (
        settings.PLATFORM_ENV != "development"
        or not settings.PLATFORM_DEV_AUTH_BYPASS
        or not _request_is_loopback(request)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    try:
        payload = await request.json()
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid request body.") from error
    email = str(payload.get("email", "")).strip().casefold()
    display_name = str(payload.get("display_name", "")).strip()
    hospital_id_raw = str(payload.get("hospital_id", "")).strip()
    is_admin = bool(payload.get("is_admin"))
    if not email or "@" not in email or not display_name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Email and display name are required.")
    subject = "local-" + hashlib.sha256(email.encode("utf-8")).hexdigest()[:24]
    pool = db.pool()
    async with pool.acquire() as connection:
        async with connection.transaction():
            row = await connection.fetchrow(
                """
                INSERT INTO platform_users (oidc_issuer, oidc_subject, email, email_verified, display_name, global_role)
                VALUES ('urn:remedage:local-development', $1, $2, TRUE, $3, 'user')
                ON CONFLICT (oidc_issuer, oidc_subject) DO UPDATE SET
                    email = EXCLUDED.email,
                    display_name = EXCLUDED.display_name,
                    is_active = TRUE,
                    updated_at = now()
                RETURNING id, email, display_name, global_role, is_active
                """,
                subject,
                email,
                display_name,
            )
            if hospital_id_raw:
                try:
                    hospital_uuid = UUID(hospital_id_raw)
                except ValueError as error:
                    raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid hospital_id.") from error
                if is_admin:
                    admin_taken = await connection.fetchval(
        """
        SELECT EXISTS(
            SELECT 1 FROM hospital_memberships
            WHERE hospital_id = $1 AND is_active AND is_admin AND user_id <> $2
        )
        """,
                        hospital_uuid,
                        row["id"],
                    )
                    if admin_taken:
                        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This hospital already has an administrator.")
                await connection.execute(
                    """
                    INSERT INTO hospital_memberships (hospital_id, user_id, is_admin, created_by_user_id)
                    VALUES ($1, $2, $3, $2)
                    ON CONFLICT (hospital_id, user_id) DO UPDATE SET
                        is_active = TRUE,
                        is_admin = EXCLUDED.is_admin
                    """,
                    hospital_uuid,
                    row["id"],
                    is_admin,
                )
    await _write_audit(
        actor_user_id=None,
        action_code="local_dev_user_created",
        resource_type="platform_user",
        resource_id=row["id"],
        details={"email": email},
    )
    return {**dict(row), "id": str(row["id"])}


def _safe_return_to(candidate: str | None) -> str:
    if not candidate:
        return "/"
    parsed = urllib.parse.urlsplit(candidate)
    if not parsed.scheme and not parsed.netloc and candidate.startswith("/") and not candidate.startswith("//"):
        return candidate
    origin = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    if origin in settings.ALLOWED_ORIGINS and parsed.scheme in {"http", "https"}:
        return candidate
    return "/"


@app.get("/auth/login")
async def login(request: Request) -> RedirectResponse:
    issuer, client_id, redirect_uri = settings.require_oidc_config()
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier, challenge = _pkce_pair()
    return_to = _safe_return_to(request.query_params.get("return_to"))
    expires_at = _utc_now() + timedelta(seconds=settings.SESSION_STATE_TTL_SECONDS)
    await db.pool().execute(
        """
        INSERT INTO oidc_login_transactions (state_hash, nonce, code_verifier, return_to, redirect_uri, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        """,
        db.token_hash(state), nonce, verifier, return_to, redirect_uri, expires_at,
    )
    parameters = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid profile email",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    response = RedirectResponse(f"{settings.auth0_origin()}/authorize?{urllib.parse.urlencode(parameters)}")
    _session_cookie(response, settings.SESSION_STATE_COOKIE, state, settings.SESSION_STATE_TTL_SECONDS, "/auth")
    return response


async def _accept_pending_invitations(connection, user_id, email: str) -> None:
    """Accept the oldest pending invitation for this email and apply any hospital binding.

    Runs inside the caller's transaction. Safe to call repeatedly: once an
    invitation is accepted it no longer matches the pending filter.
    """
    invitation = await connection.fetchrow(
        """
        UPDATE platform_invitations
        SET status = 'accepted', accepted_by_user_id = $2
        WHERE lower(email) = lower($1) AND status = 'pending' AND expires_at > now()
        RETURNING id, created_by_user_id, hospital_id, is_hospital_admin
        """,
        email,
        user_id,
    )
    if invitation is None:
        return
    await connection.execute(
        """
        INSERT INTO platform_audit_events
            (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
        VALUES ($1, $2, 'invitation_accepted', 'platform_invitation', $3, '{}'::jsonb)
        """,
        user_id,
        invitation["hospital_id"],
        invitation["id"],
    )
    if invitation["hospital_id"] is None:
        return
    other_membership = await connection.fetchval(
        """
        SELECT EXISTS(
            SELECT 1 FROM hospital_memberships
            WHERE user_id = $1 AND is_active AND hospital_id <> $2
        )
        """,
        user_id,
        invitation["hospital_id"],
    )
    admin_conflict = invitation["is_hospital_admin"] and await connection.fetchval(
        """
        SELECT EXISTS(
            SELECT 1 FROM hospital_memberships
            WHERE hospital_id = $1 AND is_active AND is_admin AND user_id <> $2
        )
        """,
        invitation["hospital_id"],
        user_id,
    )
    if other_membership or admin_conflict:
        await connection.execute(
            """
            INSERT INTO platform_audit_events
                (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
            VALUES ($1, $2, 'hospital_assignment_skipped', 'hospital_membership', $3, $4::jsonb)
            """,
            user_id,
            invitation["hospital_id"],
            user_id,
            json.dumps({"reason": "existing_membership" if other_membership else "admin_slot_taken"}),
        )
        return
    await connection.execute(
        """
        INSERT INTO hospital_memberships
            (hospital_id, user_id, is_admin, created_by_user_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (hospital_id, user_id) DO UPDATE SET
            is_active = TRUE,
            is_admin = EXCLUDED.is_admin
        """,
        invitation["hospital_id"],
        user_id,
        invitation["is_hospital_admin"],
        invitation["created_by_user_id"],
    )


@app.get("/auth/callback")
async def oidc_callback(request: Request) -> RedirectResponse:
    issuer, client_id, redirect_uri = settings.require_oidc_config()
    state = request.query_params.get("state", "")
    code = request.query_params.get("code", "")
    state_cookie = request.cookies.get(settings.SESSION_STATE_COOKIE, "")
    if not state or not code or not state_cookie or not secrets.compare_digest(state, state_cookie):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OIDC login could not be verified. Start again.")
    row = await db.pool().fetchrow(
        """
        DELETE FROM oidc_login_transactions
        WHERE state_hash = $1 AND expires_at > now() AND redirect_uri = $2
        RETURNING nonce, code_verifier, return_to
        """,
        db.token_hash(state), redirect_uri,
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OIDC login expired. Start again.")
    try:
        token_response = await asyncio.to_thread(
            _form_post,
            f"{settings.auth0_origin()}/oauth/token",
            {
                "grant_type": "authorization_code",
                "client_id": client_id,
                "client_secret": settings.AUTH0_CLIENT_SECRET,
                "code": code,
                "redirect_uri": redirect_uri,
                "code_verifier": row["code_verifier"],
            },
        )
        claims = await asyncio.to_thread(_verify_id_token, token_response["id_token"], row["nonce"])
    except (KeyError, jwt.PyJWTError, urllib.error.URLError, TimeoutError, ValueError) as error:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="OIDC sign-in failed. Start again.") from error

    email = claims.get("email") if isinstance(claims.get("email"), str) else None
    email_verified = claims.get("email_verified") is True
    if not email or not email_verified:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Sign in with an Auth0 account that has a verified email address.")
    name = claims.get("name") if isinstance(claims.get("name"), str) else email or "Platform user"
    pool = db.pool()
    async with pool.acquire() as connection:
        async with connection.transaction():
            existing_user = await connection.fetchrow(
                "SELECT id, is_active FROM platform_users WHERE oidc_issuer = $1 AND oidc_subject = $2",
                issuer,
                claims["sub"],
            )
            has_admin = await connection.fetchval(
                "SELECT EXISTS(SELECT 1 FROM platform_users WHERE global_role = 'platform_superadmin')"
            )
            is_bootstrap_user = bool(
                settings.BOOTSTRAP_EMAIL
                and email_verified
                and (email or "").casefold() == settings.BOOTSTRAP_EMAIL
                and not has_admin
            )
            pending_invitation = None
            if email and email_verified:
                pending_invitation = await connection.fetchrow(
                    """
                    SELECT id FROM platform_invitations
                    WHERE lower(email) = lower($1) AND status = 'pending' AND expires_at > now()
                    """,
                    email,
                )
            if existing_user is None and not is_bootstrap_user and pending_invitation is None:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This email does not have an active platform invitation.")
            user = await connection.fetchrow(
                """
                INSERT INTO platform_users (oidc_issuer, oidc_subject, email, email_verified, display_name)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (oidc_issuer, oidc_subject) DO UPDATE SET
                    email = EXCLUDED.email,
                    email_verified = EXCLUDED.email_verified,
                    display_name = EXCLUDED.display_name,
                    updated_at = now()
                RETURNING id, email, global_role, is_active
                """,
                issuer,
                claims["sub"],
                email,
                email_verified,
                name,
            )
            if not user["is_active"]:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This platform account is disabled.")
            if is_bootstrap_user:
                await connection.execute(
                    "UPDATE platform_users SET global_role = 'platform_superadmin' WHERE id = $1",
                    user["id"],
                )
                user = dict(user)
                user["global_role"] = "platform_superadmin"
                await connection.execute(
                    "INSERT INTO platform_audit_events (actor_user_id, action_code, resource_type, resource_id) "
                    "VALUES ($1, 'bootstrap_superadmin', 'platform_user', $1)",
                    user["id"],
                )
            if email and email_verified:
                await _accept_pending_invitations(connection, user["id"], email)
            raw_session = secrets.token_urlsafe(48)
            csrf_token = secrets.token_urlsafe(32)
            now = _utc_now()
            await connection.execute(
                """
                INSERT INTO platform_sessions
                    (user_id, token_hash, csrf_token, created_at, last_seen_at, idle_expires_at, expires_at)
                VALUES ($1, $2, $3, $4, $4, $5, $6)
                """,
                user["id"],
                db.token_hash(raw_session),
                csrf_token,
                now,
                now + timedelta(minutes=settings.SESSION_IDLE_MINUTES),
                now + timedelta(hours=settings.SESSION_ABSOLUTE_HOURS),
            )
    response = RedirectResponse(row["return_to"], status_code=status.HTTP_303_SEE_OTHER)
    _session_cookie(
        response,
        settings.SESSION_COOKIE_NAME,
        raw_session,
        int(timedelta(hours=settings.SESSION_ABSOLUTE_HOURS).total_seconds()),
    )
    _clear_cookie(response, settings.SESSION_STATE_COOKIE, "/auth")
    return response


@app.get("/api/session")
async def read_session(request: Request) -> dict:
    session = await _require_session(request)
    if session["email"] and session["email_verified"]:
        async with db.pool().acquire() as connection:
            async with connection.transaction():
                await _accept_pending_invitations(connection, session["user_id"], session["email"])
    hospitals = await _session_hospitals(session)
    active = await _resolve_active_hospital(session)
    active_services = next(
        (hospital["services"] for hospital in hospitals if active and hospital["id"] == str(active["id"])),
        [],
    )
    csrf_token = session["csrf_token"]
    hospital_admin = await db.pool().fetchrow(
        """
        SELECT h.id, h.name, h.slug, h.is_active
        FROM hospital_memberships AS m
        JOIN hospitals AS h ON h.id = m.hospital_id
        WHERE m.user_id = $1 AND m.is_active AND m.is_admin AND h.is_active
        ORDER BY m.created_at, m.id
        LIMIT 1
        """,
        session["user_id"],
    )
    return {
        "user": {
            "id": str(session["user_id"]),
            "email": session["email"],
            "email_verified": session["email_verified"],
            "display_name": session["display_name"],
            "global_role": session["global_role"],
        },
        "csrf_token": csrf_token,
        "active_hospital": (
            {"id": str(active["id"]), "name": active["name"], "slug": active["slug"], "services": active_services}
            if active else None
        ),
        "hospitals": hospitals,
        "services": settings.SERVICE_URLS,
        "portal_url": settings.PORTAL_URL or None,
        "hospital_console_url": settings.HOSPITAL_CONSOLE_URL or None,
        "dev_console_url": settings.DEV_CONSOLE_URL or None,
        "hospital_admin": (
            {"id": str(hospital_admin["id"]), "name": hospital_admin["name"], "slug": hospital_admin["slug"]}
            if hospital_admin else None
        ),
        "dev_tools": settings.PLATFORM_ENV == "development" and settings.PLATFORM_DEV_AUTH_BYPASS,
        "session_expires_at": session["expires_at"].isoformat(),
    }


@app.post("/api/session/active-hospital")
async def set_active_hospital(
    request: Request,
    body: ActiveHospitalUpdate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    session = await _require_session(request)
    _require_csrf(session, x_platform_csrf)
    hospital = await _resolve_active_hospital(session, body.hospital_id)
    if hospital is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Hospital access is not available.")
    await db.pool().execute(
        "UPDATE platform_sessions SET active_hospital_id = $2 WHERE id = $1",
        session["session_id"],
        body.hospital_id,
    )
    return {"id": str(hospital["id"]), "name": hospital["name"]}


@app.post("/api/auth/logout")
async def logout(
    request: Request,
    return_to: str | None = None,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> JSONResponse:
    session = await _require_session(request)
    _require_csrf(session, x_platform_csrf)
    await db.pool().execute(
        "UPDATE platform_sessions SET revoked_at = now() WHERE id = $1",
        session["session_id"],
    )
    _, client_id, _ = settings.require_oidc_config()
    post_logout_redirect_uri = _safe_return_to(return_to) if return_to else str(request.base_url)
    logout_query = urllib.parse.urlencode({"client_id": client_id, "returnTo": post_logout_redirect_uri})
    response = JSONResponse({"logout_url": f"{settings.auth0_origin()}/v2/logout?{logout_query}"})
    _clear_cookie(response, settings.SESSION_COOKIE_NAME)
    return response


@app.get("/api/admin/hospitals")
async def admin_hospitals(request: Request) -> list[dict]:
    await _require_superadmin(request)
    rows = await db.pool().fetch(
        """
        SELECT h.id, h.name, h.slug, h.is_active, h.created_at,
               COALESCE(jsonb_agg(jsonb_build_object('service_code', hs.service_code, 'is_enabled', hs.is_enabled))
                        FILTER (WHERE hs.service_code IS NOT NULL), '[]'::jsonb) AS services
        FROM hospitals AS h
        LEFT JOIN hospital_services AS hs ON hs.hospital_id = h.id
        GROUP BY h.id
        ORDER BY lower(h.name), h.id
        """
    )
    return [{**dict(row), "id": str(row["id"]), "services": row["services"]} for row in rows]


@app.post("/api/admin/hospitals", status_code=status.HTTP_201_CREATED)
async def create_hospital(
    request: Request,
    body: HospitalCreate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_superadmin(request, x_platform_csrf)
    if not set(body.enabled_services).issubset(SERVICE_CODES):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown service code.")
    if len(set(body.enabled_services)) != len(body.enabled_services):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Duplicate service code.")
    pool = db.pool()
    try:
        async with pool.acquire() as connection:
            async with connection.transaction():
                hospital = await connection.fetchrow(
                    """
                    INSERT INTO hospitals (name, slug, created_by_user_id)
                    VALUES ($1, $2, $3)
                    RETURNING id, name, slug, is_active, created_at
                    """,
                    body.name.strip(),
                    body.slug,
                    session["user_id"],
                )
                await connection.execute(
                    "UPDATE platform_sessions SET active_hospital_id = COALESCE(active_hospital_id, $2) WHERE id = $1",
                    session["session_id"],
                    hospital["id"],
                )
                for service_code in body.enabled_services:
                    await connection.execute(
                        """
                        INSERT INTO hospital_services (hospital_id, service_code, is_enabled, updated_by_user_id)
                        VALUES ($1, $2, TRUE, $3)
                        """,
                        hospital["id"],
                        service_code,
                        session["user_id"],
                    )
                await connection.execute(
                    """
                    INSERT INTO platform_audit_events
                        (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
                    VALUES ($1, $2, 'hospital_created', 'hospital', $2, $3::jsonb)
                    """,
                    session["user_id"],
                    hospital["id"],
                    json.dumps({"enabled_services": body.enabled_services}),
                )
                admin_invitation = None
                if body.admin_email:
                    admin_invitation = await connection.fetchrow(
                        """
                        INSERT INTO platform_invitations
                            (email, display_name, hospital_id, is_hospital_admin, created_by_user_id, expires_at)
                        VALUES ($1, $2, $3, TRUE, $4, now() + interval '7 days')
                        RETURNING id
                        """,
                        body.admin_email.strip().casefold(),
                        (body.admin_display_name or body.admin_email).strip(),
                        hospital["id"],
                        session["user_id"],
                    )
                    await connection.execute(
                        """
                        INSERT INTO platform_audit_events
                            (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
                        VALUES ($1, $2, 'hospital_admin_invited', 'platform_invitation', $3, '{}'::jsonb)
                        """,
                        session["user_id"],
                        hospital["id"],
                        admin_invitation["id"],
                    )
    except Exception as error:
        if "unique" in str(error).lower() or "duplicate" in str(error).lower():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Hospital slug already exists.") from error
        raise
    return {
        **dict(hospital),
        "id": str(hospital["id"]),
        "services": body.enabled_services,
        "admin_invited": bool(body.admin_email),
    }


@app.put("/api/admin/hospitals/{hospital_id}/services/{service_code}")
async def set_hospital_service(
    request: Request,
    hospital_id: UUID,
    service_code: str,
    body: HospitalServiceUpdate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_superadmin(request, x_platform_csrf)
    if service_code not in SERVICE_CODES:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown service.")
    row = await db.pool().fetchrow(
        """
        INSERT INTO hospital_services (hospital_id, service_code, is_enabled, updated_by_user_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (hospital_id, service_code) DO UPDATE SET
            is_enabled = EXCLUDED.is_enabled,
            updated_by_user_id = EXCLUDED.updated_by_user_id,
            updated_at = now()
        RETURNING hospital_id, service_code, is_enabled
        """,
        hospital_id,
        service_code,
        body.is_enabled,
        session["user_id"],
    )
    await _write_audit(
        actor_user_id=session["user_id"],
        hospital_id=hospital_id,
        action_code="hospital_service_changed",
        resource_type="hospital_service",
        details={"service_code": service_code, "enabled": body.is_enabled},
    )
    return {"hospital_id": str(row["hospital_id"]), "service_code": row["service_code"], "is_enabled": row["is_enabled"]}


@app.put("/api/admin/hospitals/{hospital_id}/active")
async def set_hospital_active(
    request: Request,
    hospital_id: UUID,
    body: HospitalActiveUpdate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_superadmin(request, x_platform_csrf)
    row = await db.pool().fetchrow(
        "UPDATE hospitals SET is_active = $2, updated_at = now() WHERE id = $1 RETURNING id, is_active",
        hospital_id,
        body.is_active,
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospital not found.")
    await _write_audit(
        actor_user_id=session["user_id"],
        hospital_id=hospital_id,
        action_code="hospital_activation_changed",
        resource_type="hospital",
        resource_id=hospital_id,
        details={"is_active": body.is_active},
    )
    return {"id": str(row["id"]), "is_active": row["is_active"]}


@app.get("/api/admin/users")
async def admin_users(request: Request, hospital_id: UUID | None = None) -> list[dict]:
    await _require_superadmin(request)
    rows = await db.pool().fetch(
        """
        SELECT u.id, u.email, u.email_verified, u.display_name, u.global_role, u.is_active,
               m.hospital_id, m.is_active AS membership_active,
               g.id AS grant_id, g.service_code, g.role_code, g.is_enabled AS grant_enabled
        FROM platform_users AS u
        LEFT JOIN hospital_memberships AS m ON m.user_id = u.id
        LEFT JOIN service_grants AS g ON g.user_id = u.id AND g.hospital_id = m.hospital_id
        WHERE $1::uuid IS NULL OR m.hospital_id = $1
        ORDER BY lower(u.display_name), u.id, g.service_code
        """,
        hospital_id,
    )
    users: dict[str, dict] = {}
    for row in rows:
        user_id = str(row["id"])
        user = users.setdefault(
            user_id,
            {
                "id": user_id,
                "email": row["email"],
                "email_verified": row["email_verified"],
                "display_name": row["display_name"],
                "global_role": row["global_role"],
                "is_active": row["is_active"],
                "memberships": {},
            },
        )
        if row["hospital_id"] is not None:
            membership_id = str(row["hospital_id"])
            membership = user["memberships"].setdefault(
                membership_id,
                {"hospital_id": membership_id, "is_active": row["membership_active"], "grants": []},
            )
            if row["grant_id"] is not None:
                membership["grants"].append(
                    {
                        "id": str(row["grant_id"]),
                        "service_code": row["service_code"],
                        "role_code": row["role_code"],
                        "is_enabled": row["grant_enabled"],
                    }
                )
    return list(users.values())


@app.get("/api/admin/invitations")
async def admin_invitations(request: Request) -> list[dict]:
    await _require_superadmin(request)
    rows = await db.pool().fetch(
        """
        SELECT i.id, i.email, i.display_name, i.status, i.created_at, i.expires_at,
               creator.display_name AS created_by
        FROM platform_invitations AS i
        JOIN platform_users AS creator ON creator.id = i.created_by_user_id
        WHERE i.status = 'pending' AND i.expires_at > now()
        ORDER BY i.created_at DESC, i.id
        """
    )
    return [{**dict(row), "id": str(row["id"])} for row in rows]


@app.post("/api/admin/users", status_code=status.HTTP_201_CREATED)
async def invite_platform_user(
    request: Request,
    body: PlatformUserInvite,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_superadmin(request, x_platform_csrf)
    email = body.email.strip().casefold()
    existing_invitation = await db.pool().fetchval(
        "SELECT EXISTS(SELECT 1 FROM platform_invitations WHERE lower(email) = $1 AND status = 'pending' AND expires_at > now())",
        email,
    )
    if existing_invitation:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A pending invitation already exists for this email.")
    row = await db.pool().fetchrow(
        """
        INSERT INTO platform_invitations (email, display_name, created_by_user_id, expires_at)
        VALUES ($1, $2, $3, now() + interval '7 days')
        RETURNING id, email, display_name, status, expires_at
        """,
        email,
        body.display_name.strip(),
        session["user_id"],
    )
    await _write_audit(
        actor_user_id=session["user_id"],
        action_code="platform_user_invited",
        resource_type="platform_invitation",
        resource_id=row["id"],
        details={"identity_provider": "auth0", "account_provisioning": "separate_onboarding"},
    )
    return {
        **dict(row),
        "id": str(row["id"]),
        "auth0_account_created": False,
        "activation_email_sent": False,
        "message": "Invitation recorded. Complete Auth0 account setup through the separate onboarding process, then sign in with this verified email.",
    }


@app.post("/api/admin/service-grants", status_code=status.HTTP_200_OK)
async def grant_service(
    request: Request,
    body: ServiceGrantUpdate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_superadmin(request, x_platform_csrf)
    if body.service_code not in SERVICE_CODES or body.role_code not in ROLE_CODES:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown service or role.")
    pool = db.pool()
    async with pool.acquire() as connection:
        async with connection.transaction():
            enabled = await connection.fetchval(
                "SELECT is_enabled FROM hospital_services WHERE hospital_id = $1 AND service_code = $2",
                body.hospital_id,
                body.service_code,
            )
            if enabled is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospital service is not configured.")
            other_hospital = await connection.fetchval(
                """
                SELECT h.name FROM hospital_memberships AS m
                JOIN hospitals AS h ON h.id = m.hospital_id
                WHERE m.user_id = $1 AND m.is_active AND m.hospital_id <> $2
                """,
                body.user_id,
                body.hospital_id,
            )
            if other_hospital is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"This user already belongs to {other_hospital}. Remove that hospital membership before assigning another hospital.",
                )
            await connection.execute(
                """
                INSERT INTO hospital_memberships (hospital_id, user_id, created_by_user_id)
                VALUES ($1, $2, $3)
                ON CONFLICT (hospital_id, user_id) DO UPDATE SET is_active = TRUE
                """,
                body.hospital_id,
                body.user_id,
                session["user_id"],
            )
            grant = await connection.fetchrow(
                """
                INSERT INTO service_grants (hospital_id, user_id, service_code, role_code, granted_by_user_id)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (hospital_id, user_id, service_code) DO UPDATE SET
                    role_code = EXCLUDED.role_code,
                    is_enabled = TRUE,
                    granted_by_user_id = EXCLUDED.granted_by_user_id,
                    updated_at = now()
                RETURNING id, hospital_id, user_id, service_code, role_code, is_enabled
                """,
                body.hospital_id,
                body.user_id,
                body.service_code,
                body.role_code,
                session["user_id"],
            )
            await connection.execute(
                """
                INSERT INTO platform_audit_events
                    (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
                VALUES ($1, $2, 'service_granted', 'service_grant', $3, $4::jsonb)
                """,
                session["user_id"],
                body.hospital_id,
                grant["id"],
                json.dumps({"service_code": body.service_code, "role_code": body.role_code}),
            )
    return {**dict(grant), "id": str(grant["id"]), "hospital_id": str(grant["hospital_id"]), "user_id": str(grant["user_id"])}


@app.delete("/api/admin/service-grants/{grant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_service(
    request: Request,
    grant_id: UUID,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> Response:
    session = await _require_superadmin(request, x_platform_csrf)
    row = await db.pool().fetchrow(
        "UPDATE service_grants SET is_enabled = FALSE, updated_at = now() WHERE id = $1 RETURNING hospital_id, service_code",
        grant_id,
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service grant not found.")
    await _write_audit(
        actor_user_id=session["user_id"],
        hospital_id=row["hospital_id"],
        action_code="service_revoked",
        resource_type="service_grant",
        resource_id=grant_id,
        details={"service_code": row["service_code"]},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.delete("/api/admin/memberships/{hospital_id}/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def deactivate_membership(
    request: Request,
    hospital_id: UUID,
    user_id: UUID,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> Response:
    session = await _require_superadmin(request, x_platform_csrf)
    pool = db.pool()
    async with pool.acquire() as connection:
        async with connection.transaction():
            row = await connection.fetchrow(
                """
                UPDATE hospital_memberships SET is_active = FALSE
                WHERE hospital_id = $1 AND user_id = $2 AND is_active
                RETURNING user_id
                """,
                hospital_id,
                user_id,
            )
            if row is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active hospital membership not found.")
            await connection.execute(
                "UPDATE service_grants SET is_enabled = FALSE, updated_at = now() WHERE hospital_id = $1 AND user_id = $2",
                hospital_id,
                user_id,
            )
            await connection.execute(
                "UPDATE platform_sessions SET active_hospital_id = NULL WHERE user_id = $1 AND active_hospital_id = $2",
                user_id,
                hospital_id,
            )
            await connection.execute(
                """
                INSERT INTO platform_audit_events
                    (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
                VALUES ($1, $2, 'membership_deactivated', 'hospital_membership', $3, $4::jsonb)
                """,
                session["user_id"],
                hospital_id,
                user_id,
                json.dumps({"removed_user_id": str(user_id)}),
            )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/hospital/context")
async def hospital_context(request: Request) -> dict:
    session, hospital = await _require_hospital_admin(request)
    services = await db.pool().fetch(
        "SELECT service_code, is_enabled FROM hospital_services WHERE hospital_id = $1 ORDER BY service_code",
        hospital["id"],
    )
    return {
        "id": str(hospital["id"]),
        "name": hospital["name"],
        "slug": hospital["slug"],
        "is_active": bool(hospital["is_active"]),
        "services": [{"service_code": row["service_code"], "is_enabled": row["is_enabled"]} for row in services],
    }


@app.get("/api/hospital/users")
async def hospital_users(request: Request) -> list[dict]:
    session, hospital = await _require_hospital_admin(request)
    rows = await db.pool().fetch(
        """
        SELECT u.id, u.email, u.email_verified, u.display_name, u.global_role, u.is_active,
               m.is_admin AS membership_admin, m.is_active AS membership_active,
               g.id AS grant_id, g.service_code, g.role_code, g.is_enabled AS grant_enabled
        FROM hospital_memberships AS m
        JOIN platform_users AS u ON u.id = m.user_id
        LEFT JOIN service_grants AS g ON g.user_id = u.id AND g.hospital_id = m.hospital_id
        WHERE m.hospital_id = $1
        ORDER BY lower(u.display_name), u.id, g.service_code
        """,
        hospital["id"],
    )
    users: dict[str, dict] = {}
    for row in rows:
        user_id = str(row["id"])
        user = users.setdefault(
            user_id,
            {
                "id": user_id,
                "email": row["email"],
                "email_verified": row["email_verified"],
                "display_name": row["display_name"],
                "global_role": row["global_role"],
                "is_active": row["is_active"],
                "membership": {"is_admin": row["membership_admin"], "is_active": row["membership_active"]},
                "grants": [],
            },
        )
        if row["grant_id"] is not None:
            user["grants"].append(
                {
                    "id": str(row["grant_id"]),
                    "service_code": row["service_code"],
                    "role_code": row["role_code"],
                    "is_enabled": row["grant_enabled"],
                }
            )
    return list(users.values())


@app.get("/api/hospital/invitations")
async def hospital_invitations(request: Request) -> list[dict]:
    session, hospital = await _require_hospital_admin(request)
    rows = await db.pool().fetch(
        """
        SELECT i.id, i.email, i.display_name, i.status, i.created_at, i.expires_at,
               creator.display_name AS created_by
        FROM platform_invitations AS i
        JOIN platform_users AS creator ON creator.id = i.created_by_user_id
        WHERE i.hospital_id = $1 AND i.status = 'pending' AND i.expires_at > now()
        ORDER BY i.created_at DESC, i.id
        """,
        hospital["id"],
    )
    return [{**dict(row), "id": str(row["id"])} for row in rows]


@app.post("/api/hospital/invitations", status_code=status.HTTP_201_CREATED)
async def invite_hospital_staff(
    request: Request,
    body: HospitalStaffInvite,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session, hospital = await _require_hospital_admin(request, x_platform_csrf)
    email = body.email.strip().casefold()
    existing_invitation = await db.pool().fetchval(
        """
        SELECT EXISTS(
            SELECT 1 FROM platform_invitations
            WHERE lower(email) = $1 AND status = 'pending' AND expires_at > now()
        )
        """,
        email,
    )
    if existing_invitation:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A pending invitation already exists for this email.")
    row = await db.pool().fetchrow(
        """
        INSERT INTO platform_invitations (email, display_name, hospital_id, created_by_user_id, expires_at)
        VALUES ($1, $2, $3, $4, now() + interval '7 days')
        RETURNING id, email, display_name, status, expires_at
        """,
        email,
        body.display_name.strip(),
        hospital["id"],
        session["user_id"],
    )
    await _write_audit(
        actor_user_id=session["user_id"],
        hospital_id=hospital["id"],
        action_code="hospital_staff_invited",
        resource_type="platform_invitation",
        resource_id=row["id"],
        details={"identity_provider": "auth0"},
    )
    return {
        **dict(row),
        "id": str(row["id"]),
        "message": "Invitation recorded. The staff member joins this hospital automatically when they sign in with this verified email.",
    }


@app.post("/api/hospital/service-grants", status_code=status.HTTP_200_OK)
async def grant_hospital_service(
    request: Request,
    body: HospitalServiceGrantUpdate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session, hospital = await _require_hospital_admin(request, x_platform_csrf)
    if body.service_code not in SERVICE_CODES or body.role_code not in ROLE_CODES:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown service or role.")
    pool = db.pool()
    async with pool.acquire() as connection:
        async with connection.transaction():
            enabled = await connection.fetchval(
                "SELECT is_enabled FROM hospital_services WHERE hospital_id = $1 AND service_code = $2",
                hospital["id"],
                body.service_code,
            )
            if enabled is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospital service is not configured.")
            other_hospital = await connection.fetchval(
                """
                SELECT h.name FROM hospital_memberships AS m
                JOIN hospitals AS h ON h.id = m.hospital_id
                WHERE m.user_id = $1 AND m.is_active AND m.hospital_id <> $2
                """,
                body.user_id,
                hospital["id"],
            )
            if other_hospital is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"This user already belongs to {other_hospital}.",
                )
            await connection.execute(
                """
                INSERT INTO hospital_memberships (hospital_id, user_id, created_by_user_id)
                VALUES ($1, $2, $3)
                ON CONFLICT (hospital_id, user_id) DO UPDATE SET is_active = TRUE
                """,
                hospital["id"],
                body.user_id,
                session["user_id"],
            )
            grant = await connection.fetchrow(
                """
                INSERT INTO service_grants (hospital_id, user_id, service_code, role_code, granted_by_user_id)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (hospital_id, user_id, service_code) DO UPDATE SET
                    role_code = EXCLUDED.role_code,
                    is_enabled = TRUE,
                    granted_by_user_id = EXCLUDED.granted_by_user_id,
                    updated_at = now()
                RETURNING id, hospital_id, user_id, service_code, role_code, is_enabled
                """,
                hospital["id"],
                body.user_id,
                body.service_code,
                body.role_code,
                session["user_id"],
            )
            await connection.execute(
                """
                INSERT INTO platform_audit_events
                    (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
                VALUES ($1, $2, 'service_granted', 'service_grant', $3, $4::jsonb)
                """,
                session["user_id"],
                hospital["id"],
                grant["id"],
                json.dumps({"service_code": body.service_code, "role_code": body.role_code}),
            )
    return {**dict(grant), "id": str(grant["id"]), "hospital_id": str(grant["hospital_id"]), "user_id": str(grant["user_id"])}


@app.delete("/api/hospital/service-grants/{grant_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_hospital_service(
    request: Request,
    grant_id: UUID,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> Response:
    session, hospital = await _require_hospital_admin(request, x_platform_csrf)
    row = await db.pool().fetchrow(
        """
        UPDATE service_grants SET is_enabled = FALSE, updated_at = now()
        WHERE id = $1 AND hospital_id = $2
        RETURNING hospital_id, service_code
        """,
        grant_id,
        hospital["id"],
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service grant not found.")
    await _write_audit(
        actor_user_id=session["user_id"],
        hospital_id=hospital["id"],
        action_code="service_revoked",
        resource_type="service_grant",
        resource_id=grant_id,
        details={"service_code": row["service_code"]},
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.delete("/api/hospital/memberships/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def deactivate_hospital_membership(
    request: Request,
    user_id: UUID,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> Response:
    session, hospital = await _require_hospital_admin(request, x_platform_csrf)
    pool = db.pool()
    async with pool.acquire() as connection:
        async with connection.transaction():
            target = await connection.fetchrow(
                """
                SELECT is_admin FROM hospital_memberships
                WHERE hospital_id = $1 AND user_id = $2 AND is_active
                FOR UPDATE
                """,
                hospital["id"],
                user_id,
            )
            if target is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active hospital membership not found.")
            if target["is_admin"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The hospital administrator cannot be removed.")
            await connection.execute(
                "UPDATE hospital_memberships SET is_active = FALSE WHERE hospital_id = $1 AND user_id = $2",
                hospital["id"],
                user_id,
            )
            await connection.execute(
                "UPDATE service_grants SET is_enabled = FALSE, updated_at = now() WHERE hospital_id = $1 AND user_id = $2",
                hospital["id"],
                user_id,
            )
            await connection.execute(
                "UPDATE platform_sessions SET active_hospital_id = NULL WHERE user_id = $1 AND active_hospital_id = $2",
                user_id,
                hospital["id"],
            )
            await connection.execute(
                """
                INSERT INTO platform_audit_events
                    (actor_user_id, hospital_id, action_code, resource_type, resource_id, details)
                VALUES ($1, $2, 'membership_deactivated', 'hospital_membership', $3, $4::jsonb)
                """,
                session["user_id"],
                hospital["id"],
                user_id,
                json.dumps({"removed_user_id": str(user_id)}),
            )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def _staff_hospital(session: dict) -> dict:
    """Resolve the session's active hospital for staff-facing endpoints."""
    hospital = await _resolve_active_hospital(session)
    if hospital is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active hospital. Select a hospital first.")
    return hospital


def _task_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "hospital_id": str(row["hospital_id"]),
        "user_id": str(row["user_id"]),
        "title": row["title"],
        "notes": row["notes"],
        "status": row["status"],
        "due_at": row["due_at"].isoformat() if row["due_at"] else None,
        "completed_at": row["completed_at"].isoformat() if row["completed_at"] else None,
        "created_at": row["created_at"].isoformat(),
        "updated_at": row["updated_at"].isoformat(),
    }


def _event_json(row) -> dict:
    return {
        "id": str(row["id"]),
        "hospital_id": str(row["hospital_id"]),
        "created_by_user_id": str(row["created_by_user_id"]),
        "title": row["title"],
        "notes": row["notes"],
        "starts_at": row["starts_at"].isoformat(),
        "ends_at": row["ends_at"].isoformat() if row["ends_at"] else None,
        "created_at": row["created_at"].isoformat(),
    }


@app.get("/api/staff/tasks")
async def staff_tasks(request: Request, include_completed: bool = False) -> list[dict]:
    session = await _require_session(request)
    hospital = await _staff_hospital(session)
    rows = await db.pool().fetch(
        """
        SELECT * FROM staff_tasks
        WHERE hospital_id = $1 AND user_id = $2 AND ($3 OR status = 'open')
        ORDER BY status = 'completed', due_at NULLS LAST, created_at DESC
        """,
        hospital["id"],
        session["user_id"],
        include_completed,
    )
    return [_task_json(row) for row in rows]


@app.post("/api/staff/tasks", status_code=status.HTTP_201_CREATED)
async def create_staff_task(
    request: Request,
    body: StaffTaskCreate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_session(request)
    _require_csrf(session, x_platform_csrf)
    hospital = await _staff_hospital(session)
    row = await db.pool().fetchrow(
        """
        INSERT INTO staff_tasks (hospital_id, user_id, title, notes, due_at)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        """,
        hospital["id"],
        session["user_id"],
        body.title.strip(),
        body.notes,
        body.due_at,
    )
    return _task_json(row)


@app.patch("/api/staff/tasks/{task_id}")
async def update_staff_task(
    request: Request,
    task_id: UUID,
    body: StaffTaskUpdate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session = await _require_session(request)
    _require_csrf(session, x_platform_csrf)
    hospital = await _staff_hospital(session)
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Nothing to update.")
    sets = []
    params = [task_id, hospital["id"], session["user_id"]]
    for field in ("title", "notes", "due_at"):
        if field in updates:
            params.append(updates[field])
            sets.append(f"{field} = ${len(params)}")
    if "status" in updates:
        params.append(updates["status"])
        sets.append(f"status = ${len(params)}")
        sets.append(f"completed_at = CASE WHEN ${len(params)} = 'completed' THEN now() ELSE NULL END")
    sets.append("updated_at = now()")
    row = await db.pool().fetchrow(
        f"""
        UPDATE staff_tasks SET {", ".join(sets)}
        WHERE id = $1 AND hospital_id = $2 AND user_id = $3
        RETURNING *
        """,
        *params,
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    return _task_json(row)


@app.delete("/api/staff/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_staff_task(
    request: Request,
    task_id: UUID,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> Response:
    session = await _require_session(request)
    _require_csrf(session, x_platform_csrf)
    hospital = await _staff_hospital(session)
    row = await db.pool().fetchrow(
        "DELETE FROM staff_tasks WHERE id = $1 AND hospital_id = $2 AND user_id = $3 RETURNING id",
        task_id,
        hospital["id"],
        session["user_id"],
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/staff/events")
async def staff_events(request: Request) -> list[dict]:
    session = await _require_session(request)
    hospital = await _staff_hospital(session)
    rows = await db.pool().fetch(
        """
        SELECT * FROM staff_events
        WHERE hospital_id = $1
        ORDER BY starts_at
        LIMIT 200
        """,
        hospital["id"],
    )
    return [_event_json(row) for row in rows]


@app.get("/api/hospital/staff-tasks")
async def hospital_staff_tasks(request: Request, status_filter: str | None = None) -> list[dict]:
    session, hospital = await _require_hospital_admin(request)
    rows = await db.pool().fetch(
        """
        SELECT t.*, u.display_name AS staff_name, u.email AS staff_email
        FROM staff_tasks AS t
        JOIN platform_users AS u ON u.id = t.user_id
        WHERE t.hospital_id = $1 AND ($2::text IS NULL OR t.status = $2)
        ORDER BY t.status = 'completed', t.due_at NULLS LAST, t.created_at DESC
        LIMIT 500
        """,
        hospital["id"],
        status_filter,
    )
    return [{**_task_json(row), "staff_name": row["staff_name"], "staff_email": row["staff_email"]} for row in rows]


@app.get("/api/hospital/events")
async def hospital_events(request: Request) -> list[dict]:
    session, hospital = await _require_hospital_admin(request)
    rows = await db.pool().fetch(
        "SELECT * FROM staff_events WHERE hospital_id = $1 ORDER BY starts_at LIMIT 200",
        hospital["id"],
    )
    return [_event_json(row) for row in rows]


@app.post("/api/hospital/events", status_code=status.HTTP_201_CREATED)
async def create_hospital_event(
    request: Request,
    body: StaffEventCreate,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> dict:
    session, hospital = await _require_hospital_admin(request, x_platform_csrf)
    if body.ends_at is not None and body.ends_at < body.starts_at:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Event end must be after its start.")
    row = await db.pool().fetchrow(
        """
        INSERT INTO staff_events (hospital_id, created_by_user_id, title, notes, starts_at, ends_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
        """,
        hospital["id"],
        session["user_id"],
        body.title.strip(),
        body.notes,
        body.starts_at,
        body.ends_at,
    )
    await _write_audit(
        actor_user_id=session["user_id"],
        hospital_id=hospital["id"],
        action_code="hospital_event_created",
        resource_type="staff_event",
        resource_id=row["id"],
        details={"title": body.title.strip()},
    )
    return _event_json(row)


@app.delete("/api/hospital/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_hospital_event(
    request: Request,
    event_id: UUID,
    x_platform_csrf: Annotated[str | None, Header()] = None,
) -> Response:
    session, hospital = await _require_hospital_admin(request, x_platform_csrf)
    row = await db.pool().fetchrow(
        "DELETE FROM staff_events WHERE id = $1 AND hospital_id = $2 RETURNING id",
        event_id,
        hospital["id"],
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/admin/staff-tasks")
async def admin_staff_tasks(request: Request) -> list[dict]:
    await _require_superadmin(request)
    rows = await db.pool().fetch(
        """
        SELECT t.*, u.display_name AS staff_name, u.email AS staff_email, h.name AS hospital_name
        FROM staff_tasks AS t
        JOIN platform_users AS u ON u.id = t.user_id
        JOIN hospitals AS h ON h.id = t.hospital_id
        ORDER BY t.created_at DESC
        LIMIT 500
        """
    )
    return [
        {**_task_json(row), "staff_name": row["staff_name"], "staff_email": row["staff_email"], "hospital_name": row["hospital_name"]}
        for row in rows
    ]


@app.post("/internal/session/introspect")
async def introspect_session(
    body: SessionIntrospection,
    authorization: Annotated[str | None, Header()] = None,
) -> dict:
    if body.service_code not in SERVICE_CODES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown service.")
    configured_key = settings.SERVICE_KEYS.get(body.service_code, "")
    provided_key = authorization.removeprefix("Bearer ") if authorization else ""
    if not configured_key or not secrets.compare_digest(provided_key, configured_key):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Service authentication failed.")
    session = await _get_session(body.session_token)
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Portal session expired or revoked.")
    hospital = await _resolve_active_hospital(session, body.hospital_id)
    if hospital is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Choose an authorized hospital in the portal.")
    if body.action == "write":
        _require_csrf(session, body.csrf_token)
    if session["global_role"] == "platform_superadmin":
        service_role = "platform_superadmin"
        can_write = True
    else:
        grant = await db.pool().fetchrow(
            """
            SELECT g.role_code
            FROM service_grants AS g
            JOIN hospital_services AS hs
              ON hs.hospital_id = g.hospital_id AND hs.service_code = g.service_code
            WHERE g.hospital_id = $1 AND g.user_id = $2 AND g.service_code = $3
              AND g.is_enabled AND hs.is_enabled
              AND EXISTS (
                  SELECT 1 FROM hospital_memberships AS m
                  WHERE m.hospital_id = g.hospital_id AND m.user_id = g.user_id AND m.is_active
              )
            """,
            hospital["id"],
            session["user_id"],
            body.service_code,
        )
        if grant is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Service access is not assigned.")
        service_role = grant["role_code"]
        can_write = service_role == "doctor_nurse"
    if body.action == "write" and not can_write:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This service role is read-only.")
    return {
        "active": True,
        "user_id": str(session["user_id"]),
        "display_name": session["display_name"],
        "email": session["email"],
        "hospital_id": str(hospital["id"]),
        "hospital_name": hospital["name"],
        "service_code": body.service_code,
        "service_role": service_role,
        "global_role": session["global_role"],
        "can_read": True,
        "can_write": can_write,
    }


portal_build_directory = Path(__file__).resolve().parents[1] / "platform_portal" / "dist"
if portal_build_directory.exists():
    app.mount("/", StaticFiles(directory=portal_build_directory, html=True), name="portal")
