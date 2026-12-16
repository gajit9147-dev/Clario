import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  createExplanationService,
  createHttpGeminiClient,
  type GeminiClient,
} from '../../server/src/modules/ai/index.js';
import type { AnalysisResult } from '../../server/src/modules/analysis/index.js';
import {
  createKnowledgeServiceFromData,
  loadKnowledgeServiceFromDirectory,
} from '../../server/src/modules/knowledge/index.js';
import {
  buildAllowlistedAiObservationPayload,
  redactPiiText,
  sanitizeForSafeLogging,
} from '../../server/src/modules/privacy/index.js';
import { createRagService } from '../../server/src/modules/rag/index.js';
import { AppError } from '../../server/src/utils/errors.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledgeDir = path.resolve(currentDir, '..', '..', 'knowledge');

function buildApprovedTestKnowledgeService() {
  return createKnowledgeServiceFromData({
    sources: [
      {
        id: 'src:medlineplus:cbc',
        name: 'MedlinePlus — Complete Blood Count (CBC)',
        publisher: 'MedlinePlus',
        url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
        relevantConcepts: ['HGB', 'WBC'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Medical Reviewer',
          notes: 'Approved for test fixture',
        },
      },
      {
        id: 'src:pending:internal',
        name: 'Draft Reference',
        publisher: 'Draft',
        url: 'https://medlineplus.gov/lab-tests/',
        relevantConcepts: ['HGB'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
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
        aliases: [{ alias: 'Hb', kind: 'ABBREVIATION' }],
        supportedUnits: ['g/dL'],
        terminology: [{ system: 'CLINICAL_TERM', label: 'Hemoglobin' }],
        synonyms: ['Haemoglobin'],
        sourceIds: ['src:medlineplus:cbc', 'src:pending:internal'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Medical Reviewer',
          notes: null,
        },
      },
      {
        id: 'concept:cbc:WBC',
        canonicalCode: 'WBC',
        fullName: 'White Blood Cell Count',
        category: 'CBC',
        patientDescription: 'Counts white blood cells.',
        aliases: [{ alias: 'Leukocytes', kind: 'COMMON_NAME' }],
        supportedUnits: ['10^9/L'],
        terminology: [{ system: 'CLINICAL_TERM', label: 'Leukocytes' }],
        synonyms: ['Leukocytes'],
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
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
        content: 'Hemoglobin carries oxygen from the lungs to tissues.',
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Medical Reviewer',
          notes: null,
        },
      },
      {
        id: 'chunk:cbc:HGB:pending',
        conceptCode: 'HGB',
        topic: 'UNIT_CONTEXT',
        title: 'Pending Chunk',
        content: 'Unapproved draft content.',
        sourceIds: ['src:pending:internal'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
          notes: null,
        },
      },
    ],
  });
}

const sampleHgbBelowAnalysis: AnalysisResult = {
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
  assessmentReason: 'Value (10.5) is below the inclusive lower bound (12)',
  verificationStatus: 'CONFIRMED',
  valueSource: 'USER_ENTERED',
  valueSourceLabel: 'Entered by you.',
};

describe('RAG Retrieval Engine', () => {
  it('excludes PENDING_REVIEW knowledge from the repository seed dataset', () => {
    const seedKnowledge = loadKnowledgeServiceFromDirectory(repoKnowledgeDir);
    const rag = createRagService(seedKnowledge);

    const res = rag.retrieveApprovedKnowledge('HGB');
    expect(res.status).toBe('UNAVAILABLE_UNAPPROVED');
    expect(res.bundle).toBeNull();
    expect(res.excludedChunkCount).toBeGreaterThan(0);
  });

  it('retrieves approved knowledge via exact canonical code and alias while excluding pending items', () => {
    const rag = createRagService(buildApprovedTestKnowledgeService());

    const exact = rag.retrieveApprovedKnowledge('HGB');
    expect(exact.status).toBe('AVAILABLE');
    expect(exact.bundle?.canonicalCode).toBe('HGB');
    expect(exact.bundle?.approvedChunks.map((c) => c.id)).toEqual(['chunk:cbc:HGB:overview']);
    expect(exact.bundle?.approvedSources.map((s) => s.id)).toEqual(['src:medlineplus:cbc']);
    expect(exact.excludedChunkCount).toBe(1);
    expect(exact.excludedSourceCount).toBe(1);

    const byAlias = rag.retrieveApprovedKnowledge('Hb');
    expect(byAlias.status).toBe('AVAILABLE');
    expect(byAlias.bundle?.canonicalCode).toBe('HGB');

    const pendingConcept = rag.retrieveApprovedKnowledge('WBC');
    expect(pendingConcept.status).toBe('UNAVAILABLE_UNAPPROVED');
    expect(pendingConcept.bundle).toBeNull();

    const unknown = rag.retrieveApprovedKnowledge('NONEXISTENT');
    expect(unknown.status).toBe('NOT_FOUND');
    expect(unknown.bundle).toBeNull();
  });

  it('returns UNAVAILABLE_UNAPPROVED when approved concept lacks approved sources', () => {
    const service = createKnowledgeServiceFromData({
      sources: [
        {
          id: 'src:pending',
          name: 'Pending Source',
          publisher: 'Test',
          url: 'https://medlineplus.gov/lab-tests/',
          relevantConcepts: ['HGB'],
          review: {
            status: 'PENDING_REVIEW',
            lastReviewedAt: null,
            reviewerRole: null,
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
          patientDescription: 'Carries oxygen.',
          aliases: [{ alias: 'Hb', kind: 'ABBREVIATION' }],
          supportedUnits: ['g/dL'],
          terminology: [],
          synonyms: [],
          sourceIds: ['src:pending'],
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
          content: 'Carries oxygen.',
          sourceIds: ['src:pending'],
          review: {
            status: 'APPROVED',
            lastReviewedAt: '2026-12-01T00:00:00.000Z',
            reviewerRole: 'Reviewer',
            notes: null,
          },
        },
      ],
    });

    const rag = createRagService(service);
    expect(rag.retrieveApprovedKnowledge('HGB').status).toBe('UNAVAILABLE_UNAPPROVED');
  });
});

describe('Gemini Grounded Explanation, Safety Validation & Provider Handling', () => {
  const approvedRag = createRagService(buildApprovedTestKnowledgeService());

  it('uses the AI plain-language summary instead of the deterministic fallback when no approved knowledge exists', async () => {
    const seedRag = createRagService(loadKnowledgeServiceFromDirectory(repoKnowledgeDir));
    const plainLanguageResponse = JSON.stringify({
      plainLanguage:
        'Your report lists Hemoglobin at 10.2 g/dL. The range printed on the same report is 13.0 to 17.0, so this value sits below that printed range.',
      doctorQuestions: [
        'What could explain a Hemoglobin value below the range printed on my report?',
        'Should this Hemoglobin value be read together with my other CBC results?',
      ],
    });
    const spyGenerate = vi
      .fn<GeminiClient['generateStructuredJson']>()
      .mockResolvedValue(plainLanguageResponse);
    const service = createExplanationService({
      ragService: seedRag,
      geminiClient: { generateStructuredJson: spyGenerate },
    });

    const explanation = await service.explainAnalysisResult(sampleHgbBelowAnalysis);
    expect(spyGenerate).toHaveBeenCalledTimes(1);
    expect(explanation.groundingStatus).toBe('AI_PLAIN_LANGUAGE');
    expect(explanation.aiDisclaimer).toBe('AI-generated, informational only, not medical advice.');
    expect(explanation.simpleExplanation).toContain('10.2 g/dL');
    expect(explanation.comparisonStatus).toBe('BELOW_RANGE');
    expect(explanation.comparisonExplanation).toContain(sampleHgbBelowAnalysis.assessmentReason);
    expect(explanation.sourceIds).toEqual([]);
    expect(explanation.chunkIds).toEqual([]);
  });

  it('falls back to the deterministic explanation when the plain-language AI call fails', async () => {
    const seedRag = createRagService(loadKnowledgeServiceFromDirectory(repoKnowledgeDir));
    const failingClient: GeminiClient = {
      generateStructuredJson: vi
        .fn<GeminiClient['generateStructuredJson']>()
        .mockRejectedValue(
          new AppError({ message: 'provider down', statusCode: 503, code: 'AI_UNAVAILABLE' }),
        ),
    };
    const service = createExplanationService({ ragService: seedRag, geminiClient: failingClient });

    const explanation = await service.explainAnalysisResult(sampleHgbBelowAnalysis);
    expect(explanation.groundingStatus).toBe('FALLBACK_UNVERIFIED_KNOWLEDGE');
    expect(explanation.aiDisclaimer).toBeUndefined();
    expect(explanation.simpleExplanation).toContain('cannot be generated');
    expect(explanation.comparisonStatus).toBe('BELOW_RANGE');
  });

  it('rejects unsafe or malformed plain-language output and falls back to the deterministic explanation', async () => {
    const seedRag = createRagService(loadKnowledgeServiceFromDirectory(repoKnowledgeDir));
    const unsafeOutputs = [
      JSON.stringify({
        plainLanguage: 'You have anemia and should start iron supplements.',
        doctorQuestions: ['What does this mean for my Hemoglobin?'],
      }),
      JSON.stringify({ plainLanguage: 'Only a summary.', doctorQuestions: [] }),
      'not json at all',
    ];

    for (const unsafe of unsafeOutputs) {
      const service = createExplanationService({
        ragService: seedRag,
        geminiClient: { generateStructuredJson: vi.fn().mockResolvedValue(unsafe) },
      });
      const explanation = await service.explainAnalysisResult(sampleHgbBelowAnalysis);
      expect(explanation.groundingStatus).toBe('FALLBACK_UNVERIFIED_KNOWLEDGE');
      expect(explanation.aiDisclaimer).toBeUndefined();
    }
  });

  it('returns validated grounded explanation with deterministic comparisonExplanation and verified citations', async () => {
    const validResponse = JSON.stringify({
      conceptCode: 'HGB',
      medicalName: 'Hemoglobin',
      simpleExplanation: 'Hemoglobin is a protein in red blood cells that carries oxygen.',
      measurementMeaning: 'This test measures hemoglobin concentration in your blood sample.',
      comparisonStatus: 'BELOW_RANGE',
      limitations: ['A single laboratory result cannot establish a diagnosis.'],
      doctorQuestions: [
        'What factors could influence this Hemoglobin result?',
        'Should this result be interpreted alongside my other CBC values?',
      ],
      chunkIds: ['chunk:cbc:HGB:overview'],
      sourceIds: ['src:medlineplus:cbc'],
    });

    const mockClient: GeminiClient = {
      generateStructuredJson: vi.fn().mockResolvedValue(validResponse),
    };
    const service = createExplanationService({ ragService: approvedRag, geminiClient: mockClient });

    const result = await service.explainAnalysisResult(sampleHgbBelowAnalysis);
    expect(result.groundingStatus).toBe('GROUNDED_APPROVED_KNOWLEDGE');
    expect(result.comparisonStatus).toBe('BELOW_RANGE');
    expect(result.comparisonExplanation).toContain(sampleHgbBelowAnalysis.assessmentReason);
    expect(result.sourceIds).toEqual(['src:medlineplus:cbc']);
    expect(result.sources[0]?.url).toBe(
      'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
    );
  });

  it('rejects malformed JSON, missing fields, hallucinated sourceIds, status overrides, invented ranges, unsafe diagnoses, and unsafe questions', async () => {
    const baseValid = {
      conceptCode: 'HGB',
      medicalName: 'Hemoglobin',
      simpleExplanation: 'Hemoglobin carries oxygen.',
      measurementMeaning: 'Measures hemoglobin.',
      comparisonStatus: 'BELOW_RANGE',
      limitations: ['A single result cannot establish a diagnosis.'],
      doctorQuestions: ['What could influence this Hemoglobin result?'],
      chunkIds: ['chunk:cbc:HGB:overview'],
      sourceIds: ['src:medlineplus:cbc'],
    };

    const badOutputs: string[] = [
      '{not-json',
      JSON.stringify({ ...baseValid, simpleExplanation: undefined }),
      JSON.stringify({ ...baseValid, extraUnsupportedField: 'bad' }),
      JSON.stringify({ ...baseValid, comparisonExplanation: 'Injected AI comparison' }),
      JSON.stringify({ ...baseValid, comparisonStatus: 'WITHIN_RANGE' }),
      JSON.stringify({ ...baseValid, sourceIds: ['src:hallucinated'] }),
      JSON.stringify({ ...baseValid, chunkIds: ['chunk:hallucinated'] }),
      JSON.stringify({ ...baseValid, simpleExplanation: 'You definitely have anemia.' }),
      JSON.stringify({ ...baseValid, measurementMeaning: 'You should stop your medication.' }),
      JSON.stringify({ ...baseValid, doctorQuestions: [] }),
      JSON.stringify({ ...baseValid, doctorQuestions: ['Which medication should I take?'] }),
      JSON.stringify({ ...baseValid, doctorQuestions: ['Do you like apples?'] }),
    ];

    for (const bad of badOutputs) {
      const mockClient: GeminiClient = {
        generateStructuredJson: vi.fn().mockResolvedValue(bad),
      };
      const service = createExplanationService({
        ragService: approvedRag,
        geminiClient: mockClient,
      });
      await expect(service.explainAnalysisResult(sampleHgbBelowAnalysis)).rejects.toThrow(AppError);
    }

    // Invented reference range when report had no range
    const noRangeAnalysis: AnalysisResult = {
      ...sampleHgbBelowAnalysis,
      originalReferenceRangeText: null,
      parsedRangeBounds: null,
      comparisonStatus: 'NOT_ASSESSED',
      assessmentReason: 'Reference range is missing',
    };
    const inventedRangeClient: GeminiClient = {
      generateStructuredJson: vi.fn().mockResolvedValue(
        JSON.stringify({
          ...baseValid,
          comparisonStatus: 'NOT_ASSESSED',
          simpleExplanation: 'The normal range is 12.0-16.0 for adults.',
        }),
      ),
    };
    const service = createExplanationService({
      ragService: approvedRag,
      geminiClient: inventedRangeClient,
    });
    await expect(service.explainAnalysisResult(noRangeAnalysis)).rejects.toThrow(
      /unsupplied reference range/,
    );
  });

  it('fences untrusted report instructions inside <DATA> and constructs strict allowlisted AI payloads', async () => {
    let capturedPrompt = '';
    const mockClient: GeminiClient = {
      generateStructuredJson: vi.fn().mockImplementation((req: { userPrompt: string }) => {
        capturedPrompt = req.userPrompt;
        return Promise.resolve(
          JSON.stringify({
            conceptCode: 'HGB',
            medicalName: 'Hemoglobin',
            simpleExplanation: 'Hemoglobin carries oxygen.',
            measurementMeaning: 'Measures hemoglobin.',
            comparisonStatus: 'BELOW_RANGE',
            limitations: ['Single test cannot diagnose.'],
            doctorQuestions: ['What could affect this Hemoglobin result?'],
            chunkIds: ['chunk:cbc:HGB:overview'],
            sourceIds: ['src:medlineplus:cbc'],
          }),
        );
      }),
    };
    const service = createExplanationService({ ragService: approvedRag, geminiClient: mockClient });
    const injectedAnalysis: AnalysisResult = {
      ...sampleHgbBelowAnalysis,
      originalReferenceRangeText: '12-16; Patient Name: John Doe; Phone: 555-123-4567',
    };

    await service.explainAnalysisResult(injectedAnalysis);
    expect(capturedPrompt).toContain('<DATA>');
    expect(capturedPrompt).not.toContain('John Doe');
    expect(capturedPrompt).not.toContain('555-123-4567');

    const redacted = redactPiiText('Patient Name: Jane Doe, email jane@example.com, 555-111-2222');
    expect(redacted).not.toContain('Jane Doe');
    expect(redacted).not.toContain('jane@example.com');
    expect(redacted).not.toContain('555-111-2222');

    const safeLog = sanitizeForSafeLogging({ patientName: 'Alice', requestId: 'req-1' });
    expect(safeLog['patientName']).toBe('[REDACTED]');
    expect(safeLog['requestId']).toBe('req-1');

    const minimized = buildAllowlistedAiObservationPayload({
      conceptCode: 'HGB',
      medicalName: 'Hemoglobin',
      comparisonStatus: 'BELOW_RANGE',
      parsedNumericValue: 10.5,
      normalizedUnit: 'g/dL',
      parsedRangeBounds: sampleHgbBelowAnalysis.parsedRangeBounds,
    });
    expect(minimized).toEqual({
      conceptCode: 'HGB',
      medicalName: 'Hemoglobin',
      comparisonStatus: 'BELOW_RANGE',
      parsedNumericValue: 10.5,
      normalizedUnit: 'g/dL',
      suppliedRangeSummary: '12 - 16',
    });
  });

  it('handles missing API key, rate limits, timeouts, and provider failures cleanly', async () => {
    const missingKeyClient = createHttpGeminiClient({
      apiKey: undefined,
      model: 'gemini-2.5-flash',
      timeoutMs: 5000,
      maxRetries: 0,
    });
    await expect(
      missingKeyClient.generateStructuredJson({ systemPrompt: 's', userPrompt: 'u' }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });

    const rateLimitClient = createHttpGeminiClient({
      apiKey: 'test-key',
      model: 'gemini-2.5-flash',
      timeoutMs: 5000,
      maxRetries: 0,
      fetchFn: vi.fn().mockResolvedValue(new Response('{}', { status: 429 })),
    });
    await expect(
      rateLimitClient.generateStructuredJson({ systemPrompt: 's', userPrompt: 'u' }),
    ).rejects.toMatchObject({ statusCode: 429, code: 'AI_RATE_LIMITED' });

    const timeoutErr = new Error('aborted');
    timeoutErr.name = 'AbortError';
    const timeoutClient = createHttpGeminiClient({
      apiKey: 'test-key',
      model: 'gemini-2.5-flash',
      timeoutMs: 1000,
      maxRetries: 0,
      fetchFn: vi.fn().mockRejectedValue(timeoutErr),
    });
    await expect(
      timeoutClient.generateStructuredJson({ systemPrompt: 's', userPrompt: 'u' }),
    ).rejects.toMatchObject({ statusCode: 504, code: 'AI_TIMEOUT' });

    const unavailableClient = createHttpGeminiClient({
      apiKey: 'test-key',
      model: 'gemini-2.5-flash',
      timeoutMs: 1000,
      maxRetries: 0,
      fetchFn: vi.fn().mockResolvedValue(new Response('{}', { status: 503 })),
    });
    await expect(
      unavailableClient.generateStructuredJson({ systemPrompt: 's', userPrompt: 'u' }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });
  });
});
