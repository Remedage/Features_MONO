"""Request and response models for the lab report API."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


OrderStatus = Literal["ordered", "collected", "resulted", "cancelled"]
OrderPriority = Literal["routine", "urgent", "stat"]


class LabTestCreate(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    category: str | None = Field(default=None, max_length=120)
    unit: str | None = Field(default=None, max_length=40)
    reference_low: Decimal | None = None
    reference_high: Decimal | None = None
    notes: str | None = Field(default=None, max_length=4000)
    is_active: bool = True


class LabTestUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=40)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    category: str | None = Field(default=None, max_length=120)
    unit: str | None = Field(default=None, max_length=40)
    reference_low: Decimal | None = None
    reference_high: Decimal | None = None
    notes: str | None = Field(default=None, max_length=4000)
    is_active: bool | None = None


class OrderCreate(BaseModel):
    patient_id: UUID
    priority: OrderPriority = "routine"
    clinical_notes: str | None = Field(default=None, max_length=4000)
    items: list[UUID] = Field(min_length=1, max_length=100)


class OrderUpdate(BaseModel):
    status: OrderStatus | None = None
    priority: OrderPriority | None = None
    clinical_notes: str | None = Field(default=None, max_length=4000)


class ResultRequest(BaseModel):
    result_value: str = Field(min_length=1, max_length=500)
    is_abnormal: bool | None = None
    note: str | None = Field(default=None, max_length=2000)


ReportTemplateSource = Literal["system", "custom"]
DocumentStatus = Literal["draft", "final"]


class LabDocumentCreate(BaseModel):
    """A lab report document composed from a MedDocs template for one order."""

    template_source: ReportTemplateSource
    template_id: str = Field(min_length=1, max_length=100)
    template_slug: str | None = Field(default=None, max_length=100)
    template_title: str = Field(min_length=1, max_length=160)
    template_version: int | None = Field(default=None, ge=1)
    title: str = Field(min_length=1, max_length=160)
    content: dict[str, Any]


class LabDocumentUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    content: dict[str, Any] | None = None
