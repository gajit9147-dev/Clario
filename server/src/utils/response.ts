import type { Response } from 'express';

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
  };
}

export function sendSuccess(res: Response, statusCode: number, data: unknown): void {
  const requestId =
    typeof res.locals['requestId'] === 'string' ? res.locals['requestId'] : 'unknown';
  const payload: ApiSuccessEnvelope<unknown> = {
    data,
    meta: {
      requestId,
    },
  };
  res.status(statusCode).json(payload);
}
