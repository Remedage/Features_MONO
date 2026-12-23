from __future__ import annotations

import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import ValidationError

from auth import AuthenticatedUser
from db import WORKFLOWS_TABLE
from routes.my_workflows import get_my_workflow, list_my_workflows, save_my_workflow
from schema import WorkflowCreate


TEST_HOSPITAL_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")


class MyWorkflowTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.private_id = uuid4()
        self.workflow_id = uuid4()
        self.now = datetime.now(timezone.utc)
        self.database = SimpleNamespace(
            fetch=AsyncMock(),
            fetchrow=AsyncMock(return_value={"id": uuid4()}),
            execute=AsyncMock(),
        )
        self.user = AuthenticatedUser(
            subject="verified-user",
            hospital_id=TEST_HOSPITAL_ID,
            service_role="doctor_nurse",
            global_role="user",
            can_write=True,
        )
        self.payload = WorkflowCreate.model_validate({
            "title": "Admission flow",
            "steps": [
                {"template_type": "system", "template_id": "admission"},
                {"template_type": "private", "template_id": str(self.private_id)},
            ],
        })

    async def test_save_validates_sources_and_derives_owner(self):
        with patch("routes.my_workflows.get_database", return_value=self.database):
            saved = await save_my_workflow(self.payload, self.user)

        self.assertEqual(self.database.fetchrow.await_count, 2)
        self.database.execute.assert_awaited_once()
        query, record_id, hospital_id, owner, title, description, steps, created, updated = self.database.execute.await_args.args
        self.assertIn(f"INSERT INTO {WORKFLOWS_TABLE}", query)
        self.assertEqual(hospital_id, TEST_HOSPITAL_ID)
        self.assertEqual(owner, "verified-user")
        self.assertEqual(title, "Admission flow")
        self.assertEqual([step["template_id"] for step in steps], ["admission", str(self.private_id)])
        self.assertEqual(created, updated)
        self.assertEqual(saved.id, str(record_id))
        self.assertEqual(saved.title, "Admission flow")
        self.assertFalse(hasattr(saved, "owner_id"))

    async def test_save_rejects_private_template_from_another_hospital(self):
        payload = WorkflowCreate.model_validate({
            "title": "Invalid flow",
            "steps": [
                {"template_type": "system", "template_id": "admission"},
                {"template_type": "private", "template_id": str(uuid4())},
            ],
        })
        self.database.fetchrow.side_effect = [{"id": uuid4()}, None]
        with patch("routes.my_workflows.get_database", return_value=self.database):
            with self.assertRaises(HTTPException) as raised:
                await save_my_workflow(payload, self.user)

        self.assertEqual(raised.exception.status_code, 404)
        self.database.execute.assert_not_awaited()

    async def test_workflow_requires_multiple_template_steps_and_rejects_owner_input(self):
        with self.assertRaises(ValidationError):
            WorkflowCreate.model_validate({
                "title": "One step",
                "steps": [{"template_type": "system", "template_id": "admission"}],
            })

        payload = self.payload.model_dump(mode="json")
        payload["owner_id"] = "attacker-controlled"
        with self.assertRaises(ValidationError):
            WorkflowCreate.model_validate(payload)

    async def test_fetch_and_list_are_hospital_scoped(self):
        record = {
            "id": self.workflow_id,
            "hospital_id": TEST_HOSPITAL_ID,
            "title": "Admission flow",
            "description": "",
            "steps": self.payload.model_dump(mode="json")["steps"],
            "version": 1,
            "created_at": self.now,
            "updated_at": self.now,
        }
        self.database.fetchrow.return_value = record
        self.database.fetch.return_value = [record]

        with patch("routes.my_workflows.get_database", return_value=self.database):
            result = await get_my_workflow(str(self.workflow_id), self.user)
            listed = await list_my_workflows(self.user)

        fetch_query, requested_id, requested_hospital_id = self.database.fetchrow.await_args.args
        self.assertIn("WHERE id = $1 AND hospital_id = $2", fetch_query)
        self.assertEqual(requested_id, self.workflow_id)
        self.assertEqual(requested_hospital_id, TEST_HOSPITAL_ID)
        list_query, list_hospital_id = self.database.fetch.await_args.args
        self.assertIn("WHERE hospital_id = $1", list_query)
        self.assertEqual(list_hospital_id, TEST_HOSPITAL_ID)
        self.assertEqual(result.title, "Admission flow")
        self.assertEqual([workflow.title for workflow in listed], ["Admission flow"])

    async def test_invalid_workflow_id_is_not_found(self):
        with self.assertRaises(HTTPException) as raised:
            await get_my_workflow("not-a-uuid", self.user)

        self.assertEqual(raised.exception.status_code, 404)
        self.database.fetchrow.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
