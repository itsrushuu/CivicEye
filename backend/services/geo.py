from typing import Optional

import httpx
from geoalchemy2 import Geography
from sqlalchemy import cast, func
from sqlalchemy.orm import Session

from models import Report


def find_nearby_open_report(
    db: Session,
    category: str,
    lat: float,
    lng: float,
    radius_meters: float = 25.0,
) -> Optional[Report]:
    """Find an active (OPEN or DISPATCHED) report of the same category within radius_meters."""
    point_geog = cast(
        func.ST_SetSRID(func.ST_MakePoint(lng, lat), 4326),
        Geography(geometry_type="POINT", srid=4326),
    )
    return (
        db.query(Report)
        .filter(
            Report.category == category,
            Report.status.in_(["OPEN", "DISPATCHED"]),
            func.ST_DWithin(Report.location, point_geog, radius_meters),
        )
        .order_by(func.ST_Distance(Report.location, point_geog).asc())
        .first()
    )


def reverse_geocode(lat: float, lng: float) -> str:
    """Reverse-geocode coordinates using OpenStreetMap Nominatim with coordinate fallback."""
    fallback = f"{lat:.5f}, {lng:.5f}"
    url = "https://nominatim.openstreetmap.org/reverse"
    params = {
        "lat": lat,
        "lon": lng,
        "format": "json",
        "zoom": 18,
        "addressdetails": 1,
    }
    headers = {
        "User-Agent": "CivicEye/1.0 (civic-hazard-triage)",
        "Accept": "application/json",
    }

    try:
        with httpx.Client(timeout=5.0) as client:
            response = client.get(url, params=params, headers=headers)
            response.raise_for_status()
            data = response.json()
            display_name = data.get("display_name")
            if isinstance(display_name, str) and display_name.strip():
                return display_name.strip()
    except Exception:
        pass

    return fallback
