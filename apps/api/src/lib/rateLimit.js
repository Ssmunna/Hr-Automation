import { AppError } from './errors.js';

/** Fixed-window counter in Redis. Throws RATE_LIMITED when `limit` is exceeded within `windowSec`. */
export async function hit(redis, key, { limit, windowSec }) {
  const k = `rl:${key}`;
  const n = await redis.incr(k);
  if (n === 1) await redis.expire(k, windowSec);
  if (n > limit) throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.');
}
