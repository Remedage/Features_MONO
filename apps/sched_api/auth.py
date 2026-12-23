"""Authorize Scheduler access with the central platform session and service grant."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from typing import Annotated
from urllib.error import HTTPError, URLError
from urllib.request import Request as URLRequest, urlopen
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status

PLATFORM_SESSION_COOKIE = "remedage_platform_session"


@dataclass
class AuthIdentity:
    user_id: UUID
    hospital_id: UUID
    hospital_name: str
    service_role: str
    global_role: str


def _introspect(raw_session: str, action: str, csrf_token: str | None) -> dict:
    platform_url = os.getenv("PLATFORM_API_URL", "").strip().rstrip("/")
    service_key = os.getenv("PLATFORM_SERVICE_KEY", "").strip()
    if not platform_url or not service_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform authentication is not configured for Scheduler.")
    body = json.dumps({
        "service_code": "scheduler",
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
            raise HTTPException(status_code=error.code, detail="Portal session or Scheduler access is not valid.") from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform access check failed.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform access check is unavailable.") from error


def get_current_identity(request: Request) -> AuthIdentity:
    raw_session = request.cookies.get(PLATFORM_SESSION_COOKIE)
    if not raw_session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    action = "read" if request.method.upper() in {"GET", "HEAD", "OPTIONS"} else "write"
    result = _introspect(raw_session, action, request.headers.get("X-Platform-CSRF"))
    try:
        platform_user_id = UUID(result["user_id"])
        hospital_id = UUID(result["hospital_id"])
    except (KeyError, ValueError, TypeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform returned an invalid access record.") from error

    return AuthIdentity(
        user_id=platform_user_id,
        hospital_id=hospital_id,
        hospital_name=str(result.get("hospital_name") or "Hospital"),
        service_role=str(result["service_role"]),
        global_role=str(result["global_role"]),
    )


CurrentIdentity = Annotated[AuthIdentity, Depends(get_current_identity)]
