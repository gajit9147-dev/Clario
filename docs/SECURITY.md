# Security & Privacy Architecture

## 1. Core Healthcare Data Principles

1. **Knowledge vs. Patient Data Isolation**: Static medical knowledge (`knowledge/`) is strictly separated from report session data (`server/src/modules/ingestion/`). Patient data must never be written into `knowledge/` or knowledge seed files.
2. **No PHI in Logs, Errors, or Postman Collections**:
   - Structured error responses return only safe error codes, validation messages, and `requestId`.
   - Logging helpers (`server/src/modules/privacy/privacy.service.ts`) redact PII fields and patterns; medical report contents are never logged.
   - Postman collections and test fixtures must never include real patient names, DOBs, MRNs, API keys, or secrets.
3. **No Unverified Medical Claims**: Knowledge entries default to `PENDING_REVIEW` (`lastReviewedAt: null`) until reviewed by a qualified medical reviewer. RAG retrieval strictly excludes non-`APPROVED` concepts, chunks, and sources. No hardcoded universal reference ranges are permitted.

## 2. External AI (Gemini) Processing & Privacy Implications

- **Backend-Only Credentials**: `GEMINI_API_KEY` is read strictly on the backend (`server/src/config/env.ts`) and never exposed to `client/`.
- **Data Minimization**: Raw PDFs, full reports, names, phone numbers, emails, addresses, and session IDs are **never** sent to Gemini. Only the minimum confirmed observation fields (`conceptCode`, `medicalName`, deterministic `comparisonStatus`, numeric value, normalized unit, and redacted reference range text) plus approved knowledge chunks are transmitted.
- **Prompt Injection Defense**: Report values and retrieved text are serialized inside `<DATA>` delimiters and treated strictly as untrusted data.
- **External Retention Notice**: Once minimized non-identifying observation data is transmitted to the external Gemini API, retention and deletion are governed by the configured Google Gemini API terms and data-processing policy; Clario does not promise immediate remote deletion beyond what the external provider's API and policy explicitly support.

## 3. HTTP, Session & Rate-Limit Controls

- **Security Headers**: `helmet()` applied globally in `server/src/app.ts`; `x-powered-by` is disabled.
- **Session Protection**: Report sessions generate a cryptographic `accessToken` validated via constant-time comparison (`x-session-token` header).
- **Rate Limiting & Trusted Proxies**: `POST /api/v1/reports/sessions/:sessionId/explanations` enforces a sliding-window rate limit (`AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS`) keyed by resolved client IP (`req.ip`). `TRUST_PROXY` defaults to `false` (ignoring `X-Forwarded-For` when no proxy is configured) and must be set explicitly (e.g., `TRUST_PROXY=1` behind a single trusted reverse proxy, or a preset/IP/CIDR list) without blindly enabling global proxy trust (`true` is rejected).
- **Input Validation & Payload Limits**: Zod `.strict()` schemas validate all request inputs; Express JSON body parser enforces a `100kb` limit.

## 3a. Confirmation Integrity, OCR and Upload Limits

- **Server-enforced verification:** Rows created by upload, OCR, text parse or manual entry are always `UNVERIFIED`. Create and manual-entry schemas reject any `verificationStatus` (400). Only the confirm endpoint can set `CONFIRMED` (values unchanged) or `CORRECTED` (value must change). Regression tests: `tests/security/confirmation-forgery.test.ts`.
- **OCR is local** (`tesseract.js`, bundled English data, no external OCR service). Limits: max 5 pages, hard 30s deadline, concurrency cap (503 when busy), RSS memory guard, workers terminated on success, error and timeout. OCR output is never auto-confirmed and never auto-corrects ambiguous characters.
- **Upload rate limit:** `UPLOAD_RATE_LIMIT_MAX` per `UPLOAD_RATE_LIMIT_WINDOW_MS` on `upload-pdf` and `parse-text` routes (429).
- **PDF parsing limits (inspected):** 5 MB upload cap, `%PDF-` check, 20-page cap, in-memory only. Residual risk: the `unpdf` text parse runs on the main thread and is not hard-timeboxed; run behind a reverse proxy with request timeouts.
- **Remaining limits:** single-process in-memory sessions, rate limits are per-process, no clinician review, knowledge stays `PENDING_REVIEW`.

## 4. Secret Management

- Local environment variables belong in `.env` (git-ignored via `.gitignore`).
- `.env.example` documents safe non-secret defaults and placeholder variable names only.
