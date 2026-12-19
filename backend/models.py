import uuid
from datetime import datetime, timezone

from geoalchemy2 import Geography
from geoalchemy2.elements import WKTElement
from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Double,
    Integer,
    String,
    Text,
    event,
    text,
)
from sqlalchemy.dialects.postgresql import UUID

from database import Base

CATEGORY_TO_DEPARTMENT: dict[str, str] = {
    "Pothole": "Roads & Infrastructure",
    "Open Manhole": "Water & Drainage Dept",
    "Live Wire / Broken Streetlight": "Electrical Dept",
    "Fallen Branch": "Parks & Forestry",
    "Garbage Dump": "Sanitation Dept",
    "Water Leak": "Water & Drainage Dept",
    "Other": "General Municipal Works",
}


def resolve_department(category: str) -> str:
    return CATEGORY_TO_DEPARTMENT.get(category, "General Municipal Works")


class Report(Base):
    __tablename__ = "reports"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_code = Column(String(32), unique=True, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    category = Column(String(100), nullable=False, index=True)
    department = Column(String(100), nullable=False, index=True)
    severity_score = Column(Integer, nullable=False)
    report_count = Column(Integer, nullable=False, default=1, server_default=text("1"))
    status = Column(
        String(32),
        nullable=False,
        default="OPEN",
        server_default=text("'OPEN'"),
        index=True,
    )
    before_image_url = Column(String(512), nullable=True)
    after_image_url = Column(String(512), nullable=True)
    address = Column(String(512), nullable=True)
    latitude = Column(Double, nullable=False)
    longitude = Column(Double, nullable=False)
    location = Column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    audit_note = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("NOW()"),
        index=True,
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("NOW()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    __table_args__ = (
        CheckConstraint(
            "severity_score BETWEEN 1 AND 10",
            name="ck_reports_severity_score",
        ),
        CheckConstraint(
            "status IN ('OPEN', 'DISPATCHED', 'RESOLVED')",
            name="ck_reports_status",
        ),
    )


@event.listens_for(Report, "before_insert")
def _populate_report_defaults(mapper, connection, target: Report) -> None:
    if not target.ticket_code:
        seq_val = connection.execute(text("SELECT nextval('ticket_code_seq')")).scalar_one()
        target.ticket_code = f"#{seq_val}"

    if not target.department and target.category:
        target.department = resolve_department(target.category)

    if target.location is None and target.latitude is not None and target.longitude is not None:
        target.location = WKTElement(
            f"POINT({target.longitude} {target.latitude})",
            srid=4326,
        )
