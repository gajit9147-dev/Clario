# Deployment Checklist

Clario has NOT been deployed. Complete every item before any public deployment.

## Build and config

- [ ] `npm ci`, `npm run format:check`, `lint`, `typecheck`, `test`, `build` all pass on the release commit.
- [ ] `NODE_ENV=production`; `CORS_ORIGIN` set to the exact client origin.
- [ ] `TRUST_PROXY` set correctly for the proxy in front (wrong value breaks per-IP rate limits).
- [ ] `GEMINI_API_KEY` set only as a server secret (or left empty to use safe fallback); never in `client/`.
- [ ] `UPLOAD_RATE_LIMIT_*`, `AI_RATE_LIMIT_*`, `SESSION_TTL_MS` reviewed.

## Split-domain staging (Cloudflare Pages frontend + Render backend)

- [ ] Backend (Render): `NODE_ENV=production`, `TRUST_PROXY=1`, `CORS_ORIGIN=https://<project>.pages.dev` (exact origin: https, no trailing slash, no path; use a comma-separated list for more than one). Server binds `0.0.0.0` on Render's `PORT`.
- [ ] Frontend (Pages) build variable: `VITE_API_BASE_URL=https://<service>.onrender.com/api/v1` (public, non-secret; baked in at build time, so rebuild after changing it). Unset means `/api/v1` (local dev proxy only).
- [ ] Confirm in the browser that API calls go to the Render URL and that CORS succeeds from the exact Pages origin.
- [ ] Render free tier (512 MB) is too small for OCR (needs about 1.5 GB free); use a paid instance with 2 GB or more, or set `OCR_ENABLED=false`.
- [ ] Never put `GEMINI_API_KEY` or any secret in a `VITE_*` variable.

## OCR and resources

- [ ] Host has at least 1.5 GB RAM free for OCR (`OCR_MAX_RSS_MB`); keep `OCR_MAX_CONCURRENT_JOBS` at 1 on small hosts.
- [ ] `OCR_MAX_PAGES` stays 5 and `OCR_TIMEOUT_MS` stays 30000 (hard caps in code).
- [ ] Reverse proxy enforces request body limit (about 6 MB) and request timeout (about 60 s).
- [ ] Run `npm run qa:browser` against the deployed build; check 390/768/1280 px.

## Privacy and safety

- [ ] No report contents in logs (check proxy access logs too).
- [ ] HTTPS only; HSTS at the proxy.
- [ ] Single process or sticky sessions (sessions are in memory).
- [ ] Clinician review of `knowledge/` completed before leaving `PENDING_REVIEW`. NOT done today.
- [ ] Disclaimer visible on every results screen.

## Known limitations to disclose

OCR accuracy varies with scan quality; superscripts like `10^9/L` can be misread and are held back; max 5 scanned pages; `unpdf` parse is not hard-timeboxed; in-memory single-process state; no clinician review.
