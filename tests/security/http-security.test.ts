import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';

const env = loadEnvConfig({
  NODE_ENV: 'production',
  PORT: '4000',
  CORS_ORIGIN: 'http://localhost:5173',
});
const app = createApp({ env });

describe('Security Boundaries', () => {
  it('matches CORS_ORIGIN exactly (no trailing slash, no sibling origins)', async () => {
    const pagesApp = createApp({
      env: loadEnvConfig({
        NODE_ENV: 'production',
        PORT: '4000',
        CORS_ORIGIN: 'https://clario.pages.dev',
      }),
    });
    const exact = await request(pagesApp)
      .get('/api/v1/health')
      .set('Origin', 'https://clario.pages.dev');
    expect(exact.headers['access-control-allow-origin']).toBe('https://clario.pages.dev');
    for (const origin of ['https://clario.pages.dev/', 'https://other.pages.dev']) {
      const res = await request(pagesApp).get('/api/v1/health').set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('sets Helmet security headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('enforces CORS origin allowlist', async () => {
    const allowed = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const disallowed = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com');
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects malformed JSON without exposing stack traces', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: {
        code: 'BAD_REQUEST',
        message: 'Malformed JSON request body',
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('SyntaxError');
  });

  it('rejects oversized JSON payloads above 100kb', async () => {
    const oversized = JSON.stringify({ data: 'a'.repeat(120 * 1024) });
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(oversized);

    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
      },
    });
  });

  describe('TRUST_PROXY and rate-limiter client IP handling', () => {
    it('ignores spoofed X-Forwarded-For headers when proxy is disabled (TRUST_PROXY=false)', async () => {
      const noProxyEnv = loadEnvConfig({
        NODE_ENV: 'production',
        TRUST_PROXY: 'false',
        AI_RATE_LIMIT_MAX: '1',
        AI_RATE_LIMIT_WINDOW_MS: '60000',
      });
      const noProxyApp = createApp({ env: noProxyEnv });

      const first = await request(noProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.1')
        .send({});
      expect(first.status).not.toBe(429);

      const spoofedSecond = await request(noProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.2')
        .send({});
      expect(spoofedSecond.status).toBe(429);
      expect(spoofedSecond.body).toMatchObject({
        error: {
          code: 'RATE_LIMITED',
        },
      });
    });

    it('uses the forwarded client IP per client when behind one trusted proxy (TRUST_PROXY=1)', async () => {
      const singleProxyEnv = loadEnvConfig({
        NODE_ENV: 'production',
        TRUST_PROXY: '1',
        AI_RATE_LIMIT_MAX: '1',
        AI_RATE_LIMIT_WINDOW_MS: '60000',
      });
      const singleProxyApp = createApp({ env: singleProxyEnv });

      const clientAFirst = await request(singleProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.10')
        .send({});
      expect(clientAFirst.status).not.toBe(429);

      const clientASecond = await request(singleProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.10')
        .send({});
      expect(clientASecond.status).toBe(429);

      // Spoofing an earlier hop must still resolve to the rightmost trusted hop (198.51.100.10)
      const clientASpoofedHop = await request(singleProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '203.0.113.99, 198.51.100.10')
        .send({});
      expect(clientASpoofedHop.status).toBe(429);

      // A different forwarded client IP gets its own rate-limit bucket
      const clientBFirst = await request(singleProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.11')
        .send({});
      expect(clientBFirst.status).not.toBe(429);
    });

    it('ignores spoofed X-Forwarded-For headers when the connecting peer is not a trusted proxy IP', async () => {
      const strictIpProxyEnv = loadEnvConfig({
        NODE_ENV: 'production',
        TRUST_PROXY: '10.0.0.1',
        AI_RATE_LIMIT_MAX: '1',
        AI_RATE_LIMIT_WINDOW_MS: '60000',
      });
      const strictIpProxyApp = createApp({ env: strictIpProxyEnv });

      const first = await request(strictIpProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.20')
        .send({});
      expect(first.status).not.toBe(429);

      const secondSpoofed = await request(strictIpProxyApp)
        .post('/api/v1/reports/sessions/test-session/explanations')
        .set('X-Forwarded-For', '198.51.100.21')
        .send({});
      expect(secondSpoofed.status).toBe(429);
    });
  });
});
