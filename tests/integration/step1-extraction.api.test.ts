import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import { buildSyntheticCbcPdf } from '../fixtures/synthetic-pdf.js';

const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000', CORS_ORIGIN: 'http://localhost:5173' });

describe('STEP 1 API — PDF Upload, Text Parse, Manual Entry, Normalization & Verification', () => {
  it('uploads a synthetic CBC PDF, parses & normalizes rows, allows manual entry & confirmation', async () => {
    const app = createApp({ env });
    const pdfBuffer = buildSyntheticCbcPdf([
      'Patient Name: Synthetic Person',
      'Hemoglobin   12.8   g/dL   12.0 - 16.0',
      'Platelets   220   10^9/L   150 - 450',
    ]);

    const uploadRes = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('file', pdfBuffer, {
        filename: 'synthetic-cbc.pdf',
        contentType: 'application/pdf',
      });

    expect(uploadRes.status).toBe(201);
    const uploaded = uploadRes.body as {
      data: {
        sessionId: string;
        accessToken: string;
        totalPages: number;
        observations: Array<{ id: string; verificationStatus: string }>;
        normalized: Array<{ canonicalConceptCode: string; normalizationStatus: string }>;
      };
    };

    expect(uploaded.data.totalPages).toBe(1);
    expect(uploaded.data.observations).toHaveLength(2);
    expect(uploaded.data.observations[0]?.verificationStatus).toBe('UNVERIFIED');
    expect(uploaded.data.normalized.map((n) => n.canonicalConceptCode)).toEqual(['HGB', 'PLT']);
    expect(uploaded.data.normalized.every((n) => n.normalizationStatus === 'MATCHED')).toBe(true);

    const { sessionId, accessToken } = uploaded.data;
    const firstObsId = uploaded.data.observations[0]?.id ?? '';

    // Manual entry into existing session
    const manualRes = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/observations`)
      .set('x-session-token', accessToken)
      .send({
        rawTestName: 'MCV',
        rawValue: 90,
        rawUnit: 'fL',
        rawReferenceRange: '80 - 100',
      });

    expect(manualRes.status).toBe(201);
    expect(
      (manualRes.body as { data: { observations: unknown[] } }).data.observations,
    ).toHaveLength(3);

    // Confirm and correct extracted row
    const confirmRes = await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${firstObsId}/confirm`)
      .set('x-session-token', accessToken)
      .send({
        rawValue: 12.9,
        verificationStatus: 'CORRECTED',
      });
    expect(confirmRes.status).toBe(200);

    // Fetch normalized view
    const normRes = await request(app)
      .get(`/api/v1/reports/sessions/${sessionId}/normalized`)
      .set('x-session-token', accessToken);
    expect(normRes.status).toBe(200);
    expect(normRes.body).toMatchObject({
      data: {
        sessionId,
        normalized: [
          { canonicalConceptCode: 'HGB', verificationStatus: 'CORRECTED' },
          { canonicalConceptCode: 'PLT', verificationStatus: 'UNVERIFIED' },
          { canonicalConceptCode: 'MCV', verificationStatus: 'UNVERIFIED' },
        ],
      },
    });
  });

  it('rejects non-PDF upload and missing multipart file cleanly', async () => {
    const app = createApp({ env });

    const missingFile = await request(app).post('/api/v1/reports/sessions/upload-pdf');
    expect(missingFile.status).toBe(400);

    const nonPdf = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('file', Buffer.from('plain text'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expect(nonPdf.status).toBe(400);
    expect((nonPdf.body as { error: { code: string } }).error.code).toBe('BAD_REQUEST');
  });

  it('supports deterministic CBC text parsing endpoint and rejects blank text', async () => {
    const app = createApp({ env });

    const okRes = await request(app).post('/api/v1/reports/sessions/parse-text').send({
      reportText: 'Hemoglobin   14.2   g/dL   12.0 - 16.0\nHematocrit   42   %   36 - 46',
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body).toMatchObject({
      data: {
        normalized: [
          { canonicalConceptCode: 'HGB', normalizationStatus: 'MATCHED' },
          { canonicalConceptCode: 'HCT', normalizationStatus: 'MATCHED' },
        ],
      },
    });

    const badRes = await request(app)
      .post('/api/v1/reports/sessions/parse-text')
      .send({ reportText: '   ' });
    expect(badRes.status).toBe(400);
  });
});
