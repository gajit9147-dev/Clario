# Database & Knowledge Store Architecture

## Separation of Stores

Clario enforces a strict boundary between **static medical knowledge** and **future operational/patient data**:

1. **Medical Knowledge Store (`knowledge/`)**
   - Stored as version-controlled, Zod-validated JSON datasets:
     - `knowledge/concepts/cbc.concepts.json`
     - `knowledge/explanations/cbc.chunks.json`
     - `knowledge/sources/cbc.sources.json`
   - Loaded and validated in-memory by `server/src/modules/knowledge/`.
   - **Never** stores patient reports, user uploads, or PHI.
   - **Never** stores hardcoded universal normal reference ranges.

2. **Operational Database (`database/`)**
   - `database/migrations/` and `database/seeds/` are reserved for future patient-session and report metadata persistence.
   - No operational database engine is provisioned in the Foundation + CBC Knowledge Engine phase.
