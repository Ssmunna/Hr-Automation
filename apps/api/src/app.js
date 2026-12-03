import express from 'express';
import helmet from 'helmet';
import { buildRoutes } from './routes.js';
import { requestId } from './middleware/requestId.js';
import { requestLog } from './middleware/requestLog.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

/**
 * Builds the Express app without listening, so tests can inject fakes.
 * deps: { env, logger, prisma, redis, storage, authenticate? }
 * `authenticate(req)` fills req.ctx; the session implementation arrives with F-05.
 */
export function buildApp(deps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestId);
  app.use(requestLog(deps.logger));
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use((req, _res, next) => {
    deps.authenticate?.(req);
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', buildRoutes({ ...deps, version: deps.env.APP_VERSION }));
  app.use(notFound);
  app.use(errorHandler(deps.logger));
  return app;
}
