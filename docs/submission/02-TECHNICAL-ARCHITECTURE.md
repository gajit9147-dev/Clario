# Clario — Technical Architecture

## 1. System Overview

Clario is a TypeScript full-stack web application split into:

- **Frontend (`client/`):** React + Vite single-page application communicating with the backend over relative `/api/v1` HTTP endpoints (using `DEFAULT_TIMEOUT_MS = 25_000` and `DEFAULT_LONG_OPERATION_TIMEOUT_MS = 60_000` in `client/src/services/apiClient.ts`).
- **Backend (`server/`):** Express API (`server/src/app.ts`) exposing `/api/v1` endpoints for health checks, knowledge inspection, report session creation, observation review/updates, deterministic analysis, explanation generation, and session deletion.

### Architecture Diagram

```text
+-------------------------------------------------------------------------+
|                        Frontend (React + Vite)                          |
|  Landing -> PDF Upload -> Extraction Review -> Deterministic Results    |
|  - Strict observationId matching (client/src/utils/explanationMatcher)  |
|  - Relative /api/v1 calls + x-session-token header                      |
+------------------------------------+------------------------------------+
                                     | HTTPS / HTTP (/api/v1)
                                     v
+-------------------------------------------------------------------------+
|                       Backend (Express API, Node.js)                    |
|  Helmet | CORS allowlist | Rate Limiting | 100kb JSON limit | Errors    |
+----+-----------------------+-----------------------+--------------------+
     |                       |                       |
     v                       v                       v
+-----------------+  +--------------------+  +----------------------------+
| Ingestion &     |  | Deterministic      |  | AI & Knowledge Layer       |
| Extraction      |  | Analysis           |  |                            |
| - multer memory |  | - Confirmed +      |  | - knowledge/ JSON (CBC:    |
|   (5MB, 20p,    |  |   supplied range   |  |   4 sources, 9 concepts,   |
|   %PDF-, unpdf) |  |   only             |  |   9 chunks: PENDING_REVIEW)|
| - Normalize to  |  | - BELOW_RANGE      |  | - Allowlisted payload only |
|   9 CBC concepts|  | - WITHIN_RANGE     |  | - Gemini API (optional)    |
| - In-memory     |  | - ABOVE_RANGE      |  | - Unsafe output rejection  |
|   sessions (500 |  | - NOT_ASSESSED     |  | - Safe Fallback:           |
|   cap, 30m TTL) |  |                    |  |   FALLBACK_UNVERIFIED_     |
|                 |  |                    |  |   KNOWLEDGE                |
+-----------------+  +--------------------+  +----------------------------+
```

## 2. Frontend and Backend

- **Frontend (`client/`):** Built with Vite (`npm run build` outputs to `client/dist/`). Guides the user through landing, PDF upload, extraction review (confirm/edit/exclude/manual add), deterministic results, explanation/fallback display, and session deletion. Uses `explanationMatcher.ts` to enforce strict `observationId` and metadata consistency matching—failing closed on missing, duplicate, unknown, or mismatched IDs.
- **Backend (`server/`):** Express server (`server/src/app.ts`) configured with `app.set('trust proxy', env.TRUST_PROXY)`, `helmet()`, `cors()` using `CORS_ORIGIN`, `express.json({ limit: '100kb' })`, `/api/v1` routing, `notFoundHandler`, and `createErrorHandler`. Compiles via `tsc` to `server/dist/`. Note: SPA static file serving is not configured in `server/src/app.ts`.

## 3. PDF Extraction and Normalization

- Implemented in `server/src/modules/extraction/pdf-extractor.ts` and `multer.memoryStorage()`:
  - **Upload validation:** Enforces `%PDF-` magic header, maximum file size of `5 MB` (`MAX_PDF_BYTES = 5 * 1024 * 1024`), and maximum page count of `20` (`MAX_PDF_PAGES = 20`).
  - **Text extraction:** Uses `unpdf` to extract and reconstruct digital text lines in memory (no disk writes). Image-only PDFs fall back to local `tesseract.js` OCR (max 5 pages, 30s deadline, concurrency and RSS guards, workers terminated); OCR rows are always `UNVERIFIED`.
  - **Normalization:** Maps extracted lines into the 9 supported CBC concepts (`HGB`, `RBC`, `WBC`, `PLT`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW`), preserving original extracted value, unit, and lab-supplied reference range, and capping sessions at `30` observations. Uncertain extractions remain unverified until the user explicitly confirms or edits them.

## 4. Deterministic Analysis

- Implemented in `server/src/modules/analysis/analysis.service.ts`:
  - Evaluates **only** user-confirmed observations that have a lab-supplied reference range.
  - Produces four deterministic statuses:
    - `BELOW_RANGE`
    - `WITHIN_RANGE`
    - `ABOVE_RANGE`
    - `NOT_ASSESSED` (assigned when an observation is unverified, excluded, or missing a lab-supplied reference range)
  - Never invents, infers, or substitutes reference ranges.

## 5. Medical Knowledge and RAG

- Bundled under `knowledge/`:
  - `knowledge/sources/cbc.sources.json` (4 sources)
  - `knowledge/concepts/cbc.concepts.json` (9 CBC concepts)
  - `knowledge/explanations/cbc.chunks.json` (9 educational chunks)
- **Review Gate:** Every bundled knowledge item carries `review.status = "PENDING_REVIEW"`. Clario enforces a strict separation between curated knowledge and patient session data, and never presents `PENDING_REVIEW` material as clinician-approved.

## 6. Gemini Integration

- Implemented in `server/src/modules/ai/explanation.service.ts` and `explanation.schema.ts`:
  - **Backend-only key:** Gemini API credentials remain strictly on the backend and are never exposed to the browser.
  - **Data minimization:** `buildAllowlistedAiObservationPayload` sends only allowlisted, de-identified observation metadata (concept, confirmed value/unit, deterministic comparison status, and supplied range) without patient names, dates of birth, or raw PDF text.
  - **Output validation:** Deterministic `comparisonExplanation` is preserved, and any LLM output containing diagnostic claims, treatment recommendations, or contradictions against deterministic range statuses is rejected.
  - **Job caching:** Process-local `ExplanationJobCache` (`server/src/modules/ai/explanation-job.cache.ts`) stores up to `500` jobs with `COMPLETED`-first eviction and retry deduplication.

## 7. Privacy and Security

- **Ephemeral in-memory storage:** Sessions live only in Node.js process memory (`server/src/modules/ingestion/session.service.ts`).
- **Capacity & TTL:** Up to `500` active sessions (`MAX_SESSIONS = 500`), default TTL of `30` minutes (`DEFAULT_TTL_MS = 30 * 60 * 1000`), and periodic cleanup every `5` minutes (`DEFAULT_CLEANUP_INTERVAL_MS = 5 * 60 * 1000`). Expired sessions are purged before capacity checks; if all `500` slots hold active sessions, creation returns `503 SERVICE_UNAVAILABLE` rather than evicting an active user's session.
- **Authorization & transport hardening:** Per-session tokens validated via `crypto.timingSafeEqual` (`x-session-token`), Helmet headers, CORS origin allowlisting, rate limiting, `100kb` JSON body limit, redacted logging (no PHI in logs), and safe error responses.
- **External AI notice:** As disclosed in `docs/SECURITY.md`, if Gemini is enabled and invoked, allowlisted de-identified observation payloads leave the server for the external Gemini API.

## 8. Fallback Behavior

- When knowledge items are `PENDING_REVIEW` (the current state of all bundled `knowledge/` files), when Gemini is unconfigured/unavailable, or when AI output fails safety validation:
  - Clario transitions to a deterministic safe fallback (`FALLBACK_UNVERIFIED_KNOWLEDGE`), displayed in the UI as **`Pending Review (Safe Fallback)`**.
  - Users still receive their deterministic range comparisons (`BELOW_RANGE`, `WITHIN_RANGE`, `ABOVE_RANGE`, `NOT_ASSESSED`), transparent knowledge-status labels, and neutral doctor-discussion questions without unverified clinical claims.
