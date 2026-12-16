import { z } from 'zod';
import { AppError } from '../../utils/errors.js';
import type { AnalysisResult } from '../analysis/index.js';
import { assertSafeMedicalText } from './explanation.schema.js';
import { PLAIN_LANGUAGE_PROMPT_VERSION } from './prompts/plain-language.prompt.js';

/**
 * Shown above every AI-written explanation so a reader can never mistake it for
 * clinician-reviewed content. Fixed text, never generated.
 */
export const AI_PLAIN_LANGUAGE_DISCLAIMER = 'AI-generated, informational only, not medical advice.';

const nonEmptyTrimmed = z.string().trim().min(1, 'Must be a non-empty string');

export const rawPlainLanguageSchema = z
  .object({
    plainLanguage: nonEmptyTrimmed.max(700, 'Plain-language summary is too long'),
    doctorQuestions: z
      .array(nonEmptyTrimmed.max(200, 'Question is too long'))
      .min(1, 'At least one question is required')
      .max(5, 'At most 5 questions are allowed'),
  })
  .strict();

export type RawPlainLanguage = z.infer<typeof rawPlainLanguageSchema>;

export interface PlainLanguageExplanation {
  readonly plainLanguage: string;
  readonly doctorQuestions: readonly string[];
  readonly promptVersion: string;
}

function invalidOutput(message: string): AppError {
  return new AppError({
    message,
    statusCode: 502,
    code: 'AI_INVALID_OUTPUT',
  });
}

/**
 * Validates an AI plain-language restatement. Anything that drifts into diagnosis,
 * treatment advice, invented ranges or status contradiction is rejected, and the caller
 * falls back to the deterministic explanation.
 */
export function validatePlainLanguageResponse(
  rawJsonText: string,
  analysis: AnalysisResult,
): PlainLanguageExplanation {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJsonText) as unknown;
  } catch {
    throw invalidOutput('AI plain-language provider returned malformed JSON');
  }

  const schemaResult = rawPlainLanguageSchema.safeParse(parsedJson);
  if (!schemaResult.success) {
    throw invalidOutput('AI plain-language response failed schema validation');
  }

  const data = schemaResult.data;

  assertSafeMedicalText(data.plainLanguage, analysis);

  const questions = data.doctorQuestions.map((question) => question.trim());
  for (const question of questions) {
    if (!question.endsWith('?')) {
      throw invalidOutput('AI plain-language questions must end with "?"');
    }
    assertSafeMedicalText(question, analysis);
  }

  return {
    plainLanguage: data.plainLanguage.trim(),
    doctorQuestions: questions,
    promptVersion: PLAIN_LANGUAGE_PROMPT_VERSION,
  };
}
