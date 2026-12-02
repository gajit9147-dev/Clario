# Code Standards

## TypeScript

- Strict mode is mandatory (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`).
- `any` is forbidden (`@typescript-eslint/no-explicit-any: error`). Use `unknown` and narrow via Zod or type guards.
- Prefer explicit return types on exported functions and service methods.

## Architecture & Separation of Concerns

- **UI Components (`client/src/components/`)**: Pure presentation only—no business logic, no direct `fetch` calls.
- **Backend Modules (`server/src/modules/`)**: Express-agnostic. Never import `express` types inside `modules/`.
- **Controllers (`server/src/controllers/`)**: Thin HTTP adapters—validate input, invoke module services, forward errors with `next(err)`.

## Validation & Error Handling

- Validate all environment variables, HTTP inputs, and external JSON datasets with Zod.
- Throw typed `AppError` subclasses (`BadRequestError`, `ValidationError`, `NotFoundError`) rather than raw strings or ad-hoc status responses.

## Healthcare Domain Rules

- Never invent medical facts, units, citations, or review statuses.
- Never hardcode universal reference ranges; reference ranges must come from the patient's own lab report.
- Mark unreviewed medical knowledge as `PENDING_REVIEW` with `lastReviewedAt: null`.
- Never log or serialize PHI or secrets in error responses or test fixtures.
