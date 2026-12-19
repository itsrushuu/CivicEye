import argparse
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageFont

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from database import SessionLocal, init_db  # noqa: E402
from models import Report, resolve_department  # noqa: E402

raw_upload_dir = os.getenv("UPLOAD_DIR", "./uploads")
UPLOAD_DIR = Path(raw_upload_dir)
if not UPLOAD_DIR.is_absolute():
    UPLOAD_DIR = (BASE_DIR / UPLOAD_DIR).resolve()

CATEGORY_COLORS = {
    "Pothole": ((55, 65, 81), (239, 68, 68)),
    "Open Manhole": ((67, 56, 202), (245, 158, 11)),
    "Live Wire / Broken Streetlight": ((30, 41, 59), (250, 204, 21)),
    "Fallen Branch": ((20, 83, 45), (132, 204, 22)),
    "Water Leak": ((12, 74, 110), (56, 189, 248)),
    "Garbage Dump": ((87, 83, 78), (249, 115, 22)),
    "Other": ((51, 65, 85), (148, 163, 184)),
}

SEED_REPORTS = [
    {
        "slug": "college-road-pothole",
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
        "slug": "gangapur-road-manhole",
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
        "slug": "panchavati-streetlight",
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
        "slug": "cbs-fallen-branch",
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
        "slug": "indira-nagar-water-leak",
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
        "slug": "nashik-road-pothole",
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
        "slug": "satpur-streetlight",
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
        "slug": "cidco-water-leak",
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


def _load_font(size: int):
    for candidate in (
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "DejaVuSans-Bold.ttf",
        "DejaVuSans.ttf",
    ):
        try:
            return ImageFont.truetype(candidate, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def _wrap_text(text: str, max_chars: int = 44) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines[:3]


def generate_placeholder_image(
    output_path: Path,
    category: str,
    title: str,
    area_label: str,
    severity: int,
    variant: str = "BEFORE",
) -> None:
    width, height = 800, 600
    bg_color, accent_color = CATEGORY_COLORS.get(category, CATEGORY_COLORS["Other"])
    if variant == "AFTER":
        bg_color = (6, 78, 59)
        accent_color = (16, 185, 129)

    img = Image.new("RGB", (width, height), color=bg_color)
    draw = ImageDraw.Draw(img)

    # Subtle diagnostic grid
    grid_color = tuple(min(255, c + 18) for c in bg_color)
    for x in range(0, width, 40):
        draw.line([(x, 0), (x, height)], fill=grid_color, width=1)
    for y in range(0, height, 40):
        draw.line([(0, y), (width, y)], fill=grid_color, width=1)

    # Top banner
    draw.rectangle([(0, 0), (width, 76)], fill=(15, 23, 42))
    draw.rectangle([(0, 76), (width, 82)], fill=accent_color)

    font_lg = _load_font(28)
    font_md = _load_font(22)
    font_sm = _load_font(17)

    badge_text = "BEFORE PHOTO • CIVIC HAZARD" if variant == "BEFORE" else "AFTER PHOTO • REPAIR VERIFIED"
    draw.text((28, 22), f"CivicEye  |  {badge_text}", fill=(248, 250, 252), font=font_md)

    # Central card
    draw.rounded_rectangle([(36, 118), (width - 36, height - 48)], radius=18, fill=(15, 23, 42), outline=accent_color, width=3)

    # Category pill
    draw.rounded_rectangle([(64, 148), (450, 192)], radius=10, fill=accent_color)
    draw.text((80, 158), category.upper(), fill=(15, 23, 42), font=font_sm)

    # Severity / Fixed badge
    right_badge = f"SEVERITY {severity}/10" if variant == "BEFORE" else "STATUS: RESOLVED"
    right_color = (239, 68, 68) if (variant == "BEFORE" and severity >= 8) else (245, 158, 11) if variant == "BEFORE" else (16, 185, 129)
    draw.rounded_rectangle([(width - 260, 148), (width - 64, 192)], radius=10, fill=right_color)
    draw.text((width - 242, 158), right_badge, fill=(15, 23, 42), font=font_sm)

    # Title lines
    y_cursor = 230
    for line in _wrap_text(title, max_chars=36):
        draw.text((64, y_cursor), line, fill=(248, 250, 252), font=font_lg)
        y_cursor += 38

    # Location info
    draw.line([(64, 375), (width - 64, 375)], fill=(51, 65, 85), width=2)
    draw.text((64, 398), "NASHIK MUNICIPAL GEO-TAGGED CAPTURE", fill=(148, 163, 184), font=font_sm)
    for idx, line in enumerate(_wrap_text(area_label, max_chars=48)):
        draw.text((64, 432 + idx * 28), line, fill=(226, 232, 240), font=font_sm)

    img.save(output_path, format="JPEG", quality=90)


def seed(reset: bool = False) -> None:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    init_db()

    db = SessionLocal()
    try:
        existing_count = db.query(Report).count()
        if existing_count > 0 and not reset:
            print(f"Database already has {existing_count} report(s). Skipping seed (pass --reset to re-seed).")
            return

        if reset and existing_count > 0:
            db.query(Report).delete()
            db.commit()
            print(f"Cleared {existing_count} existing report(s).")

        created = 0
        for item in SEED_REPORTS:
            before_filename = f"seed_{item['slug']}_before.jpg"
            before_path = UPLOAD_DIR / before_filename
            generate_placeholder_image(
                output_path=before_path,
                category=item["category"],
                title=item["title"],
                area_label=item["address"],
                severity=item["severity_score"],
                variant="BEFORE",
            )

            after_image_url = None
            if item["status"] == "RESOLVED":
                after_filename = f"seed_{item['slug']}_after.jpg"
                after_path = UPLOAD_DIR / after_filename
                generate_placeholder_image(
                    output_path=after_path,
                    category=item["category"],
                    title=item["title"],
                    area_label=item["address"],
                    severity=item["severity_score"],
                    variant="AFTER",
                )
                after_image_url = f"/uploads/{after_filename}"

            report = Report(
                title=item["title"],
                description=item["description"],
                category=item["category"],
                department=resolve_department(item["category"]),
                severity_score=item["severity_score"],
                report_count=item["report_count"],
                status=item["status"],
                before_image_url=f"/uploads/{before_filename}",
                after_image_url=after_image_url,
                address=item["address"],
                latitude=item["latitude"],
                longitude=item["longitude"],
                audit_note=item["audit_note"],
            )
            db.add(report)
            created += 1

        db.commit()
        print(f"Seeded {created} Nashik civic hazard reports and generated images in {UPLOAD_DIR}.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed CivicEye PostGIS database with Nashik hazards.")
    parser.add_argument("--reset", action="store_true", help="Clear existing reports before seeding.")
    args = parser.parse_args()
    seed(reset=args.reset)
