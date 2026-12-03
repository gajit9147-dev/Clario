# Clario

**Medical reports, made understandable.**

Clario is a modular TypeScript web application that helps patients review Complete Blood Count (CBC) laboratory values in plain language. Every numeric comparison against reference ranges is computed deterministically using only the reference range supplied on the patient's report, paired with grounded educational explanations and neutral questions for a healthcare professional.

---

## Architecture & Module Responsibilities

- **`client/`** (React 19 + Vite + TypeScript + Tailwind CSS + Zod):
  - `src/pages/` & `src/features/`: Landing page, PDF upload (`ReportUploadScreen`), manual CBC entry with pre-submit review (`ManualEntryPage`), extraction verification & correction (`ExtractionReviewScreen`), processing status/retry (`ProcessingScreen`), and results dashboard (`ResultsDashboardScreen`).
  - `src/hooks/useClarioWorkflow.ts`: Synchronous double-submit protection (`inFlightActionRef`), session lifecycle state, explicit Start Over session deletion, and safe retry without duplicate deterministic analysis calls.
  - `src/utils/explanationMatcher.ts`: Strictly matches each `GroundedExplanation` to its `AnalysisResult` by `observationId` (plus concept/status integrity verification), rejecting missing, duplicate, unknown, or mismatched IDs without falling back to concept-only matching.
  - `src/services/apiClient.ts` & `src/types/api.ts`: Timeout-aware HTTP client (`25_000` ms default, `60_000` ms for uploads/explanations) with strict Zod response schema validation.

- **`server/`** (Node.js + Express + TypeScript + Zod):
  - `src/modules/ingestion/`: Ephemeral in-memory `ReportSessionStore` with crypto-random access tokens (`timingSafeEqual`), configurable TTL (`SESSION_TTL_MS`), and automatic expired-session pruning.
  - `src/modules/extraction/`: In-memory PDF upload (`multer.memoryStorage()`, zero temp files), `%PDF-` signature validation, size (`5 MB`) and page (`20` pages) limits via `unpdf`, and CBC line parser returning `UNVERIFIED` rows by default.
  - `src/modules/normalization/`: Canonical CBC concept alias matching and verified unit compatibility/conversion rules.
  - `src/modules/analysis/`: Deterministic CBC comparison engine (`BELOW_RANGE`, `WITHIN_RANGE`, `ABOVE_RANGE`, `NOT_ASSESSED`) using only verified observations and supplied reference ranges.
  - `src/modules/knowledge/` & `src/modules/rag/`: Version-controlled CBC concept, source, and chunk store (`knowledge/`) serving only `APPROVED` medical content.
  - `src/modules/ai/`: Allowlist-filtered Gemini client, schema/safety/contradiction validator (`explanation.schema.ts`), deterministic `comparisonExplanation` builder, and process-local `ExplanationJobCache` for idempotent retry deduplication.
  - `src/modules/privacy/`: Recursive log redaction (`sanitizeForSafeLogging`) and strict AI payload allowlisting (`buildAllowlistedAiObservationPayload`).

---

## Setup & Environment Variables

```bash
cp .env.example .env
npm ci
npm run dev
```

- **Frontend (Vite):** `http://localhost:5173`
- **Backend API:** `http://localhost:4000/api/v1/health`

Key environment variables (validated via `server/src/config/env.ts` — never put `GEMINI_API_KEY` in `client/`):

| Variable                              | Default                 | Purpose                                                                                                       |
| ------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                            | `development`           | Runtime environment (`development \| test \| production`)                                                     |
| `PORT`                                | `4000`                  | Backend HTTP port                                                                                             |
| `TRUST_PROXY`                         | `false`                 | Express `trust proxy` topology (`false` for direct/local, `1` for one reverse proxy, preset, or IP/CIDR list) |
| `CORS_ORIGIN`                         | `http://localhost:5173` | Comma-separated allowed frontend origins                                                                      |
| `LOG_LEVEL`                           | `info`                  | Logging verbosity (`error \| warn \| info \| debug`)                                                          |
| `KNOWLEDGE_DATA_DIR`                  | `knowledge`             | Directory containing CBC concepts, chunks, and sources                                                        |
| `GEMINI_API_KEY`                      | _(unset)_               | Backend-only Gemini API key; when unset or knowledge is unapproved, Clario serves safe fallback explanations  |
| `GEMINI_MODEL`                        | `gemini-2.5-flash`      | Gemini model ID                                                                                               |
| `GEMINI_TIMEOUT_MS`                   | `15000`                 | Per-attempt Gemini HTTP timeout (ms)                                                                          |
| `GEMINI_MAX_RETRIES`                  | `1`                     | Retry attempts for transient Gemini HTTP failures (`429`, `5xx`)                                              |
| `AI_RATE_LIMIT_MAX`                   | `30`                    | Max requests per IP within `AI_RATE_LIMIT_WINDOW_MS`                                                          |
| `AI_RATE_LIMIT_WINDOW_MS`             | `60000`                 | Explanation rate-limit window (ms)                                                                            |
| `SESSION_TTL_MS`                      | `1800000`               | Temporary report session TTL (ms, default 30 min)                                                             |
| `SESSION_CLEANUP_INTERVAL_MS`         | `300000`                | Periodic expired-session sweep interval (ms, default 5 min)                                                   |
| `UPLOAD_RATE_LIMIT_MAX`               | `10`                    | Max PDF uploads per IP within `UPLOAD_RATE_LIMIT_WINDOW_MS`                                                   |
| `UPLOAD_RATE_LIMIT_WINDOW_MS`         | `60000`                 | Upload rate-limit window (ms)                                                                                 |
| `SESSION_CREATE_RATE_LIMIT_MAX`       | `30`                    | Max session creations per IP within `SESSION_CREATE_RATE_LIMIT_WINDOW_MS`                                     |
| `SESSION_CREATE_RATE_LIMIT_WINDOW_MS` | `60000`                 | Session creation rate-limit window (ms)                                                                       |
| `OCR_ENABLED`                         | `true`                  | Enable local OCR for scanned PDFs                                                                             |
| `OCR_MAX_PAGES`                       | `5`                     | Max pages OCR'd (hard cap 5)                                                                                  |
| `OCR_TIMEOUT_MS`                      | `30000`                 | OCR deadline (ms, hard cap 30000)                                                                             |
| `OCR_MAX_CONCURRENT_JOBS`             | `1`                     | Concurrent OCR jobs (1 to 2); extra jobs get 503                                                              |
| `OCR_MAX_RSS_MB`                      | `1536`                  | Process memory guard for OCR (MB); host needs about 1.5 GB free                                               |

Frontend (build-time, public, never a secret; see `client/.env.example`):

| Variable            | Default   | Purpose                                                                                                                           |
| ------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE_URL` | `/api/v1` | Backend API base URL. Set to `https://YOUR-RENDER-SERVICE.onrender.com/api/v1` when frontend and backend are on separate domains. |

The server listens on `0.0.0.0` at `PORT` (Render sets `PORT`). `CORS_ORIGIN` must exactly match the frontend origin (scheme and host, no trailing slash).

---

## Medical Safety & Privacy Boundaries

- **Educational Only / Not Clinical Validation:** Clario does not diagnose conditions, predict diseases, prescribe treatment, or replace a qualified healthcare professional. Bundled knowledge datasets (`knowledge/`) have not undergone live clinical validation unless marked `APPROVED`.
- **Deterministic Range Authority:** Gemini never computes or overrides `comparisonStatus` or `comparisonExplanation`. Unverified, unmapped, incompatible-unit, or missing-range observations always resolve to `NOT_ASSESSED`.
- **Privacy & Session Lifecycle:** Report data lives in ephemeral server memory and React memory (never `localStorage` or disk temp files) and requires `x-session-token` on every session endpoint. Explicit deletion removes session data and cached jobs from Clario application memory; third-party retention (such as requests sent to Google's Gemini API when configured) is governed by the external provider's policies rather than Clario's session store.

---

## PDF / OCR & Deployment Limitations

- **Scanned PDFs (local OCR, best effort):** Digital PDFs use `unpdf` (max `5 MB`, max `20` pages). Image-only PDFs go through local `tesseract.js` OCR (max `5` pages, hard `30s` deadline, concurrency and memory guards, workers always terminated, no external OCR service). OCR rows are always `UNVERIFIED` and carry confidence and page provenance. Low-confidence or ambiguous lines (for example `1O.6`) are never auto-corrected; they are listed for human review. OCR can misread superscripts such as `10^9/L`; such rows are held back, not guessed.
- **Known limits:** OCR accuracy depends on scan quality; the `unpdf` text parse is not hard-timeboxed (bounded only by 5 MB / 20 pages); state is single-process in-memory; knowledge stays `PENDING_REVIEW`; no clinician review has been done.
- **Checklists:** see `docs/DEPLOYMENT_CHECKLIST.md` and `docs/SECURITY.md`.
- **Browser QA:** `npm run qa:browser` (Playwright, 390/768/1280 px, screenshots in `docs/qa-screenshots/`).
- **Process-Local State:** Both `ReportSessionStore` and `ExplanationJobCache` are in-memory and **process-local**. Multi-instance horizontal scaling without sticky sessions or a shared external store (e.g., Redis) will not share sessions or retry deduplication across processes.

---

## Verification & Documentation

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` on pushes and pull requests to `main`.

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Additional documentation:

- [Architecture](docs/ARCHITECTURE.md)
- [API Specification](docs/API.md)
- [Security](docs/SECURITY.md)
- [Testing](docs/TESTING.md)
- [Postman Collection](docs/postman/Clario.postman_collection.json)
