import { createHash } from 'node:crypto';
import { AppError } from '../lib/errors.js';

const hashBody = (req) =>
  createHash('sha256')
    .update(`${req.method} ${req.originalUrl.split('?')[0]}\n${JSON.stringify(req.body ?? {})}`)
    .digest('hex');
const LOCK_SEC = 30;

/**
 * Critical POSTs (decision, approve, release) accept `Idempotency-Key`. A repeat with the same body replays the first
 * response; the same key with a different body is a 409. `required: true` rejects requests without the header.
 * The key is scoped to the signed-in user. Server errors (5xx) are not stored, so a retry can succeed.
 */
export const idempotent =
  ({ prisma, redis }, { required = false } = {}) =>
  async (req, res, next) => {
    const clientKey = req.get('idempotency-key');
    if (!clientKey) {
      if (required)
        return next(new AppError('VALIDATION_FAILED', 'Idempotency-Key header is required'));
      return next();
    }
    if (!/^[\w.:-]{8,64}$/.test(clientKey))
      return next(
        new AppError(
          'VALIDATION_FAILED',
          'Idempotency-Key must be 8–64 characters (letters, digits, . _ : -)',
        ),
      );
    const key = `${req.ctx?.userId ?? 'anon'}:${clientKey}`;
    const requestHash = hashBody(req);

    const previous = await prisma.idempotencyRecord.findUnique({ where: { key } });
    if (previous) {
      if (previous.requestHash !== requestHash)
        return next(
          new AppError('CONFLICT', 'This Idempotency-Key was used with a different request'),
        );
      res.setHeader('Idempotent-Replay', 'true');
      return res.status(previous.statusCode).json(previous.responseBody);
    }

    // Two requests with the same key at the same moment: the second waits for the first to finish.
    const locked = await redis.set(`idem:${key}`, '1', 'EX', LOCK_SEC, 'NX');
    if (locked !== 'OK')
      return next(
        new AppError('CONFLICT', 'A request with this Idempotency-Key is already being processed'),
      );

    const json = res.json.bind(res);
    // The record is saved before the response goes out, so a client that retries at once finds it (no "in progress" 409).
    res.json = (body) => {
      const store =
        res.statusCode < 500
          ? prisma.idempotencyRecord
              .create({
                data: {
                  key,
                  userId: req.ctx.userId,
                  method: req.method,
                  path: req.originalUrl.split('?')[0].slice(0, 300),
                  requestHash,
                  statusCode: res.statusCode,
                  responseBody: body ?? {},
                },
              })
              .catch(() => {})
          : Promise.resolve();
      store.finally(() => redis.del(`idem:${key}`)).finally(() => json(body));
      return res;
    };
    next();
  };
