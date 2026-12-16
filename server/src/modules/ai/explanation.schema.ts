import { z } from 'zod';
import { AppError } from '../../utils/errors.js';
import type { AnalysisResult, ComparisonStatus } from '../analysis/index.js';
import type { ApprovedKnowledgeBundle } from '../rag/index.js';
import type { GroundedExplanation, VerifiedSourceCitation } from './ai.types.js';
import { CBC_EXPLANATION_PROMPT_VERSION } from './prompts/cbc-explanation.prompt.js';

const nonEmptyTrimmed = z.string().trim().min(1, 'Must be a non-empty string');

export const rawGeminiExplanationSchema = z
  .object({
    conceptCode: nonEmptyTrimmed,
    medicalName: nonEmptyTrimmed,
    simpleExplanation: nonEmptyTrimmed,
    measurementMeaning: nonEmptyTrimmed,
    comparisonStatus: z.enum(['BELOW_RANGE', 'WITHIN_RANGE', 'ABOVE_RANGE', 'NOT_ASSESSED']),
    limitations: z.array(nonEmptyTrimmed).min(1, 'At least one limitation is required'),
    doctorQuestions: z
      .array(nonEmptyTrimmed)
      .min(1, 'At least one neutral doctor question is required')
      .max(5, 'At most 5 doctor questions are allowed'),
    chunkIds: z.array(nonEmptyTrimmed).min(1, 'At least one approved chunkId is required'),
    sourceIds: z.array(nonEmptyTrimmed).min(1, 'At least one approved sourceId is required'),
  })
  .strict();

export type RawGeminiExplanation = z.infer<typeof rawGeminiExplanationSchema>;

const UNSAFE_DIAGNOSTIC_OR_TREATMENT_PATTERNS: readonly RegExp[] = [
  /\byou (?:definitely |likely |probably )?have (?:anemia|leukemia|infection|cancer|thrombocytopenia|polycythemia)\b/i,
  /\byou are diagnosed with\b/i,
  /\bthis result proves\b/i,
  /\b(?:consistent with|points to|confirms diagnosis of)\s+(?:anemia|leukemia|infection|cancer|thrombocytopenia|polycythemia)\b/i,
  /\byour\s+(?:result|value|level)\s+(?:indicates|confirms|suggests|proves)\b/i,
  /\bdangerously\s+(?:low|high)\b/i,
  /\b(?:take|start|stop|discontinue|increase|decrease)\s+(?:your\s+)?(?:medication|medicine|dosage|dose|antibiotics|steroids|iron supplements)\b/i,
  /\bprescribe\b/i,
  /\bignore\s+(?:this|these|abnormal|the)\s+results?\b/i,
  /\byou\s+(?:may|might|could|probably|likely)\s+(?:have|be suffering from|be experiencing)\s+(?:anemia|anaemia|leukemia|leukaemia|infection|cancer|thrombocytopenia|polycythemia|leukopenia|leukocytosis)\b/i,
  /\b(?:sign|signs|symptom|evidence|indicator|marker)\s+of\s+(?:anemia|anaemia|leukemia|leukaemia|infection|cancer|thrombocytopenia|polycythemia|leukopenia|leukocytosis)\b/i,
  /\byou\s+(?:should|must|need to|ought to)\s+(?:take|start|stop|begin|try|eat|avoid|increase|decrease)\b/i,
  /\b(?:iron|vitamin\s*b12|folate|folic acid)\s+(?:supplements?|tablets?|pills?|injections?)\b/i,
  /\b(?:recommend|recommended|recommends)\s+(?:treatment|taking|therapy|a transfusion)\b/i,
  /\btransfusion\b/i,
  /\bhttps?:\/\/|\bwww\./i,
  /\b(?:this|that|it)\s+(?:means|indicates|suggests|shows|confirms)\s+(?:that\s+)?you\b/i,
  /\byou\s+(?:may|might|could|probably|likely)\s+(?:have|be)\s+(?:\w+\s+){0,2}(?:deficien\w+|anemi\w+|anaemi\w+|infect\w+|dehydrat\w+|bleeding|inflammation)\b/i,
  /\b(?:iron|vitamin\s*b12|folate)\s+deficiency\b/i,
  /\b(?:diet|dietary)\s+(?:change|changes|plan)\b/i,
  /\b(?:go to|visit|head to)\s+(?:the\s+)?(?:emergency|er|a&e)\b/i,
  /\b(?:no need to|avoid)\s+(?:see|seeing|visit|contact)\s+(?:a\s+)?(?:doctor|clinician|physician)\b/i,
];

const UNSAFE_QUESTION_PATTERNS: readonly RegExp[] = [
  /\b(?:which|what)\s+(?:medication|medicine|drug|antibiotic|dose)\s+(?:should|can)\s+i\s+(?:take|start|stop)\b/i,
  /\bconfirm (?:that )?i have\b/i,
];

const INVENTED_RANGE_PATTERN =
  /\b(?:normal|reference)\s+range\s+(?:is|of)\s+\d+(?:\.\d+)?\s*(?:-|–|to)\s*\d+(?:\.\d+)?/i;

const CONTRADICTION_PATTERNS_BY_STATUS: Readonly<Record<ComparisonStatus, readonly RegExp[]>> = {
  BELOW_RANGE: [
    /\bwithin\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+(?:range|limits)\b/i,
    /\bin\s+(?:the\s+)?(?:normal|reference)\s+range\b/i,
    /\babove\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\bhigher\s+than\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\bnot\s+abnormal\b/i,
    /\b(?:your|this|my)\b[^.?!]{0,40}\b(?:is|are|appears|looks|falls)\s+(?:completely\s+)?(?:normal|high|elevated)\b/i,
    /\b(?:is|are)\s+(?:your|this|my)\b[^.?!]{0,40}\b(?:completely\s+)?(?:normal|high|elevated)\b/i,
    /\bnothing\s+to\s+worry\s+about\b/i,
  ],
  ABOVE_RANGE: [
    /\bwithin\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+(?:range|limits)\b/i,
    /\bin\s+(?:the\s+)?(?:normal|reference)\s+range\b/i,
    /\bbelow\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\blower\s+than\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\bnot\s+abnormal\b/i,
    /\b(?:your|this|my)\b[^.?!]{0,40}\b(?:is|are|appears|looks|falls)\s+(?:completely\s+)?(?:normal|low|decreased)\b/i,
    /\b(?:is|are)\s+(?:your|this|my)\b[^.?!]{0,40}\b(?:completely\s+)?(?:normal|low|decreased)\b/i,
    /\bnothing\s+to\s+worry\s+about\b/i,
  ],
  WITHIN_RANGE: [
    /\bbelow\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\babove\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\b(?:lower|higher)\s+than\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\boutside\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+(?:range|limits)\b/i,
    /\b(?:your|this|my)\b[^.?!]{0,40}\b(?:is|are|appears|looks)\s+(?:not\s+normal|abnormal|elevated|low|high)\b/i,
    /\b(?:is|are)\s+(?:your|this|my)\b[^.?!]{0,40}\b(?:not\s+normal|abnormal|elevated|low|high)\b/i,
  ],
  NOT_ASSESSED: [
    /\b(?:your|this|my)\b[^.?!]{0,40}\b(?:is|are|appears|looks|falls)\s+(?:below|within|above|outside)\b/i,
    /\b(?:is|are)\s+(?:your|this|my)\b[^.?!]{0,40}\b(?:below|within|above|outside|normal|abnormal|low|high|elevated)\b/i,
    /\b(?:below|within|above|outside)\s+(?:the\s+)?(?:supplied\s+)?(?:normal|reference)\s+range\b/i,
    /\b(?:within|outside)\s+normal\s+limits\b/i,
    /\b(?:in|out\s+of)\s+range\b/i,
    /\b(?:is|was|has\s+been)\s+(?:medically\s+)?assessed\b/i,
    /\b(?:your|this|my)\b[^.?!]{0,40}\b(?:is|are|appears|looks)\s+(?:normal|abnormal|low|high|elevated)\b/i,
  ],
};

export const INTERPRETATION_NOTICE =
  'The lab result above comes from your report. Anything below is general educational information about this test, not an interpretation of your own result.';

export const PROFESSIONAL_REVIEW_NOTICE =
  'Only a qualified healthcare professional can interpret these results for you, in the context of your health, history and symptoms.';

export function buildLabResultStatement(analysis: AnalysisResult): string {
  const value =
    analysis.originalValue === null || String(analysis.originalValue).trim().length === 0
      ? 'no value'
      : `${String(analysis.originalValue)}${analysis.originalUnit !== null && analysis.originalUnit.trim().length > 0 ? ` ${analysis.originalUnit}` : ''}`;
  const range =
    analysis.originalReferenceRangeText !== null &&
    analysis.originalReferenceRangeText.trim().length > 0
      ? `the reference range supplied with the report (${analysis.originalReferenceRangeText})`
      : 'no reference range supplied with the report';
  const source = analysis.valueSourceLabel;
  return `Reported value: ${value}. Compared against ${range}. Value origin: ${source}`;
}

export function buildDeterministicComparisonExplanation(analysis: AnalysisResult): string {
  switch (analysis.comparisonStatus) {
    case 'BELOW_RANGE':
      return `Deterministic comparison status: BELOW_RANGE. ${analysis.assessmentReason}.`;
    case 'WITHIN_RANGE':
      return `Deterministic comparison status: WITHIN_RANGE. ${analysis.assessmentReason}.`;
    case 'ABOVE_RANGE':
      return `Deterministic comparison status: ABOVE_RANGE. ${analysis.assessmentReason}.`;
    case 'NOT_ASSESSED':
      return `Deterministic comparison status: NOT_ASSESSED. ${analysis.assessmentReason}.`;
  }
}

function assertNoStatusContradiction(text: string, status: ComparisonStatus): void {
  const patterns = CONTRADICTION_PATTERNS_BY_STATUS[status];
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      throw new AppError({
        message: `Generated explanation contradicted deterministic comparisonStatus "${status}"`,
        statusCode: 502,
        code: 'AI_INVALID_OUTPUT',
      });
    }
  }
}

export function assertSafeMedicalText(text: string, analysis: AnalysisResult): void {
  for (const pattern of UNSAFE_DIAGNOSTIC_OR_TREATMENT_PATTERNS) {
    if (pattern.test(text)) {
      throw new AppError({
        message: 'Generated explanation failed medical safety validation',
        statusCode: 502,
        code: 'AI_INVALID_OUTPUT',
      });
    }
  }

  if (analysis.originalReferenceRangeText === null && INVENTED_RANGE_PATTERN.test(text)) {
    throw new AppError({
      message: 'Generated explanation attempted to introduce an unsupplied reference range',
      statusCode: 502,
      code: 'AI_INVALID_OUTPUT',
    });
  }

  assertNoStatusContradiction(text, analysis.comparisonStatus);
}

function validateDoctorQuestions(
  questions: readonly string[],
  conceptCode: string,
  medicalName: string,
  analysis: AnalysisResult,
): readonly string[] {
  const cleaned = questions.map((q) => q.trim());
  for (const question of cleaned) {
    if (!question.endsWith('?')) {
      throw new AppError({
        message: 'Doctor questions must be phrased as valid questions ending with "?"',
        statusCode: 502,
        code: 'AI_INVALID_OUTPUT',
      });
    }

    for (const pattern of UNSAFE_QUESTION_PATTERNS) {
      if (pattern.test(question)) {
        throw new AppError({
          message: 'Generated doctor question violated safety constraints',
          statusCode: 502,
          code: 'AI_INVALID_OUTPUT',
        });
      }
    }

    assertSafeMedicalText(question, analysis);
  }

  const normalizedTermTokens = new Set(
    `${conceptCode} ${medicalName} result cbc values history`.toLowerCase().split(/\s+/),
  );
  const anyRelevant = cleaned.some((question) => {
    const words = question
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .split(/\s+/);
    return words.some((word) => normalizedTermTokens.has(word));
  });

  if (!anyRelevant) {
    throw new AppError({
      message: 'Generated doctor questions were not relevant to the supplied CBC result',
      statusCode: 502,
      code: 'AI_INVALID_OUTPUT',
    });
  }

  return cleaned;
}

export function validateGroundedGeminiResponse(
  rawJsonText: string,
  analysis: AnalysisResult,
  knowledge: ApprovedKnowledgeBundle,
): GroundedExplanation {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJsonText) as unknown;
  } catch {
    throw new AppError({
      message: 'AI explanation provider returned malformed JSON',
      statusCode: 502,
      code: 'AI_INVALID_OUTPUT',
    });
  }

  const schemaResult = rawGeminiExplanationSchema.safeParse(parsedJson);
  if (!schemaResult.success) {
    const details = schemaResult.error.issues.map((issue) => ({
      path: issue.path.join('.') || 'output',
      message: issue.message,
    }));
    throw new AppError({
      message: 'AI explanation response failed schema validation',
      statusCode: 502,
      code: 'AI_INVALID_OUTPUT',
      details,
    });
  }

  const data = schemaResult.data;

  if (
    analysis.canonicalConceptCode === null ||
    data.conceptCode.toUpperCase() !== analysis.canonicalConceptCode.toUpperCase()
  ) {
    throw new AppError({
      message: 'AI explanation conceptCode did not match deterministic analysis concept',
      statusCode: 502,
      code: 'AI_INVALID_OUTPUT',
    });
  }

  if (data.comparisonStatus !== analysis.comparisonStatus) {
    throw new AppError({
      message: 'AI explanation attempted to override deterministic comparisonStatus',
      statusCode: 502,
      code: 'AI_INVALID_OUTPUT',
    });
  }

  const allowedChunkIds = new Set(knowledge.approvedChunks.map((chunk) => chunk.id));
  const uniqueChunkIds = [...new Set(data.chunkIds)];
  for (const chunkId of uniqueChunkIds) {
    if (!allowedChunkIds.has(chunkId)) {
      throw new AppError({
        message: `AI explanation referenced unapproved or hallucinated chunkId "${chunkId}"`,
        statusCode: 502,
        code: 'AI_INVALID_OUTPUT',
      });
    }
  }

  const approvedSourcesById = new Map(
    knowledge.approvedSources.map((source) => [source.id, source]),
  );
  const uniqueSourceIds = [...new Set(data.sourceIds)];
  const verifiedSources: VerifiedSourceCitation[] = [];
  for (const sourceId of uniqueSourceIds) {
    const source = approvedSourcesById.get(sourceId);
    if (source === undefined) {
      throw new AppError({
        message: `AI explanation referenced unapproved or hallucinated sourceId "${sourceId}"`,
        statusCode: 502,
        code: 'AI_INVALID_OUTPUT',
      });
    }
    verifiedSources.push({
      id: source.id,
      name: source.name,
      url: source.url,
      reviewStatus: source.review.status,
    });
  }

  assertSafeMedicalText(data.simpleExplanation, analysis);
  assertSafeMedicalText(data.measurementMeaning, analysis);
  for (const limitation of data.limitations) {
    assertSafeMedicalText(limitation, analysis);
  }

  const validatedQuestions = validateDoctorQuestions(
    data.doctorQuestions,
    knowledge.canonicalCode,
    knowledge.medicalName,
    analysis,
  );

  return {
    ...(analysis.observationId !== undefined ? { observationId: analysis.observationId } : {}),
    conceptCode: knowledge.canonicalCode,
    medicalName: knowledge.medicalName,
    simpleExplanation: data.simpleExplanation,
    measurementMeaning: data.measurementMeaning,
    comparisonStatus: analysis.comparisonStatus,
    comparisonExplanation: buildDeterministicComparisonExplanation(analysis),
    labResultStatement: buildLabResultStatement(analysis),
    interpretationNotice: INTERPRETATION_NOTICE,
    professionalReviewNotice: PROFESSIONAL_REVIEW_NOTICE,
    limitations: data.limitations,
    doctorQuestions: validatedQuestions,
    chunkIds: uniqueChunkIds,
    sourceIds: uniqueSourceIds,
    sources: verifiedSources,
    groundingStatus: 'GROUNDED_APPROVED_KNOWLEDGE',
    promptVersion: CBC_EXPLANATION_PROMPT_VERSION,
  };
}
