from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from auth import AuthenticatedUser, require_authenticated_user
from routes.auth import router as auth_router


class PlatformSessionAuthenticationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.user_id = uuid4()
        self.hospital_id = uuid4()

    def _request(self, method: str = "GET", csrf_token: str | None = None):
        headers = {} if csrf_token is None else {"X-Platform-CSRF": csrf_token}
        return SimpleNamespace(
            cookies={"remedage_platform_session": "synthetic-portal-session-token"},
            method=method,
            url=SimpleNamespace(path="/api/me/templates"),
            headers=headers,
        )

    def _introspection_result(self):
        return {
            "user_id": str(self.user_id),
            "hospital_id": str(self.hospital_id),
            "service_role": "doctor_nurse",
            "global_role": "user",
            "can_write": True,
        }

    async def test_identity_comes_from_platform_introspection(self):
        with patch("auth._introspect", return_value=self._introspection_result()) as introspect:
            user = await require_authenticated_user(self._request("POST", "synthetic-csrf"))

        self.assertEqual(user.subject, str(self.user_id))
        self.assertEqual(user.hospital_id, self.hospital_id)
        introspect.assert_called_once_with("synthetic-portal-session-token", "write", "synthetic-csrf")

    async def test_missing_portal_cookie_is_rejected(self):
        request = self._request()
        request.cookies = {}
        with self.assertRaises(HTTPException) as raised:
            await require_authenticated_user(request)
        self.assertEqual(raised.exception.status_code, 401)


class AuthenticationEndpointTests(unittest.TestCase):
    def setUp(self):
        self.app = FastAPI()
        self.app.include_router(auth_router)

    def test_current_user_requires_authentication(self):
        with TestClient(self.app) as client:
            response = client.get("/api/auth/me")
        self.assertEqual(response.status_code, 401)

    def test_current_user_returns_platform_user_id(self):
        self.app.dependency_overrides[require_authenticated_user] = lambda: AuthenticatedUser(
            subject=str(uuid4()),
            hospital_id=UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
            service_role="doctor_nurse",
            global_role="user",
            can_write=True,
        )
        with TestClient(self.app) as client:
            response = client.get("/api/auth/me")

        self.assertEqual(response.status_code, 200)
        self.assertIn("subject", response.json())
        self.assertEqual(len(response.json()), 1)


if __name__ == "__main__":
    unittest.main()
