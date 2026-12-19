from sqlalchemy.orm import Session

from models import Report, resolve_department
from services.images import generate_placeholder_data_url

SEED_REPORTS = [
    {
        "title": "Deep Asphalt Crater Near BYK Signal",
        "description": (
            "Large water-filled pothole spanning the left traffic lane near College Road "
            "junction, causing sudden braking and two-wheeler skids."
        ),
        "category": "Pothole",
        "severity_score": 9,
        "report_count": 5,
        "status": "OPEN",
        "address": "College Road, Near BYK College Signal, Nashik, Maharashtra 422005",
        "latitude": 19.9975,
        "longitude": 73.7605,
        "audit_note": None,
    },
    {
        "title": "Uncovered Stormwater Manhole on Shoulder",
        "description": (
            "Missing cast-iron manhole cover along the pedestrian shoulder of Gangapur Road, "
            "exposing a 2-meter drop with no barricade."
        ),
        "category": "Open Manhole",
        "severity_score": 10,
        "report_count": 4,
        "status": "DISPATCHED",
        "address": "Gangapur Road, Jehan Circle, Nashik, Maharashtra 422013",
        "latitude": 20.0110,
        "longitude": 73.7580,
        "audit_note": "Emergency drainage crew dispatched with temporary steel cover and cones.",
    },
    {
        "title": "Shattered Streetlight Pole & Exposed Wiring",
        "description": (
            "Damaged municipal LED streetlight housing with loose electrical wiring hanging "
            "over the footpath near Ramkund approach road."
        ),
        "category": "Live Wire / Broken Streetlight",
        "severity_score": 8,
        "report_count": 3,
        "status": "OPEN",
        "address": "Panchavati Karanja, Near Ramkund Road, Nashik, Maharashtra 422003",
        "latitude": 20.0085,
        "longitude": 73.7940,
        "audit_note": None,
    },
    {
        "title": "Large Banyan Limb Blocking Bus Bay",
        "description": (
            "Heavy storm-snapped tree branch obstructing the incoming city bus lane and "
            "pedestrian crossing outside CBS Nashik."
        ),
        "category": "Fallen Branch",
        "severity_score": 7,
        "report_count": 2,
        "status": "DISPATCHED",
        "address": "CBS Junction, Old Agra Road, Nashik, Maharashtra 422002",
        "latitude": 19.9970,
        "longitude": 73.7820,
        "audit_note": "Parks & Forestry chainsaw team en route for clearance.",
    },
    {
        "title": "Pressurized Mainline Pipe Burst on Corner",
        "description": (
            "Continuous clean-water jetting from a fractured roadside distribution valve, "
            "flooding the service road in Indira Nagar."
        ),
        "category": "Water Leak",
        "severity_score": 6,
        "report_count": 3,
        "status": "OPEN",
        "address": "Indira Nagar Jogging Track Road, Nashik, Maharashtra 422009",
        "latitude": 19.9720,
        "longitude": 73.7760,
        "audit_note": None,
    },
    {
        "title": "Resurfaced Shoulder Cavity Outside Station",
        "description": (
            "Collapsed edge tarmac near Nashik Road Railway Station auto stand creating a "
            "hazard for commuters."
        ),
        "category": "Pothole",
        "severity_score": 5,
        "report_count": 2,
        "status": "RESOLVED",
        "address": "Nashik Road Railway Station Approach, Nashik, Maharashtra 422101",
        "latitude": 19.9560,
        "longitude": 73.8350,
        "audit_note": (
            "Before image shows an eroded asphalt cavity; after image confirms freshly "
            "compacted cold-mix patch flush with the roadway."
        ),
    },
    {
        "title": "Dark Industrial Corridor Streetlight Outage",
        "description": (
            "Three consecutive sodium/LED fixtures non-functional along MIDC Satpur main "
            "avenue, reducing night visibility for shift workers."
        ),
        "category": "Live Wire / Broken Streetlight",
        "severity_score": 4,
        "report_count": 1,
        "status": "OPEN",
        "address": "Satpur MIDC Main Road, Near ITI Signal, Nashik, Maharashtra 422007",
        "latitude": 20.0040,
        "longitude": 73.7290,
        "audit_note": None,
    },
    {
        "title": "Overflowing Valve Chamber at Trimurti Chowk",
        "description": (
            "Leaking underground water chamber saturating the median and adjacent lane near "
            "Trimurti Chowk in Cidco."
        ),
        "category": "Water Leak",
        "severity_score": 6,
        "report_count": 2,
        "status": "RESOLVED",
        "address": "Trimurti Chowk, Cidco, Nashik, Maharashtra 422008",
        "latitude": 19.9690,
        "longitude": 73.7520,
        "audit_note": (
            "Before image shows pooled water around the valve pit; after image shows a "
            "sealed dry chamber and clean pavement."
        ),
    },
]


def seed_database_if_empty(db: Session, reset: bool = False) -> dict:
    """Populate reports with Nashik hazards using embedded Base64 images if empty."""
    existing_count = db.query(Report).count()
    if existing_count > 0 and not reset:
        return {
            "seeded": False,
            "count": existing_count,
            "message": f"Reports table already contains {existing_count} record(s).",
        }

    if reset and existing_count > 0:
        db.query(Report).delete()
        db.commit()

    created = 0
    for item in SEED_REPORTS:
        before_data_url = generate_placeholder_data_url(
            category=item["category"],
            title=item["title"],
            area_label=item["address"],
            severity=item["severity_score"],
            variant="BEFORE",
        )

        after_data_url = None
        if item["status"] == "RESOLVED":
            after_data_url = generate_placeholder_data_url(
                category=item["category"],
                title=item["title"],
                area_label=item["address"],
                severity=item["severity_score"],
                variant="AFTER",
            )

        report = Report(
            title=item["title"],
            description=item["description"],
            category=item["category"],
            department=resolve_department(item["category"]),
            severity_score=item["severity_score"],
            report_count=item["report_count"],
            status=item["status"],
            before_image_url=before_data_url,
            after_image_url=after_data_url,
            address=item["address"],
            latitude=item["latitude"],
            longitude=item["longitude"],
            audit_note=item["audit_note"],
        )
        db.add(report)
        created += 1

    db.commit()
    return {
        "seeded": True,
        "count": created,
        "message": f"Seeded {created} Nashik civic hazard reports with embedded Base64 images.",
    }
