import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';

const app = createApp({ env: loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' }) });

describe('API responses are never cacheable', () => {
  it('sends no-store on session responses and on errors', async () => {
    const created = await request(app)
      .post('/api/v1/reports/sessions')
      .send({ observations: [{ rawTestName: 'Hemoglobin', rawValue: 13.5, rawUnit: 'g/dL' }] });
    expect(created.status).toBe(201);
    expect(created.headers['cache-control']).toBe('no-store');
    expect(created.headers['pragma']).toBe('no-cache');

    const denied = await request(app).get(
      `/api/v1/reports/sessions/${(created.body as { data: { sessionId: string } }).data.sessionId}`,
    );
    expect(denied.status).toBe(403);
    expect(denied.headers['cache-control']).toBe('no-store');

    const missing = await request(app).get('/api/v1/does-not-exist');
    expect(missing.headers['cache-control']).toBe('no-store');
  });
});

describe('PDF upload multipart limits', () => {
  it('rejects extra form fields so uploads carry only the file', async () => {
    const res = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .field('note', 'unexpected')
      .attach('file', Buffer.from('%PDF-1.4\n'), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(400);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
