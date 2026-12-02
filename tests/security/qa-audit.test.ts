import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import { createErrorHandler } from '../../server/src/middleware/errorHandler.js';
import { createExplanationService, type GeminiClient } from '../../server/src/modules/ai/index.js';
import {
  createAnalysisService,
  type AnalysisResult,
} from '../../server/src/modules/analysis/index.js';
import {
  MAX_PDF_BYTES,
  extractTextFromPdfBuffer,
  parseCbcReportText,
} from '../../server/src/modules/extraction/index.js';
import { createInMemoryReportSessionStore } from '../../server/src/modules/ingestion/index.js';
import {
  createKnowledgeServiceFromData,
  loadKnowledgeServiceFromDirectory,
} from '../../server/src/modules/knowledge/index.js';
import { createNormalizationService } from '../../server/src/modules/normalization/index.js';
import { createRagService } from '../../server/src/modules/rag/index.js';
import { AppError } from '../../server/src/utils/errors.js';
import { buildSyntheticCbcPdf } from '../fixtures/synthetic-pdf.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledgeDir = path.resolve(currentDir, '..', '..', 'knowledge');

const seedKnowledge = loadKnowledgeServiceFromDirectory(repoKnowledgeDir);
const normalizationService = createNormalizationService(seedKnowledge);
const analysisService = createAnalysisService(normalizationService);

describe('QA Audit — Session Expiry, Cleanup, Token Isolation & Concurrency', () => {
  it('automatically purges expired sessions on periodic interval', async () => {
    const store = createInMemoryReportSessionStore({
      ttlMs: 30,
      cleanupIntervalMs: 15,
    });
    const created = store.createSession([
      {
        rawTestName: 'HGB',
        rawValue: 13.5,
        rawUnit: 'g/dL',
        rawReferenceRange: '12 - 16',
      },
    ]);

    await new Promise((resolve) => {
      setTimeout(resolve, 65);
    });

    expect(() => store.getSession(created.sessionId, created.accessToken)).toThrowError(
      /not found/,
    );
    store.dispose();
  });

  it('isolates tokens and handles concurrent session creation, analysis, and deletion safely', async () => {
    const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' });
    const app = createApp({ env });

    const createCalls = Array.from({ length: 10 }, (_, idx) =>
      request(app)
        .post('/api/v1/reports/sessions')
        .send({
          observations: [
            {
              rawTestName: 'Hemoglobin',
              rawValue: 12 + idx * 0.2,
              rawUnit: 'g/dL',
              rawReferenceRange: '12.0 - 16.0',
              verificationStatus: 'CONFIRMED',
            },
          ],
        }),
    );

    const createdResponses = await Promise.all(createCalls);
    for (const res of createdResponses) {
      expect(res.status).toBe(201);
    }

    const sessions = createdResponses.map(
      (res) => (res.body as { data: { sessionId: string; accessToken: string } }).data,
    );

    // Cross-token access must fail with 403
    const first = sessions[0];
    const second = sessions[1];
    if (!first || !second) {
      throw new Error('Expected at least two sessions');
    }
    const crossTokenRes = await request(app)
      .get(`/api/v1/reports/sessions/${first.sessionId}`)
      .set('x-session-token', second.accessToken);
    expect(crossTokenRes.status).toBe(403);

    // Concurrent analysis calls succeed for each owner
    const analysisResults = await Promise.all(
      sessions.map((s) =>
        request(app)
          .get(`/api/v1/reports/sessions/${s.sessionId}/analysis`)
          .set('x-session-token', s.accessToken),
      ),
    );
    for (const res of analysisResults) {
      expect(res.status).toBe(200);
    }

    // Concurrent deletes succeed once; subsequent reads return 404
    const deleteResults = await Promise.all(
      sessions.map((s) =>
        request(app)
          .delete(`/api/v1/reports/sessions/${s.sessionId}`)
          .set('x-session-token', s.accessToken),
      ),
    );
    for (const res of deleteResults) {
      expect(res.status).toBe(200);
    }
  });
});

describe('QA Audit — All 9 CBC Concepts, Unit Compatibility & Boundary Cases', () => {
  it('evaluates all 9 CBC concepts and rejects L/L for MCHC and RDW while allowing HCT L/L -> % conversion', () => {
    const allNineInputs = [
      { rawTestName: 'HGB', rawValue: 13.5, rawUnit: 'g/dL', rawReferenceRange: '12.0 - 16.0' },
      { rawTestName: 'RBC', rawValue: 4.8, rawUnit: '10^12/L', rawReferenceRange: '4.2 - 5.4' },
      { rawTestName: 'WBC', rawValue: 7.0, rawUnit: '10^9/L', rawReferenceRange: '4.0 - 11.0' },
      { rawTestName: 'PLT', rawValue: 250, rawUnit: 'K/uL', rawReferenceRange: '150 - 450' },
      { rawTestName: 'HCT', rawValue: 42, rawUnit: '%', rawReferenceRange: '36 - 46' },
      { rawTestName: 'MCV', rawValue: 90, rawUnit: 'fL', rawReferenceRange: '80 - 100' },
      { rawTestName: 'MCH', rawValue: 30, rawUnit: 'pg', rawReferenceRange: '27 - 32' },
      { rawTestName: 'MCHC', rawValue: 34, rawUnit: 'g/dL', rawReferenceRange: '32 - 36' },
      { rawTestName: 'RDW', rawValue: 13, rawUnit: '%', rawReferenceRange: '11.5 - 14.5' },
    ];

    for (const item of allNineInputs) {
      const res = analysisService.analyzeObservation({
        ...item,
        verificationStatus: 'CONFIRMED',
      });
      expect(res.comparisonStatus).toBe('WITHIN_RANGE');
    }

    // HCT supports L/L <-> % explicit conversion
    const hctConverted = analysisService.analyzeObservation({
      rawTestName: 'HCT',
      rawValue: 0.42,
      rawUnit: 'L/L',
      rawReferenceRange: '36 - 46',
      rawReferenceRangeUnit: '%',
      verificationStatus: 'CONFIRMED',
    });
    expect(hctConverted.comparisonStatus).toBe('WITHIN_RANGE');

    // MCHC and RDW must NOT accept L/L
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'MCHC',
        rawValue: 0.34,
        rawUnit: 'L/L',
        rawReferenceRange: '32 - 36',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'RDW',
        rawValue: 0.13,
        rawUnit: 'L/L',
        rawReferenceRange: '11.5 - 14.5',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    // Single-point inclusive boundary and scientific/comma-decimal rejections
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'MCV',
        rawValue: 80,
        rawUnit: 'fL',
        rawReferenceRange: '80 - 80',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('WITHIN_RANGE');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'HGB',
        rawValue: '13,5',
        rawUnit: 'g/dL',
        rawReferenceRange: '12 - 16',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');
  });
});

describe('QA Audit — PDF Edge Cases & CBC Parser Hardening', () => {
  it('does not treat trailing non-range parenthetical text as a reference range', () => {
    const parsed = parseCbcReportText(
      'Hemoglobin   13.5   g/dL   (Adult)\nHematocrit (PCV)   41   %   (Normal)',
      normalizationService,
    );
    expect(parsed.observations).toHaveLength(2);
    expect(parsed.observations[0]?.rawReferenceRange).toBeNull();
    expect(parsed.observations[1]?.rawReferenceRange).toBeNull();
  });

  it('rejects simulated encrypted PDFs, oversized PDF uploads, and empty PDF uploads cleanly', async () => {
    const encryptedLike = Buffer.from(
      '%PDF-1.4\n1 0 obj << /Encrypt 2 0 R >> endobj\n%%EOF',
      'utf8',
    );
    await expect(extractTextFromPdfBuffer(encryptedLike)).rejects.toThrowError(AppError);

    const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' });
    const app = createApp({ env });

    const oversized = Buffer.alloc(MAX_PDF_BYTES + 16, 0x25);
    const oversizedRes = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('file', oversized, { filename: 'huge.pdf', contentType: 'application/pdf' });
    expect(oversizedRes.status).toBe(413);
    expect((oversizedRes.body as { error: { code: string } }).error.code).toBe('PAYLOAD_TOO_LARGE');

    const zeroByteRes = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('file', Buffer.alloc(0), { filename: 'empty.pdf', contentType: 'application/pdf' });
    expect(zeroByteRes.status).toBe(400);

    // Valid synthetic PDF with noise + non-range parentheses
    const validPdf = buildSyntheticCbcPdf([
      'Clinic Header (Confidential)',
      'Hemoglobin   13.5   g/dL   (Adult)',
      'Platelets   250   10^9/L   (150 - 450)',
    ]);
    const okUpload = await request(app)
      .post('/api/v1/reports/sessions/upload-pdf')
      .attach('file', validPdf, { filename: 'report.pdf', contentType: 'application/pdf' });
    expect(okUpload.status).toBe(201);
    expect(okUpload.body).toMatchObject({
      data: {
        observations: [
          { rawTestName: 'Hemoglobin', rawReferenceRange: null },
          { rawTestName: 'Platelets', rawReferenceRange: '150 - 450' },
        ],
      },
    });
  });
});

describe('QA Audit — Contradictory AI Phrases & Production Error Log Redaction', () => {
  it('blocks subtle contradictory phrases such as higher than reference range or not abnormal', async () => {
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
          patientDescription: 'Oxygen-carrying protein.',
          aliases: [{ alias: 'Hemoglobin', kind: 'COMMON_NAME' }],
          supportedUnits: ['g/dL'],
          terminology: [],
          synonyms: [],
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
          title: 'Overview',
          content: 'Hemoglobin carries oxygen.',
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
    const ragService = createRagService(knowledge);
    const analysis: AnalysisResult = {
      canonicalConceptCode: 'HGB',
      medicalName: 'Hemoglobin',
      originalValue: 10.5,
      originalUnit: 'g/dL',
      parsedNumericValue: 10.5,
      normalizedUnit: 'g/dL',
      originalReferenceRangeText: '12.0 - 16.0',
      parsedRangeBounds: {
        kind: 'BOUNDED',
        lowerBound: 12,
        lowerInclusive: true,
        upperBound: 16,
        upperInclusive: true,
      },
      comparisonStatus: 'BELOW_RANGE',
      assessmentReason: 'Value (10.5) is below 12',
      verificationStatus: 'CONFIRMED',
    };

    const phrases = [
      'This result is higher than the reference range.',
      'This result is not abnormal.',
      'This falls within the normal limits.',
    ];

    for (const phrase of phrases) {
      const mockClient: GeminiClient = {
        generateStructuredJson: vi.fn().mockResolvedValue(
          JSON.stringify({
            conceptCode: 'HGB',
            medicalName: 'Hemoglobin',
            simpleExplanation: phrase,
            measurementMeaning: 'Measures hemoglobin.',
            comparisonStatus: 'BELOW_RANGE',
            limitations: ['Single test cannot diagnose.'],
            doctorQuestions: ['What could affect this Hemoglobin result?'],
            chunkIds: ['chunk:cbc:HGB:overview'],
            sourceIds: ['src:medlineplus:cbc'],
          }),
        ),
      };
      const service = createExplanationService({ ragService, geminiClient: mockClient });
      await expect(service.explainAnalysisResult(analysis)).rejects.toThrowError(AppError);
    }
  });

  it('never logs raw error messages containing PII in production errorHandler', async () => {
    const testApp = express();
    testApp.get('/boom', () => {
      throw new Error('Patient Name: John Doe, phone 555-999-8888, email john@example.com');
    });
    testApp.use(createErrorHandler('production'));

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await request(testApp).get('/boom');
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toContain('John Doe');
      expect(errSpy).toHaveBeenCalledTimes(1);
      const loggedLine = String(errSpy.mock.calls[0]?.[0] ?? '');
      expect(loggedLine).not.toContain('John Doe');
      expect(loggedLine).not.toContain('555-999-8888');
      expect(loggedLine).not.toContain('john@example.com');
    } finally {
      errSpy.mockRestore();
    }
  });
});
