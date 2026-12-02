import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import type { GeminiClient } from '../../server/src/modules/ai/index.js';
import { createProcessLocalExplanationJobCache } from '../../server/src/modules/ai/index.js';
import { createKnowledgeServiceFromData } from '../../server/src/modules/knowledge/index.js';

describe('Report Session, Confirmation, Analysis & Explanation API Integration', () => {
  it('runs the full session -> confirm -> deterministic analysis -> safe fallback explanation flow with real seed data', async () => {
    const env = loadEnvConfig({
      NODE_ENV: 'test',
      PORT: '4000',
      CORS_ORIGIN: 'http://localhost:5173',
    });
    const app = createApp({ env });

    const createRes = await request(app)
      .post('/api/v1/reports/sessions')
      .send({
        observations: [
          {
            rawTestName: 'Hemoglobin',
            rawValue: 10.8,
            rawUnit: 'g/dL',
            rawReferenceRange: '12.0 - 16.0',
            verificationStatus: 'UNVERIFIED',
          },
        ],
      });

    expect(createRes.status).toBe(201);
    const createdBody = createRes.body as {
      data: {
        sessionId: string;
        accessToken: string;
        observations: Array<{ id: string; verificationStatus: string }>;
      };
    };
    const { sessionId, accessToken } = createdBody.data;
    const obsId = createdBody.data.observations[0]?.id;
    expect(obsId).toBeTruthy();

    // Session access protection
    const deniedRes = await request(app).get(`/api/v1/reports/sessions/${sessionId}`);
    expect(deniedRes.status).toBe(403);

    // Unverified observation yields NOT_ASSESSED
    const unverifiedAnalysis = await request(app)
      .get(`/api/v1/reports/sessions/${sessionId}/analysis`)
      .set('x-session-token', accessToken);
    expect(unverifiedAnalysis.status).toBe(200);
    expect(unverifiedAnalysis.body).toMatchObject({
      data: {
        results: [{ comparisonStatus: 'NOT_ASSESSED', verificationStatus: 'UNVERIFIED' }],
      },
    });

    // Confirm observation
    const confirmRes = await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${String(obsId)}/confirm`)
      .set('x-session-token', accessToken)
      .send({ verificationStatus: 'CONFIRMED' });
    expect(confirmRes.status).toBe(200);

    // Confirmed observation yields BELOW_RANGE
    const confirmedAnalysis = await request(app)
      .get(`/api/v1/reports/sessions/${sessionId}/analysis`)
      .set('x-session-token', accessToken);
    expect(confirmedAnalysis.status).toBe(200);
    expect(confirmedAnalysis.body).toMatchObject({
      data: {
        results: [{ canonicalConceptCode: 'HGB', comparisonStatus: 'BELOW_RANGE' }],
      },
    });

    // Real seed data is PENDING_REVIEW -> safe fallback returned without invoking Gemini
    const explainRes = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    expect(explainRes.status).toBe(200);
    expect(explainRes.body).toMatchObject({
      data: {
        explanations: [
          {
            conceptCode: 'HGB',
            comparisonStatus: 'BELOW_RANGE',
            groundingStatus: 'FALLBACK_UNVERIFIED_KNOWLEDGE',
            sourceIds: [],
          },
        ],
      },
    });
  });

  it('returns grounded Gemini explanation and enforces rate limiting when approved knowledge exists', async () => {
    const env = loadEnvConfig({
      NODE_ENV: 'test',
      AI_RATE_LIMIT_MAX: '2',
      AI_RATE_LIMIT_WINDOW_MS: '60000',
    });

    const approvedKnowledge = createKnowledgeServiceFromData({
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

    const mockGemini: GeminiClient = {
      generateStructuredJson: vi.fn().mockResolvedValue(
        JSON.stringify({
          conceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
          measurementMeaning: 'Measures hemoglobin concentration in blood.',
          comparisonStatus: 'WITHIN_RANGE',
          limitations: ['A single laboratory result cannot establish a diagnosis.'],
          doctorQuestions: ['Does my medical history affect this Hemoglobin result?'],
          chunkIds: ['chunk:cbc:HGB:overview'],
          sourceIds: ['src:medlineplus:cbc'],
        }),
      ),
    };

    const app = createApp({
      env,
      knowledgeService: approvedKnowledge,
      geminiClient: mockGemini,
    });

    const created = await request(app)
      .post('/api/v1/reports/sessions')
      .send({
        observations: [
          {
            rawTestName: 'Hemoglobin',
            rawValue: 14,
            rawUnit: 'g/dL',
            rawReferenceRange: '12.0 - 16.0',
            verificationStatus: 'CONFIRMED',
          },
        ],
      });

    const { sessionId, accessToken } = (
      created.body as { data: { sessionId: string; accessToken: string } }
    ).data;

    const first = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      data: {
        explanations: [
          {
            conceptCode: 'HGB',
            comparisonStatus: 'WITHIN_RANGE',
            groundingStatus: 'GROUNDED_APPROVED_KNOWLEDGE',
            sourceIds: ['src:medlineplus:cbc'],
          },
        ],
      },
    });

    const second = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    expect(second.status).toBe(200);

    const third = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('attaches distinct observationIds for duplicate CBC concepts and deduplicates in-flight/retried explanation calls', async () => {
    const env = loadEnvConfig({
      NODE_ENV: 'test',
      AI_RATE_LIMIT_MAX: '10',
      AI_RATE_LIMIT_WINDOW_MS: '60000',
    });

    const approvedKnowledge = createKnowledgeServiceFromData({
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

    let resolveDeferred: (() => void) | undefined;
    const deferredGate = new Promise<void>((resolve) => {
      resolveDeferred = resolve;
    });

    let geminiCalls = 0;
    const mockGemini: GeminiClient = {
      generateStructuredJson: vi.fn().mockImplementation(async () => {
        geminiCalls += 1;
        if (geminiCalls === 1) {
          await deferredGate;
        }
        return JSON.stringify({
          conceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
          measurementMeaning: 'Measures hemoglobin concentration in blood.',
          comparisonStatus: 'BELOW_RANGE',
          limitations: ['A single laboratory result cannot establish a diagnosis.'],
          doctorQuestions: ['Does my medical history affect this Hemoglobin result?'],
          chunkIds: ['chunk:cbc:HGB:overview'],
          sourceIds: ['src:medlineplus:cbc'],
        });
      }),
    };

    const app = createApp({
      env,
      knowledgeService: approvedKnowledge,
      geminiClient: mockGemini,
    });

    const created = await request(app)
      .post('/api/v1/reports/sessions')
      .send({
        observations: [
          {
            rawTestName: 'Hemoglobin',
            rawValue: 10.5,
            rawUnit: 'g/dL',
            rawReferenceRange: '12.0 - 16.0',
            verificationStatus: 'CONFIRMED',
          },
          {
            rawTestName: 'HGB',
            rawValue: 11.1,
            rawUnit: 'g/dL',
            rawReferenceRange: '12.0 - 16.0',
            verificationStatus: 'CONFIRMED',
          },
        ],
      });

    const createdData = (
      created.body as {
        data: {
          sessionId: string;
          accessToken: string;
          observations: Array<{ id: string }>;
        };
      }
    ).data;
    const obs1Id = createdData.observations[0]?.id;
    const obs2Id = createdData.observations[1]?.id;
    expect(obs1Id).toBeTruthy();
    expect(obs2Id).toBeTruthy();
    expect(obs1Id).not.toBe(obs2Id);

    // Fire two overlapping requests (simulating client timeout + retry while server is still running)
    const req1Promise = request(app)
      .post(`/api/v1/reports/sessions/${createdData.sessionId}/explanations`)
      .set('x-session-token', createdData.accessToken);
    const req2Promise = request(app)
      .post(`/api/v1/reports/sessions/${createdData.sessionId}/explanations`)
      .set('x-session-token', createdData.accessToken);

    // Yield microtasks so req1 starts and locks the in-flight entry
    await new Promise((r) => setTimeout(r, 20));
    resolveDeferred?.();

    const [res1, res2] = await Promise.all([req1Promise, req2Promise]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    // Only 1 batch of Gemini calls (2 observations -> 2 Gemini calls), NOT 4 calls!
    expect(geminiCalls).toBe(2);

    const body1 = (
      res1.body as {
        data: {
          analysisResults: Array<{ observationId: string; parsedNumericValue: number }>;
          explanations: Array<{ observationId: string; conceptCode: string }>;
        };
      }
    ).data;
    expect(body1.analysisResults[0]?.observationId).toBe(obs1Id);
    expect(body1.analysisResults[1]?.observationId).toBe(obs2Id);
    expect(body1.explanations[0]?.observationId).toBe(obs1Id);
    expect(body1.explanations[1]?.observationId).toBe(obs2Id);
    expect((res2.body as { data: unknown }).data).toEqual(body1);

    // Subsequent sequential retry hits completed cache with zero new Gemini calls
    const res3 = await request(app)
      .post(`/api/v1/reports/sessions/${createdData.sessionId}/explanations`)
      .set('x-session-token', createdData.accessToken);
    expect(res3.status).toBe(200);
    expect(geminiCalls).toBe(2);

    // Editing an observation invalidates the cache so fresh analysis runs next time
    await request(app)
      .patch(
        `/api/v1/reports/sessions/${createdData.sessionId}/observations/${String(obs1Id)}/confirm`,
      )
      .set('x-session-token', createdData.accessToken)
      .send({ rawValue: 10.9, verificationStatus: 'CORRECTED' });

    const res4 = await request(app)
      .post(`/api/v1/reports/sessions/${createdData.sessionId}/explanations`)
      .set('x-session-token', createdData.accessToken);
    expect(res4.status).toBe(200);
    expect(geminiCalls).toBe(4);
  });

  it('prevents stale in-flight cache overwrite on mid-flight mutation/deletion and allows retries after failure', async () => {
    const env = loadEnvConfig({
      NODE_ENV: 'test',
      AI_RATE_LIMIT_MAX: '20',
      AI_RATE_LIMIT_WINDOW_MS: '60000',
    });

    const approvedKnowledge = createKnowledgeServiceFromData({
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

    let callNum = 0;
    let releaseCall2: (() => void) | undefined;
    const call2Gate = new Promise<void>((resolve) => {
      releaseCall2 = resolve;
    });

    const mockGemini: GeminiClient = {
      generateStructuredJson: vi.fn().mockImplementation(async () => {
        callNum += 1;
        if (callNum === 1) {
          throw new Error('Transient Gemini failure');
        }
        if (callNum === 2) {
          await call2Gate;
        }
        return JSON.stringify({
          conceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
          measurementMeaning: 'Measures hemoglobin concentration in blood.',
          comparisonStatus: 'BELOW_RANGE',
          limitations: ['A single laboratory result cannot establish a diagnosis.'],
          doctorQuestions: ['Does my medical history affect this Hemoglobin result?'],
          chunkIds: ['chunk:cbc:HGB:overview'],
          sourceIds: ['src:medlineplus:cbc'],
        });
      }),
    };

    const app = createApp({
      env,
      knowledgeService: approvedKnowledge,
      geminiClient: mockGemini,
    });

    const created = await request(app)
      .post('/api/v1/reports/sessions')
      .send({
        observations: [
          {
            rawTestName: 'Hemoglobin',
            rawValue: 10.5,
            rawUnit: 'g/dL',
            rawReferenceRange: '12.0 - 16.0',
            verificationStatus: 'CONFIRMED',
          },
        ],
      });

    const { sessionId, accessToken, observations } = (
      created.body as {
        data: { sessionId: string; accessToken: string; observations: Array<{ id: string }> };
      }
    ).data;
    const obsId = observations[0]?.id;

    // 1. Failed explanation job is NOT cached and can be retried cleanly
    const failRes = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    expect(failRes.status).toBe(500);

    // 2. Retry starts in-flight call #2; mutate observation BEFORE call #2 finishes
    const midMutationReq = request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    await new Promise((r) => setTimeout(r, 20));

    await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${String(obsId)}/confirm`)
      .set('x-session-token', accessToken)
      .send({ rawValue: 11.4, verificationStatus: 'CORRECTED' });

    releaseCall2?.();
    const resAfterMutation = await midMutationReq;
    expect(resAfterMutation.status).toBe(200);
    const updatedBody = (
      resAfterMutation.body as { data: { analysisResults: Array<{ parsedNumericValue: number }> } }
    ).data;
    // Must reflect mutated value 11.4, NOT stale 10.5
    expect(updatedBody.analysisResults[0]?.parsedNumericValue).toBe(11.4);

    // 3. Delete session invalidates cache and subsequent access returns 404
    const delRes = await request(app)
      .delete(`/api/v1/reports/sessions/${sessionId}`)
      .set('x-session-token', accessToken);
    expect(delRes.status).toBe(200);

    const afterDeleteRes = await request(app)
      .post(`/api/v1/reports/sessions/${sessionId}/explanations`)
      .set('x-session-token', accessToken);
    expect(afterDeleteRes.status).toBe(404);
  });

  it('bounds ExplanationJobCache entries via FIFO eviction', async () => {
    const cache = createProcessLocalExplanationJobCache(2);
    const makeObs = (id: string) => [
      {
        id,
        rawTestName: 'HGB',
        rawValue: '13',
        rawUnit: 'g/dL',
        rawReferenceRange: '12 - 16',
        verificationStatus: 'CONFIRMED' as const,
        confirmedAt: null,
      },
    ];

    await cache.runOrReuse('s1', makeObs('o1'), () =>
      Promise.resolve({ analysisResults: [], explanations: [] }),
    );
    await cache.runOrReuse('s2', makeObs('o2'), () =>
      Promise.resolve({ analysisResults: [], explanations: [] }),
    );
    expect(cache.size()).toBe(2);

    await cache.runOrReuse('s3', makeObs('o3'), () =>
      Promise.resolve({ analysisResults: [], explanations: [] }),
    );
    expect(cache.size()).toBe(2);
  });
});
