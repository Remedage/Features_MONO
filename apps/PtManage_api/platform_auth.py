"""Central platform session introspection used by PtManage."""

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


@dataclass(frozen=True)
class PlatformIdentity:
    user_id: UUID
    hospital_id: UUID
    display_name: str
    email: str | None
    service_role: str
    global_role: str
    can_write: bool


def _introspect(raw_session: str, service_code: str, action: str, csrf_token: str | None) -> dict:
    platform_url = os.getenv("PLATFORM_API_URL", "").strip().rstrip("/")
    service_key_name = {
        "scheduler": "SCHEDULER_SERVICE_KEY",
        "lab_report": "LAB_REPORT_SERVICE_KEY",
    }.get(service_code, "PLATFORM_SERVICE_KEY")
    service_key = os.getenv(service_key_name, "").strip()
    if not platform_url or not service_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform authentication is not configured for PtManage.")
    body = json.dumps({
        "service_code": service_code,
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
            raise HTTPException(status_code=error.code, detail="Portal session or PtManage access is not valid.") from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform access check failed.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform access check is unavailable.") from error


async def introspect_request(
    request: Request,
    *,
    service_code: str = "ptmanage",
    action: str | None = None,
) -> PlatformIdentity:
    raw_session = request.cookies.get(PLATFORM_SESSION_COOKIE)
    if not raw_session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    resolved_action = action or (
        "write"
        if request.method.upper() not in {"GET", "HEAD", "OPTIONS"}
        and request.url.path != "/api/patients/intake-scan"
        else "read"
    )
    result = await asyncio.to_thread(
        _introspect,
        raw_session,
        service_code,
        resolved_action,
        request.headers.get("X-Platform-CSRF"),
    )
    try:
        return PlatformIdentity(
            user_id=UUID(result["user_id"]),
            hospital_id=UUID(result["hospital_id"]),
            display_name=str(result["display_name"]),
            email=result.get("email"),
            service_role=str(result["service_role"]),
            global_role=str(result["global_role"]),
            can_write=bool(result["can_write"]),
        )
    except (KeyError, ValueError, TypeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform returned an invalid access record.") from error
