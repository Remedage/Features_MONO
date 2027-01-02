"""PostgreSQL storage for lab patients, test catalog, orders, and results."""

from __future__ import annotations

import json
import os
from contextvars import ContextVar
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, cast
from uuid import UUID, uuid4

import psycopg
from dotenv import load_dotenv
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb


load_dotenv(Path(__file__).with_name(".env"), override=False)

_request_hospital_id: ContextVar[UUID | None] = ContextVar("lab_report_request_hospital_id", default=None)


def set_request_hospital(hospital_id: UUID | None):
    """Bind database row-level security to the hospital authorized for this request."""
    return _request_hospital_id.set(hospital_id)


def reset_request_hospital(token) -> None:
    _request_hospital_id.reset(token)


def _require_hospital_context() -> UUID:
    hospital_id = _request_hospital_id.get()
    if hospital_id is None:
        raise RuntimeError("A platform-authorized hospital context is required for lab report data.")
    return hospital_id


def _connect() -> psycopg.Connection[dict[str, Any]]:
    database_url = os.getenv("DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("DATABASE_URL must be configured")
    connection = cast(
        psycopg.Connection[dict[str, Any]],
        psycopg.connect(database_url, row_factory=dict_row),  # pyright: ignore[reportArgumentType]
    )
    hospital_id = _request_hospital_id.get()
    if hospital_id is not None:
        connection.execute("SELECT set_config('app.hospital_id', %s, true)", (str(hospital_id),))
    return connection


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _serialize(value: Any) -> Any:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value


def _row_json(row: dict[str, Any]) -> dict[str, Any]:
    return {key: _serialize(value) for key, value in row.items()}


# --- Patient references (synced from PtManage; never matched by name) ---


def list_patients(search: str | None) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if search and search.strip():
        clauses.append("strpos(LOWER(p.display_name), LOWER(%s)) > 0")
        params.append(search.strip())
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"""
                SELECT p.id, p.display_name, p.created_at, p.updated_at,
                       (SELECT pi.external_id FROM lab_patient_identifiers pi
                        WHERE pi.patient_id = p.id AND pi.source_id = 'ptmanage'
                        ORDER BY pi.created_at LIMIT 1) AS ptmanage_patient_id
                FROM lab_patients p
                {where}
                ORDER BY LOWER(p.display_name), p.id
                LIMIT 500
                """,
                tuple(params),
            )
            return [_row_json(row) for row in cursor.fetchall()]


def get_patient(patient_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM lab_patients WHERE id = %s", (patient_id,))
            row = cursor.fetchone()
            return _row_json(row) if row else None


def import_patient_references(records: list[dict[str, str]], source_id: str = "ptmanage") -> dict[str, int]:
    """Upsert minimal patient references keyed by hospital, source ID, and external ID."""
    hospital_id = _require_hospital_context()
    created = updated = unchanged = 0
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                for record in records:
                    external_id = record["id"].strip()
                    display_name = record["display_name"].strip()
                    if not external_id or not display_name:
                        raise ValueError("PtManage returned an incomplete patient reference.")
                    cursor.execute(
                        """
                        SELECT pi.id, pi.patient_id, p.display_name
                        FROM lab_patient_identifiers pi
                        JOIN lab_patients p ON p.id = pi.patient_id
                        WHERE pi.source_id = %s AND pi.external_id = %s
                        FOR UPDATE OF pi, p
                        """,
                        (source_id, external_id),
                    )
                    match = cursor.fetchone()
                    if match is not None:
                        if match["display_name"] != display_name:
                            cursor.execute(
                                "UPDATE lab_patients SET display_name = %s, updated_at = now() WHERE id = %s",
                                (display_name, match["patient_id"]),
                            )
                            updated += 1
                        else:
                            unchanged += 1
                        continue
                    patient_id = uuid4()
                    cursor.execute(
                        "INSERT INTO lab_patients (id, hospital_id, display_name) VALUES (%s, %s, %s)",
                        (patient_id, hospital_id, display_name),
                    )
                    cursor.execute(
                        """
                        INSERT INTO lab_patient_identifiers (hospital_id, patient_id, source_id, external_id)
                        VALUES (%s, %s, %s, %s)
                        """,
                        (hospital_id, patient_id, source_id, external_id),
                    )
                    created += 1
    return {"created": created, "updated": updated, "unchanged": unchanged}


# --- Test catalog ---


def list_tests(search: str | None, include_inactive: bool) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if not include_inactive:
        clauses.append("t.is_active")
    if search and search.strip():
        clauses.append("(strpos(LOWER(t.name), LOWER(%s)) > 0 OR strpos(LOWER(t.code), LOWER(%s)) > 0 OR strpos(LOWER(COALESCE(t.category, '')), LOWER(%s)) > 0)")
        term = search.strip()
        params.extend([term, term, term])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"SELECT t.* FROM lab_tests t {where} ORDER BY t.category NULLS LAST, LOWER(t.name), t.code LIMIT 500",
                tuple(params),
            )
            return [_row_json(row) for row in cursor.fetchall()]


def get_test(test_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT * FROM lab_tests WHERE id = %s", (test_id,))
            row = cursor.fetchone()
            return _row_json(row) if row else None


def create_test(values: dict[str, Any]) -> dict[str, Any]:
    hospital_id = _require_hospital_context()
    record = {
        "id": str(uuid4()),
        "hospital_id": hospital_id,
        "code": values["code"].strip(),
        "name": values["name"].strip(),
        "category": values.get("category") or None,
        "unit": values.get("unit") or None,
        "reference_low": values.get("reference_low"),
        "reference_high": values.get("reference_high"),
        "notes": values.get("notes") or None,
        "is_active": values.get("is_active", True),
        "created_at": _now(),
        "updated_at": _now(),
    }
    columns = list(record)
    statement = sql.SQL("INSERT INTO lab_tests ({}) VALUES ({}) RETURNING id").format(
        sql.SQL(", ").join(sql.Identifier(column) for column in columns),
        sql.SQL(", ").join(sql.Placeholder() for _ in columns),
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            try:
                cursor.execute(statement, tuple(record.values()))
            except psycopg.errors.UniqueViolation as error:
                raise ValueError("A test with this code already exists for this hospital.") from error
            row_id = cursor.fetchone()["id"]
    test = get_test(str(row_id))
    if test is None:
        raise RuntimeError("Created lab test could not be loaded")
    return test


def update_test(test_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    allowed = {"code", "name", "category", "unit", "reference_low", "reference_high", "notes", "is_active"}
    updates = {key: value for key, value in values.items() if key in allowed and value is not None}
    for key in ("code", "name"):
        if key in updates:
            updates[key] = updates[key].strip()
    if not updates:
        return get_test(test_id)
    updates["updated_at"] = _now()
    assignments = sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(key), sql.Placeholder()) for key in updates
    )
    statement = sql.SQL("UPDATE lab_tests SET {} WHERE id = {}").format(
        assignments, sql.Placeholder()
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            try:
                cursor.execute(statement, (*updates.values(), test_id))
            except psycopg.errors.UniqueViolation as error:
                raise ValueError("A test with this code already exists for this hospital.") from error
    return get_test(test_id)


# --- Orders and results ---


ORDER_SELECT = """
    SELECT o.*,
           p.display_name AS patient_display_name,
           (SELECT COUNT(*) FROM lab_order_items i WHERE i.order_id = o.id) AS item_count,
           (SELECT COUNT(*) FROM lab_order_items i WHERE i.order_id = o.id AND i.status = 'resulted') AS resulted_count
    FROM lab_orders o
    JOIN lab_patients p ON p.id = o.patient_id
"""


def _order_json(row: dict[str, Any]) -> dict[str, Any]:
    return _row_json(row)


def list_orders(status_filter: str | None, patient_id: str | None) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if status_filter:
        clauses.append("o.status = %s")
        params.append(status_filter)
    if patient_id:
        clauses.append("o.patient_id = %s")
        params.append(patient_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"{ORDER_SELECT} {where} ORDER BY o.created_at DESC LIMIT 300",
                tuple(params),
            )
            return [_order_json(row) for row in cursor.fetchall()]


def get_order(order_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(f"{ORDER_SELECT} WHERE o.id = %s", (order_id,))
            order = cursor.fetchone()
            if order is None:
                return None
            cursor.execute(
                """
                SELECT i.*, t.code AS test_code, t.name AS test_name, t.unit AS test_unit,
                       t.reference_low, t.reference_high, t.category AS test_category
                FROM lab_order_items i
                JOIN lab_tests t ON t.id = i.test_id
                WHERE i.order_id = %s
                ORDER BY t.category NULLS LAST, LOWER(t.name), t.code
                """,
                (order_id,),
            )
            items = [_row_json(row) for row in cursor.fetchall()]
            return {"order": _order_json(order), "items": items}


def create_order(
    *,
    patient_id: str,
    priority: str,
    clinical_notes: str | None,
    test_ids: list[str],
    actor_id: UUID,
    actor_name: str | None,
) -> dict[str, Any]:
    hospital_id = _require_hospital_context()
    unique_test_ids = list(dict.fromkeys(test_ids))
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute("SELECT id FROM lab_patients WHERE id = %s", (patient_id,))
                if cursor.fetchone() is None:
                    raise ValueError("Patient not found for this hospital.")
                cursor.execute(
                    "SELECT id FROM lab_tests WHERE id = ANY(%s::uuid[]) AND is_active",
                    (unique_test_ids,),
                )
                found = {str(row["id"]) for row in cursor.fetchall()}
                if found != set(unique_test_ids):
                    raise ValueError("One or more selected tests are not available for this hospital.")
                order_id = uuid4()
                cursor.execute(
                    """
                    INSERT INTO lab_orders
                        (id, hospital_id, patient_id, status, priority, clinical_notes, ordered_by_user_id, ordered_by_name)
                    VALUES (%s, %s, %s, 'ordered', %s, %s, %s, %s)
                    """,
                    (order_id, hospital_id, patient_id, priority, clinical_notes, actor_id, actor_name),
                )
                for test_id in unique_test_ids:
                    cursor.execute(
                        """
                        INSERT INTO lab_order_items (hospital_id, order_id, test_id)
                        VALUES (%s, %s, %s)
                        """,
                        (hospital_id, order_id, test_id),
                    )
    detail = get_order(str(order_id))
    if detail is None:
        raise RuntimeError("Created lab order could not be loaded")
    return detail


def update_order(order_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    allowed = {"status", "priority", "clinical_notes"}
    updates = {key: value for key, value in values.items() if key in allowed and value is not None}
    if not updates:
        return get_order(order_id)
    updates["updated_at"] = _now()
    if updates.get("status") == "resulted":
        with _connect() as connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT COUNT(*) AS pending FROM lab_order_items WHERE order_id = %s AND status <> 'resulted'",
                    (order_id,),
                )
                if cursor.fetchone()["pending"]:
                    raise ValueError("All order items must have results before the order can be marked resulted.")
    assignments = sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(key), sql.Placeholder()) for key in updates
    )
    statement = sql.SQL("UPDATE lab_orders SET {} WHERE id = {}").format(
        assignments, sql.Placeholder()
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(statement, (*updates.values(), order_id))
            if cursor.rowcount == 0:
                return None
    return get_order(order_id)


def _is_abnormal(result_value: str, reference_low, reference_high) -> bool | None:
    """Flag a numeric result outside the test's reference range when possible."""
    try:
        numeric = Decimal(result_value.strip())
    except (InvalidOperation, ValueError):
        return None
    if reference_low is not None and numeric < Decimal(str(reference_low)):
        return True
    if reference_high is not None and numeric > Decimal(str(reference_high)):
        return True
    return False if (reference_low is not None or reference_high is not None) else None


def record_result(
    *,
    order_id: str,
    item_id: str,
    result_value: str,
    is_abnormal: bool | None,
    note: str | None,
    actor_id: UUID,
    actor_name: str | None,
) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT i.id, i.status AS item_status, o.status AS order_status,
                           t.reference_low, t.reference_high
                    FROM lab_order_items i
                    JOIN lab_orders o ON o.id = i.order_id
                    JOIN lab_tests t ON t.id = i.test_id
                    WHERE i.id = %s AND i.order_id = %s
                    FOR UPDATE OF i, o
                    """,
                    (item_id, order_id),
                )
                row = cursor.fetchone()
                if row is None:
                    return None
                if row["order_status"] == "cancelled":
                    raise ValueError("Cannot record results on a cancelled order.")
                abnormal = is_abnormal if is_abnormal is not None else _is_abnormal(
                    result_value, row["reference_low"], row["reference_high"]
                )
                cursor.execute(
                    """
                    UPDATE lab_order_items
                    SET result_value = %s, is_abnormal = %s, status = 'resulted',
                        note = COALESCE(%s, note),
                        resulted_at = now(), resulted_by_user_id = %s, resulted_by_name = %s
                    WHERE id = %s
                    """,
                    (result_value.strip(), abnormal, note, actor_id, actor_name, item_id),
                )
                cursor.execute(
                    """
                    UPDATE lab_orders SET status = 'resulted', updated_at = now()
                    WHERE id = %s AND status <> 'cancelled'
                      AND NOT EXISTS (
                          SELECT 1 FROM lab_order_items WHERE order_id = %s AND status <> 'resulted'
                      )
                    """,
                    (order_id, order_id),
                )
    return get_order(order_id)


# --- Lab report documents (content snapshots composed from MedDocs templates) ---


def _document_json(row: dict[str, Any]) -> dict[str, Any]:
    record = _row_json(row)
    if isinstance(record.get("content"), str):
        record["content"] = json.loads(record["content"])
    return record


def list_documents(order_id: str | None) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if order_id:
        clauses.append("d.order_id = %s")
        params.append(order_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"""
                SELECT d.*, o.patient_id AS order_patient_id,
                       p.display_name AS patient_display_name
                FROM lab_documents d
                JOIN lab_orders o ON o.id = d.order_id
                JOIN lab_patients p ON p.id = o.patient_id
                {where}
                ORDER BY d.created_at DESC
                LIMIT 300
                """,
                tuple(params),
            )
            return [_document_json(row) for row in cursor.fetchall()]


def get_document(document_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT d.*, p.display_name AS patient_display_name
                FROM lab_documents d
                JOIN lab_patients p ON p.id = d.patient_id
                WHERE d.id = %s
                """,
                (document_id,),
            )
            row = cursor.fetchone()
            return _document_json(row) if row else None


def create_document(values: dict[str, Any], actor_id: UUID, actor_name: str | None) -> dict[str, Any]:
    hospital_id = _require_hospital_context()
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute("SELECT id, patient_id FROM lab_orders WHERE id = %s", (values["order_id"],))
                order = cursor.fetchone()
                if order is None:
                    raise ValueError("Lab order not found for this hospital.")
                record = {
                    "id": str(uuid4()),
                    "hospital_id": hospital_id,
                    "order_id": str(order["id"]),
                    "patient_id": str(order["patient_id"]),
                    "template_source": values["template_source"],
                    "template_id": values["template_id"],
                    "template_slug": values.get("template_slug") or None,
                    "template_title": values["template_title"],
                    "template_version": values.get("template_version"),
                    "title": values["title"],
                    "status": "draft",
                    "content": Jsonb(values["content"]),
                    "created_by_user_id": actor_id,
                    "created_by_name": actor_name,
                    "created_at": _now(),
                    "updated_at": _now(),
                }
                columns = list(record)
                statement = sql.SQL("INSERT INTO lab_documents ({}) VALUES ({}) RETURNING id").format(
                    sql.SQL(", ").join(sql.Identifier(column) for column in columns),
                    sql.SQL(", ").join(sql.Placeholder() for _ in columns),
                )
                cursor.execute(statement, tuple(record.values()))
                row_id = cursor.fetchone()["id"]
    document = get_document(str(row_id))
    if document is None:
        raise RuntimeError("Created lab document could not be loaded")
    return document


def update_document(document_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    """Update a draft document; returns None when missing, the document when unchanged, or raises on final."""
    allowed = {"title", "content"}
    updates = {key: value for key, value in values.items() if key in allowed and value is not None}
    if "content" in updates:
        updates["content"] = Jsonb(updates["content"])
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT status FROM lab_documents WHERE id = %s", (document_id,))
            row = cursor.fetchone()
            if row is None:
                return None
            if row["status"] != "draft":
                raise ValueError("Only a draft lab document can be edited.")
    if not updates:
        return get_document(document_id)
    updates["updated_at"] = _now()
    assignments = sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(key), sql.Placeholder()) for key in updates
    )
    statement = sql.SQL("UPDATE lab_documents SET {} WHERE id = {}").format(
        assignments, sql.Placeholder()
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(statement, (*updates.values(), document_id))
    return get_document(document_id)


def finalize_document(document_id: str, actor_id: UUID) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE lab_documents
                SET status = 'final', finalized_at = now(), finalized_by_user_id = %s, updated_at = now()
                WHERE id = %s AND status = 'draft'
                RETURNING id
                """,
                (actor_id, document_id),
            )
            if cursor.fetchone() is None:
                existing = cursor.execute("SELECT status FROM lab_documents WHERE id = %s", (document_id,)).fetchone()
                if existing is None:
                    return None
                raise ValueError("Only a draft lab document can be finalized.")
    return get_document(document_id)


def orders_summary() -> dict[str, Any]:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE status = 'ordered') AS ordered,
                    COUNT(*) FILTER (WHERE status = 'collected') AS collected,
                    COUNT(*) FILTER (WHERE status = 'resulted') AS resulted,
                    COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
                    COUNT(*) FILTER (WHERE priority IN ('urgent', 'stat') AND status NOT IN ('resulted', 'cancelled')) AS pending_priority
                FROM lab_orders
                """
            )
            row = cursor.fetchone()
            return {
                "total": int(row["total"] or 0),
                "ordered": int(row["ordered"] or 0),
                "collected": int(row["collected"] or 0),
                "resulted": int(row["resulted"] or 0),
                "cancelled": int(row["cancelled"] or 0),
                "pending_priority": int(row["pending_priority"] or 0),
                "tests": int(cursor.execute("SELECT COUNT(*) AS c FROM lab_tests WHERE is_active").fetchone()["c"] or 0),
                "patients": int(cursor.execute("SELECT COUNT(*) AS c FROM lab_patients").fetchone()["c"] or 0),
            }
