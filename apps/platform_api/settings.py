from __future__ import annotations

import json
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))

AUTH0_DOMAIN = os.getenv("AUTH0_DOMAIN", "").strip().removeprefix("https://").removeprefix("http://").strip("/")
AUTH0_CLIENT_ID = os.getenv("AUTH0_CLIENT_ID", "").strip()
AUTH0_CLIENT_SECRET = os.getenv("AUTH0_CLIENT_SECRET", "").strip()
AUTH0_REDIRECT_URI = os.getenv("AUTH0_REDIRECT_URI", "").strip()
BOOTSTRAP_EMAIL = os.getenv("PLATFORM_BOOTSTRAP_EMAIL", "").strip().casefold()
DATABASE_URL = os.getenv("PLATFORM_DATABASE_URL", "").strip()
SESSION_COOKIE_NAME = "remedage_platform_session"
SESSION_COOKIE_SECURE = os.getenv("PLATFORM_SESSION_SECURE", "false").strip().lower() == "true"
SESSION_ABSOLUTE_HOURS = 8
SESSION_IDLE_MINUTES = 30
SESSION_STATE_COOKIE = "remedage_oidc_state"
SESSION_STATE_TTL_SECONDS = 600
PLATFORM_ENV = os.getenv("PLATFORM_ENV", "production").strip().lower()
PLATFORM_DEV_AUTH_BYPASS = os.getenv("PLATFORM_DEV_AUTH_BYPASS", "false").strip().lower() == "true"
PLATFORM_DEV_AUTH_EMAIL = os.getenv("PLATFORM_DEV_AUTH_EMAIL", "local-superadmin@remedage.test").strip().casefold()

try:
    SERVICE_KEYS: dict[str, str] = json.loads(os.getenv("PLATFORM_SERVICE_KEYS", "{}"))
except json.JSONDecodeError as error:
    raise RuntimeError("PLATFORM_SERVICE_KEYS must be a JSON object of service names to secrets.") from error

if not isinstance(SERVICE_KEYS, dict) or any(not isinstance(value, str) for value in SERVICE_KEYS.values()):
    raise RuntimeError("PLATFORM_SERVICE_KEYS must map service names to string secrets.")

SERVICE_URLS = {
    "meddocs": os.getenv("PLATFORM_MEDDOCS_URL", "").strip(),
    "ptmanage": os.getenv("PLATFORM_PTMANAGE_URL", "").strip(),
    "scheduler": os.getenv("PLATFORM_SCHEDULER_URL", "").strip(),
    "stock": os.getenv("PLATFORM_STOCK_URL", "").strip(),
    "lab_report": os.getenv("PLATFORM_LAB_REPORT_URL", "").strip(),
}
PORTAL_URL = os.getenv("PLATFORM_PORTAL_URL", "").strip().rstrip("/")
HOSPITAL_CONSOLE_URL = os.getenv("PLATFORM_HOSPITAL_CONSOLE_URL", "").strip().rstrip("/")
DEV_CONSOLE_URL = os.getenv("PLATFORM_DEV_CONSOLE_URL", HOSPITAL_CONSOLE_URL).strip().rstrip("/")
ALLOWED_ORIGINS = [origin.strip().rstrip("/") for origin in os.getenv("PLATFORM_ALLOWED_ORIGINS", "").split(",") if origin.strip()]


def require_database_url() -> str:
    if not DATABASE_URL:
        raise RuntimeError("PLATFORM_DATABASE_URL must be configured for the platform API.")
    return DATABASE_URL


def auth0_origin() -> str:
    if not AUTH0_DOMAIN or "/" in AUTH0_DOMAIN or "@" in AUTH0_DOMAIN:
        raise RuntimeError("AUTH0_DOMAIN must be the Auth0 tenant domain, without a path.")
    return f"https://{AUTH0_DOMAIN}"


def require_oidc_config() -> tuple[str, str, str]:
    if not AUTH0_CLIENT_ID or not AUTH0_CLIENT_SECRET or not AUTH0_REDIRECT_URI:
        raise RuntimeError("AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, and AUTH0_REDIRECT_URI must be configured.")
    return f"{auth0_origin()}/", AUTH0_CLIENT_ID, AUTH0_REDIRECT_URI
