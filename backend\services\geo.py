import math
from typing import Optional

import httpx
from sqlalchemy.orm import Session

from models import Report


def _haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    R = 6371000.0  # Earth radius in meters
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return 2 * R * math.asin(math.sqrt(a))


def find_nearby_open_report(
    db: Session,
    category: str,
    lat: float,
    lng: float,
    radius_meters: float = 25.0,
) -> Optional[Report]:
    """Find an active (OPEN or DISPATCHED) report of the same category within radius_meters."""
    candidates = (
        db.query(Report)
        .filter(
            Report.category == category,
            Report.status.in_(["OPEN", "DISPATCHED"]),
        )
        .all()
    )
    nearby = [
        r
        for r in candidates
        if _haversine_meters(lat, lng, r.latitude, r.longitude) <= radius_meters
    ]
    if not nearby:
        return None
    nearby.sort(key=lambda r: _haversine_meters(lat, lng, r.latitude, r.longitude))
    return nearby[0]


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
