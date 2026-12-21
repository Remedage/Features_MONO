"""Google OIDC token verification for authenticated API requests."""

from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass
from urllib.error import URLError

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import PyJWTError
from jwt import PyJWKClient


GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
MAX_ID_TOKEN_LENGTH = 16_384

_bearer_scheme = HTTPBearer(auto_error=False)
_jwks_client = PyJWKClient(GOOGLE_JWKS_URL, timeout=5)


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified Google identity used to scope My Templates and My Workflows requests."""

    subject: str


def _verify_google_id_token(token: str, client_id: str) -> dict:
    """Check Google signature and claims for the identity and private-library API routes."""
    signing_key = _jwks_client.get_signing_key_from_jwt(token)
    return jwt.decode(
        token,
        signing_key.key,
        algorithms=["RS256"],
        audience=client_id,
        issuer=list(GOOGLE_ISSUERS),
        options={"require": ["exp", "iat", "sub"]},
    )


async def require_authenticated_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> AuthenticatedUser:
    """Authorize /api/auth/me and private template/workflow routes from a verified bearer token."""

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in with Google to access private templates.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not configured on the backend.",
        )

    token = credentials.credentials
    if not token or len(token) > MAX_ID_TOKEN_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid sign-in token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        claims = await asyncio.to_thread(_verify_google_id_token, token, client_id)
    except (PyJWTError, URLError, TimeoutError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign-in token is invalid or expired.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign-in token has no valid user identity.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return AuthenticatedUser(subject=subject)
