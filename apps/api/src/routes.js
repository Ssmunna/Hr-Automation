import { Router } from 'express';
import { healthRouter } from './modules/health/health.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { filesRouter } from './modules/files/files.routes.js';
import { createFilesService } from './modules/files/files.service.js';

/** Mounts every module router under /api/v1. */
export function buildRoutes(deps) {
  const router = Router();
  router.use(healthRouter(deps));
  router.use(authRouter(deps.auth, deps.env));
  router.use(filesRouter(createFilesService({ ...deps, secret: deps.env.SESSION_SECRET })));
  return router;
}
