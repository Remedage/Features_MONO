"""PostgreSQL storage for stock items, drug batches, equipment assets, and the movement ledger."""

from __future__ import annotations

import os
from contextvars import ContextVar
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, cast
from uuid import UUID, uuid4

import psycopg
from dotenv import load_dotenv
from psycopg import sql
from psycopg.rows import dict_row


load_dotenv(Path(__file__).with_name(".env"), override=False)

_request_hospital_id: ContextVar[UUID | None] = ContextVar("stock_request_hospital_id", default=None)


def set_request_hospital(hospital_id: UUID | None):
    """Bind database row-level security to the hospital authorized for this request."""
    return _request_hospital_id.set(hospital_id)


def reset_request_hospital(token) -> None:
    _request_hospital_id.reset(token)


def _require_hospital_context() -> UUID:
    hospital_id = _request_hospital_id.get()
    if hospital_id is None:
        raise RuntimeError("A platform-authorized hospital context is required for stock data.")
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


def _dec(value: Any) -> Decimal | None:
    return None if value is None else Decimal(str(value))


ITEM_SELECT = """
    SELECT i.*,
        CASE i.kind
            WHEN 'product' THEN (
                SELECT COALESCE(SUM(m.quantity), 0) FROM stock_movements m WHERE m.item_id = i.id
            )
            WHEN 'drug' THEN (
                SELECT COALESCE(SUM(b.quantity_on_hand), 0) FROM drug_batches b WHERE b.item_id = i.id
            )
            ELSE (
                SELECT COUNT(a.id) FROM equipment_assets a
                WHERE a.item_id = i.id AND a.status = 'in_service'
            )
        END AS on_hand,
        (SELECT COUNT(a.id) FROM equipment_assets a WHERE a.item_id = i.id AND a.status <> 'retired') AS total_units
    FROM stock_items i
"""


def _item_json(row: dict[str, Any]) -> dict[str, Any]:
    return {
        **{k: (str(v) if isinstance(v, UUID) else v.isoformat() if isinstance(v, (datetime, date)) else float(v) if isinstance(v, Decimal) else v) for k, v in row.items() if k not in {"on_hand", "total_units"}},
        "on_hand": float(row["on_hand"] or 0),
        "total_units": int(row["total_units"] or 0),
    }


def list_items(kind: str | None, search: str | None, include_inactive: bool) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if kind:
        clauses.append("i.kind = %s")
        params.append(kind)
    if not include_inactive:
        clauses.append("i.is_active")
    if search and search.strip():
        clauses.append("(strpos(LOWER(i.name), LOWER(%s)) > 0 OR strpos(LOWER(COALESCE(i.sku, '')), LOWER(%s)) > 0 OR strpos(LOWER(COALESCE(i.category, '')), LOWER(%s)) > 0)")
        term = search.strip()
        params.extend([term, term, term])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"{ITEM_SELECT} {where} ORDER BY i.kind, LOWER(i.name) LIMIT 500",
                tuple(params),
            )
            return [_item_json(row) for row in cursor.fetchall()]


def get_item(item_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(f"{ITEM_SELECT} WHERE i.id = %s", (item_id,))
            row = cursor.fetchone()
            return _item_json(row) if row else None


def create_item(values: dict[str, Any]) -> dict[str, Any]:
    hospital_id = _require_hospital_context()
    record = {
        "id": str(uuid4()),
        "hospital_id": hospital_id,
        "kind": values["kind"],
        "name": values["name"].strip(),
        "sku": values.get("sku") or None,
        "category": values.get("category") or None,
        "unit": values.get("unit") or None,
        "reorder_level": values.get("reorder_level"),
        "notes": values.get("notes") or None,
        "is_active": values.get("is_active", True),
        "created_at": _now(),
        "updated_at": _now(),
    }
    columns = list(record)
    statement = sql.SQL("INSERT INTO stock_items ({}) VALUES ({}) RETURNING id").format(
        sql.SQL(", ").join(sql.Identifier(column) for column in columns),
        sql.SQL(", ").join(sql.Placeholder() for _ in columns),
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            try:
                cursor.execute(statement, tuple(record.values()))
            except psycopg.errors.UniqueViolation as error:
                raise ValueError("An item with this SKU already exists for this hospital.") from error
            row_id = cursor.fetchone()["id"]
    item = get_item(str(row_id))
    if item is None:
        raise RuntimeError("Created stock item could not be loaded")
    return item


def update_item(item_id: str, values: dict[str, Any]) -> dict[str, Any] | None:
    allowed = {"name", "sku", "category", "unit", "reorder_level", "notes", "is_active"}
    updates = {key: value for key, value in values.items() if key in allowed and value is not None}
    if "name" in updates:
        updates["name"] = updates["name"].strip()
    if not updates:
        return get_item(item_id)
    updates["updated_at"] = _now()
    assignments = sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(key), sql.Placeholder()) for key in updates
    )
    statement = sql.SQL("UPDATE stock_items SET {} WHERE id = {} RETURNING id").format(
        assignments, sql.Placeholder()
    )
    with _connect() as connection:
        with connection.cursor() as cursor:
            try:
                cursor.execute(statement, (*updates.values(), item_id))
            except psycopg.errors.UniqueViolation as error:
                raise ValueError("An item with this SKU already exists for this hospital.") from error
            row = cursor.fetchone()
    return get_item(item_id) if row else None


def list_batches(item_id: str | None, expiring_within_days: int | None) -> list[dict[str, Any]]:
    clauses = ["b.quantity_on_hand > 0"]
    params: list[Any] = []
    if item_id:
        clauses.append("b.item_id = %s")
        params.append(item_id)
    if expiring_within_days is not None:
        clauses.append("b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + %s")
        params.append(expiring_within_days)
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"""
                SELECT b.*, i.name AS item_name, i.sku AS item_sku, i.unit AS item_unit
                FROM drug_batches b
                JOIN stock_items i ON i.id = b.item_id
                WHERE {' AND '.join(clauses)}
                ORDER BY b.expiry_date ASC NULLS LAST, b.received_at
                LIMIT 500
                """,
                tuple(params),
            )
            return [
                {**{k: (str(v) if isinstance(v, UUID) else v.isoformat() if isinstance(v, (datetime, date)) else float(v) if isinstance(v, Decimal) else v) for k, v in row.items()},}
                for row in cursor.fetchall()
            ]


def list_assets(status: str | None, item_id: str | None) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if status:
        clauses.append("a.status = %s")
        params.append(status)
    if item_id:
        clauses.append("a.item_id = %s")
        params.append(item_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"""
                SELECT a.*, i.name AS item_name, i.sku AS item_sku, i.unit AS item_unit
                FROM equipment_assets a
                JOIN stock_items i ON i.id = a.item_id
                {where}
                ORDER BY i.name, a.serial_number NULLS LAST, a.created_at DESC
                LIMIT 1000
                """,
                tuple(params),
            )
            return [
                {**{k: (str(v) if isinstance(v, UUID) else v.isoformat() if isinstance(v, (datetime, date)) else v) for k, v in row.items()},}
                for row in cursor.fetchall()
            ]


def get_asset(asset_id: str) -> dict[str, Any] | None:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT * FROM equipment_assets WHERE id = %s",
                (asset_id,),
            )
            row = cursor.fetchone()
            if row is None:
                return None
            return {**{k: (str(v) if isinstance(v, UUID) else v.isoformat() if isinstance(v, (datetime, date)) else v) for k, v in row.items()},}


def _insert_movement(
    cursor,
    *,
    item_id: str,
    movement_type: str,
    quantity,
    actor_id: UUID,
    actor_name: str | None,
    batch_id: str | None = None,
    asset_id: str | None = None,
    reason: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    cursor.execute(
        """
        INSERT INTO stock_movements
            (hospital_id, item_id, movement_type, quantity, batch_id, asset_id, reason, note, actor_user_id, actor_name)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING *
        """,
        (
            _require_hospital_context(),
            item_id,
            movement_type,
            quantity,
            batch_id,
            asset_id,
            reason,
            note,
            actor_id,
            actor_name,
        ),
    )
    row = cursor.fetchone()
    return {**{k: (str(v) if isinstance(v, UUID) else v.isoformat() if isinstance(v, (datetime, date)) else float(v) if isinstance(v, Decimal) else v) for k, v in row.items()},}


def _product_on_hand(cursor, item_id: str):
    cursor.execute(
        "SELECT COALESCE(SUM(quantity), 0) AS on_hand FROM stock_movements WHERE item_id = %s",
        (item_id,),
    )
    return cursor.fetchone()["on_hand"] or Decimal(0)


def receive_stock(
    *,
    item: dict[str, Any],
    quantity,
    actor_id: UUID,
    actor_name: str | None,
    batch_number: str | None = None,
    expiry_date: date | None = None,
    unit_cost=None,
    note: str | None = None,
) -> dict[str, Any]:
    """Receive stock for a product or drug; drugs require/merge a batch record."""
    quantity = Decimal(str(quantity))
    if quantity <= 0:
        raise ValueError("Receive quantity must be greater than zero.")
    hospital_id = _require_hospital_context()
    batch_id = None
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                if item["kind"] == "drug":
                    if not batch_number:
                        raise ValueError("Drug receipts require a batch number.")
                    cursor.execute(
                        """
                        INSERT INTO drug_batches
                            (hospital_id, item_id, batch_number, expiry_date, quantity_on_hand, unit_cost, created_by_user_id)
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (hospital_id, item_id, batch_number) DO UPDATE SET
                            quantity_on_hand = drug_batches.quantity_on_hand + EXCLUDED.quantity_on_hand,
                            expiry_date = COALESCE(EXCLUDED.expiry_date, drug_batches.expiry_date),
                            unit_cost = COALESCE(EXCLUDED.unit_cost, drug_batches.unit_cost),
                            received_at = now()
                        RETURNING id
                        """,
                        (hospital_id, item["id"], batch_number.strip(), expiry_date, quantity, unit_cost, actor_id),
                    )
                    batch_id = str(cursor.fetchone()["id"])
                movement = _insert_movement(
                    cursor,
                    item_id=item["id"],
                    movement_type="receive",
                    quantity=quantity,
                    actor_id=actor_id,
                    actor_name=actor_name,
                    batch_id=batch_id,
                    note=note,
                )
    return {"movement": movement, "batch_id": batch_id}


def issue_stock(
    *,
    item: dict[str, Any],
    quantity,
    actor_id: UUID,
    actor_name: str | None,
    batch_id: str | None = None,
    note: str | None = None,
) -> list[dict[str, Any]]:
    """Issue stock for a product or drug. Drugs consume batches first-expiry-first-out."""
    quantity = Decimal(str(quantity))
    if quantity <= 0:
        raise ValueError("Issue quantity must be greater than zero.")
    if item["kind"] == "equipment":
        raise ValueError("Equipment is tracked as individual assets, not quantities.")
    movements: list[dict[str, Any]] = []
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                if item["kind"] == "drug":
                    if batch_id:
                        cursor.execute(
                            "SELECT id, quantity_on_hand, expiry_date FROM drug_batches WHERE id = %s AND item_id = %s FOR UPDATE",
                            (batch_id, item["id"]),
                        )
                        batch = cursor.fetchone()
                        if batch is None:
                            raise ValueError("Batch not found for this item.")
                        if batch["expiry_date"] is not None and batch["expiry_date"] < date.today():
                            raise ValueError("Cannot issue from an expired batch.")
                        batches = [(batch["id"], batch["quantity_on_hand"])]
                    else:
                        cursor.execute(
                            """
                            SELECT id, quantity_on_hand FROM drug_batches
                            WHERE item_id = %s AND quantity_on_hand > 0
                              AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
                            ORDER BY expiry_date ASC NULLS LAST, received_at
                            FOR UPDATE
                            """,
                            (item["id"],),
                        )
                        batches = [(row["id"], row["quantity_on_hand"]) for row in cursor.fetchall()]
                    remaining = quantity
                    for bid, available in batches:
                        if remaining <= 0:
                            break
                        take = min(remaining, available)
                        cursor.execute(
                            "UPDATE drug_batches SET quantity_on_hand = quantity_on_hand - %s WHERE id = %s",
                            (take, bid),
                        )
                        movements.append(
                            _insert_movement(
                                cursor,
                                item_id=item["id"],
                                movement_type="issue",
                                quantity=-take,
                                actor_id=actor_id,
                                actor_name=actor_name,
                                batch_id=bid,
                                note=note,
                            )
                        )
                        remaining -= take
                    if remaining > 0:
                        raise ValueError("Insufficient stock to issue the requested quantity.")
                else:
                    on_hand = _product_on_hand(cursor, item["id"])
                    if on_hand < quantity:
                        raise ValueError("Insufficient stock to issue the requested quantity.")
                    movements.append(
                        _insert_movement(
                            cursor,
                            item_id=item["id"],
                            movement_type="issue",
                            quantity=-quantity,
                            actor_id=actor_id,
                            actor_name=actor_name,
                            note=note,
                        )
                    )
    return movements


def adjust_stock(
    *,
    item: dict[str, Any],
    delta,
    actor_id: UUID,
    actor_name: str | None,
    reason: str,
    batch_id: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    """Apply a signed stock correction. Negative deltas for drugs are write-offs."""
    delta = Decimal(str(delta))
    if delta == 0:
        raise ValueError("Adjustment quantity cannot be zero.")
    if not reason or not reason.strip():
        raise ValueError("A reason is required for stock adjustments.")
    if item["kind"] == "equipment":
        raise ValueError("Equipment stock is adjusted through asset status changes.")
    movement_type = "write_off" if delta < 0 else "adjust"
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                if item["kind"] == "drug":
                    if not batch_id:
                        raise ValueError("Drug adjustments require a batch.")
                    cursor.execute(
                        "SELECT id, quantity_on_hand FROM drug_batches WHERE id = %s AND item_id = %s FOR UPDATE",
                        (batch_id, item["id"]),
                    )
                    batch = cursor.fetchone()
                    if batch is None:
                        raise ValueError("Batch not found for this item.")
                    if batch["quantity_on_hand"] + delta < 0:
                        raise ValueError("Adjustment would make the batch quantity negative.")
                    cursor.execute(
                        "UPDATE drug_batches SET quantity_on_hand = quantity_on_hand + %s WHERE id = %s",
                        (delta, batch_id),
                    )
                else:
                    on_hand = _product_on_hand(cursor, item["id"])
                    if on_hand + delta < 0:
                        raise ValueError("Adjustment would make stock negative.")
                movement = _insert_movement(
                    cursor,
                    item_id=item["id"],
                    movement_type=movement_type,
                    quantity=delta,
                    actor_id=actor_id,
                    actor_name=actor_name,
                    batch_id=batch_id,
                    reason=reason.strip(),
                    note=note,
                )
    return movement


def create_asset(
    *,
    item: dict[str, Any],
    actor_id: UUID,
    actor_name: str | None,
    serial_number: str | None = None,
    status: str = "in_service",
    location: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    if item["kind"] != "equipment":
        raise ValueError("Assets can only be registered for equipment items.")
    hospital_id = _require_hospital_context()
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    INSERT INTO equipment_assets
                        (hospital_id, item_id, serial_number, status, location, notes, created_by_user_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (hospital_id, item["id"], (serial_number or "").strip() or None, status, location, notes, actor_id),
                )
                asset_id = str(cursor.fetchone()["id"])
                _insert_movement(
                    cursor,
                    item_id=item["id"],
                    movement_type="receive",
                    quantity=1,
                    actor_id=actor_id,
                    actor_name=actor_name,
                    asset_id=asset_id,
                    note=notes,
                )
    asset = get_asset(asset_id)
    if asset is None:
        raise RuntimeError("Created equipment asset could not be loaded")
    return asset


def update_asset(asset_id: str, values: dict[str, Any], actor_id: UUID, actor_name: str | None) -> dict[str, Any] | None:
    allowed = {"status", "location", "last_maintenance_at", "next_maintenance_due", "notes"}
    updates = {key: value for key, value in values.items() if key in allowed}
    current = get_asset(asset_id)
    if current is None:
        return None
    if "status" in updates and updates["status"] not in {"in_service", "maintenance", "retired"}:
        raise ValueError("Invalid equipment status.")
    status_changed = "status" in updates and updates["status"] != current["status"]
    if not updates:
        return current
    if "last_maintenance_at" in updates and updates["last_maintenance_at"] is not None:
        pass
    updates["updated_at"] = _now()
    assignments = sql.SQL(", ").join(
        sql.SQL("{} = {}").format(sql.Identifier(key), sql.Placeholder()) for key in updates
    )
    statement = sql.SQL("UPDATE equipment_assets SET {} WHERE id = {} RETURNING id").format(
        assignments, sql.Placeholder()
    )
    with _connect() as connection:
        with connection.transaction():
            with connection.cursor() as cursor:
                cursor.execute(statement, (*updates.values(), asset_id))
                if cursor.fetchone() is None:
                    return None
                if status_changed:
                    _insert_movement(
                        cursor,
                        item_id=current["item_id"],
                        movement_type="adjust",
                        quantity=0,
                        actor_id=actor_id,
                        actor_name=actor_name,
                        asset_id=asset_id,
                        reason=f"status: {current['status']} → {updates['status']}",
                    )
    return get_asset(asset_id)


def list_movements(item_id: str | None, limit: int) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if item_id:
        clauses.append("m.item_id = %s")
        params.append(item_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(limit)
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute(
                f"""
                SELECT m.*, i.name AS item_name, i.kind AS item_kind, i.unit AS item_unit,
                       b.batch_number, a.serial_number
                FROM stock_movements m
                JOIN stock_items i ON i.id = m.item_id
                LEFT JOIN drug_batches b ON b.id = m.batch_id
                LEFT JOIN equipment_assets a ON a.id = m.asset_id
                {where}
                ORDER BY m.created_at DESC
                LIMIT %s
                """,
                tuple(params),
            )
            return [
                {**{k: (str(v) if isinstance(v, UUID) else v.isoformat() if isinstance(v, (datetime, date)) else float(v) if isinstance(v, Decimal) else v) for k, v in row.items()},}
                for row in cursor.fetchall()
            ]


def stock_summary() -> dict[str, Any]:
    with _connect() as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE kind = 'product') AS products, COUNT(*) FILTER (WHERE kind = 'drug') AS drugs, COUNT(*) FILTER (WHERE kind = 'equipment') AS equipment FROM stock_items WHERE is_active")
            counts = cursor.fetchone()
            cursor.execute(
                """
                SELECT COUNT(*) AS low_stock FROM stock_items i
                WHERE i.is_active AND i.kind = 'product' AND i.reorder_level IS NOT NULL
                  AND (SELECT COALESCE(SUM(m.quantity), 0) FROM stock_movements m WHERE m.item_id = i.id) <= i.reorder_level
                """
            )
            low_stock = cursor.fetchone()["low_stock"]
            cursor.execute(
                """
                SELECT COUNT(*) AS expiring FROM drug_batches b
                WHERE b.quantity_on_hand > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + 30
                """
            )
            expiring = cursor.fetchone()["expiring"]
            cursor.execute("SELECT COUNT(*) FILTER (WHERE status = 'in_service') AS in_service, COUNT(*) FILTER (WHERE status = 'maintenance') AS maintenance, COUNT(*) FILTER (WHERE status = 'retired') AS retired FROM equipment_assets")
            equipment = cursor.fetchone()
    return {
        "items": {"total": counts["total"], "products": counts["products"], "drugs": counts["drugs"], "equipment": counts["equipment"]},
        "low_stock_products": low_stock,
        "expiring_batches_30d": expiring,
        "equipment": {"in_service": equipment["in_service"], "maintenance": equipment["maintenance"], "retired": equipment["retired"]},
    }
