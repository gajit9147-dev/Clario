import type { Request, Response } from 'express';
import type { EnvConfig } from '../config/env.js';
import { sendSuccess } from '../utils/response.js';

export function createHealthController(env: EnvConfig) {
  return {
    getHealth: (_req: Request, res: Response): void => {
      sendSuccess(res, 200, {
        status: 'ok',
        service: 'clario-server',
        environment: env.NODE_ENV,
        timestamp: new Date().toISOString(),
      });
    },
  };
}
