import os
from pathlib import Path
from typing import Literal, Optional

from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from models import CATEGORY_TO_DEPARTMENT, resolve_department

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

HazardCategory = Literal[
    "Pothole",
    "Open Manhole",
    "Live Wire / Broken Streetlight",
    "Fallen Branch",
    "Garbage Dump",
    "Water Leak",
    "Other",
]


class HazardTriageResult(BaseModel):
    is_valid_hazard: bool
    rejection_reason: Optional[str] = None
    category: HazardCategory
    department: str
    severity_score: int = Field(ge=1, le=10)
    formal_title: str
    formal_description: str


class ProofOfFixAudit(BaseModel):
    is_fixed: bool
    confidence: float = Field(ge=0.0, le=1.0)
    audit_note: str


def _get_genai_client() -> tuple[genai.Client, str]:
    load_dotenv(BASE_DIR / ".env")
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured in backend/.env")
    model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    return genai.Client(api_key=api_key), model


def triage_hazard_image(image_bytes: bytes, mime_type: str) -> HazardTriageResult:
    """Analyze a citizen-submitted image with Gemini Vision for civic hazard triage."""
    client, model = _get_genai_client()

    prompt = (
        "You are an expert municipal civic hazard triage AI for CivicEye.\n"
        "Inspect the submitted image carefully.\n\n"
        "1. Validation: Reject selfies, human portraits, blurry or unrecognizable photos, "
        "screenshots, memes, indoor household clutter, or non-civic objects by setting "
        "is_valid_hazard=false and explaining why in rejection_reason.\n"
        "2. If it depicts a genuine outdoor/public civic infrastructure or environmental hazard, "
        "set is_valid_hazard=true and rejection_reason=null.\n"
        "3. Classify category as strictly one of: "
        "'Pothole', 'Open Manhole', 'Live Wire / Broken Streetlight', "
        "'Fallen Branch', 'Garbage Dump', 'Water Leak', or 'Other'.\n"
        "4. Map department strictly as:\n"
        "   - Pothole -> Roads & Infrastructure\n"
        "   - Open Manhole -> Water & Drainage Dept\n"
        "   - Live Wire / Broken Streetlight -> Electrical Dept\n"
        "   - Fallen Branch -> Parks & Forestry\n"
        "   - Garbage Dump -> Sanitation Dept\n"
        "   - Water Leak -> Water & Drainage Dept\n"
        "   - Other -> General Municipal Works\n"
        "5. Assign severity_score as an integer from 1 (minor nuisance) to 10 (immediate life/traffic danger).\n"
        "6. Provide a concise formal_title and a clear formal_description suitable for municipal dispatch."
    )

    response = client.models.generate_content(
        model=model,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=HazardTriageResult,
            temperature=0.1,
        ),
    )

    parsed: Optional[HazardTriageResult] = response.parsed
    if parsed is None:
        if not response.text:
            raise RuntimeError("Gemini returned an empty triage response.")
        parsed = HazardTriageResult.model_validate_json(response.text)

    category = parsed.category if parsed.category in CATEGORY_TO_DEPARTMENT else "Other"
    severity = max(1, min(10, int(parsed.severity_score)))
    rejection_reason = parsed.rejection_reason
    if not parsed.is_valid_hazard and not rejection_reason:
        rejection_reason = "Submitted image does not appear to show a valid civic hazard."

    return HazardTriageResult(
        is_valid_hazard=parsed.is_valid_hazard,
        rejection_reason=rejection_reason,
        category=category,
        department=resolve_department(category),
        severity_score=severity,
        formal_title=parsed.formal_title.strip() or f"{category} Hazard Report",
        formal_description=parsed.formal_description.strip() or "Civic hazard detected in submitted photo.",
    )


def audit_proof_of_fix(
    before_bytes: bytes,
    before_mime: str,
    after_bytes: bytes,
    after_mime: str,
) -> ProofOfFixAudit:
    """Compare before and after images with Gemini Vision to verify hazard remediation."""
    client, model = _get_genai_client()

    prompt = (
        "You are a municipal quality-assurance inspector auditing a civic repair.\n"
        "Compare the BEFORE image (original hazard) with the AFTER image (claimed fix).\n"
        "Determine:\n"
        "1. is_fixed (bool): true only if the after image clearly shows the hazard has been "
        "repaired, cleared, or made safe; false if the hazard remains, the photo is unrelated, "
        "or remediation is incomplete/unclear.\n"
        "2. confidence (float 0.0 to 1.0): your confidence in the assessment.\n"
        "3. audit_note (str): exactly 1 concise sentence comparing the before and after images."
    )

    response = client.models.generate_content(
        model=model,
        contents=[
            "BEFORE image (original hazard):",
            types.Part.from_bytes(data=before_bytes, mime_type=before_mime),
            "AFTER image (proof of fix):",
            types.Part.from_bytes(data=after_bytes, mime_type=after_mime),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ProofOfFixAudit,
            temperature=0.1,
        ),
    )

    parsed: Optional[ProofOfFixAudit] = response.parsed
    if parsed is None:
        if not response.text:
            raise RuntimeError("Gemini returned an empty audit response.")
        parsed = ProofOfFixAudit.model_validate_json(response.text)

    confidence = max(0.0, min(1.0, float(parsed.confidence)))
    return ProofOfFixAudit(
        is_fixed=parsed.is_fixed,
        confidence=confidence,
        audit_note=parsed.audit_note.strip() or "Before and after images compared.",
    )
