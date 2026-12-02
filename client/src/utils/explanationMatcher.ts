import type { AnalysisResult, GroundedExplanation } from '../types/api';

export interface MatchedAnalysisExplanation {
  readonly analysis: AnalysisResult;
  readonly explanation: GroundedExplanation | undefined;
  readonly unavailableReason: string | null;
}

function buildMatchKey(
  conceptCode: string | null,
  status: AnalysisResult['comparisonStatus'],
): string | null {
  if (conceptCode === null || conceptCode.trim().length === 0) {
    return null;
  }
  return `${conceptCode.trim().toUpperCase()}::${status}`;
}

export function matchExplanationsToResults(
  analysisResults: readonly AnalysisResult[],
  explanations: readonly GroundedExplanation[],
): readonly MatchedAnalysisExplanation[] {
  const resultCounts = new Map<string, number>();
  for (const result of analysisResults) {
    const key = buildMatchKey(result.canonicalConceptCode, result.comparisonStatus);
    if (key !== null) {
      resultCounts.set(key, (resultCounts.get(key) ?? 0) + 1);
    }
  }

  const explanationsByKey = new Map<string, GroundedExplanation[]>();
  for (const explanation of explanations) {
    const key = buildMatchKey(explanation.conceptCode, explanation.comparisonStatus);
    if (key !== null) {
      const bucket = explanationsByKey.get(key) ?? [];
      bucket.push(explanation);
      explanationsByKey.set(key, bucket);
    }
  }

  const consumedIndexes = new Map<string, number>();

  return analysisResults.map((analysis) => {
    const key = buildMatchKey(analysis.canonicalConceptCode, analysis.comparisonStatus);
    if (key === null) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'No canonical CBC concept was matched for this observation, so an educational explanation is unavailable.',
      };
    }

    const candidates = explanationsByKey.get(key) ?? [];
    const expectedCount = resultCounts.get(key) ?? 0;

    if (candidates.length === 0) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'No matching explanation was returned by the server for this CBC observation.',
      };
    }

    if (candidates.length !== expectedCount) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'Ambiguous or duplicate explanations were returned for this CBC test, so no explanation was displayed.',
      };
    }

    const nextIdx = consumedIndexes.get(key) ?? 0;
    const matched = candidates[nextIdx];
    consumedIndexes.set(key, nextIdx + 1);

    if (matched === undefined) {
      return {
        analysis,
        explanation: undefined,
        unavailableReason:
          'No matching explanation was returned by the server for this CBC observation.',
      };
    }

    return {
      analysis,
      explanation: matched,
      unavailableReason: null,
    };
  });
}
