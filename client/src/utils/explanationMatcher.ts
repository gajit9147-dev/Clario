import type { AnalysisResult, GroundedExplanation } from '../types/api';

export interface MatchedAnalysisExplanation {
  readonly analysis: AnalysisResult;
  readonly explanation: GroundedExplanation | undefined;
  readonly unavailableReason: string | null;
}

function normalizeObservationId(observationId: string | undefined): string | null {
  if (observationId === undefined) {
    return null;
  }
  const trimmed = observationId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function explanationMatchesAnalysisMetadata(
  analysis: AnalysisResult,
  explanation: GroundedExplanation,
): boolean {
  if (explanation.comparisonStatus !== analysis.comparisonStatus) {
    return false;
  }

  const analysisConcept = analysis.canonicalConceptCode?.trim().toUpperCase() ?? null;
  const explanationConcept = explanation.conceptCode.trim().toUpperCase();
  if (analysisConcept !== null && explanationConcept !== analysisConcept) {
    return false;
  }
  if (analysisConcept === null && explanationConcept !== 'UNKNOWN') {
    return false;
  }

  return true;
}

export function matchExplanationsToResults(
  analysisResults: readonly AnalysisResult[],
  explanations: readonly GroundedExplanation[],
): readonly MatchedAnalysisExplanation[] {
  const analysisIdCounts = new Map<string, number>();
  for (const result of analysisResults) {
    const id = normalizeObservationId(result.observationId);
    if (id !== null) {
      analysisIdCounts.set(id, (analysisIdCounts.get(id) ?? 0) + 1);
    }
  }

  let hasMissingExplanationId = false;
  let hasUnknownExplanationId = false;
  const explanationsByObservationId = new Map<string, GroundedExplanation[]>();

  for (const explanation of explanations) {
    const id = normalizeObservationId(explanation.observationId);
    if (id === null) {
      hasMissingExplanationId = true;
      continue;
    }
    if (!analysisIdCounts.has(id)) {
      hasUnknownExplanationId = true;
    }
    const bucket = explanationsByObservationId.get(id) ?? [];
    bucket.push(explanation);
    explanationsByObservationId.set(id, bucket);
  }

  if (hasUnknownExplanationId || hasMissingExplanationId) {
    const batchReason = hasUnknownExplanationId
      ? 'Unexpected or unknown explanation observation IDs were returned by the server, so educational explanations were withheld for safety.'
      : 'An explanation returned by the server was missing its observation ID, so educational explanations were withheld for safety.';
    return analysisResults.map((analysis) => ({
      analysis,
      explanation: undefined,
      unavailableReason: batchReason,
    }));
  }

  return analysisResults.map((analysis) => {
    const observationId = normalizeObservationId(analysis.observationId);
    if (observationId === null) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'Observation identifier is missing, so no educational explanation can be safely matched.',
      };
    }

    if ((analysisIdCounts.get(observationId) ?? 0) > 1) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'Duplicate observation identifiers were returned, so no explanation was displayed.',
      };
    }

    const candidates = explanationsByObservationId.get(observationId) ?? [];
    if (candidates.length === 0) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'No matching explanation was returned by the server for this observation ID.',
      };
    }

    if (candidates.length > 1) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'Duplicate explanations were returned for this observation ID, so no explanation was displayed.',
      };
    }

    const matched = candidates[0];
    if (matched === undefined) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'No matching explanation was returned by the server for this observation ID.',
      };
    }

    if (!explanationMatchesAnalysisMetadata(analysis, matched)) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'Returned explanation metadata did not match this observation, so no explanation was displayed.',
      };
    }

    return {
      analysis,
      explanation: matched,
      unavailableReason: null,
    };
  });
}
