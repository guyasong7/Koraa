"""
Local identity verification using EasyOCR + DeepFace.

Replaces Didit with open-source libraries. Verifies:
1. Passport/ID document text extraction (Cameroonian format)
2. Face matching between selfie and ID photo
3. Returns structured data compatible with MerchantIdentity model

No external API calls — runs entirely on backend.
"""

import logging
import os
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

logger = logging.getLogger(__name__)

# Lazy imports — only load when needed to avoid startup cost
_easyocr_reader = None
_deepface = None


def _get_ocr_reader():
    """Lazy-load EasyOCR reader for first use."""
    global _easyocr_reader
    if _easyocr_reader is None:
        import easyocr
        logger.info("Initializing EasyOCR reader (first use — may take 30s)")
        # English + French since Cameroonian documents use both
        _easyocr_reader = easyocr.Reader(['en', 'fr'], gpu=False)
    return _easyocr_reader


def _get_deepface():
    """Lazy-load DeepFace model for first use."""
    global _deepface
    if _deepface is None:
        import deepface
        logger.info("Initializing DeepFace (first use)")
        _deepface = deepface
    return _deepface


def _load_image_from_file(file_obj):
    """Load a Django FileField/InMemoryUploadedFile as PIL Image."""
    if hasattr(file_obj, 'read'):
        file_obj.seek(0)
        return Image.open(BytesIO(file_obj.read())).convert('RGB')
    # Path string
    return Image.open(file_obj).convert('RGB')


def _extract_passport_text(image):
    """Extract text from passport/ID image using EasyOCR.

    Returns dict with extracted fields and raw text.
    """
    reader = _get_ocr_reader()

    # Convert PIL to numpy for EasyOCR
    img_array = np.array(image)

    # Run OCR
    results = reader.readtext(img_array, detail=0)  # detail=0 = text only
    text = '\n'.join(results)

    logger.info(f"OCR extracted {len(results)} lines from passport")

    # Parse Cameroonian passport format:
    # Typically: SURNAME\nFIRSTNAME\nDOC_NUMBER\netc
    # MRZ (Machine Readable Zone) at bottom starts with P<CMR (CMR = Cameroon)

    lines = [l.strip() for l in text.split('\n') if l.strip()]

    parsed = {
        "first_name": "",
        "last_name": "",
        "document_number": "",
        "document_type": "Passport",  # Cameroon uses standard passport
        "raw_text": text,
        "confidence": 0.0,
    }

    # Try to find MRZ (Machine Readable Zone) — most reliable
    mrz_lines = [l for l in lines if l.startswith('P') and 'CMR' in l]

    if mrz_lines:
        # MRZ format: P<CMRSURNAME<<<FIRSTNAME<<<<<<<<<<<<<PASSPORT_NO
        # Extract surname and first name from MRZ
        mrz = mrz_lines[0]
        parts = mrz.split('CMR')
        if len(parts) > 1:
            names_part = parts[1].replace('<', ' ').strip()
            name_tokens = names_part.split()
            if len(name_tokens) >= 2:
                parsed["last_name"] = name_tokens[0]
                parsed["first_name"] = ' '.join(name_tokens[1:])
        # Extract passport number (usually 9 digits in MRZ)
        import re
        numbers = re.findall(r'\d{9}', mrz)
        if numbers:
            parsed["document_number"] = numbers[0]
        parsed["confidence"] = 0.95  # MRZ is reliable
    else:
        # Fallback: parse from regular OCR lines
        # Assumption: first line = surname, second = first name
        if len(lines) >= 2:
            parsed["last_name"] = lines[0][:50]
            parsed["first_name"] = lines[1][:50]

        # Try to find a 9-digit passport number anywhere
        import re
        for line in lines:
            match = re.search(r'\d{8,10}', line)
            if match:
                parsed["document_number"] = match.group(0)
                break

        parsed["confidence"] = 0.60  # Lower confidence for non-MRZ parsing

    return parsed


def _compare_faces(selfie_image, id_image):
    """Compare faces in selfie vs. ID document using DeepFace.

    Returns dict with match status and confidence score.
    """
    deepface = _get_deepface()

    # Convert PIL images to numpy arrays
    selfie_array = np.array(selfie_image)
    id_array = np.array(id_image)

    try:
        # DeepFace verify returns: verified (bool), distance (float), threshold (float)
        # Lower distance = more similar
        result = deepface.verify(
            selfie_array,
            id_array,
            model_name="VGGFace2",  # Robust, good for diverse ethnicities
            distance_metric="cosine",
            enforce_detection=True,  # Require face detected in both images
            detector_backend="opencv",  # Fast CPU-based detection
        )

        verified = result.get('verified', False)
        distance = result.get('distance', 1.0)

        # Convert distance to 0-100 confidence score
        # Distance 0 = identical, 1.0 = completely different
        # Map: 0.0 dist → 100 conf, 0.6 dist → 0 conf
        confidence = max(0, min(100, 100 * (1 - distance / 0.6)))

        logger.info(f"Face comparison: verified={verified}, distance={distance:.4f}, confidence={confidence:.1f}%")

        return {
            "verified": verified,
            "match_score": confidence,
            "distance": distance,
            "status": "Match" if verified else "No Match",
        }
    except Exception as exc:
        logger.warning(f"Face comparison failed: {exc}")
        return {
            "verified": False,
            "match_score": 0.0,
            "distance": 1.0,
            "status": f"Error: {str(exc)[:100]}",
        }


def verify_identity(identity_obj, id_document_file, selfie_file, id_document_back_file=None):
    """
    Complete identity verification flow.

    Args:
        identity_obj: MerchantIdentity model instance
        id_document_file: Front of passport/ID
        selfie_file: Selfie with ID
        id_document_back_file: Back of passport (optional)

    Returns:
        dict with verification result, updates identity_obj in-place
    """
    result = {
        "success": False,
        "status": "In Progress",
        "message": "",
        "passport_data": {},
        "face_match": {},
    }

    try:
        # 1. Extract text from ID
        logger.info(f"Extracting text from ID document for merchant {identity_obj.merchant_id}")
        id_image = _load_image_from_file(id_document_file)
        passport_data = _extract_passport_text(id_image)
        result["passport_data"] = passport_data

        # 2. Compare faces
        logger.info(f"Comparing faces for merchant {identity_obj.merchant_id}")
        selfie_image = _load_image_from_file(selfie_file)
        face_match = _compare_faces(selfie_image, id_image)
        result["face_match"] = face_match

        # 3. Update MerchantIdentity with extracted data
        identity_obj.first_name = passport_data.get("first_name") or identity_obj.first_name
        identity_obj.last_name = passport_data.get("last_name") or identity_obj.last_name
        identity_obj.document_type = passport_data.get("document_type") or identity_obj.document_type
        identity_obj.document_number = passport_data.get("document_number") or identity_obj.document_number
        identity_obj.face_match_score = face_match.get("match_score", 0.0)
        identity_obj.face_match_status = face_match.get("status", "")

        # 4. Determine overall status
        # Approve if: face matches AND passport data extracted with reasonable confidence
        ocr_confidence = passport_data.get("confidence", 0.0)
        face_verified = face_match.get("verified", False)

        if face_verified and ocr_confidence >= 0.60 and passport_data.get("document_number"):
            result["success"] = True
            result["status"] = "Approved"
            result["message"] = "Identity verified successfully"
            identity_obj.verification_status = "Approved"
            identity_obj.id_document_verified = True
        elif ocr_confidence >= 0.50:
            result["status"] = "In Review"
            result["message"] = "Extracted data with moderate confidence — please review"
            identity_obj.verification_status = "In Review"
        else:
            result["status"] = "Declined"
            result["message"] = "Could not extract clear data from document"
            identity_obj.verification_status = "Declined"

        # 5. Store warnings for the dashboard
        warnings = []
        if ocr_confidence < 0.80:
            warnings.append({"message": f"OCR confidence low ({ocr_confidence*100:.0f}%) — please ensure document is clear"})
        if not face_verified:
            warnings.append({"message": "Face does not match ID photo — please retake selfie"})
        if not passport_data.get("document_number"):
            warnings.append({"message": "Could not read passport number — document may be damaged"})

        if warnings:
            identity_obj.warnings = warnings

        identity_obj.save()

        logger.info(f"Verification complete for merchant {identity_obj.merchant_id}: {result['status']}")
        return result

    except Exception as exc:
        logger.exception(f"Verification error for merchant {identity_obj.merchant_id}")
        result["status"] = "Error"
        result["message"] = f"Verification failed: {str(exc)[:200]}"
        identity_obj.verification_status = "Declined"
        identity_obj.warnings = [{"message": str(exc)[:200]}]
        identity_obj.save()
        return result
