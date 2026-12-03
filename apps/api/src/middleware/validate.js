import { AppError } from '../lib/errors.js';

export const validate = (shapes) => (req, _res, next) => {
  req.valid = {};
  for (const part of ['params', 'query', 'body']) {
    if (!shapes[part]) continue;
    const r = shapes[part].safeParse(req[part]);
    if (!r.success) return next(AppError.fromZod(r.error, part));
    req.valid[part] = r.data;
  }
  next();
};
