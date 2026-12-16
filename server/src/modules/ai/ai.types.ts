import type { ComparisonStatus } from '../analysis/index.js';
import type { ReviewStatus } from '../knowledge/index.js';

export interface GeminiGenerateRequest {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly maxOutputTokens?: number;
}

export interface GeminiClient {
  generateStructuredJson(request: GeminiGenerateRequest): Promise<string>;
}

export interface VerifiedSourceCitation {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly reviewStatus: ReviewStatus;
}

export type GroundingStatus =
  | 'GROUNDED_APPROVED_KNOWLEDGE'
  /** AI restatement of the user's own deterministic facts; no clinical knowledge base involved. */
  | 'AI_PLAIN_LANGUAGE'
  | 'FALLBACK_UNVERIFIED_KNOWLEDGE';

export interface GroundedExplanation {
  readonly observationId?: string;
  readonly conceptCode: string;
  readonly medicalName: string;
  readonly simpleExplanation: string;
  readonly measurementMeaning: string;
  readonly comparisonStatus: ComparisonStatus;
  readonly comparisonExplanation: string;
  /** Deterministic statement of what the report says. Never written by the AI model. */
  readonly labResultStatement: string;
  /** Fixed notice separating the lab result from any possible interpretation. */
  readonly interpretationNotice: string;
  readonly professionalReviewNotice: string;
  readonly limitations: readonly string[];
  readonly doctorQuestions: readonly string[];
  readonly chunkIds: readonly string[];
  readonly sourceIds: readonly string[];
  readonly sources: readonly VerifiedSourceCitation[];
  readonly groundingStatus: GroundingStatus;
  /** Fixed disclaimer rendered above AI-written text. Present only when AI wrote the summary. */
  readonly aiDisclaimer?: string;
  readonly promptVersion: string;
}
