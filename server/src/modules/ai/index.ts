export type {
  GeminiClient,
  GeminiGenerateRequest,
  GroundedExplanation,
  GroundingStatus,
  VerifiedSourceCitation,
} from './ai.types.js';
export {
  buildDeterministicComparisonExplanation,
  rawGeminiExplanationSchema,
  validateGroundedGeminiResponse,
  type RawGeminiExplanation,
} from './explanation.schema.js';
export {
  DEFAULT_MAX_CACHED_EXPLANATION_SESSIONS,
  buildObservationsFingerprint,
  createProcessLocalExplanationJobCache,
  type ExplanationJobCache,
  type ExplanationJobEntry,
  type SessionExplanationResult,
} from './explanation-job.cache.js';
export { createExplanationService, type ExplanationService } from './explanation.service.js';
export { createHttpGeminiClient, type HttpGeminiClientConfig } from './gemini.client.js';
export {
  CBC_EXPLANATION_PROMPT_VERSION,
  CBC_EXPLANATION_SYSTEM_PROMPT,
  buildGroundedUserPrompt,
} from './prompts/cbc-explanation.prompt.js';
