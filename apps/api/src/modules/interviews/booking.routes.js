import { Router } from 'express';
import { z } from 'zod';
import { hit } from '../../lib/rateLimit.js';
import { validate } from '../../middleware/validate.js';

const tokenParam = z.object({ token: z.string().min(20).max(200) });
const slotBody = z.object({ slotId: z.uuid() });
const cancelBody = z.object({ reason: z.string().trim().max(500).optional() });

/** Candidate booking endpoints: no session, scoped by the token in the link, limited per IP. */
export function bookingRouter(service, { redis }) {
  const router = Router();
  const limit = (name, max, windowSec) => async (req, _res, next) => {
    try {
      await hit(redis, `${name}:${req.ip}`, { limit: max, windowSec });
      next();
    } catch (e) {
      next(e);
    }
  };
  const read = [limit('book-read', 120, 60), validate({ params: tokenParam })];
  const write = (body) => [limit('book-write', 30, 600), validate({ params: tokenParam, body })];

  router.get('/public/book/:token', ...read, async (req, res) =>
    res.json({ data: await service.view(req.valid.params.token) }),
  );
  router.get('/public/book/:token/manage', ...read, async (req, res) =>
    res.json({ data: await service.view(req.valid.params.token) }),
  );
  router.get('/public/book/:token/ics', ...read, async (req, res) => {
    res
      .type('text/calendar; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="interview.ics"')
      .send(await service.ics(req.valid.params.token));
  });
  router.post('/public/book/:token', ...write(slotBody), async (req, res) =>
    res
      .status(201)
      .json({ data: await service.book(req.valid.params.token, req.valid.body.slotId) }),
  );
  router.post('/public/book/:token/reschedule', ...write(slotBody), async (req, res) =>
    res.json({
      data: await service.reschedule(req.valid.params.token, req.valid.body.slotId),
    }),
  );
  router.post('/public/book/:token/cancel', ...write(cancelBody), async (req, res) =>
    res.json({ data: await service.cancel(req.valid.params.token, req.valid.body) }),
  );
  return router;
}
