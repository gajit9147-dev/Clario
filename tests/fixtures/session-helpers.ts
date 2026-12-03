import type { Express } from 'express';
import request from 'supertest';

export interface ObservationFixtureInput {
  readonly rawTestName: string;
  readonly rawValue: string | number | null;
  readonly rawUnit?: string | null;
  readonly rawReferenceRange?: string | null;
}

export interface ConfirmedSessionResponse {
  readonly status: number;
  readonly body: { readonly data: Record<string, unknown> };
}

interface SessionBody {
  data: {
    sessionId: string;
    accessToken: string;
    observations: Array<{ id: string }>;
  };
}

/**
 * Creates a session through the public API (all observations start UNVERIFIED) and then performs the
 * explicit user confirmation action for every observation, as the review screen does.
 */
export async function createConfirmedSession(
  app: Express,
  observations: readonly ObservationFixtureInput[],
): Promise<ConfirmedSessionResponse> {
  const created = await request(app).post('/api/v1/reports/sessions').send({ observations });
  if (created.status !== 201) {
    return { status: created.status, body: created.body as ConfirmedSessionResponse['body'] };
  }
  const { sessionId, accessToken, observations: createdObs } = (created.body as SessionBody).data;
  let last = created;
  for (const obs of createdObs) {
    last = await request(app)
      .patch(`/api/v1/reports/sessions/${sessionId}/observations/${obs.id}/confirm`)
      .set('x-session-token', accessToken)
      .send({ verificationStatus: 'CONFIRMED' });
    if (last.status !== 200) {
      throw new Error(`Fixture confirmation failed with status ${String(last.status)}`);
    }
  }
  const finalData = (last.body as { data: Record<string, unknown> }).data;
  return { status: 201, body: { data: { ...finalData, accessToken } } };
}
