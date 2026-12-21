from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException

from db import TEMPLATES_TABLE
from routes.templates import get_system_template, list_system_templates


class SystemTemplateQueryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.template_id = uuid4()
        self.record = {
            "id": self.template_id,
            "slug": "admission",
            "title": "Admission sheet",
            "category": "Patient intake",
            "description": "Capture admission details.",
            "sections": [{"key": "patient-details", "title": "Patient details", "position": 0}],
            "tags": ["admission", "intake"],
            "version": 1,
        }
        self.database = SimpleNamespace(
            fetch=AsyncMock(return_value=[self.record]),
            fetchrow=AsyncMock(return_value=self.record),
        )

    async def test_list_filters_are_parameterized_and_return_public_templates(self):
        with patch("routes.templates.get_database", return_value=self.database):
            templates = await list_system_templates(
                category="Patient intake",
                q="admission' OR true",
            )

        query, *parameters = self.database.fetch.await_args.args
        self.assertIn(f"FROM {TEMPLATES_TABLE}", query)
        self.assertIn("category = $1", query)
        self.assertIn("position($2 in lower(", query)
        self.assertNotIn("admission' OR true", query)
        self.assertEqual(parameters, ["Patient intake", "admission' or true"])
        self.assertEqual(templates[0].id, str(self.template_id))
        self.assertEqual(templates[0].title, "Admission sheet")

    async def test_fetch_returns_not_found_for_unknown_slug(self):
        self.database.fetchrow.return_value = None
        with (
            patch("routes.templates.get_database", return_value=self.database),
            self.assertRaises(HTTPException) as raised,
        ):
            await get_system_template("missing")

        self.assertEqual(raised.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
