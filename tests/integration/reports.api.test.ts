import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import type { GeminiClient } from '../../server/src/modules/ai/index.js';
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
          comparisonExplanation: 'The supplied result is within the laboratory reference range.',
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
});
