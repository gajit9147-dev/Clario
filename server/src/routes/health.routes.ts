import { Router } from 'express';
import type { EnvConfig } from '../config/env.js';
import { createHealthController } from '../controllers/health.controller.js';

export function createHealthRouter(env: EnvConfig): Router {
  const router = Router();
  const controller = createHealthController(env);

  router.get('/', controller.getHealth);

  return router;
}
