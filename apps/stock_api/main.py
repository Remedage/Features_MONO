"""FastAPI routes for hospital stock, drug batch, and equipment management."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from db import (
    adjust_stock,
    reset_request_hospital,
    set_request_hospital,
    create_asset,
    create_item,
    get_asset,
    get_item,
    issue_stock,
    list_assets,
    list_batches,
    list_items,
    list_movements,
    receive_stock,
    stock_summary,
    update_asset,
    update_item,
)
from platform_auth import PlatformIdentity, introspect_request
from schema import (
    AdjustRequest,
    EquipmentAssetCreate,
    EquipmentAssetUpdate,
    IssueRequest,
    ReceiveRequest,
    StockItemCreate,
    StockItemUpdate,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Start the service after its explicitly applied Alembic migration."""
    yield


app = FastAPI(
    title="StockManager API",
    description="Hospital inventory for products, drugs, and equipment with an immutable movement ledger.",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = [
    origin.strip()
    for origin in os.getenv("STOCK_CORS_ORIGINS", "").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "X-Platform-CSRF"],
)


@app.middleware("http")
async def require_platform_access(request: Request, call_next):
    """Gate every stock-data API request on central identity and service access."""
    path = request.url.path
    if request.method == "OPTIONS" or path in {"/", "/api/health"} or not path.startswith("/api/"):
        return await call_next(request)
    identity = await introspect_request(request)
    request.state.platform_identity = identity
    context_token = set_request_hospital(identity.hospital_id)
    try:
        return await call_next(request)
    finally:
        reset_request_hospital(context_token)


def current_user(request: Request) -> PlatformIdentity:
    identity = getattr(request.state, "platform_identity", None)
    if identity is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    return identity


def require_write(request: Request) -> PlatformIdentity:
    identity = current_user(request)
    if not identity.can_write:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your role has read-only access to StockManager.")
    return identity


def _item_or_404(item_id: str) -> dict:
    item = get_item(item_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stock item not found.")
    return item


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok"}


@app.get("/api/stock/summary")
async def summary(request: Request) -> dict:
    current_user(request)
    return stock_summary()


@app.get("/api/stock/items")
async def items(
    request: Request,
    kind: str | None = Query(default=None, pattern="^(product|drug|equipment)$"),
    q: str | None = Query(default=None, max_length=200),
    include_inactive: bool = Query(default=False),
) -> list[dict]:
    current_user(request)
    return list_items(kind, q, include_inactive)


@app.post("/api/stock/items", status_code=status.HTTP_201_CREATED)
async def create_stock_item(request: Request, body: StockItemCreate) -> dict:
    identity = require_write(request)
    try:
        return create_item(body.model_dump())
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error


@app.get("/api/stock/items/{item_id}")
async def item_detail(request: Request, item_id: str) -> dict:
    current_user(request)
    item = _item_or_404(item_id)
    batches = list_batches(item_id=item_id, expiring_within_days=None) if item["kind"] == "drug" else []
    assets = list_assets(item_id=item_id) if item["kind"] == "equipment" else []
    movements = list_movements(item_id=item_id, limit=50)
    return {"item": item, "batches": batches, "assets": assets, "movements": movements}


@app.patch("/api/stock/items/{item_id}")
async def update_stock_item(request: Request, item_id: str, body: StockItemUpdate) -> dict:
    require_write(request)
    _item_or_404(item_id)
    try:
        updated = update_item(item_id, body.model_dump(exclude_unset=True))
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stock item not found.")
    return updated


@app.post("/api/stock/items/{item_id}/receive", status_code=status.HTTP_201_CREATED)
async def receive(request: Request, item_id: str, body: ReceiveRequest) -> dict:
    identity = require_write(request)
    item = _item_or_404(item_id)
    if item["kind"] == "equipment":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Register equipment assets individually instead of receiving quantities.")
    if item["kind"] == "drug" and not body.batch_number:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Drug receipts require a batch number.")
    try:
        return receive_stock(
            item=item,
            quantity=body.quantity,
            actor_id=identity.user_id,
            actor_name=identity.display_name,
            batch_number=body.batch_number,
            expiry_date=body.expiry_date,
            unit_cost=body.unit_cost,
            note=body.note,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error


@app.post("/api/stock/items/{item_id}/issue", status_code=status.HTTP_201_CREATED)
async def issue(request: Request, item_id: str, body: IssueRequest) -> list[dict]:
    identity = require_write(request)
    item = _item_or_404(item_id)
    try:
        return issue_stock(
            item=item,
            quantity=body.quantity,
            actor_id=identity.user_id,
            actor_name=identity.display_name,
            batch_id=str(body.batch_id) if body.batch_id else None,
            note=body.note,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error


@app.post("/api/stock/items/{item_id}/adjust", status_code=status.HTTP_201_CREATED)
async def adjust(request: Request, item_id: str, body: AdjustRequest) -> dict:
    identity = require_write(request)
    item = _item_or_404(item_id)
    try:
        return adjust_stock(
            item=item,
            delta=body.quantity,
            actor_id=identity.user_id,
            actor_name=identity.display_name,
            reason=body.reason,
            batch_id=str(body.batch_id) if body.batch_id else None,
            note=body.note,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error


@app.get("/api/stock/movements")
async def movements(
    request: Request,
    item_id: Annotated[str | None, Query()] = None,
    limit: int = Query(default=100, ge=1, le=500),
) -> list[dict]:
    current_user(request)
    return list_movements(item_id, limit)


@app.get("/api/stock/batches")
async def batches(
    request: Request,
    item_id: Annotated[str | None, Query()] = None,
    expiring_within_days: Annotated[int | None, Query(ge=0, le=3650)] = None,
) -> list[dict]:
    current_user(request)
    return list_batches(item_id, expiring_within_days)


@app.get("/api/stock/equipment")
async def equipment(
    request: Request,
    status_filter: Annotated[str | None, Query(alias="status", pattern="^(in_service|maintenance|retired)$")] = None,
    item_id: Annotated[str | None, Query()] = None,
) -> list[dict]:
    current_user(request)
    return list_assets(status_filter, item_id)


@app.post("/api/stock/equipment", status_code=status.HTTP_201_CREATED)
async def register_asset(request: Request, body: EquipmentAssetCreate) -> dict:
    identity = require_write(request)
    item = _item_or_404(str(body.item_id))
    try:
        return create_asset(
            item=item,
            actor_id=identity.user_id,
            actor_name=identity.display_name,
            serial_number=body.serial_number,
            status=body.status,
            location=body.location,
            notes=body.notes,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error


@app.patch("/api/stock/equipment/{asset_id}")
async def update_equipment_asset(request: Request, asset_id: str, body: EquipmentAssetUpdate) -> dict:
    identity = require_write(request)
    try:
        updated = update_asset(asset_id, body.model_dump(exclude_unset=True), identity.user_id, identity.display_name)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Equipment asset not found.")
    return updated


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, error: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content={"detail": "An unexpected error occurred."})
