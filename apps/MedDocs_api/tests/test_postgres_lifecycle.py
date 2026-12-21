from __future__ import annotations

import unittest
from unittest.mock import patch

import asyncpg
from fastapi import Request

from main import _connect_and_seed_until_available, handle_database_connection_failure


class PostgresConnectionRetryTests(unittest.IsolatedAsyncioTestCase):
    async def test_retries_temporary_startup_failure_then_seeds_templates(self):
        database = object()
        with (
            patch("main.connect_to_postgres", side_effect=[
                asyncpg.PostgresError("synthetic unavailable database"),
                database,
            ]) as connect,
            patch("main.seed_system_templates") as seed,
            patch("main.asyncio.sleep") as sleep,
        ):
            await _connect_and_seed_until_available()

        self.assertEqual(connect.await_count, 2)
        seed.assert_awaited_once_with(database)
        sleep.assert_awaited_once_with(1)

    async def test_retry_delay_grows_and_caps_while_database_is_unavailable(self):
        database = object()
        failures = [
            asyncpg.PostgresError("synthetic unavailable database"),
            asyncpg.PostgresError("synthetic unavailable database"),
            asyncpg.PostgresError("synthetic unavailable database"),
            database,
        ]
        with (
            patch("main.connect_to_postgres", side_effect=failures),
            patch("main.seed_system_templates") as seed,
            patch("main.asyncio.sleep") as sleep,
        ):
            await _connect_and_seed_until_available()

        self.assertEqual([call.args[0] for call in sleep.await_args_list], [1, 2, 4])
        seed.assert_awaited_once_with(database)

    async def test_retries_postgres_connection_failure(self):
        database = object()
        with (
            patch("main.connect_to_postgres", side_effect=[
                asyncpg.PostgresError("synthetic connection failure"),
                database,
            ]),
            patch("main.seed_system_templates") as seed,
            patch("main.asyncio.sleep") as sleep,
        ):
            await _connect_and_seed_until_available()

        sleep.assert_awaited_once_with(1)
        seed.assert_awaited_once_with(database)

    async def test_connection_failure_response_is_retryable_and_does_not_expose_details(self):
        request = Request({"type": "http", "method": "GET", "path": "/", "headers": []})
        response = await handle_database_connection_failure(
            request,
            asyncpg.PostgresError("synthetic connection string with sensitive detail"),
        )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.headers["retry-after"], "5")
        self.assertNotIn(b"sensitive detail", response.body)


if __name__ == "__main__":
    unittest.main()
