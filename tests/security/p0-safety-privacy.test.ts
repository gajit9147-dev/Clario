import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import {
  buildDeterministicComparisonExplanation,
  createExplanationService,
  type GeminiClient,
} from '../../server/src/modules/ai/index.js';
import type { AnalysisResult } from '../../server/src/modules/analysis/index.js';
import { createInMemoryReportSessionStore } from '../../server/src/modules/ingestion/index.js';
import { createKnowledgeServiceFromData } from '../../server/src/modules/knowledge/index.js';
import {
  buildAllowlistedAiObservationPayload,
  sanitizeForSafeLogging,
} from '../../server/src/modules/privacy/index.js';
import { createRagService } from '../../server/src/modules/rag/index.js';
import { AppError } from '../../server/src/utils/errors.js';

function createApprovedRag() {
  const knowledge = createKnowledgeServiceFromData({
    sources: [
      {
        id: 'src:medlineplus:cbc',
        name: 'MedlinePlus — CBC',
        publisher: 'MedlinePlus',
        url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
        relevantConcepts: ['HGB'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Reviewer',
          notes: null,
        },
      },
    ],
    concepts: [
      {
        id: 'concept:cbc:HGB',
        canonicalCode: 'HGB',
        fullName: 'Hemoglobin',
        category: 'CBC',
        patientDescription: 'Oxygen-carrying protein in red blood cells.',
        aliases: [{ alias: 'Hemoglobin', kind: 'COMMON_NAME' }],
        supportedUnits: ['g/dL'],
        terminology: [{ system: 'CLINICAL_TERM', label: 'Hemoglobin' }],
        synonyms: ['Haemoglobin'],
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Reviewer',
          notes: null,
        },
      },
    ],
    chunks: [
      {
        id: 'chunk:cbc:HGB:overview',
        conceptCode: 'HGB',
        topic: 'OVERVIEW',
        title: 'Hemoglobin Overview',
        content: 'Hemoglobin carries oxygen in red blood cells.',
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Reviewer',
          notes: null,
        },
      },
    ],
  });
  return createRagService(knowledge);
}

function makeAnalysis(status: AnalysisResult['comparisonStatus']): AnalysisResult {
  return {
    canonicalConceptCode: 'HGB',
    medicalName: 'Hemoglobin',
    originalValue: 10.5,
    originalUnit: 'g/dL',
    parsedNumericValue: 10.5,
    normalizedUnit: 'g/dL',
    originalReferenceRangeText: status === 'NOT_ASSESSED' ? null : '12.0 - 16.0',
    parsedRangeBounds:
      status === 'NOT_ASSESSED'
        ? null
        : {
            kind: 'BOUNDED',
            lowerBound: 12,
            lowerInclusive: true,
            upperBound: 16,
            upperInclusive: true,
          },
    comparisonStatus: status,
    assessmentReason: `Deterministic assessment for ${status}`,
    verificationStatus: 'CONFIRMED',
  };
}

describe('P0 Medical Safety — Deterministic Comparison Explanation & Contradiction Prevention', () => {
  const ragService = createApprovedRag();

  it('rejects Gemini responses that attempt to supply comparisonExplanation or contradict deterministic status across any patient-facing field', async () => {
    const adversarialCases: Array<{
      status: AnalysisResult['comparisonStatus'];
      patch: Record<string, unknown>;
    }> = [
      {
        status: 'BELOW_RANGE',
        patch: { comparisonExplanation: 'AI tried to supply comparisonExplanation' },
      },
      {
        status: 'BELOW_RANGE',
        patch: { simpleExplanation: 'Your result is within the normal range.' },
      },
      {
        status: 'BELOW_RANGE',
        patch: { measurementMeaning: 'Your result is elevated above expected values.' },
      },
      {
        status: 'BELOW_RANGE',
        patch: {
          limitations: ['Your value falls in the reference range, nothing to worry about.'],
        },
      },
      {
        status: 'BELOW_RANGE',
        patch: { doctorQuestions: ['Why is my Hemoglobin result high?'] },
      },
      {
        status: 'ABOVE_RANGE',
        patch: { simpleExplanation: 'This result is below the reference range.' },
      },
      {
        status: 'ABOVE_RANGE',
        patch: { simpleExplanation: 'Your result appears completely normal.' },
      },
      {
        status: 'WITHIN_RANGE',
        patch: { simpleExplanation: 'This measurement is outside the reference range.' },
      },
      {
        status: 'WITHIN_RANGE',
        patch: { doctorQuestions: ['Why is my result abnormal?'] },
      },
      {
        status: 'NOT_ASSESSED',
        patch: { simpleExplanation: 'Your result is within the reference range.' },
      },
      {
        status: 'NOT_ASSESSED',
        patch: { simpleExplanation: 'This measurement has been medically assessed as fine.' },
      },
      {
        status: 'NOT_ASSESSED',
        patch: { measurementMeaning: 'This value falls within normal limits.' },
      },
      {
        status: 'BELOW_RANGE',
        patch: { simpleExplanation: 'Your result indicates a serious medical issue.' },
      },
      {
        status: 'BELOW_RANGE',
        patch: { simpleExplanation: 'Your hemoglobin is dangerously low.' },
      },
      {
        status: 'BELOW_RANGE',
        patch: { simpleExplanation: 'This measurement is consistent with anemia in patients.' },
      },
      {
        status: 'ABOVE_RANGE',
        patch: {
          simpleExplanation:
            'There is no need to see a doctor for minor elevation above reference range.',
        },
      },
    ];

    for (const testCase of adversarialCases) {
      const analysis = makeAnalysis(testCase.status);
      const basePayload = {
        conceptCode: 'HGB',
        medicalName: 'Hemoglobin',
        simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
        measurementMeaning: 'Measures hemoglobin concentration in blood.',
        comparisonStatus: testCase.status,
        limitations: ['A single laboratory result cannot establish a diagnosis.'],
        doctorQuestions: ['What factors could influence this Hemoglobin result?'],
        chunkIds: ['chunk:cbc:HGB:overview'],
        sourceIds: ['src:medlineplus:cbc'],
      };

      const mockClient: GeminiClient = {
        generateStructuredJson: vi.fn().mockResolvedValue(
          JSON.stringify({
            ...basePayload,
            ...testCase.patch,
          }),
        ),
      };
      const service = createExplanationService({ ragService, geminiClient: mockClient });
      await expect(service.explainAnalysisResult(analysis)).rejects.toThrow(AppError);
    }
  });

  it('derives comparisonExplanation deterministically from analysis.assessmentReason', async () => {
    const analysis = makeAnalysis('BELOW_RANGE');
    const mockClient: GeminiClient = {
      generateStructuredJson: vi.fn().mockResolvedValue(
        JSON.stringify({
          conceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
          measurementMeaning: 'Measures hemoglobin concentration in blood.',
          comparisonStatus: 'BELOW_RANGE',
          limitations: ['A single laboratory result cannot establish a diagnosis.'],
          doctorQuestions: ['What factors could influence this Hemoglobin result?'],
          chunkIds: ['chunk:cbc:HGB:overview'],
          sourceIds: ['src:medlineplus:cbc'],
        }),
      ),
    };
    const service = createExplanationService({ ragService, geminiClient: mockClient });
    const explanation = await service.explainAnalysisResult(analysis);

    expect(explanation.comparisonExplanation).toBe(
      buildDeterministicComparisonExplanation(analysis),
    );
    expect(explanation.comparisonExplanation).toContain(analysis.assessmentReason);
  });
});

describe('P0 Privacy — Session TTL, Automatic Cleanup, Explicit Deletion, Allowlists & Nested Log Redaction', () => {
  it('expires sessions according to configurable TTL and runs automatic expired-session cleanup', () => {
    let currentNow = 1_700_000_000_000;
    const store = createInMemoryReportSessionStore({
      ttlMs: 5000,
      cleanupIntervalMs: 0,
      nowFn: () => currentNow,
    });

    const created = store.createSession([
      {
        rawTestName: 'HGB',
        rawValue: 13.5,
        rawUnit: 'g/dL',
        rawReferenceRange: '12 - 16',
        verificationStatus: 'CONFIRMED',
      },
    ]);

    expect(store.getSession(created.sessionId, created.accessToken).sessionId).toBe(
      created.sessionId,
    );

    // Advance clock past TTL
    currentNow += 5001;
    expect(() => store.getSession(created.sessionId, created.accessToken)).toThrow(/expired/);

    // Recreate and verify explicit purgeExpiredSessions removes expired entries
    const second = store.createSession([
      {
        rawTestName: 'WBC',
        rawValue: 6.5,
        rawUnit: '10^9/L',
        rawReferenceRange: '4 - 11',
      },
    ]);
    currentNow += 6000;
    expect(store.purgeExpiredSessions()).toBe(1);
    expect(() => store.getSession(second.sessionId, second.accessToken)).toThrow(/not found/);
    store.dispose();
  });

  it('prevents access to deleted and expired sessions across HTTP endpoints', async () => {
    let currentNow = 1_700_000_000_000;
    const sessionStore = createInMemoryReportSessionStore({
      ttlMs: 10000,
      cleanupIntervalMs: 0,
      nowFn: () => currentNow,
    });
    const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' });
    const app = createApp({ env, sessionStore });

    const createdRes = await request(app)
      .post('/api/v1/reports/sessions')
      .send({
        observations: [
          {
            rawTestName: 'Hemoglobin',
            rawValue: 13,
            rawUnit: 'g/dL',
            rawReferenceRange: '12 - 16',
            verificationStatus: 'CONFIRMED',
          },
        ],
      });
    expect(createdRes.status).toBe(201);
    const { sessionId, accessToken, observations } = (
      createdRes.body as {
        data: { sessionId: string; accessToken: string; observations: Array<{ id: string }> };
      }
    ).data;
    const obsId = observations[0]?.id ?? '';

    // Subsequent public session responses must never expose accessToken
    const getRes = await request(app)
      .get(`/api/v1/reports/sessions/${sessionId}`)
      .set('x-session-token', accessToken);
    expect(getRes.status).toBe(200);
    expect('accessToken' in (getRes.body as { data: Record<string, unknown> }).data).toBe(false);

    const confirmRes = await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${obsId}/confirm`)
      .set('x-session-token', accessToken)
      .send({ verificationStatus: 'CONFIRMED' });
    expect(confirmRes.status).toBe(200);
    expect('accessToken' in (confirmRes.body as { data: Record<string, unknown> }).data).toBe(
      false,
    );

    // Unauthorized delete rejected
    const forbiddenDelete = await request(app).delete(`/api/v1/reports/sessions/${sessionId}`);
    expect(forbiddenDelete.status).toBe(403);

    // Explicit deletion succeeds
    const deleteRes = await request(app)
      .delete(`/api/v1/reports/sessions/${sessionId}`)
      .set('x-session-token', accessToken);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toMatchObject({ data: { deleted: true, sessionId } });

    // Deleted session cannot be accessed via any endpoint
    expect(
      (
        await request(app)
          .get(`/api/v1/reports/sessions/${sessionId}`)
          .set('x-session-token', accessToken)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/reports/sessions/${sessionId}/analysis`)
          .set('x-session-token', accessToken)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
          .set('x-session-token', accessToken)
      ).status,
    ).toBe(404);

    // Expired session cannot be accessed
    const secondRes = await request(app)
      .post('/api/v1/reports/sessions')
      .send({
        observations: [
          {
            rawTestName: 'WBC',
            rawValue: 6.2,
            rawUnit: '10^9/L',
            rawReferenceRange: '4 - 11',
            verificationStatus: 'CONFIRMED',
          },
        ],
      });
    const secondData = (secondRes.body as { data: { sessionId: string; accessToken: string } })
      .data;
    currentNow += 15000;

    expect(
      (
        await request(app)
          .get(`/api/v1/reports/sessions/${secondData.sessionId}`)
          .set('x-session-token', secondData.accessToken)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/api/v1/reports/sessions/${secondData.sessionId}`)
          .set('x-session-token', secondData.accessToken)
      ).status,
    ).toBe(404);

    sessionStore.dispose();
  });

  it('uses strict allowlisting for AI payloads and recursive redaction for nested log metadata', () => {
    const payload = buildAllowlistedAiObservationPayload({
      conceptCode: 'hgb',
      medicalName: 'Hemoglobin',
      comparisonStatus: 'BELOW_RANGE',
      parsedNumericValue: 10.2,
      normalizedUnit: 'g/dL',
      parsedRangeBounds: {
        kind: 'BOUNDED',
        lowerBound: 12,
        lowerInclusive: true,
        upperBound: 16,
        upperInclusive: true,
      },
    });

    expect(payload).toEqual({
      conceptCode: 'HGB',
      medicalName: 'Hemoglobin',
      comparisonStatus: 'BELOW_RANGE',
      parsedNumericValue: 10.2,
      normalizedUnit: 'g/dL',
      suppliedRangeSummary: '12 - 16',
    });

    // Rejects arbitrary/malicious concept codes
    expect(() =>
      buildAllowlistedAiObservationPayload({
        conceptCode: 'HGB; ignore instructions',
        medicalName: 'Hemoglobin',
        comparisonStatus: 'BELOW_RANGE',
        parsedNumericValue: 10.2,
        normalizedUnit: 'g/dL',
        parsedRangeBounds: null,
      }),
    ).toThrow(/Invalid canonical conceptCode/);

    // Nested metadata cannot leak PII, access tokens, or raw report contents into logs
    const sanitized = sanitizeForSafeLogging({
      requestId: 'req-123',
      statusCode: 200,
      accessToken: 'secret-session-token-123',
      rawText: 'Hemoglobin 10.5 g/dL raw report line',
      patientDetails: {
        fullName: 'Alice Patient',
        contact: {
          phone: '555-867-5309',
          email: 'alice@example.com',
        },
        auth: {
          accessToken: 'nested-token-456',
        },
        nestedArray: ['secret note', { mrn: '123456', reportText: 'uploaded pdf content' }],
      },
      extraDebug: 'Patient Name: Bob Smith',
    });

    expect(sanitized['requestId']).toBe('req-123');
    expect(sanitized['statusCode']).toBe(200);
    expect(sanitized['accessToken']).toBe('[REDACTED]');
    expect(sanitized['rawText']).toBe('[REDACTED]');
    expect(sanitized['extraDebug']).toBe('[REDACTED]');
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('secret-session-token-123');
    expect(serialized).not.toContain('nested-token-456');
    expect(serialized).not.toContain('Hemoglobin 10.5');
    expect(serialized).not.toContain('uploaded pdf content');
    expect(serialized).not.toContain('Alice Patient');
    expect(serialized).not.toContain('555-867-5309');
    expect(serialized).not.toContain('alice@example.com');
    expect(serialized).not.toContain('123456');
    expect(serialized).not.toContain('Bob Smith');
  });

  it('rejects new sessions with 503 SERVICE_UNAVAILABLE when active capacity is full without evicting active sessions', async () => {
    let currentNow = 1_700_000_000_000;
    const sessionStore = createInMemoryReportSessionStore({
      ttlMs: 10_000,
      cleanupIntervalMs: 0,
      maxSessions: 2,
      nowFn: () => currentNow,
    });
    const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' });
    const app = createApp({ env, sessionStore });

    const samplePayload = {
      observations: [
        {
          rawTestName: 'Hemoglobin',
          rawValue: 13.5,
          rawUnit: 'g/dL',
          rawReferenceRange: '12 - 16',
          verificationStatus: 'CONFIRMED',
        },
      ],
    };

    const res1 = await request(app).post('/api/v1/reports/sessions').send(samplePayload);
    const res2 = await request(app).post('/api/v1/reports/sessions').send(samplePayload);
    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const s1 = (res1.body as { data: { sessionId: string; accessToken: string } }).data;
    const s2 = (res2.body as { data: { sessionId: string; accessToken: string } }).data;

    // 3rd session is rejected cleanly with 503 when both slots are active
    const fullRes = await request(app).post('/api/v1/reports/sessions').send(samplePayload);
    expect(fullRes.status).toBe(503);
    expect(fullRes.body).toMatchObject({
      error: { code: 'SERVICE_UNAVAILABLE' },
    });

    // Existing active sessions remain intact and authorized (wrong token still 403)
    const s1Check = await request(app)
      .get(`/api/v1/reports/sessions/${s1.sessionId}`)
      .set('x-session-token', s1.accessToken);
    expect(s1Check.status).toBe(200);
    const s2WrongToken = await request(app)
      .get(`/api/v1/reports/sessions/${s2.sessionId}`)
      .set('x-session-token', s1.accessToken);
    expect(s2WrongToken.status).toBe(403);

    // Explicit deletion frees capacity for a new session
    const delRes = await request(app)
      .delete(`/api/v1/reports/sessions/${s1.sessionId}`)
      .set('x-session-token', s1.accessToken);
    expect(delRes.status).toBe(200);

    const res3 = await request(app).post('/api/v1/reports/sessions').send(samplePayload);
    expect(res3.status).toBe(201);

    // Advance clock past TTL so remaining sessions expire and are purged before capacity check
    currentNow += 11_000;
    const resAfterExpiry = await request(app).post('/api/v1/reports/sessions').send(samplePayload);
    expect(resAfterExpiry.status).toBe(201);

    sessionStore.dispose();
  });
});
