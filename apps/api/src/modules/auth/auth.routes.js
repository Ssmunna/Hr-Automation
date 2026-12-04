import { Router } from 'express';
import {
  forgotPasswordSchema,
  inviteAcceptSchema,
  loginSchema,
  resetPasswordSchema,
} from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';
import { SESSION_ABSOLUTE_MS } from './auth.service.js';

export const COOKIE = 'saf_sid';

export function authRouter(service, env) {
  const router = Router();
  const cookieOptions = {
    httpOnly: true,
    secure: env.NODE_ENV !== 'development',
    sameSite: 'lax',
    path: '/',
  };
  const client = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });
  const ctxOf = (req) => ({ requestId: req.id, ip: req.ip, userId: req.ctx?.userId });
  const startSession = (res, token) =>
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_ABSOLUTE_MS });

  router.post('/auth/login', validate({ body: loginSchema }), async (req, res) => {
    const { token, user } = await service.login(ctxOf(req), req.valid.body, client(req));
    startSession(res, token);
    res.json({
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        mustChangePassword: user.mustChangePassword,
      },
    });
  });

  router.post('/auth/logout', requireAuth, async (req, res) => {
    await service.logout(req.ctx);
    res.clearCookie(COOKIE, cookieOptions);
    res.status(204).end();
  });

  router.get('/auth/me', requireAuth, async (req, res) => {
    res.json({ data: await service.me(req.ctx) });
  });

  router.post(
    '/auth/password/forgot',
    validate({ body: forgotPasswordSchema }),
    async (req, res) => {
      await service.forgotPassword(ctxOf(req), req.valid.body);
      res.json({ data: { ok: true } });
    },
  );

  router.post('/auth/password/reset', validate({ body: resetPasswordSchema }), async (req, res) => {
    await service.resetPassword(ctxOf(req), req.valid.body);
    res.json({ data: { ok: true } });
  });

  router.post('/auth/invite/accept', validate({ body: inviteAcceptSchema }), async (req, res) => {
    const { token } = await service.acceptInvite(ctxOf(req), req.valid.body, client(req));
    startSession(res, token);
    res.json({ data: { ok: true } });
  });

  return router;
}
