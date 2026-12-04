import { AppError } from '../lib/errors.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** State-changing requests must carry `X-Requested-With: saf-web` and, when sent, a matching Origin. Webhooks are exempt. */
export function csrf(appUrl) {
  const origin = new URL(appUrl).origin;
  return (req, _res, next) => {
    if (SAFE.has(req.method) || req.path.startsWith('/webhooks/')) return next();
    if (req.get('x-requested-with') !== 'saf-web')
      return next(new AppError('FORBIDDEN', 'Missing request header'));
    const sent = req.get('origin');
    if (sent && sent !== origin) return next(new AppError('FORBIDDEN', 'Origin not allowed'));
    next();
  };
}
