from typing import Any

from google.auth.transport.requests import Request
from google.oauth2 import id_token


class GoogleOAuthError(Exception):
    pass


def verify_google_id_token(token: str, client_id: str) -> dict[str, Any]:
    try:
        return id_token.verify_oauth2_token(token, Request(), audience=client_id)
    except Exception as error:
        raise GoogleOAuthError('Google ID token verification failed.') from error
