# ADR 0001: Project Foundation & CBC Medical Knowledge Engine

- **Status**: Accepted
- **Date**: 2026-12-02

## Context

Clario requires a strict, modular TypeScript foundation with isolated frontend/backend layers and a traceable, deterministic Medical Knowledge Engine for the CBC MVP prior to introducing PDF extraction, range analysis, RAG, or Gemini explanations.

## Decision

1. Use npm workspaces (`client/`, `server/`) sharing a root `tsconfig.base.json`, root `eslint.config.mjs`, and root `.prettierrc`.
2. Use Express + Zod + Helmet + CORS on the backend with a strict `routes -> controllers -> modules` dependency direction.
3. Store version-controlled medical knowledge in `knowledge/{concepts,explanations,sources}` as JSON validated at load time with Zod, keeping retrieval independent of Express and completely separate from patient data.
4. Use Vitest + Supertest for unit, integration, security, and client smoke testing, plus an exported Postman Collection v2.1 for endpoint verification.

## Consequences

- Zero duplicated TypeScript/lint/formatting configuration across packages.
- Seed knowledge errors (duplicate codes, duplicate aliases, invalid URLs, dangling references) fail fast on load.
- Future modules (`analysis`, `rag`, `ai`, `privacy`) can consume `knowledge.service` cleanly without coupling to HTTP transport.
