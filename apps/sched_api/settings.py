import os
import re
from pathlib import Path

from dotenv import load_dotenv


load_dotenv(Path(__file__).with_name('.env'), override=False)


def get_database_url() -> str:
    database_url = os.getenv('DATABASE_URL', '').strip()
    if not database_url:
        raise RuntimeError('Set DATABASE_URL in the backend environment before starting the API.')
    if not database_url.startswith('postgresql+psycopg://'):
        raise RuntimeError('DATABASE_URL must use the postgresql+psycopg:// driver.')
    return database_url


def get_frontend_origins() -> list[str]:
    configured = os.getenv('FRONTEND_ORIGINS', '')
    return [origin.strip().rstrip('/') for origin in configured.split(',') if origin.strip()]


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
