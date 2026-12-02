import crypto from 'node:crypto';
import {
  applyObservationConfirmation,
  buildExtractedObservation,
  type ExtractedObservation,
  type ExtractedObservationInput,
  type ObservationConfirmationPatch,
} from '../extraction/index.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';

export interface ReportSession {
  readonly sessionId: string;
  readonly accessToken: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly observations: readonly ExtractedObservation[];
}

export interface PublicReportSession {
  readonly sessionId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly observations: readonly ExtractedObservation[];
}

export class SessionAccessDeniedError extends Error {
  constructor(message = 'Invalid or missing report session access token') {
    super(message);
    this.name = 'SessionAccessDeniedError';
  }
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
}

const MAX_SESSIONS = 500;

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
    observations: session.observations,
  };
}

export function createInMemoryReportSessionStore(): ReportSessionStore {
  const sessions = new Map<string, ReportSession>();

  function getAuthorizedSession(sessionId: string, accessToken: string): ReportSession {
    const session = sessions.get(sessionId);
    if (session === undefined) {
      throw new NotFoundError(`Report session "${sessionId}" was not found`);
    }
    if (
      accessToken.trim().length === 0 ||
      !timingSafeTokenMatch(session.accessToken, accessToken)
    ) {
      throw new SessionAccessDeniedError();
    }
    return session;
  }

  return {
    createSession(observationInputs: readonly ExtractedObservationInput[]): ReportSession {
      if (sessions.size >= MAX_SESSIONS) {
        const oldestKey = sessions.keys().next().value;
        if (oldestKey !== undefined) {
          sessions.delete(oldestKey);
        }
      }

      const now = new Date().toISOString();
      const session: ReportSession = {
        sessionId: crypto.randomUUID(),
        accessToken: crypto.randomBytes(24).toString('base64url'),
        createdAt: now,
        updatedAt: now,
        observations: observationInputs.map((item) => buildExtractedObservation(item)),
      };
      sessions.set(session.sessionId, session);
      return session;
    },

    getSession(sessionId: string, accessToken: string): PublicReportSession {
      return toPublicSession(getAuthorizedSession(sessionId, accessToken));
    },

    addObservation(
      sessionId: string,
      accessToken: string,
      observationInput: ExtractedObservationInput,
    ): PublicReportSession {
      const existing = getAuthorizedSession(sessionId, accessToken);
      if (existing.observations.length >= 30) {
        throw new BadRequestError('Maximum of 30 observations per report session exceeded');
      }
      const added = buildExtractedObservation(observationInput);
      const updatedSession: ReportSession = {
        ...existing,
        updatedAt: new Date().toISOString(),
        observations: [...existing.observations, added],
      };
      sessions.set(sessionId, updatedSession);
      return toPublicSession(updatedSession);
    },

    confirmObservation(
      sessionId: string,
      accessToken: string,
      observationId: string,
      patch: ObservationConfirmationPatch,
    ): PublicReportSession {
      const existing = getAuthorizedSession(sessionId, accessToken);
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
      updatedObservations[index] = applyObservationConfirmation(target, patch);

      const updatedSession: ReportSession = {
        ...existing,
        updatedAt: new Date().toISOString(),
        observations: updatedObservations,
      };
      sessions.set(sessionId, updatedSession);
      return toPublicSession(updatedSession);
    },
  };
}
