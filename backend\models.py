import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Double,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.sqlite import INTEGER as SQLiteInteger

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

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    ticket_code = Column(String(32), unique=True, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    category = Column(String(100), nullable=False, index=True)
    department = Column(String(100), nullable=False, index=True)
    severity_score = Column(Integer, nullable=False)
    report_count = Column(Integer, nullable=False, default=1)
    status = Column(
        String(32),
        nullable=False,
        default="OPEN",
        index=True,
    )
    before_image_url = Column(String(512), nullable=True)
    after_image_url = Column(String(512), nullable=True)
    address = Column(String(512), nullable=True)
    latitude = Column(Double, nullable=False)
    longitude = Column(Double, nullable=False)
    audit_note = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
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


_ticket_counter = [2400]


def next_ticket_code() -> str:
    _ticket_counter[0] += 1
    return f"#{_ticket_counter[0]}"


def resolve_department_for_report(category: str) -> str:
    return resolve_department(category)
