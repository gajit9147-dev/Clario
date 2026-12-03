# Clario — Project Summary

**Tagline:** _Medical reports, made understandable._

> **Important Educational Notice:** Clario is an educational tool designed to help people understand Complete Blood Count (CBC) laboratory reports and prepare questions for their clinician. It is **not** a medical device, does not provide diagnoses or treatment recommendations, and its bundled medical knowledge files currently have `review.status = "PENDING_REVIEW"` (not yet clinician-approved).

---

## 1. Problem Statement

Patients who receive laboratory reports—such as a Complete Blood Count (CBC)—frequently see abbreviations (`HGB`, `WBC`, `PLT`, `MCV`, `RDW`), numeric values, units, and lab-specific reference ranges without plain-language context. Searching online can expose patients to alarming, unverified, or contradictory medical claims, while general-purpose AI chatbots risk hallucinating reference ranges, silently misreading PDF values, or offering unsafe diagnostic/treatment advice.

## 2. Target Users

- **Patients and caregivers** reviewing a digital CBC lab report who want plain-language explanations of what each test measures and neutral questions to bring to their doctor.
- **Hackathon judges and clinical/safety reviewers** evaluating a safety-first architecture where deterministic range comparison, human-in-the-loop verification, and strict AI guardrails come before generative text.

## 3. Proposed Solution

Clario separates **deterministic laboratory math** and **human verification** from **AI-assisted plain-language explanation**:

1. **Human-Verified Ingestion:** Users upload a CBC PDF (digital, or scanned via best-effort local OCR) (or enter values manually), inspect every extracted row alongside its original value, unit, and lab-supplied reference range, and explicitly confirm, edit, or exclude observations before analysis. Unverified observations are never silently treated as confirmed.
2. **Deterministic Comparison Only:** Backend logic compares confirmed observations strictly against the **lab-supplied** reference range (`BELOW_RANGE`, `WITHIN_RANGE`, `ABOVE_RANGE`, or `NOT_ASSESSED` when unverified or missing a reference range). Clario never invents or substitutes clinical reference ranges.
3. **Knowledge-Gated Explanations & Safe Fallback:** Plain-language explanations and neutral doctor questions are generated only from allowlisted, de-identified observation fields and bundled CBC knowledge. Because all bundled `knowledge/` entries currently carry `review.status = "PENDING_REVIEW"`, Clario triggers its safe fallback (`FALLBACK_UNVERIFIED_KNOWLEDGE` / `Pending Review (Safe Fallback)`) rather than presenting unreviewed knowledge as clinician-approved.

## 4. Main Features Actually Implemented

- **Landing Experience & Educational Framing:** Presents Clario's tagline (_"Medical reports, made understandable."_), explains its educational scope, and provides a clear flow to start by uploading a PDF or entering observations.
- **Digital CBC PDF Upload (`POST /api/v1/reports/sessions`):**
  - Validates `%PDF-` magic header, `5 MB` max size (`MAX_PDF_BYTES`), and `20` pages max (`MAX_PDF_PAGES`) using in-memory `multer.memoryStorage()` and `unpdf`.
  - Shows file name, file size, upload progress, and recoverable validation errors without duplicate submissions.
- **Extraction Review & Manual Entry (`PATCH /api/v1/reports/sessions/:sessionId/observations`):**
  - Supports 9 CBC concepts (`HGB`, `RBC`, `WBC`, `PLT`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW`) and up to `30` observations per session.
  - Displays original extracted value, unit, and supplied reference range; marks uncertain extractions as unverified; lets users confirm, edit, exclude, or manually add observations.
- **Deterministic Analysis (`POST /api/v1/reports/sessions/:sessionId/analyze`):**
  - Computes `BELOW_RANGE`, `WITHIN_RANGE`, `ABOVE_RANGE`, and `NOT_ASSESSED` strictly from confirmed values and lab-supplied ranges.
- **Gated Explanations & Neutral Doctor Questions (`POST /api/v1/reports/sessions/:sessionId/explain`):**
  - Uses allowlisted observation payloads, rejects unsafe diagnostic/treatment or range-contradicting outputs, displays knowledge review status (`Pending Review (Safe Fallback)` when `PENDING_REVIEW`), and provides neutral doctor-discussion questions with source labels.
- **Ephemeral Session Privacy & Deletion (`DELETE /api/v1/reports/sessions/:sessionId`):**
  - In-memory sessions with `x-session-token` (`crypto.timingSafeEqual`), 30-minute default TTL (`SESSION_TTL_MS = 1800000`), periodic cleanup (`SESSION_CLEANUP_INTERVAL_MS = 300000`), capacity cap of `500` active sessions (`503 SERVICE_UNAVAILABLE` when full after purging expired sessions), and explicit one-click session deletion with confirmation.

## 5. What Makes Clario Useful

- **Zero invented reference ranges:** Missing or unverified ranges always stay `NOT_ASSESSED` instead of guessing normal bounds.
- **No silent AI errors:** Users must review and confirm extracted numbers before they count toward deterministic comparison.
- **Fail-closed medical safety:** Knowledge review status is surfaced transparently (`PENDING_REVIEW` triggers safe fallback instead of pretending to be clinician-approved), and client-side matching fails closed on mismatched or unknown `observationId` values.
- **Minimal data footprint:** Digital PDFs are parsed in memory without disk persistence, sessions expire automatically or can be deleted immediately, and Gemini requests strip patient identifiers.
