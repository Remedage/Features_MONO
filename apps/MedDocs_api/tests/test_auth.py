from __future__ import annotations

import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from auth import AuthenticatedUser, _verify_google_id_token, require_authenticated_user
from routes.auth import router as auth_router


class GoogleTokenAuthenticationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.now = datetime.now(timezone.utc)

    def _signed_token(self, audience: str) -> str:
        return jwt.encode({
            "iss": "https://accounts.google.com",
            "sub": "google-user-123",
            "aud": audience,
            "iat": int(self.now.timestamp()),
            "exp": int((self.now + timedelta(minutes=5)).timestamp()),
        }, self.private_key, algorithm="RS256")

    def test_google_token_requires_valid_signature_audience_and_issuer(self):
        token = self._signed_token("expected-client-id")
        signing_key = SimpleNamespace(key=self.private_key.public_key())
        with patch("auth._jwks_client.get_signing_key_from_jwt", return_value=signing_key):
            claims = _verify_google_id_token(token, "expected-client-id")
            self.assertEqual(claims["sub"], "google-user-123")

            with self.assertRaises(jwt.InvalidAudienceError):
                _verify_google_id_token(token, "different-client-id")

    async def test_authenticated_subject_comes_from_verified_token(self):
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials="synthetic-id-token")
        with (
            patch.dict(os.environ, {"GOOGLE_CLIENT_ID": "synthetic-client-id"}),
            patch("auth._verify_google_id_token", return_value={"sub": "google-user-123"}),
        ):
            user = await require_authenticated_user(credentials)

        self.assertEqual(user.subject, "google-user-123")

    async def test_missing_bearer_token_is_rejected(self):
        with self.assertRaises(HTTPException) as raised:
            await require_authenticated_user(None)

        self.assertEqual(raised.exception.status_code, 401)

    async def test_missing_server_client_id_returns_configuration_error(self):
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials="synthetic-id-token")
        with (
            patch.dict(os.environ, {}, clear=True),
            patch("auth._verify_google_id_token") as verify_token,
        ):
            with self.assertRaises(HTTPException) as raised:
                await require_authenticated_user(credentials)

        self.assertEqual(raised.exception.status_code, 503)
        verify_token.assert_not_called()


class AuthenticationEndpointTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(auth_router)

    def test_current_user_requires_authentication(self):
        with TestClient(self.app) as client:
            response = client.get("/api/auth/me")

        self.assertEqual(response.status_code, 401)

    def test_current_user_returns_only_verified_subject(self):
        self.app.dependency_overrides[require_authenticated_user] = lambda: AuthenticatedUser(
            subject="verified-google-subject"
        )
        with TestClient(self.app) as client:
            response = client.get("/api/auth/me")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"subject": "verified-google-subject"})


if __name__ == "__main__":
    unittest.main()
