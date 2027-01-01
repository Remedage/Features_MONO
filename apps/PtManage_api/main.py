"""FastAPI routes for patient intake, workflow documentation, and treatments."""

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hmac
import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request as URLRequest, urlopen
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from platform_auth import introspect_request
from db import reset_request_hospital, set_request_hospital

if __package__:
    from .function.function import OCRUnavailableError, extract_patient_fields_from_image
else:  # Also support direct module imports from this API directory.
    from function.function import OCRUnavailableError, extract_patient_fields_from_image

if __package__:
    from .db import (
        create_patient,
        create_treatment,
        create_patient_document,
        get_patient,
        list_patients,
        list_treatments,
        list_patient_documents,
        get_patient_document,
        list_patient_references,
        update_patient_document,
        finalize_patient_document,
        archive_patient_document,
        update_patient,
        update_workflow,
    )
    from .schema import (
        PatientCreate,
        PatientRead,
        PatientReferenceRead,
        PatientSummary,
        PatientUpdate,
        PatientScanRead,
        TreatmentCreate,
        TreatmentRead,
        WorkflowUpdate,
        PatientDocumentCreate,
        PatientDocumentUpdate,
        PatientDocumentRead,
    )
else:  # Also support direct module imports from this API directory.
    from db import (
        create_patient,
        create_treatment,
        create_patient_document,
        get_patient,
        list_patients,
        list_treatments,
        list_patient_documents,
        get_patient_document,
        list_patient_references,
        update_patient_document,
        finalize_patient_document,
        archive_patient_document,
        update_patient,
        update_workflow,
    )
    from schema import (
        PatientCreate,
        PatientRead,
        PatientReferenceRead,
        PatientSummary,
        PatientUpdate,
        PatientScanRead,
        TreatmentCreate,
        TreatmentRead,
        WorkflowUpdate,
        PatientDocumentCreate,
        PatientDocumentUpdate,
        PatientDocumentRead,
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Start the service after its explicitly applied Alembic migration."""
    yield


app = FastAPI(
    title="Patient Management API",
    description="Patient reception, treatment workflow, and treatment summary records.",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = [
    origin.strip()
    for origin in os.getenv("PATIENT_CORS_ORIGINS", "").split(",")
    if origin.strip()
]
MAX_SCAN_UPLOAD_BYTES = 12 * 1024 * 1024
ALLOWED_SCAN_MEDIA_TYPES = {"image/jpeg", "image/png", "image/webp", "application/octet-stream"}
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "X-Platform-CSRF"],
)


@app.middleware("http")
async def require_platform_access(request: Request, call_next):
    """Gate every patient-data API request on central identity and service access."""
    path = request.url.path
    if request.method == "OPTIONS" or path in {"/", "/api/health"} or not path.startswith("/api/"):
        return await call_next(request)
    if path in {
        "/internal/integrations/scheduler/patients",
        "/internal/integrations/lab-report/patients",
    }:
        return await call_next(request)
    identity = await introspect_request(request)
    request.state.platform_identity = identity
    context_token = set_request_hospital(identity.hospital_id)
    try:
        return await call_next(request)
    finally:
        reset_request_hospital(context_token)


def require_authenticated_user(request: Request) -> dict:
    """Expose the centrally authenticated principal to protected route dependencies."""
    identity = getattr(request.state, "platform_identity", None)
    if identity is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in through the project portal.")
    return {
        "id": str(identity.user_id),
        "display_name": identity.display_name,
        "email": identity.email,
        "hospital_id": str(identity.hospital_id),
        "global_role": identity.global_role,
        "service_role": identity.service_role,
    }


@app.get(
    "/internal/integrations/scheduler/patients",
    response_model=list[PatientReferenceRead],
    tags=["service integration"],
)
async def scheduler_patient_references(
    request: Request,
    limit: int = Query(default=500, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> list[dict]:
    """Expose minimal PtManage patient references to an authenticated Scheduler session."""
    expected_key = os.getenv("SCHEDULER_SERVICE_KEY", "").strip()
    supplied_authorization = request.headers.get("Authorization", "")
    supplied_key = supplied_authorization.removeprefix("Bearer ").strip()
    if not expected_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Scheduler integration is not configured.")
    if not supplied_authorization.startswith("Bearer ") or not hmac.compare_digest(supplied_key, expected_key):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Scheduler service authentication failed.")

    identity = await introspect_request(request, service_code="scheduler", action="read")
    ptmanage_access = await introspect_request(request, service_code="ptmanage", action="read")
    if ptmanage_access.hospital_id != identity.hospital_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Scheduler and PtManage must be assigned to the same active hospital.")
    context_token = set_request_hospital(identity.hospital_id)
    try:
        return await asyncio.to_thread(list_patient_references, limit, offset)
    finally:
        reset_request_hospital(context_token)


@app.get(
    "/internal/integrations/lab-report/patients",
    response_model=list[PatientReferenceRead],
    tags=["service integration"],
)
async def lab_report_patient_references(
    request: Request,
    limit: int = Query(default=500, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> list[dict]:
    """Expose minimal PtManage patient references to an authenticated LabReport session."""
    expected_key = os.getenv("LAB_REPORT_SERVICE_KEY", "").strip()
    supplied_authorization = request.headers.get("Authorization", "")
    supplied_key = supplied_authorization.removeprefix("Bearer ").strip()
    if not expected_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="LabReport integration is not configured.")
    if not supplied_authorization.startswith("Bearer ") or not hmac.compare_digest(supplied_key, expected_key):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="LabReport service authentication failed.")

    identity = await introspect_request(request, service_code="lab_report", action="read")
    ptmanage_access = await introspect_request(request, service_code="ptmanage", action="read")
    if ptmanage_access.hospital_id != identity.hospital_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="LabReport and PtManage must be assigned to the same active hospital.")
    context_token = set_request_hospital(identity.hospital_id)
    try:
        return await asyncio.to_thread(list_patient_references, limit, offset)
    finally:
        reset_request_hospital(context_token)


def _meddocs_request(request: Request, path: str) -> dict | list:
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
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="MedDocs access is not assigned for this hospital.") from error
        if error.code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="MedDocs workflow was not found.") from error
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs workflow service is unavailable.") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs workflow service is unavailable.") from error


async def _verified_meddocs_workflow(request: Request, workflow_id: UUID) -> dict:
    result = await asyncio.to_thread(
        _meddocs_request,
        request,
        f"/api/me/workflows/{quote(str(workflow_id), safe='')}/expanded",
    )
    if not isinstance(result, dict) or not isinstance(result.get("workflow"), dict):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs returned an invalid workflow record.")
    return result


@app.get("/", tags=["health"])
def root() -> dict[str, str]:
    """Expose the API welcome message and docs URL for local development."""
    return {"message": "Patient Management API", "docs": "/docs"}


@app.get("/api/health", tags=["health"])
def health() -> dict[str, str]:
    """Provide a lightweight health check for the local API service."""
    return {"status": "ok"}


@app.post(
    "/api/patients",
    response_model=PatientRead,
    status_code=status.HTTP_201_CREATED,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def add_patient(patient: PatientCreate) -> dict:
    """Create a reception-stage patient record from the Patients page form."""
    return create_patient(patient.model_dump(mode="json"))


@app.post(
    "/api/patients/intake-scan",
    response_model=PatientScanRead,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
async def scan_patient_intake(request: Request) -> dict:
    """Extract suggested intake values from a JPEG, PNG, or WebP document scan."""
    media_type = request.headers.get("content-type", "").split(";", maxsplit=1)[0].strip().lower()
    if media_type and media_type not in ALLOWED_SCAN_MEDIA_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG, or WebP image",
        )

    image_bytes = bytearray()
    async for chunk in request.stream():
        image_bytes.extend(chunk)
        if len(image_bytes) > MAX_SCAN_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="The image must be 12 MB or smaller",
            )

    try:
        fields = await asyncio.to_thread(extract_patient_fields_from_image, bytes(image_bytes))
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        ) from error
    except OCRUnavailableError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Document recognition is unavailable. Check the OCR service configuration.",
        ) from error
    return {"fields": fields}


@app.get(
    "/api/patients",
    response_model=list[PatientRead],
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def search_patients(
    q: str | None = Query(default=None, max_length=200, description="Name, phone, email, or patient ID"),
    limit: int = Query(default=50, ge=1, le=100),
) -> list[dict]:
    """List or search records displayed in the dashboard and Patients page."""
    return list_patients(q, limit)


@app.get(
    "/api/patients/{patient_id}",
    response_model=PatientRead,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def patient_details(patient_id: str) -> dict:
    """Load an individual record for the PatientRecord page."""
    patient = get_patient(patient_id)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return patient


@app.patch(
    "/api/patients/{patient_id}",
    response_model=PatientRead,
    tags=["patients"],
    dependencies=[Depends(require_authenticated_user)],
)
def edit_patient(patient_id: str, changes: PatientUpdate) -> dict:
    """Save demographic detail changes submitted from a patient record."""
    values = changes.model_dump(exclude_unset=True, mode="json")
    if "first_name" in values and values["first_name"] is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="first_name cannot be null")
    if "last_name" in values and values["last_name"] is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="last_name cannot be null")
    patient = update_patient(patient_id, values)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return patient


@app.patch(
    "/api/patients/{patient_id}/workflow",
    response_model=PatientRead,
    tags=["workflow"],
    dependencies=[Depends(require_authenticated_user)],
)
def document_workflow(patient_id: str, changes: WorkflowUpdate) -> dict:
    """Save the stage and notes entered in the PatientRecord workflow panel."""
    values = changes.model_dump(exclude_unset=True, mode="json")
    if "stage" in values and values["stage"] is None:
        values.pop("stage")
    patient = update_workflow(patient_id, values)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return patient


@app.post(
    "/api/patients/{patient_id}/treatments",
    response_model=TreatmentRead,
    status_code=status.HTTP_201_CREATED,
    tags=["treatments"],
    dependencies=[Depends(require_authenticated_user)],
)
def add_treatment(patient_id: str, treatment: TreatmentCreate) -> dict:
    """Add a treatment-history entry from the PatientRecord form."""
    if get_patient(patient_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    result = create_treatment(patient_id, treatment.model_dump(mode="json"))
    return result


@app.get(
    "/api/patients/{patient_id}/treatments",
    response_model=list[TreatmentRead],
    tags=["treatments"],
    dependencies=[Depends(require_authenticated_user)],
)
def patient_treatments(patient_id: str) -> list[dict]:
    """Load treatment history for the PatientRecord page and its print summary."""
    if get_patient(patient_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return list_treatments(patient_id)


@app.get(
    "/api/patients/{patient_id}/summary",
    response_model=PatientSummary,
    tags=["treatments"],
    dependencies=[Depends(require_authenticated_user)],
)
def treatment_summary(patient_id: str) -> dict:
    """Return patient and treatment data rendered by the PatientRecord print view."""
    patient = get_patient(patient_id)
    if patient is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return {
        "patient": patient,
        "treatments": list_treatments(patient_id),
        "documents": list_patient_documents(patient_id),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/meddocs/workflows", tags=["MedDocs integration"])
async def available_meddocs_workflows(request: Request) -> list[dict]:
    """List reusable flows available to this signed-in hospital in MedDocs."""
    result = await asyncio.to_thread(_meddocs_request, request, "/api/me/workflows")
    if not isinstance(result, list):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MedDocs returned an invalid workflow list.")
    return result


@app.get("/api/meddocs/workflows/{workflow_id}", tags=["MedDocs integration"])
async def get_meddocs_workflow(workflow_id: UUID, request: Request) -> dict:
    return await _verified_meddocs_workflow(request, workflow_id)


@app.get(
    "/api/patients/{patient_id}/documents",
    response_model=list[PatientDocumentRead],
    tags=["patient documents"],
)
def patient_documents(patient_id: str) -> list[dict]:
    if get_patient(patient_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")
    return list_patient_documents(patient_id)


@app.post(
    "/api/patients/{patient_id}/documents",
    response_model=PatientDocumentRead,
    status_code=status.HTTP_201_CREATED,
    tags=["patient documents"],
)
async def create_patient_document_instance(
    patient_id: str,
    payload: PatientDocumentCreate,
    request: Request,
) -> dict:
    if get_patient(patient_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")
    snapshot_size = len(json.dumps(payload.content_snapshot, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if snapshot_size > 1_000_000:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="The document content is too large.")
    workflow = await _verified_meddocs_workflow(request, payload.flow_id)
    workflow_data = workflow["workflow"]
    if str(workflow_data.get("id")) != str(payload.flow_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="MedDocs workflow was not found.")
    identity = request.state.platform_identity
    record = create_patient_document(
        patient_id=patient_id,
        flow_id=str(payload.flow_id),
        flow_version=int(workflow_data["version"]),
        content_snapshot=payload.content_snapshot,
        user_id=identity.user_id,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")
    return record


@app.patch(
    "/api/patients/{patient_id}/documents/{document_id}",
    response_model=PatientDocumentRead,
    tags=["patient documents"],
)
def update_patient_document_instance(
    patient_id: str,
    document_id: UUID,
    payload: PatientDocumentUpdate,
    request: Request,
) -> dict:
    if len(json.dumps(payload.content_snapshot, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 1_000_000:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="The document content is too large.")
    current = get_patient_document(str(document_id), patient_id)
    if current is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient document not found.")
    if current["status"] != "draft":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Final documents are immutable. Create a correction draft instead.")
    record = update_patient_document(
        str(document_id),
        patient_id,
        payload.content_snapshot,
        request.state.platform_identity.user_id,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only a draft patient document can be edited.")
    return record


@app.post(
    "/api/patients/{patient_id}/documents/{document_id}/finalize",
    response_model=PatientDocumentRead,
    tags=["patient documents"],
)
def finalize_patient_document_instance(patient_id: str, document_id: UUID, request: Request) -> dict:
    record = finalize_patient_document(str(document_id), patient_id, request.state.platform_identity.user_id)
    if record is None:
        if get_patient_document(str(document_id), patient_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient document not found.")
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only a draft patient document can be finalized.")
    return record


@app.post(
    "/api/patients/{patient_id}/documents/{document_id}/corrections",
    response_model=PatientDocumentRead,
    status_code=status.HTTP_201_CREATED,
    tags=["patient documents"],
)
def create_patient_document_correction(
    patient_id: str,
    document_id: UUID,
    payload: PatientDocumentUpdate,
    request: Request,
) -> dict:
    if len(json.dumps(payload.content_snapshot, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 1_000_000:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="The document content is too large.")
    current = get_patient_document(str(document_id), patient_id)
    if current is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient document not found.")
    if current["status"] != "final":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only a final document can be corrected.")
    record = create_patient_document(
        patient_id=patient_id,
        flow_id=str(current["meddocs_flow_id"]),
        flow_version=current["meddocs_flow_version"],
        content_snapshot=payload.content_snapshot,
        user_id=request.state.platform_identity.user_id,
        supersedes_id=str(current["id"]),
        version=current["version"] + 1,
    )
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")
    return record


@app.post(
    "/api/patients/{patient_id}/documents/{document_id}/archive",
    response_model=PatientDocumentRead,
    tags=["patient documents"],
)
def archive_patient_document_instance(patient_id: str, document_id: UUID, request: Request) -> dict:
    record = archive_patient_document(str(document_id), patient_id, request.state.platform_identity.user_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient document not found.")
    return record
