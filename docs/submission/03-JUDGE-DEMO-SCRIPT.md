# Clario — 3-Minute Judge Demo Script

**Total Target Time:** ~3 minutes  
**Demo Input File:** `docs/demo/synthetic-cbc-demo-report.pdf` (paired with `docs/demo/synthetic-cbc-demo-data.json`, explicitly marked `"fictionalDemoData": true`)  
**Expected Synthetic Rows:**

- `HGB` = `10.6` -> `BELOW_RANGE`
- `WBC` = `7.2` -> `WITHIN_RANGE`
- `PLT` = `485` -> `ABOVE_RANGE`
- `MCV` = `91` (no lab reference range) -> `NOT_ASSESSED`
- `RDW` = `13.8` (left `UNVERIFIED`) -> `NOT_ASSESSED`

> **Presenter Note:** Before starting, ensure the local backend (`http://localhost:4000`) and frontend (`http://localhost:5173`) are running, and note that live Chrome browser QA and screenshot capture have not yet been recorded in this workspace (see `05-SUBMISSION-CHECKLIST.md`).

---

## Step 1: Introduce the Problem (~15s)

- **Say:** _"Patients often receive CBC lab reports filled with abbreviations like HGB, WBC, PLT, MCV, and RDW without plain-language context. Searching online or pasting raw PDFs into generic chatbots risks hallucinated reference ranges, silent OCR/extraction mistakes, or unsafe diagnostic advice. Clario—'Medical reports, made understandable'—solves this with deterministic math, human verification, and strict AI guardrails."_

## Step 2: Open Clario (~15s)

- **Action:** Open the Clario landing page.
- **Point out:**
  - The tagline: **"Medical reports, made understandable."**
  - The clear educational disclaimer stating Clario is an educational tool, not a diagnostic or treatment tool.
  - The primary **Start / Upload Report** action.

## Step 3: Upload the Synthetic CBC PDF (~20s)

- **Action:** Select `docs/demo/synthetic-cbc-demo-report.pdf` and submit the upload.
- **Point out:**
  - Visible file name, file size, and upload progress indicator.
  - Fictional demo data notice (`synthetic-cbc-demo-report.pdf` contains synthetic data only).
  - Backend validation enforces `%PDF-` signature, `5 MB` max size, and `20` pages max in memory without writing files to disk.

## Step 4: Review Extracted Observations (~25s)

- **Action:** Inspect the Extraction Review screen.
- **Point out:**
  - Each extracted CBC observation displays its original extracted value, unit, and lab-supplied reference range (or notes when a range is missing, as with `MCV`).
  - Uncertain rows are clearly marked unverified and **never silently approved**.
  - Users can confirm, edit, exclude, or manually add observations.

## Step 5: Confirm Selected Values (~15s)

- **Action:** Confirm `HGB` (`10.6`), `WBC` (`7.2`), `PLT` (`485`), and `MCV` (`91`, missing range), while leaving `RDW` (`13.8`) **unverified** (and optionally demonstrate manual entry/editing if time permits), then click **Run Analysis**.
- **Point out:** _"Only values I explicitly confirm will be evaluated against lab-supplied ranges."_

## Step 6: Show Deterministic Results (~25s)

- **Action:** Show the Results screen.
- **Point out all four deterministic statuses:**
  - `HGB` (`10.6`) -> **`BELOW_RANGE`**
  - `WBC` (`7.2`) -> **`WITHIN_RANGE`**
  - `PLT` (`485`) -> **`ABOVE_RANGE`**
  - `MCV` (`91`, no reference range) -> **`NOT_ASSESSED`**
  - `RDW` (`13.8`, unverified) -> **`NOT_ASSESSED`**
- **Say:** _"Clario never invents a reference range for MCV and never evaluates unverified RDW values."_

## Step 7: Explain the Safe Fallback (~20s)

- **Action:** Trigger/view the explanation section and highlight the knowledge status badge.
- **Point out:**
  - The **`Pending Review (Safe Fallback)`** (`FALLBACK_UNVERIFIED_KNOWLEDGE`) indicator.
  - **Say:** _"All bundled CBC knowledge files currently have `review.status = PENDING_REVIEW`. Rather than presenting unreviewed medical text as clinician-approved, Clario automatically falls back to deterministic, safe educational framing and rejects any AI output that attempts to diagnose, prescribe, or contradict lab ranges."_

## Step 8: Show Doctor Questions (~15s)

- **Action:** Scroll to the neutral doctor-discussion questions and source labels.
- **Point out:**
  - Questions are neutral prompts designed to help the patient ask their clinician about out-of-range or unassessed results—never diagnostic conclusions.

## Step 9: Demonstrate Session Deletion (~15s)

- **Action:** Click **Delete Session** and confirm deletion in the prompt.
- **Point out:**
  - Immediate deletion from in-memory storage (`DELETE /api/v1/reports/sessions/:sessionId` with timing-safe `x-session-token` verification), plus automatic 30-minute TTL expiry (`SESSION_TTL_MS = 1800000`).

## Step 10: Close with Limitations and Impact (~15s)

- **Say:** _"To be transparent about current limitations: Clario currently supports digital-text CBC PDFs plus best-effort local OCR for scanned PDFs (5 pages max, always UNVERIFIED until you confirm), its bundled medical knowledge is `PENDING_REVIEW` awaiting clinician sign-off, and sessions are single-process in-memory (not horizontally scaled). Even with those boundaries, Clario demonstrates a practical pattern for safe consumer health AI: deterministic math first, human confirmation before analysis, and fail-closed AI guardrails."_
