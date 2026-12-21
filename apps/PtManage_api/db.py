"""PostgreSQL storage for authentication, patients, and treatment history."""

from __future__ import annotations

import os
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import psycopg
from dotenv import load_dotenv
from psycopg import sql
from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row


load_dotenv(Path(__file__).with_name(".env"), override=False)


PATIENT_COLUMNS = {
    "first_name",
    "last_name",
    "date_of_birth",
    "phone",
    "email",
    "address",
    "emergency_contact",
    "reason_for_visit",
    "medical_history",
    "allergies",
}
WORKFLOW_COLUMNS = {
    "workflow_stage",
    "reception_notes",
    "assessment_notes",
    "treatment_plan",
    "follow_up_notes",
    "completion_notes",
}
TREATMENT_COLUMNS = {
    "treatment_date",
    "diagnosis",
    "procedures",
    "treatment_plan",
    "medications",
    "response",
    "notes",
}


def _connect() -> psycopg.Connection[dict[str, Any]]:
    """Open a PostgreSQL connection for authentication and patient storage."""
    database_url = os.getenv("DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("DATABASE_URL must be configured")
    # Psycopg types connect() as tuple-row-only even when dict_row is supplied.
    return cast(
        psycopg.Connection[dict[str, Any]],
        psycopg.connect(database_url, row_factory=dict_row),  # pyright: ignore[reportArgumentType]
    )


def _now() -> datetime:
    """Return a timezone-aware timestamp for database records and sessions."""
    return datetime.now(timezone.utc)


def _date_value(value: Any) -> Any:
    """Convert ISO date strings from API payloads to PostgreSQL date values."""
    if isinstance(value, str):
        return date.fromisoformat(value)
    return value


def _insert_record(table: str, values: dict[str, Any]) -> dict[str, Any]:
    """Insert a validated record and return it for the corresponding API response."""
    columns = list(values)
    statement = sql.SQL("INSERT INTO {} ({}) VALUES ({}) RETURNING *").format(
        sql.Identifier(table),
        sql.SQL(", ").join(sql.Identifier(column) for column in columns),
        sql.SQL(", ").join(sql.Placeholder() for _ in columns),
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(statement, tuple(values.values()))
            record = cursor.fetchone()
            if record is None:
                raise RuntimeError(f"PostgreSQL did not return the inserted {table} record")
            return record


def initialize_database() -> None:
    """Create the local application tables and indexes if they do not exist."""
    statements = (
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT,
            google_sub TEXT UNIQUE,
            setup_owner BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL
        )
        """,
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_single_setup_owner
        ON users (setup_owner) WHERE setup_owner
        """,
        """
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL UNIQUE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON sessions (expires_at)",
        "CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON sessions (user_id)",
        """
        CREATE TABLE IF NOT EXISTS patients (
            id TEXT PRIMARY KEY,
            first_name TEXT NOT NULL,
            last_name TEXT NOT NULL,
            date_of_birth DATE,
            phone TEXT,
            email TEXT,
            address TEXT,
            emergency_contact TEXT,
            reason_for_visit TEXT,
            medical_history TEXT,
            allergies TEXT,
            workflow_stage TEXT NOT NULL DEFAULT 'reception'
                CHECK (workflow_stage IN ('reception', 'assessment', 'treatment', 'follow_up', 'completed')),
            reception_notes TEXT,
            assessment_notes TEXT,
            treatment_plan TEXT,
            follow_up_notes TEXT,
            completion_notes TEXT,
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_patients_name ON patients (LOWER(last_name), LOWER(first_name))",
        "CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients (phone)",
        """
        CREATE TABLE IF NOT EXISTS treatments (
            id TEXT PRIMARY KEY,
            patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
            treatment_date DATE NOT NULL,
            diagnosis TEXT NOT NULL,
            procedures TEXT,
            treatment_plan TEXT,
            medications TEXT,
            response TEXT,
            notes TEXT,
            created_at TIMESTAMPTZ NOT NULL
        )
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_treatments_patient_date
        ON treatments (patient_id, treatment_date DESC, created_at DESC)
        """,
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            for statement in statements:
                cursor.execute(statement)


def initial_account_exists() -> bool:
    """Tell the sign-in setup flow whether a first administrator already exists."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT EXISTS (SELECT 1 FROM users WHERE setup_owner) AS present")
            result = cursor.fetchone()
            return bool(result and result["present"])


def get_user_by_email(email: str) -> dict[str, Any] | None:
    """Find an account by normalized email for password or Google sign-in."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM users WHERE email = %s", (email,))
            return cursor.fetchone()


def get_user_by_google_sub(subject: str) -> dict[str, Any] | None:
    """Find the account linked to a Google identity during OAuth sign-in."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM users WHERE google_sub = %s", (subject,))
            return cursor.fetchone()


def link_google_identity(user_id: str, subject: str) -> dict[str, Any] | None:
    """Attach a Google identity to an email-matched account only once."""
    try:
        with _connect() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    UPDATE users
                    SET google_sub = %s
                    WHERE id = %s AND (google_sub IS NULL OR google_sub = %s)
                    RETURNING *
                    """,
                    (subject, user_id, subject),
                )
                return cursor.fetchone()
    except UniqueViolation:
        return None


def create_initial_user(values: dict[str, Any]) -> dict[str, Any]:
    """Create the workspace's first administrator from setup or Google sign-in."""
    user = {
        **values,
        "password_hash": values.get("password_hash"),
        "google_sub": values.get("google_sub"),
        "setup_owner": True,
    }
    _insert_record("users", user)
    return user


def create_session(user_id: str, token_hash: str, expires_at: datetime) -> None:
    """Persist a hashed browser session for authenticated API requests."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM sessions WHERE expires_at <= %s", (_now(),))
            cursor.execute(
                """
                INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (str(uuid4()), user_id, token_hash, expires_at, _now()),
            )


def get_user_for_session(token_hash: str) -> dict[str, Any] | None:
    """Resolve an unexpired browser session to its account for protected routes."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT users.*
                FROM users
                JOIN sessions ON sessions.user_id = users.id
                WHERE sessions.token_hash = %s AND sessions.expires_at > %s
                """,
                (token_hash, _now()),
            )
            return cursor.fetchone()


def delete_session(token_hash: str) -> None:
    """Remove a browser session when the user signs out."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM sessions WHERE token_hash = %s", (token_hash,))


def create_patient(values: dict[str, Any]) -> dict[str, Any]:
    """Persist a new reception-stage record submitted from the Patients page."""
    patient_values = {key: value for key, value in values.items() if key in PATIENT_COLUMNS}
    if "date_of_birth" in patient_values:
        patient_values["date_of_birth"] = _date_value(patient_values["date_of_birth"])
    now = _now()
    return _insert_record(
        "patients",
        {
            "id": str(uuid4()),
            **patient_values,
            "workflow_stage": "reception",
            "created_at": now,
            "updated_at": now,
        },
    )


def get_patient(patient_id: str) -> dict[str, Any] | None:
    """Load one patient for the patient-record page and its API routes."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM patients WHERE id = %s", (patient_id,))
            return cursor.fetchone()


def list_patients(search: str | None, limit: int) -> list[dict[str, Any]]:
    """Return recent patient records or matching results for the Patients page."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            if search and search.strip():
                term = search.strip()
                cursor.execute(
                    """
                    SELECT * FROM patients
                    WHERE strpos(LOWER(first_name), LOWER(%s)) > 0
                       OR strpos(LOWER(last_name), LOWER(%s)) > 0
                       OR strpos(LOWER(phone), LOWER(%s)) > 0
                       OR strpos(LOWER(email), LOWER(%s)) > 0
                       OR id = %s
                    ORDER BY LOWER(last_name), LOWER(first_name)
                    LIMIT %s
                    """,
                    (term, term, term, term, term, limit),
                )
            else:
                cursor.execute(
                    "SELECT * FROM patients ORDER BY created_at DESC LIMIT %s",
                    (limit,),
                )
            return list(cursor.fetchall())


def update_patient(patient_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    """Save patient details or workflow fields edited from the patient record."""
    patient_values = {
        key: value
        for key, value in values.items()
        if key in PATIENT_COLUMNS or key in WORKFLOW_COLUMNS
    }
    if "date_of_birth" in patient_values:
        patient_values["date_of_birth"] = _date_value(patient_values["date_of_birth"])
    if not patient_values:
        return get_patient(patient_id)

    patient_values["updated_at"] = _now()
    assignments = sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(key), sql.Placeholder())
        for key in patient_values
    )
    statement = sql.SQL("UPDATE patients SET {} WHERE id = {} RETURNING *").format(
        assignments,
        sql.Placeholder(),
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(statement, (*patient_values.values(), patient_id))
            return cursor.fetchone()


def update_workflow(patient_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    """Persist stage notes and translate the API's stage field for storage."""
    safe_values = {
        "workflow_stage" if key == "stage" else key: value
        for key, value in values.items()
        if key == "stage" or key in WORKFLOW_COLUMNS
    }
    return update_patient(patient_id, safe_values)


def create_treatment(patient_id: str, values: dict[str, Any]) -> dict[str, Any]:
    """Save a treatment entry and update its patient's modified timestamp."""
    treatment_values = {key: value for key, value in values.items() if key in TREATMENT_COLUMNS}
    if "treatment_date" in treatment_values:
        treatment_values["treatment_date"] = _date_value(treatment_values["treatment_date"])
    treatment = {
        "id": str(uuid4()),
        "patient_id": patient_id,
        **treatment_values,
        "created_at": _now(),
    }
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT id FROM patients WHERE id = %s", (patient_id,))
            if cursor.fetchone() is None:
                raise ValueError("Patient does not exist")
            columns = list(treatment)
            statement = sql.SQL("INSERT INTO treatments ({}) VALUES ({}) RETURNING *").format(
                sql.SQL(", ").join(sql.Identifier(column) for column in columns),
                sql.SQL(", ").join(sql.Placeholder() for _ in columns),
            )
            cursor.execute(statement, tuple(treatment.values()))
            result = cursor.fetchone()
            if result is None:
                raise RuntimeError("PostgreSQL did not return the inserted treatment")
            cursor.execute(
                "UPDATE patients SET updated_at = %s WHERE id = %s",
                (_now(), patient_id),
            )
            return result


def list_treatments(patient_id: str) -> list[dict[str, Any]]:
    """Return a patient's newest treatment entries for the record and print view."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT * FROM treatments
                WHERE patient_id = %s
                ORDER BY treatment_date DESC, created_at DESC
                """,
                (patient_id,),
            )
            return list(cursor.fetchall())
