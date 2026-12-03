import { AppError } from '../lib/errors.js';

/** Session lookup arrives with F-05; until then `req.ctx` is set by an injected authenticator (tests) or stays empty. */
export function requireAuth(req, _res, next) {
  if (!req.ctx?.userId) return next(new AppError('UNAUTHENTICATED', 'Sign in required'));
  next();
}
