import mimetypes
import os
import sys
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
from sqlalchemy import func, text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from database import ensure_db_initialized, get_db  # noqa: E402
from models import Report  # noqa: E402
from schemas import (  # noqa: E402
    DispatchRequest,
    ReportResponse,
    ReportSubmissionResponse,
    ResolveReportResponse,
)
from services.ai_triage import audit_proof_of_fix, triage_hazard_image  # noqa: E402
from services.geo import (  # noqa: E402
    find_nearby_open_report,
    make_point_geography,
    reverse_geocode,
)
from services.images import decode_data_url, encode_image_to_data_url  # noqa: E402
from services.seeding import seed_database_if_empty  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_db_initialized()
    yield


app = FastAPI(
    title="CivicEye API",
    description="AI-powered geo-tagged civic hazard triage and municipal routing API",
    version="0.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount /uploads only in local non-Vercel dev if the directory already exists
if not os.getenv("VERCEL"):
    local_upload_dir = (BASE_DIR / os.getenv("UPLOAD_DIR", "./uploads")).resolve()
    if local_upload_dir.is_dir():
        app.mount("/uploads", StaticFiles(directory=str(local_upload_dir)), name="uploads")


def _load_before_image_bytes(before_image_url: str) -> tuple[bytes, str]:
    if before_image_url.startswith("data:"):
        return decode_data_url(before_image_url)

    # Local fallback for legacy /uploads/... records in local development
    if not os.getenv("VERCEL"):
        local_upload_dir = (BASE_DIR / os.getenv("UPLOAD_DIR", "./uploads")).resolve()
        candidate = (local_upload_dir / Path(before_image_url).name).resolve()
        if candidate.is_file():
            mime, _ = mimetypes.guess_type(str(candidate))
            return candidate.read_bytes(), mime or "image/jpeg"

    raise HTTPException(status_code=404, detail="Before image payload not found.")


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        postgis_version = db.execute(text("SELECT PostGIS_Version()")).scalar_one()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}") from exc

    return {
        "status": "ok",
        "database": "connected",
        "postgis_version": postgis_version,
    }


@app.api_route("/api/seed", methods=["GET", "POST"])
def seed_reports(db: Session = Depends(get_db)):
    return seed_database_if_empty(db, reset=False)


@app.post("/api/reports", response_model=ReportSubmissionResponse)
async def create_report(
    response: Response,
    image: UploadFile = File(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    address: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
):
    raw_bytes = await image.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")

    try:
        before_image_url, jpeg_bytes = await run_in_threadpool(
            encode_image_to_data_url, raw_bytes, 1024, 75
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid or unreadable image file.") from exc

    triage = await run_in_threadpool(triage_hazard_image, jpeg_bytes, "image/jpeg")

    if not triage.is_valid_hazard:
        raise HTTPException(
            status_code=422,
            detail=triage.rejection_reason or "Submitted image is not a valid civic hazard.",
        )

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
        title=triage.formal_title,
        description=triage.formal_description,
        category=triage.category,
        department=triage.department,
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
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
    radius_km: Optional[float] = Query(default=None, gt=0),
    db: Session = Depends(get_db),
):
    query = db.query(Report)

    if status:
        query = query.filter(Report.status == status)
    if department:
        query = query.filter(Report.department == department)
    if category:
        query = query.filter(Report.category == category)
    if lat is not None and lng is not None:
        radius_meters = (radius_km if radius_km is not None else 5.0) * 1000.0
        point_geog = make_point_geography(lat, lng)
        query = query.filter(func.ST_DWithin(Report.location, point_geog, radius_meters))

    return query.order_by(Report.severity_score.desc(), Report.updated_at.desc()).all()


@app.patch("/api/reports/{report_id}/dispatch", response_model=ReportResponse)
def dispatch_report(
    report_id: UUID,
    payload: Optional[DispatchRequest] = Body(default=None),
    db: Session = Depends(get_db),
):
    report = db.query(Report).filter(Report.id == report_id).first()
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
    report = db.query(Report).filter(Report.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    if not report.before_image_url:
        raise HTTPException(status_code=400, detail="Report does not have a before image.")

    before_bytes, before_mime = _load_before_image_bytes(report.before_image_url)

    raw_after_bytes = await after_image.read()
    if not raw_after_bytes:
        raise HTTPException(status_code=400, detail="Uploaded after_image file is empty.")

    try:
        after_image_url, after_jpeg_bytes = await run_in_threadpool(
            encode_image_to_data_url, raw_after_bytes, 1024, 75
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid or unreadable after_image file.") from exc

    audit = await run_in_threadpool(
        audit_proof_of_fix,
        before_bytes,
        before_mime,
        after_jpeg_bytes,
        "image/jpeg",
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
