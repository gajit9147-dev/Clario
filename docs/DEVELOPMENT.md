# Development Guide

## Prerequisites

- Node.js `>= 22`
- npm `>= 10`
- Postman (for importing and running the API collection in `docs/postman/`)

## Setup

1. Copy `.env.example` to `.env` at the repository root (or `server/.env` if running standalone):
   ```bash
   cp .env.example .env
   ```
2. Install workspace dependencies from the repository root:
   ```bash
   npm install
   ```

## Common Scripts

Run from repository root:

- `npm run dev` — Start both `client` (Vite) and `server` (`tsx watch`) in development mode
- `npm run dev:server` — Start backend API only (`http://localhost:4000`)
- `npm run dev:client` — Start frontend dev server only (`http://localhost:5173`)
- `npm run lint` — Run ESLint across `client`, `server`, and `tests`
- `npm run format:check` — Verify Prettier formatting
- `npm run typecheck` — Run strict TypeScript type-checking for all workspaces
- `npm test` — Run all Vitest unit, integration, security, and client tests
- `npm run build` — Build `server` and `client` production artifacts

## API Testing with Postman

1. Start the backend server:
   ```bash
   npm run dev:server
   ```
2. Open Postman and import:
   - Collection: `docs/postman/Clario.postman_collection.json`
   - Environment: `docs/postman/Clario.local.postman_environment.json`
3. Select the **Clario Local** environment (`baseUrl = http://localhost:4000`, `apiPrefix = /api/v1`).
4. Run all requests in the collection (includes status code, envelope structure, validation error, and not-found assertions).
5. **Security rule**: Never commit API keys, tokens, or patient information into Postman files.
