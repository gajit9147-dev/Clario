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
  invalidate(sessionId: string, expectedFingerprint?: string): void;
  size(): number;
}

/**
 * Process-local in-memory deduplication and completion cache for report explanations.
 * Prevents duplicate AI work when overlapping or retried client requests occur within
 * the same server process. In a multi-instance deployment, a shared store (e.g. Redis)
 * would be required for cross-instance deduplication.
 *
 * Eviction rule:
 * - Never evicts an IN_FLIGHT job.
 * - When full, evicts the oldest COMPLETED entry (in completion/insertion order).
 * - If all maxEntries slots are occupied by active IN_FLIGHT jobs, runs `compute()`
 *   uncached without growing memory beyond `maxEntries` or disrupting active jobs.
 */
export function createProcessLocalExplanationJobCache(
  maxEntries: number = DEFAULT_MAX_CACHED_EXPLANATION_SESSIONS,
): ExplanationJobCache {
  const jobsBySession = new Map<string, ExplanationJobEntry>();

  function findOldestCompletedKey(): string | undefined {
    for (const [key, entry] of jobsBySession.entries()) {
      if (entry.status === 'COMPLETED') {
        return key;
      }
    }
    return undefined;
  }

  function tryStoreEntry(sessionId: string, entry: ExplanationJobEntry): boolean {
    if (maxEntries <= 0) {
      return false;
    }

    if (!jobsBySession.has(sessionId) && jobsBySession.size >= maxEntries) {
      const oldestCompletedKey = findOldestCompletedKey();
      if (oldestCompletedKey === undefined) {
        return false;
      }
      jobsBySession.delete(oldestCompletedKey);
    }

    // Re-insert so COMPLETED entries track recency for FIFO completed eviction.
    jobsBySession.delete(sessionId);
    jobsBySession.set(sessionId, entry);
    return true;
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
            tryStoreEntry(sessionId, {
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
      // Attempt to register IN_FLIGHT; if all maxEntries slots are IN_FLIGHT, run uncached
      // without evicting active jobs or breaching the maxEntries memory bound.
      tryStoreEntry(sessionId, {
        fingerprint,
        status: 'IN_FLIGHT',
        promise: jobPromise,
      });

      return jobPromise;
    },

    invalidate(sessionId: string, expectedFingerprint?: string): void {
      if (expectedFingerprint !== undefined) {
        const current = jobsBySession.get(sessionId);
        if (current === undefined || current.fingerprint !== expectedFingerprint) {
          return;
        }
      }
      jobsBySession.delete(sessionId);
    },

    size(): number {
      return jobsBySession.size;
    },
  };
}
