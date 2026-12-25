"""Request and response models for the stock management API."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


ItemKind = Literal["product", "drug", "equipment"]
EquipmentStatus = Literal["in_service", "maintenance", "retired"]
MovementType = Literal["receive", "issue", "adjust", "write_off", "return"]


class StockItemCreate(BaseModel):
    kind: ItemKind
    name: str = Field(min_length=1, max_length=200)
    sku: str | None = Field(default=None, max_length=80)
    category: str | None = Field(default=None, max_length=120)
    unit: str | None = Field(default=None, max_length=40)
    reorder_level: Decimal | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=4000)
    is_active: bool = True


class StockItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    sku: str | None = Field(default=None, max_length=80)
    category: str | None = Field(default=None, max_length=120)
    unit: str | None = Field(default=None, max_length=40)
    reorder_level: Decimal | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=4000)
    is_active: bool | None = None


class ReceiveRequest(BaseModel):
    quantity: Decimal = Field(gt=0)
    batch_number: str | None = Field(default=None, max_length=120)
    expiry_date: date | None = None
    unit_cost: Decimal | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=2000)


class IssueRequest(BaseModel):
    quantity: Decimal = Field(gt=0)
    batch_id: UUID | None = None
    note: str | None = Field(default=None, max_length=2000)


class AdjustRequest(BaseModel):
    quantity: Decimal = Field(description="Signed delta; negative values write stock off.")
    reason: str = Field(min_length=2, max_length=500)
    batch_id: UUID | None = None
    note: str | None = Field(default=None, max_length=2000)


class EquipmentAssetCreate(BaseModel):
    item_id: UUID
    serial_number: str | None = Field(default=None, max_length=120)
    status: EquipmentStatus = "in_service"
    location: str | None = Field(default=None, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)


class EquipmentAssetUpdate(BaseModel):
    status: EquipmentStatus | None = None
    location: str | None = Field(default=None, max_length=200)
    last_maintenance_at: datetime | None = None
    next_maintenance_due: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
