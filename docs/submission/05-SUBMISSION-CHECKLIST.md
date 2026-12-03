# Clario — Final Submission Checklist & Evidence Status

## 1. README Review (`README.md`)

- [x] Project overview and module responsibilities (`client/`, `server/src/modules/*`) documented in `README.md`.
- [x] Environment variables table and setup instructions documented.
- [x] Medical safety disclosures (educational only, not diagnostic, `PENDING_REVIEW` knowledge) documented.
- [x] Privacy, PDF/OCR (`5 MB`, `20` pages, digital plus best-effort local OCR (5 pages)), and single-process in-memory limitations disclosed.
- [x] Verification commands documented (`format:check`, `lint`, `typecheck`, `test`, `build`).

## 2. Demo Requirements

- [x] Synthetic demo PDF and dataset present: `docs/demo/synthetic-cbc-demo-report.pdf` and `docs/demo/synthetic-cbc-demo-data.json` (`"fictionalDemoData": true`).
- [x] Demo script prepared: `docs/HACKATHON_DEMO_SCRIPT.md` and `docs/submission/03-JUDGE-DEMO-SCRIPT.md`.
- [x] Covers all 4 deterministic statuses (`BELOW_RANGE`, `WITHIN_RANGE`, `ABOVE_RANGE`, `NOT_ASSESSED`), unverified handling (`RDW`), missing range (`MCV`), `Pending Review (Safe Fallback)`, neutral doctor questions, and session deletion.

## 3. Screenshots Checklist

## 4. Test Evidence Checklist

All automated checks below were verified on the local workspace (with uncommitted capacity/error/security test changes present):

- [x] **Security audit:** `npm audit` -> `found 0 vulnerabilities` (`zod@4.6.7`, `vitest@5.1.2`).
- [x] **Formatting:** `npm run format:check` -> PASS (`All matched files use Prettier code style!`).
- [x] **Linting:** `npm run lint` -> PASS (`eslint .`, 0 errors, 0 warnings).
- [x] **Typechecking:** `npm run typecheck` -> PASS (`@clario/server` & `@clario/client` `tsc --noEmit`).
- [x] **Automated tests (offline/mocked):** `npm test` -> PASS (`Test Files 19 passed (19)`, `Tests 122 passed (122)`, 0 failed, 0 skipped; uses mocked HTTP/Gemini and `jsdom`).
- [x] **Production build:** `npm run build` -> PASS (`server/dist/` `tsc` + `client/dist/` `vite build`).
- [x] **Live Chrome browser QA (390/768/1280 px, keyboard, digital and scanned upload):** `npm run qa:browser` -> 76/76 checks passed against real Chrome (see `docs/qa-screenshots/qa-results.json`). Screenshots kept: review, results and deleted-session views per viewport. Not covered: screen-reader testing, other browsers.

## 5. Deployment Evidence Checklist

- [x] Vite production build (`client/dist/`) and TypeScript backend build (`server/dist/`) succeed locally.
- [x] Backend security middleware (`helmet`, `cors`, `100kb` JSON limit, rate limiting, `x-session-token` `timingSafeEqual`) verified in `server/src/app.ts` and `session.service.ts`.
- [ ] **Live production deployment:** **NOT DEPLOYED** (local workspace only).
- [x] **Reverse-proxy configuration:** `TRUST_PROXY` is explicitly validated in `server/src/config/env.ts` (default `false`) and applied via `app.set('trust proxy', env.TRUST_PROXY)` in `server/src/app.ts`.
- [ ] **Horizontal scaling:** **NOT SUPPORTED** (in-memory `MAX_SESSIONS = 500` and `ExplanationJobCache` `500` cap require single-process execution or sticky sessions + shared store).

## 6. Known Limitations (Must Be Disclosed)

1. **Knowledge status:** All bundled `knowledge/` files (`4` sources, `9` concepts, `9` chunks) have `review.status = "PENDING_REVIEW"` and are **not** clinician-approved.
2. **Scope:** Supports 9 CBC concepts (`HGB`, `RBC`, `WBC`, `PLT`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW`) and up to `30` observations per session.
3. **PDF / OCR:** Digital PDFs (`5 MB`, `20` pages). Scanned PDFs use best-effort local OCR (`5` pages, `30s`); OCR rows stay `UNVERIFIED`, ambiguous or low-confidence lines are never guessed, and superscripts like `10^9/L` may be misread and held back. The `unpdf` parse itself is not hard-timeboxed.
4. **Single-process state:** In-memory session store (`500` active cap, `30m` TTL) and `ExplanationJobCache` (`500` cap) do not survive restarts or scale across multiple backend instances.
5. **External AI data notice:** If Gemini is enabled and called, allowlisted de-identified observation payloads leave the server for Google's Gemini API.

## 7. Final Submission Checklist

- [x] Project summary, architecture, 3-minute judge demo script, and 15 judge Q&As written under `docs/submission/`.
- [x] All claims cross-checked against actual repository behavior; no unimplemented features or clinician approval claimed.
- [ ] Screen-reader and cross-browser (Firefox/Safari) QA not yet done.
- [ ] Obtain clinician review/approval for `knowledge/` if moving beyond `PENDING_REVIEW` fallback.
- [ ] Commit and push final changes (currently uncommitted local changes exist in `server/src/modules/ingestion/session.service.ts`, `server/src/utils/errors.ts`, `tests/security/p0-safety-privacy.test.ts`, plus `docs/submission/`).
