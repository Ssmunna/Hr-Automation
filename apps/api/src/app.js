import express from 'express';
import { healthSchema } from '@saf/schemas';

export function buildApp({ version = process.env.APP_VERSION ?? 'dev' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/v1/health', (req, res) => {
    res.json(healthSchema.parse({ status: 'ok', version }));
  });
  return app;
}
