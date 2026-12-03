import crypto from 'node:crypto';
import {
  applyObservationConfirmation,
  assertValidConfirmationPatch,
  buildExtractedObservation,
  type ExtractedObservation,
  type ExtractedObservationInput,
  type ObservationConfirmationPatch,
} from '../extraction/index.js';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../../utils/errors.js';

export interface ReportSession {
  readonly sessionId: string;
  readonly accessToken: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt: string;
  readonly observations: readonly ExtractedObservation[];
}

export interface PublicReportSession {
  readonly sessionId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt: string;
  readonly observations: readonly ExtractedObservation[];
}

export class SessionAccessDeniedError extends Error {
  constructor(message = 'Invalid or missing report session access token') {
    super(message);
    this.name = 'SessionAccessDeniedError';
  }
}

export interface ReportSessionStoreOptions {
  readonly ttlMs?: number;
  readonly cleanupIntervalMs?: number;
  readonly maxSessions?: number;
  readonly nowFn?: () => number;
}

export interface ReportSessionStore {
  createSession(observations: readonly ExtractedObservationInput[]): ReportSession;
  getSession(sessionId: string, accessToken: string): PublicReportSession;
  addObservation(
    sessionId: string,
    accessToken: string,
    observation: ExtractedObservationInput,
  ): PublicReportSession;
  confirmObservation(
    sessionId: string,
    accessToken: string,
    observationId: string,
    patch: ObservationConfirmationPatch,
  ): PublicReportSession;
  deleteSession(sessionId: string, accessToken: string): void;
  purgeExpiredSessions(): number;
  dispose(): void;
}

const MAX_SESSIONS = 500;
const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

interface InternalSessionRecord {
  readonly session: ReportSession;
  readonly expiresAtMs: number;
}

function timingSafeTokenMatch(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function toPublicSession(session: ReportSession): PublicReportSession {
  return {
    sessionId: session.sessionId,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    expiresAt: session.expiresAt,
    observations: session.observations,
  };
}

export function createInMemoryReportSessionStore(
  options: ReportSessionStoreOptions = {},
): ReportSessionStore {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const cleanupIntervalMs = options.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS;
  const maxSessions = options.maxSessions ?? MAX_SESSIONS;
  const nowFn = options.nowFn ?? Date.now;
  const records = new Map<string, InternalSessionRecord>();

  function purgeExpiredSessions(): number {
    const now = nowFn();
    let purged = 0;
    for (const [sessionId, record] of records.entries()) {
      if (now >= record.expiresAtMs) {
        records.delete(sessionId);
        purged += 1;
      }
    }
    return purged;
  }

  let cleanupTimer: ReturnType<typeof setInterval> | undefined;
  if (cleanupIntervalMs > 0) {
    cleanupTimer = setInterval(() => {
      purgeExpiredSessions();
    }, cleanupIntervalMs);
    cleanupTimer.unref();
  }

  function getAuthorizedSession(sessionId: string, accessToken: string): InternalSessionRecord {
    const record = records.get(sessionId);
    if (record === undefined) {
      throw new NotFoundError(`Report session "${sessionId}" was not found`);
    }

    if (nowFn() >= record.expiresAtMs) {
      records.delete(sessionId);
      throw new NotFoundError(`Report session "${sessionId}" has expired`);
    }

    if (
      accessToken.trim().length === 0 ||
      !timingSafeTokenMatch(record.session.accessToken, accessToken)
    ) {
      throw new SessionAccessDeniedError();
    }

    return record;
  }

  return {
    createSession(observationInputs: readonly ExtractedObservationInput[]): ReportSession {
      purgeExpiredSessions();

      if (records.size >= maxSessions) {
        throw new ServiceUnavailableError(
          'Temporary report session capacity reached; please retry shortly',
        );
      }

      const nowMs = nowFn();
      const nowIso = new Date(nowMs).toISOString();
      const expiresAtMs = nowMs + ttlMs;
      const expiresAt = new Date(expiresAtMs).toISOString();

      const session: ReportSession = {
        sessionId: crypto.randomUUID(),
        accessToken: crypto.randomBytes(24).toString('base64url'),
        createdAt: nowIso,
        updatedAt: nowIso,
        expiresAt,
        observations: observationInputs.map((item) =>
          buildExtractedObservation({ ...item, verificationStatus: 'UNVERIFIED' }),
        ),
      };

      records.set(session.sessionId, { session, expiresAtMs });
      return session;
    },

    getSession(sessionId: string, accessToken: string): PublicReportSession {
      return toPublicSession(getAuthorizedSession(sessionId, accessToken).session);
    },

    addObservation(
      sessionId: string,
      accessToken: string,
      observationInput: ExtractedObservationInput,
    ): PublicReportSession {
      const record = getAuthorizedSession(sessionId, accessToken);
      const existing = record.session;
      if (existing.observations.length >= 30) {
        throw new BadRequestError('Maximum of 30 observations per report session exceeded');
      }

      const added = buildExtractedObservation({
        ...observationInput,
        verificationStatus: 'UNVERIFIED',
      });
      const updatedSession: ReportSession = {
        ...existing,
        updatedAt: new Date(nowFn()).toISOString(),
        observations: [...existing.observations, added],
      };

      records.set(sessionId, { session: updatedSession, expiresAtMs: record.expiresAtMs });
      return toPublicSession(updatedSession);
    },

    confirmObservation(
      sessionId: string,
      accessToken: string,
      observationId: string,
      patch: ObservationConfirmationPatch,
    ): PublicReportSession {
      const record = getAuthorizedSession(sessionId, accessToken);
      const existing = record.session;
      const index = existing.observations.findIndex((obs) => obs.id === observationId);
      if (index === -1) {
        throw new NotFoundError(
          `Observation "${observationId}" was not found in session "${sessionId}"`,
        );
      }

      const target = existing.observations[index];
      if (!target) {
        throw new NotFoundError(`Observation "${observationId}" was not found`);
      }

      const updatedObservations = [...existing.observations];
      assertValidConfirmationPatch(target, patch);
      updatedObservations[index] = applyObservationConfirmation(target, patch);

      const updatedSession: ReportSession = {
        ...existing,
        updatedAt: new Date(nowFn()).toISOString(),
        observations: updatedObservations,
      };
      records.set(sessionId, { session: updatedSession, expiresAtMs: record.expiresAtMs });
      return toPublicSession(updatedSession);
    },

    deleteSession(sessionId: string, accessToken: string): void {
      getAuthorizedSession(sessionId, accessToken);
      records.delete(sessionId);
    },

    purgeExpiredSessions,

    dispose(): void {
      if (cleanupTimer !== undefined) {
        clearInterval(cleanupTimer);
        cleanupTimer = undefined;
      }
    },
  };
}
