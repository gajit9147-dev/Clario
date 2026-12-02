import { AppError } from '../../utils/errors.js';
import type { GeminiClient, GeminiGenerateRequest } from './ai.types.js';

export interface HttpGeminiClientConfig {
  readonly apiKey: string | undefined;
  readonly model: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly fetchFn?: typeof fetch;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

function isTransientHttpStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function createHttpGeminiClient(config: HttpGeminiClientConfig): GeminiClient {
  const fetchImpl = config.fetchFn ?? fetch;

  return {
    async generateStructuredJson(request: GeminiGenerateRequest): Promise<string> {
      if (config.apiKey === undefined || config.apiKey.trim().length === 0) {
        throw new AppError({
          message: 'AI explanation provider is not configured',
          statusCode: 503,
          code: 'AI_UNAVAILABLE',
        });
      }

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent`;
      const body = JSON.stringify({
        systemInstruction: {
          parts: [{ text: request.systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: request.userPrompt }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
          maxOutputTokens: request.maxOutputTokens ?? 1024,
        },
      });

      let attempt = 0;
      const maxAttempts = Math.max(1, config.maxRetries + 1);

      while (attempt < maxAttempts) {
        attempt += 1;
        const controller = new AbortController();
        const timeoutHandle = setTimeout(() => {
          controller.abort();
        }, config.timeoutMs);

        try {
          const response = await fetchImpl(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': config.apiKey,
            },
            body,
            signal: controller.signal,
          });

          clearTimeout(timeoutHandle);

          if (response.status === 429) {
            if (attempt < maxAttempts) {
              await delay(150 * attempt);
              continue;
            }
            throw new AppError({
              message: 'AI explanation provider rate limit exceeded; please retry shortly',
              statusCode: 429,
              code: 'AI_RATE_LIMITED',
            });
          }

          if (!response.ok) {
            if (isTransientHttpStatus(response.status) && attempt < maxAttempts) {
              await delay(150 * attempt);
              continue;
            }
            throw new AppError({
              message: 'AI explanation provider is temporarily unavailable',
              statusCode: 503,
              code: 'AI_UNAVAILABLE',
            });
          }

          const payload = (await response.json()) as GeminiApiResponse;
          const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof text !== 'string' || text.trim().length === 0) {
            throw new AppError({
              message: 'AI explanation provider returned an empty response',
              statusCode: 502,
              code: 'AI_INVALID_OUTPUT',
            });
          }

          return text;
        } catch (err) {
          clearTimeout(timeoutHandle);

          if (err instanceof AppError) {
            throw err;
          }

          const isAbort = err instanceof Error && err.name === 'AbortError';
          if (attempt < maxAttempts) {
            await delay(150 * attempt);
            continue;
          }

          if (isAbort) {
            throw new AppError({
              message: 'AI explanation request timed out',
              statusCode: 504,
              code: 'AI_TIMEOUT',
            });
          }

          throw new AppError({
            message: 'AI explanation provider request failed',
            statusCode: 503,
            code: 'AI_UNAVAILABLE',
          });
        }
      }

      throw new AppError({
        message: 'AI explanation provider is temporarily unavailable',
        statusCode: 503,
        code: 'AI_UNAVAILABLE',
      });
    },
  };
}
