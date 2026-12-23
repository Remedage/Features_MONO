"""PostgreSQL storage for patients, treatments, and patient documents."""

from __future__ import annotations

import os
from contextvars import ContextVar
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, cast
from uuid import uuid4
from uuid import UUID

import psycopg
from dotenv import load_dotenv
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb


load_dotenv(Path(__file__).with_name(".env"), override=False)

_request_hospital_id: ContextVar[UUID | None] = ContextVar("ptmanage_request_hospital_id", default=None)


def set_request_hospital(hospital_id: UUID | None):
    """Bind database row-level security to the hospital authorized for this request."""
    return _request_hospital_id.set(hospital_id)


def reset_request_hospital(token) -> None:
    _request_hospital_id.reset(token)


def _require_hospital_context() -> UUID:
    hospital_id = _request_hospital_id.get()
    if hospital_id is None:
        raise RuntimeError("A platform-authorized hospital context is required for patient data.")
    return hospital_id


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
    connection = cast(
        psycopg.Connection[dict[str, Any]],
        psycopg.connect(database_url, row_factory=dict_row),  # pyright: ignore[reportArgumentType]
    )
    hospital_id = _request_hospital_id.get()
    if hospital_id is not None:
        connection.execute("SELECT set_config('app.hospital_id', %s, true)", (str(hospital_id),))
    return connection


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
        "hospital_id": _require_hospital_context(),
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


def list_patient_references(limit: int, offset: int) -> list[dict[str, str]]:
    """Return only stable IDs and display names for the authorized hospital."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT id, trim(first_name || ' ' || last_name) AS display_name
                FROM patients
                ORDER BY created_at, id
                LIMIT %s OFFSET %s
                """,
                (limit, offset),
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
        "hospital_id": _require_hospital_context(),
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


def list_patient_documents(patient_id: str) -> list[dict[str, Any]]:
    """List one patient's document instances under the current hospital RLS context."""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT * FROM patient_documents WHERE patient_id = %s ORDER BY updated_at DESC, id DESC",
                (patient_id,),
            )
            return list(cursor.fetchall())


def get_patient_document(document_id: str, patient_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT * FROM patient_documents WHERE id = %s AND patient_id = %s",
                (document_id, patient_id),
            )
            return cursor.fetchone()


def create_patient_document(
    *,
    patient_id: str,
    flow_id: str,
    flow_version: int,
    content_snapshot: dict[str, Any],
    user_id: UUID,
    supersedes_id: str | None = None,
    version: int = 1,
) -> dict[str, Any] | None:
    hospital_id = _require_hospital_context()
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT id FROM patients WHERE id = %s", (patient_id,))
            if cursor.fetchone() is None:
                return None
            cursor.execute(
                """
                INSERT INTO patient_documents (
                    hospital_id, patient_id, meddocs_flow_id, meddocs_flow_version,
                    content_snapshot, status, version, created_by_user_id,
                    updated_by_user_id, supersedes_id, created_at, updated_at
                ) VALUES (%s, %s, %s, %s, %s, 'draft', %s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (
                    hospital_id,
                    patient_id,
                    flow_id,
                    flow_version,
                    Jsonb(content_snapshot),
                    version,
                    user_id,
                    user_id,
                    supersedes_id,
                    _now(),
                    _now(),
                ),
            )
            return cursor.fetchone()


def update_patient_document(
    document_id: str,
    patient_id: str,
    content_snapshot: dict[str, Any],
    user_id: UUID,
) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE patient_documents
                SET content_snapshot = %s, updated_by_user_id = %s,
                    version = version + 1, updated_at = %s
                WHERE id = %s AND patient_id = %s AND status = 'draft'
                RETURNING *
                """,
                (Jsonb(content_snapshot), user_id, _now(), document_id, patient_id),
            )
            return cursor.fetchone()


def finalize_patient_document(document_id: str, patient_id: str, user_id: UUID) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE patient_documents
                SET status = 'final', updated_by_user_id = %s, updated_at = %s
                WHERE id = %s AND patient_id = %s AND status = 'draft'
                RETURNING *
                """,
                (user_id, _now(), document_id, patient_id),
            )
            return cursor.fetchone()


def archive_patient_document(document_id: str, patient_id: str, user_id: UUID) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE patient_documents
                SET status = 'archived', archived_at = %s,
                    updated_by_user_id = %s, updated_at = %s
                WHERE id = %s AND patient_id = %s AND status <> 'archived'
                RETURNING *
                """,
                (_now(), user_id, _now(), document_id, patient_id),
            )
            return cursor.fetchone()
