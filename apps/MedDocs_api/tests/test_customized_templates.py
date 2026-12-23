from __future__ import annotations

import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

from pydantic import ValidationError

from auth import AuthenticatedUser
from db import CUSTOMIZED_TEMPLATES_TABLE
from routes.my_templates import list_my_templates, save_my_template
from schema import CustomizedTemplateCreate


TEST_HOSPITAL_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")


def platform_user(subject: str = "platform-user") -> AuthenticatedUser:
    return AuthenticatedUser(
        subject=subject,
        hospital_id=TEST_HOSPITAL_ID,
        service_role="doctor_nurse",
        global_role="user",
        can_write=True,
    )


class CustomizedTemplatePersistenceTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.source_id = uuid4()
        self.database = SimpleNamespace(
            fetch=AsyncMock(),
            fetchrow=AsyncMock(return_value={"version": 3}),
            execute=AsyncMock(),
        )
        self.payload = CustomizedTemplateCreate.model_validate({
            "title": "Private Admission",
            "category": "Patient intake",
            "description": "A customized structure.",
            "based_on_template_id": str(self.source_id),
            "sections": [{
                "key": "patient-details",
                "title": "Patient details",
                "position": 0,
                "fields": [{
                    "key": "height",
                    "title": "Height",
                    "type": "number",
                    "position": 0,
                }],
            }],
        })

    async def test_save_uses_hospital_and_creator_and_persists_only_field_definitions(self):
        user = platform_user()
        with patch("routes.my_templates.get_database", return_value=self.database):
            saved = await save_my_template(self.payload, user)

        self.database.fetchrow.assert_awaited_once()
        self.database.execute.assert_awaited_once()
        inserted = self.database.execute.await_args.args
        self.assertIn(f"INSERT INTO {CUSTOMIZED_TEMPLATES_TABLE}", inserted[0])
        self.assertRegex(inserted[2], r"^private-admission-[0-9a-f]{8}$")
        self.assertEqual(inserted[10], TEST_HOSPITAL_ID)
        self.assertEqual(inserted[11], "platform-user")
        self.assertEqual(inserted[12], 1)
        self.assertNotIn("value", inserted[6][0]["fields"][0])
        self.assertEqual(saved.title, "Private Admission")
        self.assertFalse(hasattr(saved, "owner_id"))

    async def test_client_cannot_supply_owner_or_entered_field_values(self):
        payload = self.payload.model_dump(mode="json")
        payload["owner_id"] = "attacker-controlled"
        with self.assertRaises(ValidationError):
            CustomizedTemplateCreate.model_validate(payload)

        payload = self.payload.model_dump(mode="json")
        payload["sections"][0]["fields"][0]["value"] = "synthetic entered value"
        with self.assertRaises(ValidationError):
            CustomizedTemplateCreate.model_validate(payload)

    async def test_table_row_labels_are_saved_as_optional_template_structure(self):
        payload = self.payload.model_dump(mode="json")
        payload["sections"][0]["fields"][0].update({
            "type": "table",
            "columns": ["Measure", "Value"],
            "row_labels": ["Temperature", ""],
        })
        template = CustomizedTemplateCreate.model_validate(payload)
        with patch("routes.my_templates.get_database", return_value=self.database):
            await save_my_template(template, platform_user())

        stored_field = self.database.execute.await_args.args[6][0]["fields"][0]
        self.assertEqual(stored_field["row_labels"], ["Temperature", ""])

        payload["sections"][0]["fields"][0]["type"] = "number"
        with self.assertRaises(ValidationError):
            CustomizedTemplateCreate.model_validate(payload)

    async def test_date_and_time_fields_are_supported_and_saved(self):
        payload = self.payload.model_dump(mode="json")
        payload["sections"][0]["fields"] = [
            {"key": "admission-date", "title": "Admission date", "type": "date", "position": 0},
            {"key": "admission-time", "title": "Admission time", "type": "time", "position": 1},
        ]
        template = CustomizedTemplateCreate.model_validate(payload)

        with patch("routes.my_templates.get_database", return_value=self.database):
            await save_my_template(template, platform_user())

        saved_fields = self.database.execute.await_args.args[6][0]["fields"]
        self.assertEqual([field["type"] for field in saved_fields], ["date", "time"])

    async def test_list_query_is_scoped_to_hospital(self):
        now = datetime.now(timezone.utc)
        self.database.fetch.return_value = [{
            "id": uuid4(),
            "hospital_id": TEST_HOSPITAL_ID,
            "slug": "private-admission",
            "title": "Private Admission",
            "category": "Patient intake",
            "description": "A customized structure.",
            "sections": self.payload.model_dump(mode="json")["sections"],
            "tags": [],
            "based_on_template_id": self.source_id,
            "based_on_version": 1,
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }]
        with patch("routes.my_templates.get_database", return_value=self.database):
            templates = await list_my_templates(platform_user())

        query, hospital_id = self.database.fetch.await_args.args
        self.assertIn(f"FROM {CUSTOMIZED_TEMPLATES_TABLE}", query)
        self.assertIn("WHERE hospital_id = $1", query)
        self.assertEqual(hospital_id, TEST_HOSPITAL_ID)
        self.assertEqual([template.title for template in templates], ["Private Admission"])


if __name__ == "__main__":
    unittest.main()
