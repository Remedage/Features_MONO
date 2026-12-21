import os
import re
from pathlib import Path

from dotenv import load_dotenv


load_dotenv(Path(__file__).with_name('.env'), override=False)


def get_google_client_id() -> str | None:
    return (
        os.getenv('GOOGLE_AUTH', '').strip()
        or os.getenv('GOOGLE_CLIENT_ID', '').strip()
        or None
    )


def get_database_url() -> str:
    database_url = os.getenv('DATABASE_URL', '').strip()
    if not database_url:
        raise RuntimeError('Set DATABASE_URL in the backend environment before starting the API.')
    if not database_url.startswith('postgresql+psycopg://'):
        raise RuntimeError('DATABASE_URL must use the postgresql+psycopg:// driver.')
    return database_url


def get_frontend_origins() -> list[str]:
    configured = os.getenv('FRONTEND_ORIGINS', 'http://localhost:5173')
    return [origin.strip().rstrip('/') for origin in configured.split(',') if origin.strip()]


def session_cookie_secure() -> bool:
    configured = os.getenv('SESSION_COOKIE_SECURE')
    if configured is not None:
        return configured.strip().lower() in {'1', 'true', 'yes'}
    return os.getenv('APP_ENV', 'development').strip().lower() == 'production'


def session_ttl_hours() -> int:
    try:
        hours = int(os.getenv('SESSION_TTL_HOURS', '12'))
    except ValueError as error:
        raise RuntimeError('SESSION_TTL_HOURS must be a positive integer.') from error
    if hours < 1 or hours > 24 * 30:
        raise RuntimeError('SESSION_TTL_HOURS must be between 1 and 720.')
    return hours


def email_delivery_resources() -> tuple[bool, list[str]]:
    missing: list[str] = []
    if os.getenv('MESSAGE_DELIVERY_ENABLED', '').strip().lower() not in {'1', 'true', 'yes'}:
        missing.append('MESSAGE_DELIVERY_ENABLED=true')
    if not os.getenv('SMTP_HOST', '').strip():
        missing.append('SMTP_HOST')
    sender = os.getenv('SMTP_FROM_EMAIL', '').strip()
    if not sender:
        missing.append('SMTP_FROM_EMAIL')
    elif not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', sender):
        missing.append('SMTP_FROM_EMAIL (valid email address)')
    username = os.getenv('SMTP_USERNAME', '').strip()
    password = os.getenv('SMTP_PASSWORD', '').strip()
    if bool(username) != bool(password):
        missing.append('SMTP_USERNAME and SMTP_PASSWORD (both or neither)')
    try:
        port = int(os.getenv('SMTP_PORT', '587'))
    except ValueError:
        port = 0
    if not 1 <= port <= 65535:
        missing.append('SMTP_PORT (1-65535)')
    use_ssl = os.getenv('SMTP_USE_SSL', '').strip().lower() in {'1', 'true', 'yes'}
    starttls = os.getenv('SMTP_STARTTLS', 'true').strip().lower() in {'1', 'true', 'yes'}
    if use_ssl and starttls:
        missing.append('Use either SMTP_USE_SSL or SMTP_STARTTLS, not both')
    elif not use_ssl and not starttls:
        missing.append('SMTP_STARTTLS=true or SMTP_USE_SSL=true')
    return not missing, missing
