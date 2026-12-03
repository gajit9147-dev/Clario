# Clario — Hackathon Judge Demonstration Script

> **Tagline:** _Medical reports, made understandable._  
> **Demo Asset:** [`docs/demo/synthetic-cbc-demo-report.pdf`](demo/synthetic-cbc-demo-report.pdf) (**Fictional Synthetic Demo Data — zero real patient information**)  
> **Time Target:** ~3–4 minutes

---

## 1. The Problem (~30s)

- Patients routinely receive Complete Blood Count (CBC) PDFs packed with abbreviations (`HGB`, `WBC`, `PLT`, `MCV`, `RDW`), differing laboratory units, and out-of-context numbers.
- When patients paste raw lab reports into generic chatbots:
  - LLMs can **hallucinate universal "normal ranges"** instead of using the patient's own lab reference range (which varies by lab assay, analyzer, age, and sex).
  - LLMs can invent **diagnoses, medications, or false reassurance** ("nothing to worry about").
  - Sensitive personal health data gets dumped into chat logs without user-controlled minimization or session lifecycle.

---

## 2. The Solution (~30s)

**Clario** helps patients understand CBC reports in plain language while enforcing **deterministic medical safety and strict data minimization**:

1. **Report Ingestion & Human-in-the-Loop Verification:** Parses digital CBC PDFs or manual entries, preserving original values and requiring explicit patient confirmation before analysis.
2. **Deterministic Reference-Range Engine:** Every status (`Within Range`, `Below Range`, `Above Range`, or `Not Assessed`) is computed 100% deterministically in application code — **never by Gemini** — using **only** the reference range supplied on the patient's report.
3. **Grounded Educational Layer + Doctor Questions:** Pairs verified comparison statuses with plain-language educational context and neutral, non-diagnostic questions to bring to a healthcare professional.

---

## 3. Architecture (~30s)

- **Frontend (`client/`, React 19 + Vite + TypeScript + Tailwind CSS):**
  - Clean step-by-step workflow: Landing -> Upload PDF / Manual Entry -> Extraction Review -> Processing -> Results Dashboard.
  - Strictly matches backend explanations to their exact `observationId` via [`explanationMatcher.ts`](../client/src/utils/explanationMatcher.ts) (fail-closed if missing, duplicated, unknown, or mismatched).
  - Zero `localStorage` or browser persistence; secrets never enter the frontend bundle.
- **Backend (`server/`, Node.js + Express + Zod + `unpdf`):**
  - Ephemeral in-memory `ReportSessionStore` with crypto-random access tokens (`timingSafeEqual`), TTL expiration, and process-local `ExplanationJobCache` for safe retry deduplication.
  - Allowlisted AI payload builder (`buildAllowlistedAiObservationPayload`), RAG filter serving only `APPROVED` sources/chunks, and strict schema/contradiction validator (`validateGroundedGeminiResponse`).

---

## 4. Live End-to-End Demo Walkthrough (~90s)

**Pre-Demo Launch:**

```bash
npm run dev
```

Open `http://localhost:5173`. Use only [`docs/demo/synthetic-cbc-demo-report.pdf`](demo/synthetic-cbc-demo-report.pdf) (fictional demo report).

1. **Landing Page:**
   - Point out the prominent medical disclaimer: _"Clario does not diagnose or replace a healthcare professional."_
   - Highlight the three trust pillars: **Temporary & Private**, **Deterministic Range Check**, and **Educational Only**.
   - Click **Upload CBC PDF Report**.
2. **Upload Synthetic CBC Demo PDF:**
   - Note the transparent message explaining scanned image-only PDFs without selectable text are not supported (users can use manual entry instead).
   - Drag/select `docs/demo/synthetic-cbc-demo-report.pdf` and click **Extract CBC Values**.
3. **Review & Confirm Extracted Values:**
   - Show that all 5 extracted rows (`Hemoglobin`, `WBC`, `Platelets`, `MCV`, `RDW`) start as `UNVERIFIED` — Clario never auto-confirms uncertain extraction.
   - Click **Confirm** on `Hemoglobin`, `WBC`, `Platelets`, and `MCV` (notice `MCV` has **Not supplied** for its reference range). Leave `RDW` as `UNVERIFIED` (or edit one field briefly to show inline correction).
   - Click **Run Analysis & Explanations**.
4. **Results Dashboard (Deterministic Comparisons + Explanations + Doctor Questions):**
   - Walk through all four deterministic outcomes visible on screen:
     - **Hemoglobin (`10.6 g/dL` vs `12.0 - 16.0`)** -> **Below Range** (`BELOW_RANGE`)
     - **WBC (`7.2 10^9/L` vs `4.0 - 11.0`)** -> **Within Range** (`WITHIN_RANGE`)
     - **Platelets (`485 K/uL` vs `150 - 450`)** -> **Above Range** (`ABOVE_RANGE`)
     - **MCV (`91 fL`, range Not supplied)** -> **Not Assessed** (`NOT_ASSESSED`: Clario refuses to guess a universal range!)
     - **RDW (`UNVERIFIED`)** -> **Not Assessed** (`NOT_ASSESSED`: unconfirmed values are never medically assessed!)
   - Show the plain-language explanation area (grounded `APPROVED` explanation when approved knowledge + `GEMINI_API_KEY` are configured, or Clario's transparent safety fallback when seed knowledge is `PENDING_REVIEW`), plus **Questions for Your Doctor**.
5. **Privacy & Session Deletion:**
   - Scroll to **Temporary Privacy Session**: point out automatic TTL expiration, zero `localStorage`, and explicit **Delete Report Session** button.
   - Click **Delete Report Session** (or **Start Over** -> **Confirm & Remove Session**) to verify application-memory deletion confirmation returns cleanly on the Landing Page.

---

## 5. Security & Privacy (~30s)

- **Ephemeral In-Memory Storage:** PDF bytes are parsed in RAM via `multer.memoryStorage()` (never written to disk temp files); sessions live only in server RAM with configurable TTL and periodic cleanup.
- **Session Isolation:** Every session route requires a timing-safe `x-session-token` (`403 Forbidden` on wrong token, `404 Not Found` on deleted/expired session).
- **Zero PII in Logs or Prompts:** Recursive nested metadata redaction (`sanitizeForSafeLogging`) + strict allowlisted AI payload (`buildAllowlistedAiObservationPayload`) ensures patient names, raw text lines, and tokens are never logged or sent to Gemini.

---

## 6. Limitations (~20s)

- **CBC Scope & Digital PDFs Only:** Supports 9 canonical CBC concepts (`HGB`, `RBC`, `WBC`, `PLT`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW`) and text-based digital PDFs (max `5 MB`, `20` pages) and best-effort local OCR for scanned PDFs (max `5` pages; OCR rows are always UNVERIFIED).
- **Educational Only:** Bundled knowledge files await clinician approval (`PENDING_REVIEW`) before grounded AI mode activates in production; fallback explanations preserve all deterministic analysis safely.
- **Process-Local State:** `ReportSessionStore` and `ExplanationJobCache` operate within a single server process.

---

## 7. Future Scope (~15s)

- Clinician review workflow to promote `knowledge/` concepts to `APPROVED`.
- Shared store (e.g., Redis) for multi-instance session and retry deduplication.
- Expansion beyond CBC panels (BMP/CMP, lipid panels) using the same deterministic unit/range verification architecture.
