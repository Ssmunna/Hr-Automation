import { AppError } from '../lib/errors.js';
import { check } from '../modules/auth/policy.js';

/**
 * requirePermission('circular.create')                          global (or delegated) grant only
 * requirePermission('circular.create', (req) => deptId)         also accepts a department role for that department
 * Missing permission → 403. Row-level "not yours" answers belong in services as 404.
 */
export const requirePermission = (key, departmentOf) => (req, _res, next) => {
  if (!req.ctx?.access) return next(new AppError('UNAUTHENTICATED', 'Sign in required'));
  const departmentId = departmentOf ? departmentOf(req) : undefined;
  const result = check(req.ctx.access, key, { departmentId });
  if (!result.allowed)
    return next(new AppError('FORBIDDEN', 'You do not have permission to do this'));
  if (result.onBehalfOfUserId) req.ctx.onBehalfOfUserId = result.onBehalfOfUserId;
  next();
};
