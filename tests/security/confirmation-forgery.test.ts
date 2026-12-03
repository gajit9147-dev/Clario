import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';

const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' });

const hgb = {
  rawTestName: 'Hemoglobin',
  rawValue: 10.5,
  rawUnit: 'g/dL',
  rawReferenceRange: '12.0 - 16.0',
};

interface SessionData {
  sessionId: string;
  accessToken: string;
  observations: Array<{ id: string; verificationStatus: string }>;
}

async function newSession(app: ReturnType<typeof createApp>): Promise<SessionData> {
  const res = await request(app)
    .post('/api/v1/reports/sessions')
    .send({ observations: [hgb] });
  expect(res.status).toBe(201);
  return (res.body as { data: SessionData }).data;
}

describe('Forged confirmation requests are rejected server-side', () => {
  it.each(['CONFIRMED', 'CORRECTED'])(
    'rejects %s status supplied when creating a session',
    async (status) => {
      const app = createApp({ env });
      const res = await request(app)
        .post('/api/v1/reports/sessions')
        .send({ observations: [{ ...hgb, verificationStatus: status }] });
      expect(res.status).toBe(400);
    },
  );

  it('rejects any verificationStatus on manual observation entry and keeps new rows UNVERIFIED', async () => {
    const app = createApp({ env });
    const session = await newSession(app);
    const forged = await request(app)
      .post(`/api/v1/reports/sessions/${session.sessionId}/observations`)
      .set('x-session-token', session.accessToken)
      .send({ ...hgb, verificationStatus: 'CONFIRMED' });
    expect(forged.status).toBe(400);

    const plain = await request(app)
      .post(`/api/v1/reports/sessions/${session.sessionId}/observations`)
      .set('x-session-token', session.accessToken)
      .send(hgb);
    expect(plain.status).toBe(201);
    const rows = (plain.body as { data: SessionData }).data.observations;
    expect(rows.every((row) => row.verificationStatus === 'UNVERIFIED')).toBe(true);
  });

  it('keeps pasted-text observations UNVERIFIED and excluded from analysis until confirmed', async () => {
    const app = createApp({ env });
    const res = await request(app)
      .post('/api/v1/reports/sessions/parse-text')
      .send({ reportText: 'Hemoglobin: 10.5 g/dL (12.0 - 16.0)' });
    expect(res.status).toBe(201);
    const data = (res.body as { data: SessionData }).data;
    expect(data.observations[0]?.verificationStatus).toBe('UNVERIFIED');
    const analysis = await request(app)
      .get(`/api/v1/reports/sessions/${data.sessionId}/analysis`)
      .set('x-session-token', data.accessToken);
    expect(
      (analysis.body as { data: { results: Array<{ comparisonStatus: string }> } }).data.results[0]
        ?.comparisonStatus,
    ).toBe('NOT_ASSESSED');
  });

  it('requires the session token for the confirmation action', async () => {
    const app = createApp({ env });
    const session = await newSession(app);
    const id = session.observations[0]?.id ?? '';
    const noToken = await request(app)
      .patch(`/api/v1/reports/sessions/${session.sessionId}/observations/${id}/confirm`)
      .send({ verificationStatus: 'CONFIRMED' });
    expect(noToken.status).toBe(403);
    const wrongToken = await request(app)
      .patch(`/api/v1/reports/sessions/${session.sessionId}/observations/${id}/confirm`)
      .set('x-session-token', 'not-the-token')
      .send({ verificationStatus: 'CONFIRMED' });
    expect(wrongToken.status).toBe(403);
  });

  it('rejects CONFIRMED that silently changes values, and CORRECTED with no change', async () => {
    const app = createApp({ env });
    const session = await newSession(app);
    const id = session.observations[0]?.id ?? '';
    const url = `/api/v1/reports/sessions/${session.sessionId}/observations/${id}/confirm`;

    const sneaky = await request(app)
      .patch(url)
      .set('x-session-token', session.accessToken)
      .send({ rawValue: 13, verificationStatus: 'CONFIRMED' });
    expect(sneaky.status).toBe(400);

    const noChange = await request(app)
      .patch(url)
      .set('x-session-token', session.accessToken)
      .send({ verificationStatus: 'CORRECTED' });
    expect(noChange.status).toBe(400);

    const stillUnverified = await request(app)
      .get(`/api/v1/reports/sessions/${session.sessionId}`)
      .set('x-session-token', session.accessToken);
    expect(
      (stillUnverified.body as { data: SessionData }).data.observations[0]?.verificationStatus,
    ).toBe('UNVERIFIED');

    const ok = await request(app)
      .patch(url)
      .set('x-session-token', session.accessToken)
      .send({ rawValue: 11, verificationStatus: 'CORRECTED' });
    expect(ok.status).toBe(200);
  });

  it('rejects confirming an observation that has no value', async () => {
    const app = createApp({ env });
    const res = await request(app)
      .post('/api/v1/reports/sessions')
      .send({ observations: [{ rawTestName: 'Hemoglobin', rawValue: null }] });
    const data = (res.body as { data: SessionData }).data;
    const id = data.observations[0]?.id ?? '';
    const confirm = await request(app)
      .patch(`/api/v1/reports/sessions/${data.sessionId}/observations/${id}/confirm`)
      .set('x-session-token', data.accessToken)
      .send({ verificationStatus: 'CONFIRMED' });
    expect(confirm.status).toBe(400);
  });
});
