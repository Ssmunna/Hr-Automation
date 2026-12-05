import express from 'express';
import helmet from 'helmet';
import './events.js';
import { buildRoutes } from './routes.js';
import { createPublicJobsService } from './modules/public-jobs/public-jobs.service.js';
import { jobMeta } from './middleware/jobMeta.js';
import { requestId } from './middleware/requestId.js';
import { requestLog } from './middleware/requestLog.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { webhooksRouter } from './modules/channels/channels.routes.js';
import { createRuntimeConfig } from './lib/runtimeConfig.js';
import { createChannelsService } from './modules/channels/channels.service.js';
import { csrf } from './middleware/csrf.js';
import { session } from './middleware/session.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createAccessService } from './modules/auth/access.js';
import { COOKIE } from './modules/auth/auth.routes.js';

/**
 * Builds the Express app without listening, so tests can inject fakes.
 * deps: { env, logger, prisma, redis, storage }
 */
export function buildApp(input) {
  const deps = { runtimeConfig: createRuntimeConfig(input), ...input };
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
          frameAncestors: ["'self'"],
        },
      },
    }),
  );
  app.set('trust proxy', 1); // behind Nginx
  const access = createAccessService(deps);
  const auth = createAuthService({ ...deps, access });
  app.use(session(auth, access, COOKIE));
  app.use(csrf(deps.env.APP_URL));
  app.use(express.json({ limit: '1mb' }));
  if (deps.webIndexPath)
    app.get(
      '/jobs/:slug',
      jobMeta({
        indexHtmlPath: deps.webIndexPath,
        service: createPublicJobsService(deps),
        appUrl: deps.env.APP_URL,
      }),
    );
  app.use('/webhooks', webhooksRouter(createChannelsService(deps)));
  app.use('/api/v1', buildRoutes({ ...deps, auth, access, version: deps.env.APP_VERSION }));
  app.use(notFound);
  app.use(errorHandler(deps.logger));
  return app;
}
