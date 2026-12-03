import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import { buildSyntheticCbcPdf } from '../fixtures/synthetic-pdf.js';

const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000', CORS_ORIGIN: 'http://localhost:5173' });

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
  };
}

const validObservation = {
  rawTestName: 'Hemoglobin',
  rawValue: '12.8',
  rawUnit: 'g/dL',
  rawReferenceRange: '12.0 - 16.0',
};

describe('PDF upload boundary handling', () => {
  it('rejects a multipart upload with no file attached', async () => {
    const app = createApp({ env });
    const res = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .field('note', 'no file here');
    expect(res.status).toBe(400);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects a file sent under the wrong multipart field name', async () => {
    const app = createApp({ env });
    const res = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('document', buildSyntheticCbcPdf(['Hemoglobin 13.2 g/dL 12.0 - 16.0']), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('BAD_REQUEST');
  });

  it('rejects uploads with more than one file', async () => {
    const app = createApp({ env });
    const pdf = buildSyntheticCbcPdf(['Hemoglobin 13.2 g/dL 12.0 - 16.0']);
    const res = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('file', pdf, { filename: 'a.pdf', contentType: 'application/pdf' })
      .attach('file', pdf, { filename: 'b.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('BAD_REQUEST');
  });
});

describe('request schema validation boundaries', () => {
  it('rejects a session with zero observations and one with more than 30', async () => {
    const app = createApp({ env });

    const empty = await request(app).post('/api/v1/reports/sessions').send({ observations: [] });
    expect(empty.status).toBe(400);
    expect((empty.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');

    const tooMany = await request(app)
      .post('/api/v1/reports/sessions')
      .send({ observations: Array.from({ length: 31 }, () => ({ ...validObservation })) });
    expect(tooMany.status).toBe(400);
    expect((tooMany.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects unknown body keys and over-long values instead of silently dropping them', async () => {
    const app = createApp({ env });

    const extraKey = await request(app)
      .post('/api/v1/reports/sessions')
      .send({ observations: [{ ...validObservation }], admin: true });
    expect(extraKey.status).toBe(400);
    expect((extraKey.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');

    const longValue = await request(app)
      .post('/api/v1/reports/sessions')
      .send({ observations: [{ ...validObservation, rawValue: '9'.repeat(65) }] });
    expect(longValue.status).toBe(400);
    expect((longValue.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('reports invalid session and observation UUID params with their paths', async () => {
    const app = createApp({ env });

    const badSession = await request(app).get('/api/v1/reports/sessions/not-a-uuid');
    expect(badSession.status).toBe(400);
    const sessionBody = badSession.body as ErrorBody;
    expect(sessionBody.error.code).toBe('VALIDATION_ERROR');
    expect(sessionBody.error.details?.[0]?.path).toBe('params.sessionId');

    const badObservation = await request(app)
      .patch('/api/v1/reports/sessions/not-a-uuid/observations/also-bad/confirm')
      .send({ verificationStatus: 'CONFIRMED' });
    expect(badObservation.status).toBe(400);
    const obsBody = badObservation.body as ErrorBody;
    const paths = obsBody.error.details?.map((detail) => detail.path) ?? [];
    expect(paths).toContain('params.sessionId');
    expect(paths).toContain('params.observationId');
  });

  it('rejects confirmation patches with unknown keys and unknown verification statuses', async () => {
    const app = createApp({ env });
    const created = await request(app)
      .post('/api/v1/reports/sessions')
      .send({ observations: [{ ...validObservation }] });
    expect(created.status).toBe(201);
    const { sessionId, accessToken, observations } = (
      created.body as {
        data: {
          sessionId: string;
          accessToken: string;
          observations: Array<{ id: string }>;
        };
      }
    ).data;
    const observationId = observations[0]?.id ?? '';

    const extraKey = await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${observationId}/confirm`)
      .set('x-session-token', accessToken)
      .send({ verificationStatus: 'CONFIRMED', reviewedBy: 'nurse-1' });
    expect(extraKey.status).toBe(400);
    expect((extraKey.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');

    const badStatus = await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${observationId}/confirm`)
      .set('x-session-token', accessToken)
      .send({ verificationStatus: 'APPROVED' });
    expect(badStatus.status).toBe(400);
    expect((badStatus.body as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});
