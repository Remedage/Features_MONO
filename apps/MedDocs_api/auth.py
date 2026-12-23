"""Authenticate MedDocs requests through the central Remedage platform API."""

from __future__ import annotations

import asyncio
import json
import os
from dataclasses import dataclass
from urllib.error import HTTPError, URLError
from urllib.request import Request as URLRequest, urlopen
from uuid import UUID

from fastapi import HTTPException, Request, status


PLATFORM_SESSION_COOKIE = "remedage_platform_session"
SERVICE_CODE = "meddocs"


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified user, hospital, and service grant returned by platform introspection."""

    subject: str
    hospital_id: UUID
    service_role: str
    global_role: str
    can_write: bool


def _introspect(raw_session: str, action: str, csrf_token: str | None) -> dict:
    platform_url = os.getenv("PLATFORM_API_URL", "").strip().rstrip("/")
    service_key = os.getenv("PLATFORM_SERVICE_KEY", "").strip()
    if not platform_url or not service_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Platform authentication is not configured for MedDocs.",
        )
    body = json.dumps({
        "service_code": SERVICE_CODE,
        "session_token": raw_session,
        "action": action,
        "csrf_token": csrf_token,
    }).encode("utf-8")
    request = URLRequest(
        f"{platform_url}/internal/session/introspect",
        data=body,
        headers={
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=5) as response:
            return json.loads(response.read())
    except HTTPError as error:
        if error.code in (401, 403):
            raise HTTPException(status_code=error.code, detail="Portal session or MedDocs access is not valid.") from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform access check failed.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform access check is unavailable.") from error


async def require_authenticated_user(request: Request) -> AuthenticatedUser:
    """Require a valid central session, hospital grant, role, and write CSRF token."""

    raw_session = request.cookies.get(PLATFORM_SESSION_COOKIE)
    if not raw_session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    action = "write" if request.method.upper() not in {"GET", "HEAD", "OPTIONS"} else "read"
    try:
        result = await asyncio.to_thread(
            _introspect,
            raw_session,
            action,
            request.headers.get("X-Platform-CSRF"),
        )
        hospital_id = UUID(result["hospital_id"])
        subject = str(UUID(result["user_id"]))
    except (KeyError, ValueError, TypeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform returned an invalid access record.") from error
    return AuthenticatedUser(
        subject=subject,
        hospital_id=hospital_id,
        service_role=result["service_role"],
        global_role=result["global_role"],
        can_write=bool(result["can_write"]),
    )
