# Clario API Specification (v1)

Base URL (local): `http://localhost:4000`  
API Prefix: `/api/v1`

---

## Response Envelopes

### Success Response

```json
{
  "data": {},
  "meta": {
    "requestId": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

### Error Response

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request parameters",
    "details": [
      {
        "path": "query.q",
        "message": "Query parameter 'q' is required"
      }
    ],
    "requestId": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

---

## Endpoints

### 1. Health Check

- **GET** `/api/v1/health`
- **200 OK**:

```json
{
  "data": {
    "status": "ok",
    "service": "clario-server",
    "environment": "development",
    "timestamp": "2026-12-02T17:00:00.000Z"
  },
  "meta": {
    "requestId": "..."
  }
}
```

### 2. List CBC Knowledge Concepts

- **GET** `/api/v1/knowledge/concepts`
- **200 OK**: Returns all validated `MedicalConcept` records sorted deterministically by `canonicalCode`.

### 3. Lookup Concept by Code or Alias

- **GET** `/api/v1/knowledge/lookup?q=<term>`
- **Query Validation**: `q` must be a non-empty string after trimming (`1..100` characters).
- **Behavior**: Case-insensitive, whitespace-normalized lookup matching canonical code first, then concept aliases.
- **200 OK**: Returns `{ matchType: "CANONICAL_CODE" | "ALIAS", matchedOn, concept, chunks, sources }`.
- **400 Bad Request** (`VALIDATION_ERROR`): Missing, blank, or oversized `q`.
- **404 Not Found** (`NOT_FOUND`): No concept matches the normalized query.

### 4. Get Concept by Canonical Code

- **GET** `/api/v1/knowledge/concepts/:code`
- **Path Validation**: `code` must match `^[A-Za-z0-9_-]{1,20}$`.
- **200 OK**: Returns `{ matchType: "CANONICAL_CODE", matchedOn, concept, chunks, sources }`.
- **400 Bad Request** (`VALIDATION_ERROR`): Invalid code format.
- **404 Not Found** (`NOT_FOUND`): Unknown canonical code.
