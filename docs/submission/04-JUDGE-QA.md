# Clario — Anticipated Judge Questions & Honest Answers

Below are 15 difficult questions judges may ask, with concise, strictly verified answers grounded in the actual repository.

---

### 1. How do you guarantee medical accuracy?

Clario does **not** claim clinical authority or diagnosis. It separates numeric range comparison—which is 100% deterministic against the **lab-supplied** reference range—from plain-language explanations, and discloses clearly that it is an educational tool rather than a diagnostic device.

### 2. How do you prevent LLM hallucinations?

Four layers:

1. Numeric comparisons (`BELOW_RANGE`, `WITHIN_RANGE`, `ABOVE_RANGE`, `NOT_ASSESSED`) are computed deterministically in `analysis.service.ts`—never by the LLM.
2. Only allowlisted, de-identified observation fields (`buildAllowlistedAiObservationPayload`) are sent to Gemini.
3. Server-side validation rejects AI outputs containing diagnostic claims, treatment recommendations, or contradictions of deterministic statuses.
4. Client-side `explanationMatcher.ts` fails closed on missing, duplicate, unknown, or mismatched `observationId` values.

### 3. How does your RAG / medical knowledge pipeline work?

Clario loads structured local CBC datasets from `knowledge/` (`4` sources in `cbc.sources.json`, `9` concepts in `cbc.concepts.json`, `9` educational chunks in `cbc.chunks.json`). Knowledge is strictly isolated from patient session data, and every entry includes a `review.status` gate. Because all bundled entries are currently `PENDING_REVIEW`, Clario triggers its safe fallback (`FALLBACK_UNVERIFIED_KNOWLEDGE`) instead of serving unreviewed content as approved.

### 4. What happens if the Gemini API is down, slow, or unconfigured?

Clario degrades gracefully. Deterministic range comparisons still work completely without Gemini, and the explanation layer falls back to safe deterministic educational output (`FALLBACK_UNVERIFIED_KNOWLEDGE` / `Pending Review (Safe Fallback)`). On the frontend, `apiClient.ts` enforces timeouts (`25s` default, `60s` long operations) and preserves user input on recoverable errors.

### 5. Is Gemini required for Clario to function?

No. Core PDF extraction, observation review, manual entry, deterministic analysis, and session management are entirely local and deterministic. Gemini is only an optional backend-only enhancement for plain-language phrasing when knowledge is approved and API credentials are configured.

### 6. How do you protect patient data privacy?

Uploaded PDFs are processed in memory (`multer.memoryStorage()`) with no disk persistence, sessions exist only in process memory with a 30-minute default TTL (`SESSION_TTL_MS = 1800000`), users can delete their session immediately, logs redact PHI, and Gemini payloads are minimized/de-identified. However, as documented in `docs/SECURITY.md`, if Gemini is enabled and called, allowlisted observation data is transmitted to the external Gemini API.

### 7. What security controls are implemented?

- `helmet()` security headers, `cors()` origin allowlisting (`CORS_ORIGIN`), rate limiting, and `100kb` JSON body limit (`server/src/app.ts`).
- Strict PDF validation (`%PDF-` magic header, `5 MB` max, `20` pages max).
- Per-session `x-session-token` authentication using `crypto.timingSafeEqual`.
- Controlled capacity rejection (`503 SERVICE_UNAVAILABLE` when `MAX_SESSIONS = 500` active sessions are full, never evicting active users).
- `0` npm audit vulnerabilities (`zod@4.6.7`, `vitest@5.1.2`).

### 8. Why not fill in standard reference ranges when a lab report omits one?

Reference ranges vary by laboratory, assay method, age, sex, and clinical context. Inventing a default range could mislead a user into thinking an abnormal value is normal (or vice versa). When a lab range is missing (like `MCV` in the synthetic demo), Clario marks it `NOT_ASSESSED` and surfaces that gap transparently.

### 9. What happens when a PDF has uncertain or unverified extracted values?

Clario never silently approves uncertain extractions. Every extracted observation starts with review visibility showing its original value, unit, and supplied range. If the user leaves an observation unverified (like `RDW` in the demo), deterministic analysis marks it `NOT_ASSESSED`.

### 10. Does Clario support scanned PDFs or photos of lab reports (OCR)?

Partly. Scanned PDFs (up to 5 pages) are read with local `tesseract.js` OCR, with a 30s deadline. OCR output is always `UNVERIFIED`, low-confidence or ambiguous lines are flagged and never auto-corrected, and misread superscripts such as `10^9/L` are held back for review. Phone photos are not supported. Manual entry remains available.

### 11. How scalable is the current backend?

It is currently a **single-process prototype**—not horizontally scalable. Both user sessions (`MAX_SESSIONS = 500`) and the explanation job cache (`ExplanationJobCache`, `500` entries) live in Node.js process memory. Multi-instance deployment without sticky sessions and a shared store (e.g., Redis) would break session lookups and retry deduplication.

### 12. Are your medical explanations clinician-approved?

**No.** All bundled files under `knowledge/` currently have `review.status = "PENDING_REVIEW"`. Clario explicitly labels this in the UI (`Pending Review (Safe Fallback)`) and does not claim clinician approval.

### 13. Why start with Complete Blood Count (CBC) first?

CBC is one of the most common routine lab panels, has well-defined numeric analytes (`HGB`, `RBC`, `WBC`, `PLT`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW`), and frequently causes patient confusion due to unfamiliar abbreviations. Starting with 9 bounded CBC concepts lets us rigorously test deterministic comparison and safety guardrails before expanding.

### 14. What did you actually test vs. what is still unverified?

- **Verified locally (offline/mocked):** `format:check`, `lint`, `typecheck`, `build`, `npm audit` (`0` vulnerabilities), and `npm test` (`14 passed (14)` test files, `88 passed (88)` tests using mocked HTTP/Gemini/`jsdom`).
- **Not yet completed:** Live Chrome end-to-end browser QA and screenshots (Chrome DevTools endpoint `127.0.0.1:9222` was unreachable during QA), production deployment (including `app.set('trust proxy', 1)`), and clinician sign-off on `knowledge/`.

### 15. What is on the realistic future roadmap?

1. Complete clinician review and approval of the CBC `knowledge/` dataset.
2. Run live Chrome QA across mobile/tablet/desktop viewports and capture submission screenshots.
3. Add shared session/cache storage (e.g., Redis) and `trust proxy` configuration for multi-instance production deployment.
4. Expand beyond CBC only after each new panel has clinician-reviewed knowledge and deterministic parser test coverage.
