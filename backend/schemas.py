from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from services.ai_triage import ProofOfFixAudit


class DispatchRequest(BaseModel):
    audit_note: Optional[str] = None


class ReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    ticket_code: str
    title: str
    description: Optional[str] = None
    category: str
    department: str
    severity_score: int
    report_count: int
    status: str
    before_image_url: Optional[str] = None
    after_image_url: Optional[str] = None
    address: Optional[str] = None
    latitude: float
    longitude: float
    audit_note: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ReportSubmissionResponse(ReportResponse):
    merged: bool


class ResolveReportResponse(BaseModel):
    audit: ProofOfFixAudit
    report: ReportResponse
