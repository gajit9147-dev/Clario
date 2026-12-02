# Security & Privacy Architecture

## 1. Core Healthcare Data Principles

1. **Knowledge vs. Patient Data Isolation**: Static medical knowledge (`knowledge/`) is strictly separated from any future patient report data. Patient data must never be written into `knowledge/` or knowledge seed files.
2. **No PHI in Logs, Errors, or Postman Collections**:
   - Structured error responses return only safe error codes, validation messages, and `requestId`.
   - Postman collections and test fixtures must never include real patient names, DOBs, MRNs, API keys, or secrets.
3. **No Unverified Medical Claims**: Knowledge entries default to `PENDING_REVIEW` (`lastReviewedAt: null`) until reviewed by a qualified medical reviewer. No hardcoded universal reference ranges are permitted.

## 2. HTTP & Application Controls

- **Security Headers**: `helmet()` applied globally in `server/src/app.ts`; `x-powered-by` is disabled.
- **CORS**: Restricted to explicit `CORS_ORIGIN` values configured via validated environment variables.
- **Input Validation**: All query parameters, route parameters, and JSON payloads are validated with Zod before reaching controllers/services.
- **Payload Limits**: Express JSON body parser enforces a `100kb` limit by default; malformed JSON returns a clean `400 BAD_REQUEST` response without stack traces.
- **Environment Validation**: `server/src/config/env.ts` validates required configuration on startup and fails fast on invalid settings.

## 3. Secret Management

- Local environment variables belong in `.env` (git-ignored via `.gitignore`).
- `.env.example` documents safe non-secret defaults and placeholder variable names only.
