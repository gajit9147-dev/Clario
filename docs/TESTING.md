# Testing Strategy

## Test Suites

| Suite                | Location             | Purpose                                                                                                   | Runner             |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------- | ------------------ |
| Unit Tests           | `tests/unit/`        | Knowledge schema validation, deterministic lookup, case/whitespace normalization, error classes           | Vitest             |
| Integration Tests    | `tests/integration/` | Real Express HTTP endpoint verification via Supertest (`health`, `knowledge` endpoints, validation, 404s) | Vitest + Supertest |
| Security Tests       | `tests/security/`    | Security headers, CORS enforcement, malformed JSON & payload limits, error sanitization                   | Vitest + Supertest |
| Client Smoke Tests   | `client/tests/`      | Presentational shell render verification                                                                  | Vitest             |
| Postman Verification | `docs/postman/`      | Manual/automated API collection covering success, 400 validation, and 404 failure scenarios               | Postman            |

## Quality Gates

All changes must pass before completion:

1. `npm run lint`
2. `npm run typecheck`
3. `npm test`
4. `npm run build`
