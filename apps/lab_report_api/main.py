"""FastAPI routes for lab test catalog, patient references, and lab orders."""

from __future__ import annotations

import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Annotated
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request as URLRequest, urlopen

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from db import (
    create_document,
    create_order,
    create_test,
    finalize_document,
    get_document,
    get_order,
    get_patient,
    get_test,
    import_patient_references,
    list_documents,
    list_orders,
    list_patients,
    list_tests,
    orders_summary,
    record_result,
    reset_request_hospital,
    set_request_hospital,
    update_document,
    update_order,
    update_test,
)
from platform_auth import PlatformIdentity, introspect_request
from schema import (
    LabDocumentCreate,
    LabDocumentUpdate,
    LabTestCreate,
    LabTestUpdate,
    OrderCreate,
    OrderUpdate,
    ResultRequest,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Start the service after its explicitly applied Alembic migration."""
    yield


app = FastAPI(
    title="LabReport API",
    description="Hospital lab test catalog, PtManage patient references, and lab orders with results.",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = [
    origin.strip()
    for origin in os.getenv("LAB_REPORT_CORS_ORIGINS", "").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "X-Platform-CSRF"],
)

MAX_DOCUMENT_CONTENT_BYTES = 1_000_000


@app.middleware("http")
async def require_platform_access(request: Request, call_next):
    """Gate every lab-report-data API request on central identity and service access."""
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
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your role has read-only access to LabReport.")
    return identity


def _test_or_404(test_id: str) -> dict:
    test = get_test(test_id)
    if test is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab test not found.")
    return test


def _order_or_404(order_id: str) -> dict:
    detail = get_order(order_id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab order not found.")
    return detail


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok"}


@app.get("/api/lab/summary")
async def summary(request: Request) -> dict:
    current_user(request)
    return orders_summary()


# --- Patient references synced from PtManage ---


def _request_ptmanage_references(request: Request, limit: int = 500, offset: int = 0) -> list[dict]:
    ptmanage_url = os.getenv("PTMANAGE_API_URL", "").strip().rstrip("/")
    service_key = os.getenv("LAB_REPORT_SERVICE_KEY", "").strip()
    raw_session = request.cookies.get("remedage_platform_session")
    if not ptmanage_url or not service_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="PtManage integration is not configured.")
    if not raw_session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    remote_request = URLRequest(
        f"{ptmanage_url}/internal/integrations/lab-report/patients?limit={limit}&offset={offset}",
        headers={
            "Authorization": f"Bearer {service_key}",
            "Cookie": f"remedage_platform_session={raw_session}",
            "Accept": "application/json",
        },
    )
    try:
        with urlopen(remote_request, timeout=10) as response:
            result = json.loads(response.read())
    except HTTPError as error:
        if error.code in (401, 403):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="LabReport access to PtManage patients is not valid.") from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="PtManage patient references are unavailable.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="PtManage patient references are unavailable.") from error
    if not isinstance(result, list):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="PtManage returned an invalid patient-reference response.")
    return result


@app.get("/api/lab/patients")
async def patients(
    request: Request,
    q: Annotated[str | None, Query(max_length=200)] = None,
) -> list[dict]:
    current_user(request)
    return list_patients(q)


@app.post("/api/connectors/patients/sync")
async def sync_patients(request: Request) -> dict:
    """Refresh LabReport's minimal patient references from canonical PtManage records."""
    require_write(request)
    records: list[dict] = []
    offset = 0
    page_size = 500
    while True:
        page = _request_ptmanage_references(request, limit=page_size, offset=offset)
        records.extend(page)
        if len(page) < page_size:
            break
        offset += page_size
    try:
        return import_patient_references(records)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)) from error


# --- Test catalog ---


@app.get("/api/lab/tests")
async def tests(
    request: Request,
    q: Annotated[str | None, Query(max_length=200)] = None,
    include_inactive: bool = Query(default=False),
) -> list[dict]:
    current_user(request)
    return list_tests(q, include_inactive)


@app.post("/api/lab/tests", status_code=status.HTTP_201_CREATED)
async def create_lab_test(request: Request, body: LabTestCreate) -> dict:
    require_write(request)
    try:
        return create_test(body.model_dump())
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error


@app.patch("/api/lab/tests/{test_id}")
async def update_lab_test(request: Request, test_id: str, body: LabTestUpdate) -> dict:
    require_write(request)
    _test_or_404(test_id)
    try:
        updated = update_test(test_id, body.model_dump(exclude_unset=True))
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab test not found.")
    return updated


# --- Orders and results ---


@app.get("/api/lab/orders")
async def orders(
    request: Request,
    status_filter: Annotated[str | None, Query(alias="status", pattern="^(ordered|collected|resulted|cancelled)$")] = None,
    patient_id: Annotated[str | None, Query()] = None,
) -> list[dict]:
    current_user(request)
    return list_orders(status_filter, patient_id)


@app.post("/api/lab/orders", status_code=status.HTTP_201_CREATED)
async def create_lab_order(request: Request, body: OrderCreate) -> dict:
    identity = require_write(request)
    if get_patient(str(body.patient_id)) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found for this hospital.")
    try:
        return create_order(
            patient_id=str(body.patient_id),
            priority=body.priority,
            clinical_notes=body.clinical_notes,
            test_ids=[str(item) for item in body.items],
            actor_id=identity.user_id,
            actor_name=identity.display_name,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error


@app.get("/api/lab/orders/{order_id}")
async def order_detail(request: Request, order_id: str) -> dict:
    current_user(request)
    return _order_or_404(order_id)


@app.patch("/api/lab/orders/{order_id}")
async def update_lab_order(request: Request, order_id: str, body: OrderUpdate) -> dict:
    require_write(request)
    _order_or_404(order_id)
    try:
        updated = update_order(order_id, body.model_dump(exclude_unset=True))
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab order not found.")
    return updated


@app.post("/api/lab/orders/{order_id}/items/{item_id}/result")
async def record_lab_result(request: Request, order_id: str, item_id: str, body: ResultRequest) -> dict:
    identity = require_write(request)
    _order_or_404(order_id)
    try:
        detail = record_result(
            order_id=order_id,
            item_id=item_id,
            result_value=body.result_value,
            is_abnormal=body.is_abnormal,
            note=body.note,
            actor_id=identity.user_id,
            actor_name=identity.display_name,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order item not found.")
    return detail


# --- MedDocs report templates ---


def _meddocs_request(request: Request, path: str) -> dict | list | None:
    """Forward the signed-in session to MedDocs, which enforces the meddocs grant."""
    meddocs_url = os.getenv("MEDDOCS_API_URL", "").strip().rstrip("/")
    raw_session = request.cookies.get("remedage_platform_session")
    if not meddocs_url or not raw_session:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs integration is not configured.")
    remote_request = URLRequest(
        f"{meddocs_url}{path}",
        headers={
            "Cookie": f"remedage_platform_session={raw_session}",
            "Accept": "application/json",
        },
    )
    try:
        with urlopen(remote_request, timeout=8) as response:
            return json.loads(response.read())
    except HTTPError as error:
        if error.code in (401, 403):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="MedDocs template access is not assigned for this hospital.") from error
        if error.code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="MedDocs template was not found.") from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs template service is unavailable.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs template service is unavailable.") from error


def _is_lab_template(record: dict) -> bool:
    """Keep only laboratory templates; other MedDocs system templates are not lab reports."""
    haystack = f"{record.get('category', '')} {record.get('slug', '')}".lower()
    return "laborator" in haystack


def _normalized_template(source: str, record: dict) -> dict:
    """Map MedDocs system and custom template payloads to one report-template shape."""
    return {
        "source": source,
        "id": str(record["id"]),
        "slug": record.get("slug"),
        "title": record["title"],
        "category": record.get("category", ""),
        "description": record.get("description", ""),
        "version": record.get("version", 1),
        "sections": record.get("sections", []),
    }


@app.get("/api/lab/report-templates")
async def report_templates(request: Request) -> dict:
    """List base system templates plus the hospital's lab-test drafts from MedDocs."""
    current_user(request)

    async def _system() -> list:
        result = await asyncio.to_thread(_meddocs_request, request, "/api/templates")
        if not isinstance(result, list):
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs returned an invalid template list.")
        return result

    async def _custom() -> tuple[list, bool]:
        try:
            result = await asyncio.to_thread(_meddocs_request, request, "/api/me/lab-templates")
        except HTTPException as error:
            if error.status_code == 403:
                return [], False
            raise
        if not isinstance(result, list):
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs returned an invalid template list.")
        return result, True

    system_records, (custom_records, custom_available) = await asyncio.gather(_system(), _custom())
    return {
        "system": [
            _normalized_template("system", record)
            for record in system_records
            if _is_lab_template(record)
        ],
        "custom": [_normalized_template("custom", record) for record in custom_records],
        "custom_available": custom_available,
    }


@app.get("/api/lab/report-templates/{source}/{template_ref}")
async def report_template(request: Request, source: str, template_ref: str) -> dict:
    """Load one template's full section/field structure for the report composer."""
    current_user(request)
    if source == "system":
        result = await asyncio.to_thread(_meddocs_request, request, f"/api/templates/{quote(template_ref, safe='')}")
    elif source == "custom":
        result = await asyncio.to_thread(_meddocs_request, request, f"/api/me/lab-templates/{quote(template_ref, safe='')}")
    else:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown template source.")
    if not isinstance(result, dict):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs returned an invalid template record.")
    if source == "system" and not _is_lab_template(result):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab report template not found.")
    return _normalized_template(source, result)


# --- Lab report documents ---


def _document_or_404(document_id: str) -> dict:
    document = get_document(document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab document not found.")
    return document


def _check_content_size(content: dict) -> None:
    if len(json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > MAX_DOCUMENT_CONTENT_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="The document content is too large.")


@app.get("/api/lab/documents")
async def documents(
    request: Request,
    order_id: Annotated[str | None, Query()] = None,
) -> list[dict]:
    current_user(request)
    return list_documents(order_id)


@app.post("/api/lab/orders/{order_id}/documents", status_code=status.HTTP_201_CREATED)
async def create_lab_document(request: Request, order_id: str, body: LabDocumentCreate) -> dict:
    identity = require_write(request)
    _order_or_404(order_id)
    _check_content_size(body.content)
    try:
        return create_document(
            {
                "order_id": order_id,
                "template_source": body.template_source,
                "template_id": body.template_id,
                "template_slug": body.template_slug,
                "template_title": body.template_title,
                "template_version": body.template_version,
                "title": body.title,
                "content": body.content,
            },
            actor_id=identity.user_id,
            actor_name=identity.display_name,
        )
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error


@app.get("/api/lab/documents/{document_id}")
async def lab_document(request: Request, document_id: str) -> dict:
    current_user(request)
    return _document_or_404(document_id)


@app.patch("/api/lab/documents/{document_id}")
async def update_lab_document(request: Request, document_id: str, body: LabDocumentUpdate) -> dict:
    require_write(request)
    _document_or_404(document_id)
    values = body.model_dump(exclude_unset=True)
    if "content" in values:
        _check_content_size(values["content"])
    try:
        updated = update_document(document_id, values)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab document not found.")
    return updated


@app.post("/api/lab/documents/{document_id}/finalize")
async def finalize_lab_document(request: Request, document_id: str) -> dict:
    identity = require_write(request)
    _document_or_404(document_id)
    try:
        finalized = finalize_document(document_id, identity.user_id)
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    if finalized is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab document not found.")
    return finalized


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, error: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content={"detail": "An unexpected error occurred."})
