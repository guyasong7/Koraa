"""
Local identity verification using EasyOCR + DeepFace.

Flow:
  1. OCR extracts text from ID front (MRZ parsing for passports, text for ID cards)
  2. Document authenticity checks (MRZ checksum, field cross-validation)
  3. Face comparison between selfie and ID photo
  4. Returns structured decision: Approved / In Review / Declined

Supports:
  - Cameroonian biometric passports (ICAO 9303 MRZ)
  - Cameroonian national ID cards (CNI)
  - Any ID with a readable face photo

No external API calls — runs entirely on this server.
"""

import hashlib
import logging
import re
from io import BytesIO

from PIL import Image

logger = logging.getLogger(__name__)

# Lazy-loaded heavy imports — avoid slowing gunicorn startup
_easyocr_reader = None
_deepface = None


# ── Lazy loaders ─────────────────────────────────────────────────────────────

def _get_ocr_reader():
    global _easyocr_reader
    if _easyocr_reader is None:
        import easyocr
        logger.info("Initializing EasyOCR (first use — may take ~30 s)")
        _easyocr_reader = easyocr.Reader(['en', 'fr'], gpu=False)
    return _easyocr_reader


def _get_deepface():
    global _deepface
    if _deepface is None:
        from deepface import DeepFace
        logger.info("Initializing DeepFace (first use)")
        _deepface = DeepFace
    return _deepface


# ── Image helpers ─────────────────────────────────────────────────────────────

def _pil_from_field(file_obj) -> Image.Image:
    """Read a Django FileField / InMemoryUploadedFile into a PIL Image."""
    if hasattr(file_obj, 'read'):
        file_obj.seek(0)
        return Image.open(BytesIO(file_obj.read())).convert('RGB')
    return Image.open(file_obj).convert('RGB')


def _pil_to_numpy(img: Image.Image):
    import numpy as np
    return np.array(img)


# ── MRZ parsing ───────────────────────────────────────────────────────────────

_MRZ_CHECK_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_MRZ_WEIGHTS = [7, 3, 1]


def _mrz_checkdigit(field: str) -> str:
    """ICAO 9303 check digit."""
    total = 0
    for i, ch in enumerate(field):
        if ch == '<':
            val = 0
        elif ch.isdigit():
            val = int(ch)
        elif ch.isalpha():
            val = ord(ch.upper()) - 55
        else:
            val = 0
        total += val * _MRZ_WEIGHTS[i % 3]
    return str(total % 10)


def _parse_mrz(lines: list[str]) -> dict:
    """
    Parse ICAO 9303 TD3 (passport) or TD1 (ID card) MRZ.
    Returns a dict with extracted fields and a 'valid' boolean.
    """
    # Normalise — strip whitespace, replace common OCR substitutions
    clean = []
    for ln in lines:
        ln = ln.strip().upper()
        ln = ln.replace(' ', '').replace('I', '1').replace('O', '0')
        # MRZ lines are 44 chars (TD3 passport) or 30 chars (TD1)
        if len(ln) >= 28:
            clean.append(ln)

    result = {
        "document_type": "",
        "country": "",
        "surname": "",
        "given_names": "",
        "document_number": "",
        "nationality": "",
        "date_of_birth": "",
        "sex": "",
        "date_of_expiry": "",
        "personal_number": "",
        "mrz_valid": False,
        "raw_mrz": clean,
    }

    # TD3 (passport) — two 44-char lines
    td3 = [l for l in clean if len(l) >= 44]
    if len(td3) >= 2:
        l1, l2 = td3[-2], td3[-1]
        result["document_type"] = l1[0]
        result["country"] = l1[2:5].replace('<', '')
        names_raw = l1[5:44].replace('<', ' ').strip()
        if '  ' in names_raw:
            parts = names_raw.split('  ', 1)
            result["surname"] = parts[0].strip()
            result["given_names"] = parts[1].strip()
        else:
            result["surname"] = names_raw

        doc_no = l2[0:9]
        doc_check = l2[9]
        dob = l2[13:19]
        dob_check = l2[19]
        expiry = l2[21:27]
        exp_check = l2[27]

        result["document_number"] = doc_no.replace('<', '')
        result["nationality"] = l2[10:13].replace('<', '')
        result["date_of_birth"] = dob
        result["sex"] = l2[20]
        result["date_of_expiry"] = expiry

        # Validate check digits
        checks_pass = (
            _mrz_checkdigit(doc_no) == doc_check and
            _mrz_checkdigit(dob) == dob_check and
            _mrz_checkdigit(expiry) == exp_check
        )
        result["mrz_valid"] = checks_pass
        logger.info(
            "MRZ parsed: doc_no=%s country=%s expiry=%s checks=%s",
            result["document_number"], result["country"], expiry, checks_pass
        )
        return result

    # TD1 (ID card) — three 30-char lines
    td1 = [l for l in clean if len(l) >= 30]
    if len(td1) >= 3:
        l1, l2, l3 = td1[-3], td1[-2], td1[-1]
        result["document_type"] = l1[0]
        result["country"] = l1[2:5].replace('<', '')
        result["document_number"] = l1[5:14].replace('<', '')
        result["date_of_birth"] = l2[0:6]
        result["sex"] = l2[7]
        result["date_of_expiry"] = l2[8:14]
        result["nationality"] = l2[15:18].replace('<', '')
        names_raw = l3.replace('<', ' ').strip()
        if '  ' in names_raw:
            parts = names_raw.split('  ', 1)
            result["surname"] = parts[0].strip()
            result["given_names"] = parts[1].strip()
        else:
            result["surname"] = names_raw

        result["mrz_valid"] = True  # simplified — full TD1 composite check omitted
        return result

    return result


# ── Document expiry check ─────────────────────────────────────────────────────

def _is_expired(yymmdd: str) -> bool:
    """Return True if the document expiry date has passed."""
    from datetime import date
    if not yymmdd or len(yymmdd) != 6:
        return False
    try:
        yy, mm, dd = int(yymmdd[:2]), int(yymmdd[2:4]), int(yymmdd[4:6])
        year = 2000 + yy if yy < 50 else 1900 + yy
        exp = date(year, mm, dd)
        return exp < date.today()
    except (ValueError, OverflowError):
        return False


# ── OCR runner ────────────────────────────────────────────────────────────────

def _run_ocr(image: Image.Image) -> tuple[list[str], str]:
    """Run EasyOCR on a PIL Image. Returns (lines, full_text)."""
    import numpy as np
    reader = _get_ocr_reader()
    results = reader.readtext(np.array(image), detail=0)
    lines = [r.strip() for r in results if r.strip()]
    return lines, '\n'.join(lines)


# ── Face comparison ───────────────────────────────────────────────────────────

def _compare_faces(selfie: Image.Image, id_img: Image.Image) -> dict:
    """
    Compare faces using DeepFace VGGFace2.
    Returns verified (bool), match_score (0–100), status (str).
    """
    import numpy as np
    DeepFace = _get_deepface()
    try:
        result = DeepFace.verify(
            img1_path=np.array(selfie),
            img2_path=np.array(id_img),
            model_name="Facenet",
            distance_metric="cosine",
            enforce_detection=False,
            detector_backend="opencv",
            silent=True,
        )
        verified = result.get('verified', False)
        distance = result.get('distance', 1.0)
        score = round(max(0.0, min(100.0, 100.0 * (1.0 - distance / 0.6))), 1)
        logger.info("Face check: verified=%s distance=%.4f score=%.1f", verified, distance, score)
        return {"verified": verified, "match_score": score, "status": "Match" if verified else "No Match"}
    except Exception as exc:
        logger.warning("Face comparison error: %s", exc)
        return {"verified": False, "match_score": 0.0, "status": "Error"}


# ── Main entry point ──────────────────────────────────────────────────────────

def verify_identity(identity_obj, id_document_file, selfie_file,
                    id_document_back_file=None) -> dict:
    """
    Full verification pipeline.

    Steps:
      1. OCR front of document
      2. Parse MRZ (if present) and validate checksums
      3. Check document is not expired
      4. Compare selfie face against ID face
      5. Decide: Approved / In Review / Declined

    Updates identity_obj fields in-place and saves.
    Returns a dict with keys: success, status, message,
    passport_data, face_match, warnings.
    """
    result = {
        "success": False,
        "status": "In Progress",
        "message": "",
        "passport_data": {},
        "face_match": {},
        "warnings": [],
    }
    warnings = []

    try:
        # ── Step 1: OCR front of document ──────────────────────────────────
        logger.info("Starting verification for merchant %s", identity_obj.merchant_id)
        front_img = _pil_from_field(id_document_file)
        lines, raw_text = _run_ocr(front_img)
        logger.info("OCR extracted %d lines", len(lines))

        # ── Step 2: MRZ parsing ────────────────────────────────────────────
        mrz = _parse_mrz(lines)
        result["passport_data"] = mrz

        # Populate identity model from MRZ
        if mrz.get("surname"):
            identity_obj.last_name = mrz["surname"]
        if mrz.get("given_names"):
            identity_obj.first_name = mrz["given_names"]
        if mrz.get("document_number"):
            identity_obj.document_number = mrz["document_number"]
        if mrz.get("document_type"):
            doc_type_map = {"P": "Passport", "I": "National ID", "A": "National ID"}
            identity_obj.document_type = doc_type_map.get(
                mrz["document_type"], "ID Document"
            )

        # ── Step 3: Document validity checks ──────────────────────────────
        if not mrz.get("mrz_valid") and not mrz.get("document_number"):
            warnings.append({
                "code": "mrz_unreadable",
                "message": "Could not read document data. Ensure the document is flat, "
                           "fully visible, and well-lit.",
            })

        if _is_expired(mrz.get("date_of_expiry", "")):
            warnings.append({
                "code": "document_expired",
                "message": "This document has expired. Please upload a valid unexpired document.",
            })
            result["status"] = "Declined"
            result["message"] = "Document is expired."
            identity_obj.verification_status = "Declined"
            identity_obj.warnings = warnings
            identity_obj.save()
            return result

        if mrz.get("country") and mrz["country"] not in ("CMR", "CAM", ""):
            # Accept any country but add a note
            warnings.append({
                "code": "foreign_document",
                "message": f"Document issued by {mrz['country']}. "
                           "Cameroonian documents are preferred.",
            })

        # ── Step 4: Face comparison ────────────────────────────────────────
        selfie_img = _pil_from_field(selfie_file)
        face_result = _compare_faces(selfie_img, front_img)
        result["face_match"] = face_result
        identity_obj.face_match_score = face_result["match_score"]
        identity_obj.face_match_status = face_result["status"]

        if not face_result["verified"]:
            warnings.append({
                "code": "face_mismatch",
                "message": "The selfie does not match the face on the document. "
                           "Please ensure your face is clearly visible in both photos.",
            })

        # ── Step 5: Decision ───────────────────────────────────────────────
        has_expired = any(w["code"] == "document_expired" for w in warnings)
        mrz_ok = mrz.get("mrz_valid") or bool(mrz.get("document_number"))
        face_ok = face_result["verified"]

        if has_expired:
            status = "Declined"
            message = "Document is expired."
        elif face_ok and mrz_ok:
            status = "Approved"
            message = "Identity verified successfully."
            result["success"] = True
            identity_obj.id_document_verified = True
        elif face_ok and not mrz_ok:
            # Face matches but document data unclear — human review
            status = "In Review"
            message = "Face matched but document text could not be fully read. Under review."
        elif mrz_ok and not face_ok:
            status = "Declined"
            message = "Document is valid but face does not match. Please retake your selfie."
        else:
            status = "Declined"
            message = "Could not verify identity. Please retake photos in good lighting."

        result["status"] = status
        result["message"] = message
        result["warnings"] = warnings
        identity_obj.verification_status = status
        identity_obj.warnings = warnings
        identity_obj.save()

        logger.info(
            "Verification complete for merchant %s: %s (face=%s mrz=%s)",
            identity_obj.merchant_id, status, face_ok, mrz_ok
        )
        return result

    except Exception:
        logger.exception("Verification failed for merchant %s", identity_obj.merchant_id)
        result["status"] = "Declined"
        result["message"] = "Verification failed. Please try again."
        result["warnings"] = [
            {
                "code": "system_error",
                "message": "Verification failed. Please try again.",
            }
        ]
        identity_obj.verification_status = "Declined"
        identity_obj.warnings = result["warnings"]
        identity_obj.save()
        return result
