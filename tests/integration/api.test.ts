import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';

const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000', CORS_ORIGIN: 'http://localhost:5173' });
const app = createApp({ env });

interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
    requestId: string;
  };
}

describe('Clario Backend API Integration Tests', () => {
  it('GET /api/v1/health returns service health and requestId header', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body).toMatchObject({
      data: {
        status: 'ok',
        service: 'clario-server',
        environment: 'test',
      },
      meta: {
        requestId: res.headers['x-request-id'],
      },
    });
  });

  it('GET /api/v1/knowledge/concepts returns all 9 CBC concepts sorted by canonicalCode', async () => {
    const res = await request(app).get('/api/v1/knowledge/concepts');
    expect(res.status).toBe(200);
    const body = res.body as {
      data: { count: number; concepts: Array<{ canonicalCode: string }> };
    };
    expect(body.data.count).toBe(9);
    expect(body.data.concepts.map((c) => c.canonicalCode)).toEqual([
      'HCT',
      'HGB',
      'MCH',
      'MCHC',
      'MCV',
      'PLT',
      'RBC',
      'RDW',
      'WBC',
    ]);
  });

  it('GET /api/v1/knowledge/concepts/:code returns concept on valid code and 404/400 on errors', async () => {
    const okRes = await request(app).get('/api/v1/knowledge/concepts/hgb');
    expect(okRes.status).toBe(200);
    expect(okRes.body).toMatchObject({
      data: {
        matchType: 'CANONICAL_CODE',
        concept: { canonicalCode: 'HGB', fullName: 'Hemoglobin' },
      },
    });

    const notFoundRes = await request(app).get('/api/v1/knowledge/concepts/UNKNOWN');
    expect(notFoundRes.status).toBe(404);
    expect((notFoundRes.body as ApiErrorBody).error.code).toBe('NOT_FOUND');

    const badCodeRes = await request(app).get('/api/v1/knowledge/concepts/invalid!code');
    expect(badCodeRes.status).toBe(400);
    expect((badCodeRes.body as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/v1/knowledge/lookup handles alias, whitespace, validation errors, and 404', async () => {
    const aliasRes = await request(app)
      .get('/api/v1/knowledge/lookup')
      .query({ q: '  packed   cell   volume ' });
    expect(aliasRes.status).toBe(200);
    expect(aliasRes.body).toMatchObject({
      data: {
        matchType: 'ALIAS',
        concept: { canonicalCode: 'HCT' },
      },
    });

    const missingQuery = await request(app).get('/api/v1/knowledge/lookup');
    expect(missingQuery.status).toBe(400);
    expect((missingQuery.body as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');

    const blankQuery = await request(app).get('/api/v1/knowledge/lookup').query({ q: '   ' });
    expect(blankQuery.status).toBe(400);
    expect((blankQuery.body as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');

    const unknownQuery = await request(app)
      .get('/api/v1/knowledge/lookup')
      .query({ q: 'nonexistent biomarker' });
    expect(unknownQuery.status).toBe(404);
    expect((unknownQuery.body as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('returns structured 404 for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect((res.body as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });
});
