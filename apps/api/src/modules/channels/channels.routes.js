import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';

/** `/me/channels`: a signed-in person connects or disconnects their own Telegram. */
export function channelsRouter(service) {
  const router = Router();
  router.get('/me/channels', requireAuth, async (req, res) =>
    res.json({ data: await service.list(req.ctx) }),
  );
  router.post('/me/channels/telegram/link', requireAuth, async (req, res) =>
    res.status(201).json({ data: await service.startTelegramLink(req.ctx) }),
  );
  router.delete('/me/channels/telegram', requireAuth, async (req, res) => {
    await service.disconnect(req.ctx);
    res.status(204).end();
  });
  return router;
}

/** Outside /api/v1 and outside CSRF: called by Telegram with a secret header instead of a session. */
export function webhooksRouter(service) {
  const router = Router();
  router.post('/telegram', async (req, res, next) => {
    try {
      await service.handleUpdate(req.get('x-telegram-bot-api-secret-token'), req.body);
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  });
  return router;
}
