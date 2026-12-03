# Clario — System Architecture

> **Single Source of Truth** for Clario (_Medical reports, made understandable_).  
> All modules, dependencies, boundaries, and technical decisions must conform to this document.

---

## 1. Architectural Overview

Clario is a TypeScript full-stack monorepo organized into clearly isolated layers:

- **`client/`**: React + Vite single-page web application responsible solely for presentation, user interaction, and HTTP communication with the backend API.
- **`server/`**: Node.js + Express HTTP API and modular domain backend.
- **`knowledge/`**: Version-controlled, schema-validated medical knowledge seed data (concepts, educational chunks, and source metadata). Completely separate from patient report data.
- **`database/`**: Future relational schema migrations and operational seeds (reserved for patient-session / report metadata in later phases; must never mix with unreviewed or static knowledge unless explicitly migrated).
- **`tests/`**: Cross-cutting `unit/`, `integration/`, `security/`, `evaluation/`, and `fixtures/` suites.
- **`docs/`**: Architecture, API, Database, Security, Testing, Development, Code Standards, and ADRs.

---

## 2. Frontend / Backend Separation

- `client/` and `server/` are separate npm workspaces with independent builds and dependencies.
- `client/` **must never** import files from `server/` or `knowledge/` directly.
- All communication between `client/` and `server/` occurs exclusively over versioned JSON HTTP APIs under `/api/v1/*`.
- **Zero business logic in UI components**: `client/src/components/` contains pure presentational components; API calls live in `client/src/services/`, state orchestration in `client/src/features/` and `client/src/hooks/`.

---

## 3. Backend Module Boundaries & Dependency Direction

Inside `server/src/`, dependencies flow strictly downward:

```text
routes/ ──▶ controllers/ ──▶ modules/ ──▶ schemas/ & types/ & utils/
   │
   └──▶ middleware/ (validation, requestId, errorHandler)
```

### Rules

1. **`routes/`**: Defines HTTP paths and attaches middleware (`validateRequest`). Contains no business logic.
2. **`controllers/`**: Translates Express `Request`/`Response` into domain service calls and formats standard JSON envelopes.
3. **`modules/`**: Express-agnostic domain services. **No module may import `express` (`Request`, `Response`, `NextFunction`).**
   - `ingestion/`: Future file upload & format validation.
   - `extraction/`: PDF parsing; `ocr/` holds local tesseract.js OCR with limits.
   - `normalization/`: Future unit & test-name normalization.
   - `analysis/`: Future deterministic comparison against the **patient's own laboratory reference ranges**. Must remain strictly isolated from `ai/` and `rag/`.
   - `knowledge/`: Medical Knowledge Engine. Loads, validates, and deterministically retrieves reviewed medical concepts, aliases, chunks, and sources from `knowledge/`.
   - `rag/`: Future grounded retrieval orchestration (reads from `knowledge/` only via `knowledge/` public service interface).
   - `ai/`: Future Gemini explanation layer (stateless adapter; receives structured grounded inputs only).
   - `privacy/`: Future PII/PHI redaction and sanitization before logging or external AI calls.

---

## 4. Medical Knowledge Engine Separation

- Medical knowledge lives in `knowledge/` (`concepts/`, `explanations/`, `sources/`) as version-controlled JSON datasets.
- **Strict Separation**: Patient report data must **never** be stored in `knowledge/` or the medical knowledge store.
- **No Hardcoded Normal Ranges**: Clario never embeds universal "normal" reference ranges in knowledge seed data or analysis defaults. Reference ranges must always come from the patient's own lab report.
- **Review Traceability**: Every concept, chunk, and source carries a `KnowledgeReview` status (`PENDING_REVIEW`, `IN_REVIEW`, `APPROVED`, `NEEDS_REVISION`, `DEPRECATED`). Unverified entries must remain `PENDING_REVIEW` with `lastReviewedAt: null`.
- **Deterministic Retrieval**: `server/src/modules/knowledge/` performs exact canonical-code and alias matching with case-insensitive and whitespace-normalized lookup—without LLMs or vector databases.

---

## 5. Validation & Error Handling Strategy

- **Runtime Validation**: All external boundaries—environment variables (`server/src/config/env.ts`), HTTP request inputs (`middleware/validateRequest.ts`), and medical knowledge seed files (`modules/knowledge/knowledge.schema.ts`)—are validated with **Zod**.
- **Centralized Error Handling**:
  - Domain and HTTP errors extend `AppError` (`server/src/utils/errors.ts`) with explicit HTTP status codes and machine-readable error codes (`VALIDATION_ERROR`, `NOT_FOUND`, `BAD_REQUEST`, `INTERNAL_ERROR`).
  - Controllers forward errors via `next(err)` to `middleware/errorHandler.ts`.
  - Error responses follow a uniform JSON envelope:
    ```json
    {
      "error": {
        "code": "VALIDATION_ERROR",
        "message": "Human-readable error summary",
        "details": [],
        "requestId": "uuid"
      }
    }
    ```
  - Stack traces and internal filesystem paths are never exposed in production (`NODE_ENV=production`).

---

## 6. Security Boundaries

- HTTP security headers via `helmet`.
- Strict CORS origin allowlist configured via `CORS_ORIGIN`.
- Request JSON body size limits (`100kb` default on foundation API).
- `x-powered-by` disabled.
- Every request is tagged with an `X-Request-Id` header for traceability without logging PHI or secrets.
- Environment variables are validated at startup; missing or invalid configuration causes an immediate non-zero exit.

---

## 7. TypeScript & Tooling Standards

- Root `tsconfig.base.json` enforces `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true`, and `noFallthroughCasesInSwitch: true`.
- `any` is prohibited across both `client/` and `server/` via ESLint (`@typescript-eslint/no-explicit-any: "error"`).
- ESLint (flat config) and Prettier run from the repository root with zero duplicated configs.

---

## 8. Testing Architecture

- **Unit tests (`tests/unit/`, `client/tests/`)**: Fast deterministic tests using Vitest (knowledge schema validation, retrieval normalization, error classes, UI smoke tests).
- **Integration tests (`tests/integration/`)**: Real HTTP tests against the Express `app` via Supertest (health endpoint, knowledge endpoints, validation errors, 404/error envelopes).
- **Security tests (`tests/security/`)**: Security headers, CORS policy, oversized/malformed payload handling, and error sanitization checks.
- **API Verification**: Postman Collection + Environment stored in `docs/postman/` (zero secrets or PHI).
