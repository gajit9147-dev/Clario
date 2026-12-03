# Clario API Specification (v1)

Base URL (local): `http://localhost:4000`  
API Prefix: `/api/v1`

---

## Response Envelopes

### Success Response

```json
{
  "data": {},
  "meta": {
    "requestId": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

### Error Response

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request parameters",
    "details": [
      {
        "path": "query.q",
        "message": "Query parameter 'q' is required"
      }
    ],
    "requestId": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

---

## Endpoints

### 1. Health Check

- **GET** `/api/v1/health`
- **200 OK**:

```json
{
  "data": {
    "status": "ok",
    "service": "clario-server",
    "environment": "development",
    "timestamp": "2026-12-02T17:00:00.000Z"
  },
  "meta": {
    "requestId": "..."
  }
}
```

### 2. List CBC Knowledge Concepts

- **GET** `/api/v1/knowledge/concepts`
- **200 OK**: Returns all validated `MedicalConcept` records sorted deterministically by `canonicalCode`.

### 3. Lookup Concept by Code or Alias

- **GET** `/api/v1/knowledge/lookup?q=<term>`
- **Query Validation**: `q` must be a non-empty string after trimming (`1..100` characters).
- **Behavior**: Case-insensitive, whitespace-normalized lookup matching canonical code first, then concept aliases.
- **200 OK**: Returns `{ matchType: "CANONICAL_CODE" | "ALIAS", matchedOn, concept, chunks, sources }`.
- **400 Bad Request** (`VALIDATION_ERROR`): Missing, blank, or oversized `q`.
- **404 Not Found** (`NOT_FOUND`): No concept matches the normalized query.

### 4. Get Concept by Canonical Code

- **GET** `/api/v1/knowledge/concepts/:code`
- **Path Validation**: `code` must match `^[A-Za-z0-9_-]{1,20}$`.
- **200 OK**: Returns `{ matchType: "CANONICAL_CODE", matchedOn, concept, chunks, sources }`.
- **400 Bad Request** (`VALIDATION_ERROR`): Invalid code format.
- **404 Not Found** (`NOT_FOUND`): Unknown canonical code.

---

### 5. Create Report Session (Manual Entry)

- **POST** `/api/v1/reports/sessions`
- **Body**: `{ "observations": [{ "rawTestName", "rawValue", "rawUnit?", "rawReferenceRange?", "verificationStatus?" }] }` (`1..30` items)
- **201 Created**: Returns `{ sessionId, accessToken, createdAt, updatedAt, observations, normalized }`.
- **400 Bad Request** (`VALIDATION_ERROR`): Empty observations, invalid fields, or excessive input size.

### 5a. Upload CBC PDF Report

- **POST** `/api/v1/reports/sessions/upload-pdf`
- **Body**: `multipart/form-data` with field `file` (PDF document, max `5 MB`, max `20` pages, `%PDF-` magic-byte verified)
- **201 Created**: Extracts text via `unpdf` (in memory, no temp files), parses CBC rows (`UNVERIFIED`), normalizes concepts/units, and returns `{ sessionId, accessToken, createdAt, updatedAt, expiresAt, totalPages, skippedLinesCount, warnings, observations, normalized }`.
- **400 Bad Request** (`BAD_REQUEST`): Missing file, non-PDF file, corrupted/encrypted PDF, exceeds `20` pages, or PDF with no readable text after OCR. Scanned PDFs over `5` pages return 400; OCR timeout returns 504 (`OCR_TIMEOUT`); a busy OCR pool returns 503; uploads are rate limited (429). Rows are always `UNVERIFIED`; only the confirm endpoint can set `CONFIRMED`/`CORRECTED`.
- **413 Payload Too Large** (`PAYLOAD_TOO_LARGE`): File exceeds `5 MB`.

### 5b. Parse Pasted CBC Report Text

- **POST** `/api/v1/reports/sessions/parse-text`
- **Body**: `{ "reportText": "..." }` (`1..50000` chars)
- **201 Created**: Returns `{ sessionId, accessToken, skippedLinesCount, warnings, observations, normalized }`.

### 6. Get Report Session

- **GET** `/api/v1/reports/sessions/:sessionId`
- **Headers**: `x-session-token: <accessToken>`
- **200 OK**: Returns `{ sessionId, createdAt, updatedAt, expiresAt, observations }` (never returns `accessToken`).
- **403 Forbidden** (`FORBIDDEN`): Missing or invalid `x-session-token`.
- **404 Not Found** (`NOT_FOUND`): Unknown or expired `sessionId`.

### 6c. Delete Report Session

- **DELETE** `/api/v1/reports/sessions/:sessionId`
- **Headers**: `x-session-token: <accessToken>`
- **200 OK**: Returns `{ deleted: true, sessionId }`.
- **403 Forbidden** (`FORBIDDEN`): Missing or invalid `x-session-token`.
- **404 Not Found** (`NOT_FOUND`): Unknown, already deleted, or expired `sessionId`.

### 6a. Add Manual Observation to Session

- **POST** `/api/v1/reports/sessions/:sessionId/observations`
- **Headers**: `x-session-token: <accessToken>`
- **Body**: `{ "rawTestName", "rawValue", "rawUnit?", "rawReferenceRange?", "verificationStatus?" }` (defaults to `CONFIRMED`)
- **201 Created**: Returns updated session and `normalized` observations.

### 6b. Get Normalized Observations for Session

- **GET** `/api/v1/reports/sessions/:sessionId/normalized`
- **Headers**: `x-session-token: <accessToken>`
- **200 OK**: Returns `{ sessionId, normalized }`.

### 7. Confirm or Correct Observation

- **PATCH** `/api/v1/reports/sessions/:sessionId/observations/:observationId/confirm`
- **Headers**: `x-session-token: <accessToken>`
- **Body**: `{ "verificationStatus": "CONFIRMED" | "CORRECTED" | "REJECTED", ...optionalCorrectedFields }`
- **200 OK**: Returns updated session.

### 8. Run Deterministic CBC Reference-Range Analysis

- **GET** `/api/v1/reports/sessions/:sessionId/analysis`
- **Headers**: `x-session-token: <accessToken>`
- **200 OK**: Returns `{ sessionId, results: AnalysisResult[] }` with exact source `observationId`, deterministic `BELOW_RANGE | WITHIN_RANGE | ABOVE_RANGE | NOT_ASSESSED` statuses, and `assessmentReason`.

### 9. Generate Grounded Explanations (RAG + Gemini / Safe Fallback)

- **POST** `/api/v1/reports/sessions/:sessionId/explanations`
- **Headers**: `x-session-token: <accessToken>`
- **Rate Limited**: Subject to `AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS` (`429 RATE_LIMITED`).
- **Process-Local Retry Deduplication**: In-flight and completed explanations are deduplicated/cached in process memory per `(sessionId, observationsFingerprint)` so overlapping client timeouts/retries reuse the single job within the same server process; edits, additions, deletions, or expiration invalidate cached results.
- **200 OK**: Returns `{ sessionId, analysisResults, explanations }` where each `AnalysisResult` and `GroundedExplanation` includes `observationId` matching its source observation, deterministic `comparisonExplanation`, verified source citations, or safe fallback when approved knowledge is unavailable (`PENDING_REVIEW`).
- **502 / 503 / 504**: Clean error envelope on malformed AI output (`AI_INVALID_OUTPUT`), missing/unavailable provider (`AI_UNAVAILABLE`), or timeout (`AI_TIMEOUT`).
