import type { AnalysisResult } from '../analysis/index.js';
import { buildAllowlistedAiObservationPayload } from '../privacy/index.js';
import type { RagService } from '../rag/index.js';
import type { GeminiClient, GroundedExplanation } from './ai.types.js';
import {
  buildDeterministicComparisonExplanation,
  buildLabResultStatement,
  INTERPRETATION_NOTICE,
  PROFESSIONAL_REVIEW_NOTICE,
  validateGroundedGeminiResponse,
} from './explanation.schema.js';
import {
  AI_PLAIN_LANGUAGE_DISCLAIMER,
  validatePlainLanguageResponse,
} from './plain-language.schema.js';
import {
  PLAIN_LANGUAGE_SYSTEM_PROMPT,
  buildPlainLanguageUserPrompt,
} from './prompts/plain-language.prompt.js';
import {
  CBC_EXPLANATION_PROMPT_VERSION,
  CBC_EXPLANATION_SYSTEM_PROMPT,
  buildGroundedUserPrompt,
} from './prompts/cbc-explanation.prompt.js';

const MAX_CONCURRENT_EXPLANATIONS = 3;

export interface ExplanationService {
  explainAnalysisResult(analysis: AnalysisResult): Promise<GroundedExplanation>;
  explainAnalysisResults(
    results: readonly AnalysisResult[],
  ): Promise<readonly GroundedExplanation[]>;
}

function buildSafeUnverifiedFallback(
  analysis: AnalysisResult,
  reason: string,
): GroundedExplanation {
  const code = analysis.canonicalConceptCode ?? 'UNKNOWN';
  const medicalName = analysis.medicalName ?? 'Unmapped Laboratory Test';

  return {
    ...(analysis.observationId !== undefined ? { observationId: analysis.observationId } : {}),
    conceptCode: code,
    medicalName,
    simpleExplanation:
      'Reviewed and approved educational knowledge for this measurement is not currently available, so a detailed AI medical explanation cannot be generated.',
    measurementMeaning: reason,
    comparisonStatus: analysis.comparisonStatus,
    comparisonExplanation: buildDeterministicComparisonExplanation(analysis),
    labResultStatement: buildLabResultStatement(analysis),
    interpretationNotice: INTERPRETATION_NOTICE,
    professionalReviewNotice: PROFESSIONAL_REVIEW_NOTICE,
    limitations: [
      'A single laboratory result cannot establish a diagnosis.',
      'Medically approved educational content is currently unavailable or pending review for this concept.',
    ],
    doctorQuestions: [
      'What does this result mean in the context of my overall CBC panel?',
      'What factors could influence this measurement?',
      'Does my medical history affect how this result should be interpreted?',
    ],
    chunkIds: [],
    sourceIds: [],
    sources: [],
    groundingStatus: 'FALLBACK_UNVERIFIED_KNOWLEDGE',
    promptVersion: CBC_EXPLANATION_PROMPT_VERSION,
  };
}

function formatReportedValue(analysis: AnalysisResult): string {
  if (analysis.originalValue === null || String(analysis.originalValue).trim().length === 0) {
    return 'not supplied';
  }
  return String(analysis.originalValue);
}

function buildAiPlainLanguageExplanation(
  analysis: AnalysisResult,
  knowledgeReason: string,
  aiSummary: { plainLanguage: string; doctorQuestions: readonly string[]; promptVersion: string },
): GroundedExplanation {
  const code = analysis.canonicalConceptCode ?? 'UNKNOWN';
  const medicalName = analysis.medicalName ?? 'Unmapped Laboratory Test';

  return {
    ...(analysis.observationId !== undefined ? { observationId: analysis.observationId } : {}),
    conceptCode: code,
    medicalName,
    simpleExplanation: aiSummary.plainLanguage,
    measurementMeaning: knowledgeReason,
    comparisonStatus: analysis.comparisonStatus,
    comparisonExplanation: buildDeterministicComparisonExplanation(analysis),
    labResultStatement: buildLabResultStatement(analysis),
    interpretationNotice: INTERPRETATION_NOTICE,
    professionalReviewNotice: PROFESSIONAL_REVIEW_NOTICE,
    limitations: [
      'This plain-language summary was written by an AI model from the facts on your report and has not been reviewed by a clinician.',
      'A single laboratory result cannot establish a diagnosis.',
      'Medically approved educational content is currently unavailable or pending review for this concept.',
    ],
    doctorQuestions: aiSummary.doctorQuestions,
    chunkIds: [],
    sourceIds: [],
    sources: [],
    groundingStatus: 'AI_PLAIN_LANGUAGE',
    aiDisclaimer: AI_PLAIN_LANGUAGE_DISCLAIMER,
    promptVersion: aiSummary.promptVersion,
  };
}

export function createExplanationService(deps: {
  ragService: RagService;
  geminiClient: GeminiClient;
}): ExplanationService {
  /**
   * Demo path: when the clinical knowledge base has no approved concept, the model restates
   * only the deterministic facts the user supplied. The deterministic explanation remains the
   * fallback for every failure mode (no key, timeout, malformed or unsafe output).
   */
  async function explainWithPlainLanguageAi(
    analysis: AnalysisResult,
    knowledgeReason: string,
  ): Promise<GroundedExplanation> {
    try {
      const rawResponseText = await deps.geminiClient.generateStructuredJson({
        systemPrompt: PLAIN_LANGUAGE_SYSTEM_PROMPT,
        userPrompt: buildPlainLanguageUserPrompt({
          conceptCode: analysis.canonicalConceptCode,
          medicalName: analysis.medicalName ?? 'Unmapped Laboratory Test',
          comparisonStatus: analysis.comparisonStatus,
          reportedValue: formatReportedValue(analysis),
          reportedUnit: analysis.originalUnit,
          referenceRangeText: analysis.originalReferenceRangeText,
        }),
      });

      const validated = validatePlainLanguageResponse(rawResponseText, analysis);
      return buildAiPlainLanguageExplanation(analysis, knowledgeReason, validated);
    } catch {
      return buildSafeUnverifiedFallback(analysis, knowledgeReason);
    }
  }

  async function explainAnalysisResult(analysis: AnalysisResult): Promise<GroundedExplanation> {
    if (analysis.canonicalConceptCode === null) {
      return explainWithPlainLanguageAi(
        analysis,
        'No canonical CBC concept could be identified for this observation.',
      );
    }

    const retrieval = deps.ragService.retrieveApprovedKnowledge(analysis.canonicalConceptCode);
    if (retrieval.status !== 'AVAILABLE' || retrieval.bundle === null) {
      return explainWithPlainLanguageAi(analysis, retrieval.reason);
    }

    const allowlistedInput = buildAllowlistedAiObservationPayload({
      conceptCode: retrieval.bundle.canonicalCode,
      medicalName: retrieval.bundle.medicalName,
      comparisonStatus: analysis.comparisonStatus,
      parsedNumericValue: analysis.parsedNumericValue,
      normalizedUnit: analysis.normalizedUnit,
      parsedRangeBounds: analysis.parsedRangeBounds,
    });

    const userPrompt = buildGroundedUserPrompt(allowlistedInput, retrieval.bundle);
    const rawResponseText = await deps.geminiClient.generateStructuredJson({
      systemPrompt: CBC_EXPLANATION_SYSTEM_PROMPT,
      userPrompt,
    });

    return validateGroundedGeminiResponse(rawResponseText, analysis, retrieval.bundle);
  }

  return {
    explainAnalysisResult,
    async explainAnalysisResults(
      results: readonly AnalysisResult[],
    ): Promise<readonly GroundedExplanation[]> {
      // Bounded concurrency keeps a 30-row report from taking 30 sequential provider round trips
      // while still capping simultaneous Gemini calls. Output order always matches input order.
      const explanations = new Array<GroundedExplanation>(results.length);
      let nextIndex = 0;
      async function worker(): Promise<void> {
        while (nextIndex < results.length) {
          const index = nextIndex;
          nextIndex += 1;
          const analysis = results[index];
          if (analysis !== undefined) {
            explanations[index] = await explainAnalysisResult(analysis);
          }
        }
      }
      const workerCount = Math.min(MAX_CONCURRENT_EXPLANATIONS, results.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      return explanations;
    },
  };
}
