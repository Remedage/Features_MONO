"""OCR helpers used to prefill the patient reception form from scanned images."""

from __future__ import annotations

from datetime import datetime
from html import unescape
from io import BytesIO
import re
from threading import Lock
from typing import Any

from PIL import Image, UnidentifiedImageError


MAX_IMAGE_PIXELS = 40_000_000
_predictor_lock = Lock()
_recognition_lock = Lock()
_recognition_predictor: Any | None = None
_KNOWN_FIELD_LABELS = (
    "patient name", "full name", "name", "first name", "given name", "forename",
    "last name", "family name", "surname", "date of birth", "birth date", "dob",
    "phone number", "telephone", "mobile", "phone", "tel", "email address", "email", "e-mail",
    "home address", "address", "emergency contact", "next of kin", "nok", "reason for visit",
    "chief complaint", "presenting complaint", "complaint", "medical history", "past medical history",
    "medical hx", "known allergies", "allergy", "allergies",
)


class OCRUnavailableError(RuntimeError):
    """Raised when Surya or its inference backend cannot run OCR."""


def _get_value(item: Any, key: str) -> Any:
    """Read one OCR result value from either a model or dictionary object."""
    return item.get(key) if isinstance(item, dict) else getattr(item, key, None)


def _prediction_text(predictions: Any) -> str:
    """Join text blocks from current and older Surya prediction result shapes."""
    pieces: list[str] = []
    for page in predictions or []:
        blocks = _get_value(page, "blocks") or _get_value(page, "text_lines") or []
        for block in blocks:
            value = _get_value(block, "html") or _get_value(block, "text") or ""
            if not isinstance(value, str):
                continue
            value = re.sub(r"(?i)<br\s*/?>|</(?:p|div|tr|li)\s*>", "\n", value)
            value = re.sub(r"(?i)</(?:td|th)\s*>", " | ", value)
            pieces.append(unescape(re.sub(r"<[^>]*>", " ", value)))
    return "\n".join(pieces)


def _label_value(text: str, labels: tuple[str, ...]) -> str | None:
    """Find a value on the same or following line as a known field label."""
    label_pattern = "|".join(re.escape(label) for label in labels)
    match = re.search(
        rf"(?im)^[ \t]*(?:{label_pattern})[ \t]*(?::|[-–])?[ \t]*(?P<value>[^\r\n]*)",
        text,
    )
    if not match:
        return None
    value = match.group("value").strip(" \t:–-")
    if value:
        return value
    known_label_pattern = "|".join(re.escape(label) for label in _KNOWN_FIELD_LABELS)
    for following_line in text[match.end() :].splitlines():
        following_line = following_line.strip()
        if following_line:
            if re.match(rf"(?i)^(?:{known_label_pattern})[ \t]*(?::|[-–]|$)", following_line):
                return None
            return following_line
    return None


def _parse_date(value: str) -> str | None:
    """Convert a printed date of birth to the ISO format used by date inputs."""
    value = re.sub(r"\b(?:DOB|date of birth)\b", "", value, flags=re.IGNORECASE).strip(" .,:-")
    for date_format in (
        "%Y-%m-%d",
        "%d/%m/%Y",
        "%d-%m-%Y",
        "%m/%d/%Y",
        "%m-%d-%Y",
        "%B %d, %Y",
        "%d %B %Y",
        "%b %d, %Y",
        "%d %b %Y",
    ):
        try:
            return datetime.strptime(value, date_format).date().isoformat()
        except ValueError:
            continue
    return None


def _extract_labeled_fields(text: str) -> dict[str, str]:
    """Map clearly labeled text to fields supported by the reception form."""
    fields: dict[str, str] = {}

    first_name = _label_value(text, ("first name", "given name", "forename"))
    last_name = _label_value(text, ("last name", "family name", "surname"))
    name = _label_value(text, ("patient name", "full name", "name"))
    if name and (not first_name or not last_name):
        if "," in name:
            parsed_last_name, parsed_first_name = (part.strip() for part in name.split(",", 1))
        else:
            parts = name.split()
            parsed_first_name = parts[0] if parts else ""
            parsed_last_name = " ".join(parts[1:]) if len(parts) > 1 else ""
        first_name = first_name or parsed_first_name
        last_name = last_name or parsed_last_name
    if first_name:
        fields["first_name"] = first_name[:80]
    if last_name:
        fields["last_name"] = last_name[:80]

    birth_date = _label_value(text, ("date of birth", "birth date", "dob"))
    if birth_date:
        parsed_date = _parse_date(birth_date)
        if parsed_date:
            fields["date_of_birth"] = parsed_date

    for field_name, labels, max_length in (
        ("phone", ("phone number", "telephone", "mobile", "phone", "tel"), 40),
        ("email", ("email address", "email", "e-mail"), 254),
        ("address", ("home address", "address"), 500),
        ("emergency_contact", ("emergency contact", "next of kin", "nok"), 200),
        ("reason_for_visit", ("reason for visit", "chief complaint", "presenting complaint", "complaint"), 2000),
        ("medical_history", ("medical history", "past medical history", "medical hx"), 10000),
        ("allergies", ("known allergies", "allergy", "allergies"), 5000),
    ):
        value = _label_value(text, labels)
        if value:
            fields[field_name] = value[:max_length]

    return fields


def extract_patient_fields_from_image(image_bytes: bytes) -> dict[str, str]:
    """Read a scanned image and return supported, explicitly labeled patient fields."""
    if not image_bytes:
        raise ValueError("The uploaded image is empty")

    try:
        with Image.open(BytesIO(image_bytes)) as source_image:
            if source_image.format not in {"JPEG", "PNG", "WEBP"}:
                raise ValueError("Upload a valid JPEG, PNG, or WebP image")
            if source_image.width * source_image.height > MAX_IMAGE_PIXELS:
                raise ValueError("The uploaded image is too large to process")
            image = source_image.convert("RGB")
    except (Image.DecompressionBombError, UnidentifiedImageError, OSError) as error:
        raise ValueError("Upload a valid JPEG, PNG, or WebP image") from error

    try:
        global _recognition_predictor
        if _recognition_predictor is None:
            with _predictor_lock:
                if _recognition_predictor is None:
                    from surya import RecognitionPredictor, SuryaInferenceManager

                    _recognition_predictor = RecognitionPredictor(SuryaInferenceManager())
        with _recognition_lock:
            predictions = _recognition_predictor([image])
    except Exception as error:
        raise OCRUnavailableError("OCR processing failed") from error

    return _extract_labeled_fields(_prediction_text(predictions))
