# Clario

**Medical reports, made understandable.**

Clario is a modular TypeScript platform designed to help patients understand laboratory reports using deterministic, reviewed medical knowledge isolated from patient report data.

## Current Phase

- **Project Foundation**: Monorepo workspaces (`client/` + `server/`), strict TypeScript, shared ESLint & Prettier, Zod environment/request validation, centralized error handling, and security headers.
- **CBC Medical Knowledge Engine**: Validated, source-traceable seed records (`HGB`, `RBC`, `WBC`, `PLT`, `HCT`, `MCV`, `MCH`, `MCHC`, `RDW`) with deterministic canonical-code and alias lookup.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [API Specification](docs/API.md)
- [Development Guide](docs/DEVELOPMENT.md)
- [Code Standards](docs/CODE_STANDARDS.md)
- [Security](docs/SECURITY.md)
- [Database & Knowledge Store](docs/DATABASE.md)
- [Testing](docs/TESTING.md)

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```

- Backend API: `http://localhost:4000/api/v1/health`
- Frontend Shell: `http://localhost:5173`

## Verification Commands

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

## API Testing with Postman

1. Start the backend server: `npm run dev:server`
2. Import [Clario.postman_collection.json](docs/postman/Clario.postman_collection.json) and [Clario.local.postman_environment.json](docs/postman/Clario.local.postman_environment.json) into Postman.
3. Select the **Clario Local** environment and run the collection.
4. Do not add API keys, secrets, or patient information to exported Postman collections.
