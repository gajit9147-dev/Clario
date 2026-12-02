import crypto from 'node:crypto';
import type { AnalysisResult } from '../analysis/index.js';
import type { ExtractedObservation } from '../extraction/index.js';
import type { GroundedExplanation } from './ai.types.js';

export interface SessionExplanationResult {
  readonly analysisResults: readonly AnalysisResult[];
  readonly explanations: readonly GroundedExplanation[];
}

export type ExplanationJobEntry =
  | {
      readonly fingerprint: string;
      readonly status: 'IN_FLIGHT';
      readonly promise: Promise<SessionExplanationResult>;
    }
  | {
      readonly fingerprint: string;
      readonly status: 'COMPLETED';
      readonly result: SessionExplanationResult;
    };

export const DEFAULT_MAX_CACHED_EXPLANATION_SESSIONS = 500;

export function buildObservationsFingerprint(
  observations: readonly ExtractedObservation[],
): string {
  const canonical = observations.map((obs) => ({
    id: obs.id,
    rawTestName: obs.rawTestName,
    rawValue: obs.rawValue,
    rawUnit: obs.rawUnit,
    rawReferenceRange: obs.rawReferenceRange,
    verificationStatus: obs.verificationStatus,
  }));
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface ExplanationJobCache {
  runOrReuse(
    sessionId: string,
    observations: readonly ExtractedObservation[],
    compute: () => Promise<SessionExplanationResult>,
  ): Promise<SessionExplanationResult>;
  invalidate(sessionId: string): void;
  size(): number;
}

/**
 * Process-local in-memory deduplication and completion cache for report explanations.
 * Prevents duplicate AI work when overlapping or retried client requests occur within
 * the same server process. In a multi-instance deployment, a shared store (e.g. Redis)
 * would be required for cross-instance deduplication.
 */
export function createProcessLocalExplanationJobCache(
  maxEntries: number = DEFAULT_MAX_CACHED_EXPLANATION_SESSIONS,
): ExplanationJobCache {
  const jobsBySession = new Map<string, ExplanationJobEntry>();

  function setBounded(sessionId: string, entry: ExplanationJobEntry): void {
    if (!jobsBySession.has(sessionId) && jobsBySession.size >= maxEntries) {
      const oldestKey = jobsBySession.keys().next().value;
      if (oldestKey !== undefined) {
        jobsBySession.delete(oldestKey);
      }
    }
    jobsBySession.set(sessionId, entry);
  }

  return {
    async runOrReuse(
      sessionId: string,
      observations: readonly ExtractedObservation[],
      compute: () => Promise<SessionExplanationResult>,
    ): Promise<SessionExplanationResult> {
      const fingerprint = buildObservationsFingerprint(observations);
      const existingJob = jobsBySession.get(sessionId);

      if (existingJob?.fingerprint === fingerprint) {
        if (existingJob.status === 'COMPLETED') {
          return existingJob.result;
        }
        return existingJob.promise;
      }

      const jobHolder: { promise?: Promise<SessionExplanationResult> } = {};
      const jobPromise = (async (): Promise<SessionExplanationResult> => {
        await Promise.resolve();
        try {
          const computed = await compute();
          const current = jobsBySession.get(sessionId);
          if (current?.status === 'IN_FLIGHT' && current.promise === jobHolder.promise) {
            setBounded(sessionId, {
              fingerprint,
              status: 'COMPLETED',
              result: computed,
            });
          }
          return computed;
        } catch (err) {
          const current = jobsBySession.get(sessionId);
          if (current?.status === 'IN_FLIGHT' && current.promise === jobHolder.promise) {
            jobsBySession.delete(sessionId);
          }
          throw err;
        }
      })();

      jobHolder.promise = jobPromise;
      setBounded(sessionId, {
        fingerprint,
        status: 'IN_FLIGHT',
        promise: jobPromise,
      });

      return jobPromise;
    },

    invalidate(sessionId: string): void {
      jobsBySession.delete(sessionId);
    },

    size(): number {
      return jobsBySession.size;
    },
  };
}
