import mimetypes
import os
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from uuid import UUID

from dotenv import load_dotenv
from fastapi import (
    Body,
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from database import get_db, init_db  # noqa: E402
from models import Report, next_ticket_code, resolve_department_for_report  # noqa: E402
from schemas import (  # noqa: E402
    DispatchRequest,
    ReportResponse,
    ReportSubmissionResponse,
    ResolveReportResponse,
)
from services.ai_triage import audit_proof_of_fix, triage_hazard_image  # noqa: E402
from services.geo import find_nearby_open_report, reverse_geocode  # noqa: E402

raw_upload_dir = os.getenv("UPLOAD_DIR", "./uploads")
UPLOAD_DIR = Path(raw_upload_dir)
if not UPLOAD_DIR.is_absolute():
    UPLOAD_DIR = (BASE_DIR / UPLOAD_DIR).resolve()
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _detect_mime_and_ext(upload: UploadFile) -> tuple[str, str]:
    filename = upload.filename or ""
    ext = Path(filename).suffix.lower()
    mime_type = upload.content_type
    if not mime_type or mime_type == "application/octet-stream":
        guessed_mime, _ = mimetypes.guess_type(filename)
        mime_type = guessed_mime or "image/jpeg"
    if not ext:
        ext = mimetypes.guess_extension(mime_type) or ".jpg"
    return mime_type, ext


def _save_upload_bytes(image_bytes: bytes, ext: str) -> str:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{ext}"
    file_path = UPLOAD_DIR / filename
    file_path.write_bytes(image_bytes)
    return f"/uploads/{filename}"


@asynccontextmanager
async def lifespan(app: FastAPI):
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    yield


app = FastAPI(
    title="CivicEye API",
    description="AI-powered geo-tagged civic hazard triage and municipal routing API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}") from exc

    return {
        "status": "ok",
        "database": "connected",
    }


@app.post("/api/reports", response_model=ReportSubmissionResponse)
async def create_report(
    response: Response,
    image: UploadFile = File(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    address: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
):
    image_bytes = await image.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")

    mime_type, ext = _detect_mime_and_ext(image)
    triage = await run_in_threadpool(triage_hazard_image, image_bytes, mime_type)

    if not triage.is_valid_hazard:
        raise HTTPException(
            status_code=422,
            detail=triage.rejection_reason or "Submitted image is not a valid civic hazard.",
        )

    before_image_url = _save_upload_bytes(image_bytes, ext)

    existing = find_nearby_open_report(
        db=db,
        category=triage.category,
        lat=latitude,
        lng=longitude,
        radius_meters=25.0,
    )
    if existing:
        existing.report_count += 1
        existing.severity_score = min(10, existing.severity_score + 1)
        existing.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(existing)
        response.status_code = 200
        return ReportSubmissionResponse(
            **ReportResponse.model_validate(existing).model_dump(),
            merged=True,
        )

    resolved_address = (
        address.strip()
        if address and address.strip()
        else await run_in_threadpool(reverse_geocode, latitude, longitude)
    )

    new_report = Report(
        id=str(uuid.uuid4()),
        ticket_code=next_ticket_code(),
        title=triage.formal_title,
        description=triage.formal_description,
        category=triage.category,
        department=resolve_department_for_report(triage.category),
        severity_score=triage.severity_score,
        report_count=1,
        status="OPEN",
        before_image_url=before_image_url,
        address=resolved_address,
        latitude=latitude,
        longitude=longitude,
    )
    db.add(new_report)
    db.commit()
    db.refresh(new_report)
    response.status_code = 201
    return ReportSubmissionResponse(
        **ReportResponse.model_validate(new_report).model_dump(),
        merged=False,
    )


@app.get("/api/reports", response_model=list[ReportResponse])
def list_reports(
    status: Optional[str] = Query(default=None),
    department: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Report)

    if status:
        query = query.filter(Report.status == status)
    if department:
        query = query.filter(Report.department == department)
    if category:
        query = query.filter(Report.category == category)

    return query.order_by(Report.severity_score.desc(), Report.updated_at.desc()).all()


@app.patch("/api/reports/{report_id}/dispatch", response_model=ReportResponse)
def dispatch_report(
    report_id: UUID,
    payload: Optional[DispatchRequest] = Body(default=None),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == str(report_id)).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    report.status = "DISPATCHED"
    if payload and payload.audit_note is not None:
        report.audit_note = payload.audit_note

    db.commit()
    db.refresh(report)
    return report


@app.post("/api/reports/{report_id}/resolve", response_model=ResolveReportResponse)
async def resolve_report(
    report_id: UUID,
    after_image: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == str(report_id)).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    if not report.before_image_url:
        raise HTTPException(status_code=400, detail="Report does not have a before image.")

    before_path = (UPLOAD_DIR / Path(report.before_image_url).name).resolve()
    if not before_path.is_file():
        raise HTTPException(status_code=404, detail="Before image file not found on disk.")

    after_bytes = await after_image.read()
    if not after_bytes:
        raise HTTPException(status_code=400, detail="Uploaded after_image file is empty.")

    after_mime, after_ext = _detect_mime_and_ext(after_image)
    after_image_url = _save_upload_bytes(after_bytes, after_ext)

    before_bytes = before_path.read_bytes()
    before_mime, _ = mimetypes.guess_type(str(before_path))
    before_mime = before_mime or "image/jpeg"

    audit = await run_in_threadpool(
        audit_proof_of_fix,
        before_bytes,
        before_mime,
        after_bytes,
        after_mime,
    )

    report.audit_note = audit.audit_note
    report.after_image_url = after_image_url
    if audit.is_fixed:
        report.status = "RESOLVED"
    report.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(report)

    return ResolveReportResponse(
        audit=audit,
        report=ReportResponse.model_validate(report),
    )
