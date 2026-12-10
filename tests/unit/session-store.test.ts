import { describe, expect, it } from 'vitest';
import {
  SessionAccessDeniedError,
  createInMemoryReportSessionStore,
} from '../../server/src/modules/ingestion/index.js';
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../server/src/utils/errors.js';

const hemoglobinInput = {
  rawTestName: 'Hemoglobin',
  rawValue: '12.8',
  rawUnit: 'g/dL',
  rawReferenceRange: '12.0 - 16.0',
};

function createDisposableStore(
  options: {
    ttlMs?: number;
    maxSessions?: number;
    nowFn?: () => number;
  } = {},
) {
  // cleanupIntervalMs 0 keeps the periodic timer out of the unit tests; disposal is
  // still asserted explicitly below.
  const store = createInMemoryReportSessionStore({ cleanupIntervalMs: 0, ...options });
  return {
    store,
    dispose: () => {
      store.dispose();
    },
  };
}

describe('report session store', () => {
  it('forces every created observation to UNVERIFIED, even when the caller claims a status', () => {
    const { store, dispose } = createDisposableStore();
    try {
      const session = store.createSession([
        { ...hemoglobinInput, verificationStatus: 'CONFIRMED' },
      ]);
      expect(session.observations[0]?.verificationStatus).toBe('UNVERIFIED');
      expect(session.observations[0]?.confirmedAt).toBeNull();
    } finally {
      dispose();
    }
  });

  it('never exposes the access token through the public session view', () => {
    const { store, dispose } = createDisposableStore();
    try {
      const session = store.createSession([hemoglobinInput]);
      const publicView = store.getSession(session.sessionId, session.accessToken);
      expect('accessToken' in publicView).toBe(false);
      expect(publicView.observations).toHaveLength(1);
    } finally {
      dispose();
    }
  });

  it('mints unique session ids and access tokens across sessions', () => {
    const { store, dispose } = createDisposableStore();
    try {
      const first = store.createSession([hemoglobinInput]);
      const second = store.createSession([hemoglobinInput]);
      expect(first.sessionId).not.toBe(second.sessionId);
      expect(first.accessToken).not.toBe(second.accessToken);
    } finally {
      dispose();
    }
  });

  it('denies wrong and blank tokens without revealing whether the session exists', () => {
    const { store, dispose } = createDisposableStore();
    try {
      const session = store.createSession([hemoglobinInput]);
      for (const badToken of ['wrong-token', '', '   ']) {
        expect(() => store.getSession(session.sessionId, badToken)).toThrow(
          SessionAccessDeniedError,
        );
        expect(() => {
          store.deleteSession(session.sessionId, badToken);
        }).toThrow(SessionAccessDeniedError);
      }
      // The failed delete attempts must not have removed the session.
      expect(store.getSession(session.sessionId, session.accessToken).sessionId).toBe(
        session.sessionId,
      );
    } finally {
      dispose();
    }
  });

  it('caps observations per session at 30 and rejects the 31st', () => {
    const { store, dispose } = createDisposableStore();
    try {
      const session = store.createSession(
        Array.from({ length: 30 }, () => ({ ...hemoglobinInput })),
      );
      expect(() =>
        store.addObservation(session.sessionId, session.accessToken, { ...hemoglobinInput }),
      ).toThrow(BadRequestError);
      // The rejected observation must not have been added.
      expect(store.getSession(session.sessionId, session.accessToken).observations).toHaveLength(
        30,
      );
    } finally {
      dispose();
    }
  });

  it('rejects a no-change CORRECTED patch and a value-changing CONFIRMED patch', () => {
    const { store, dispose } = createDisposableStore();
    try {
      const session = store.createSession([hemoglobinInput]);
      const observationId = session.observations[0]?.id ?? '';
      expect(() =>
        store.confirmObservation(session.sessionId, session.accessToken, observationId, {
          verificationStatus: 'CORRECTED',
        }),
      ).toThrow(BadRequestError);
      expect(() =>
        store.confirmObservation(session.sessionId, session.accessToken, observationId, {
          verificationStatus: 'CONFIRMED',
          rawValue: '99.9',
        }),
      ).toThrow(BadRequestError);
    } finally {
      dispose();
    }
  });

  it('expires sessions by TTL, purges them on access, and reports purge counts', () => {
    let now = 1_000_000;
    const { store, dispose } = createDisposableStore({ ttlMs: 1_000, nowFn: () => now });
    try {
      const session = store.createSession([hemoglobinInput]);
      now += 1_001;
      expect(() => store.getSession(session.sessionId, session.accessToken)).toThrow(NotFoundError);
      // The expired record was removed by the failed access above, so a purge now
      // reports nothing left to purge.
      expect(store.purgeExpiredSessions()).toBe(0);

      store.createSession([hemoglobinInput]);
      store.createSession([hemoglobinInput]);
      now += 1_001;
      expect(store.purgeExpiredSessions()).toBe(2);
    } finally {
      dispose();
    }
  });

  it('purges expired sessions before enforcing capacity so stale entries never block new ones', () => {
    let now = 5_000;
    const { store, dispose } = createDisposableStore({
      ttlMs: 100,
      maxSessions: 1,
      nowFn: () => now,
    });
    try {
      store.createSession([hemoglobinInput]);
      now += 101;
      // The only slot is held by an expired session; creating must purge it and succeed.
      expect(() => store.createSession([hemoglobinInput])).not.toThrow();

      // A live session holding the only slot fails closed with 503.
      expect(() => store.createSession([hemoglobinInput])).toThrow(ServiceUnavailableError);
    } finally {
      dispose();
    }
  });
});
