import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { env, makeCrypto, makeApp, hasDb, createUser, sessionCookie, CSRF } from './helpers/app.js';
import { createIntegrationsService } from '../src/modules/integrations/integrations.service.js';
import { createRuntimeConfig } from '../src/lib/runtimeConfig.js';

const calls = [];
const put = (app, path, cookie) => request(app).put(path).set('Cookie', cookie).set(CSRF);

/** The service over an in-memory store, so these cases never touch the shared whatsapp/telegram rows. */
function fakeService(saved, fetchOverride, mailTransporter) {
  const crypto = makeCrypto();
  const rows = { checked: false };
  const prisma = {
    integrationCredential: {
      findUnique: async ({ where }) =>
        saved[where.key]
          ? { isEnabled: true, configEnc: Buffer.from(crypto.encryptJson(saved[where.key])) }
          : null,
      update: async ({ where, data }) => {
        saved[where.key] = crypto.decryptJson(Buffer.from(data.configEnc).toString());
        return {};
      },
      updateMany: async ({ data }) => {
        rows.checked = data.lastCheckOk;
        return { count: 1 };
      },
    },
  };
  const env = { APP_URL: 'http://localhost:5173' };
  const runtimeConfig = createRuntimeConfig({ prisma, crypto, env });
  const fetchFn =
    fetchOverride ??
    (async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        status: 200,
        json: async () => ({ display_phone_number: '+880 1700 000000' }),
      };
    });
  return {
    store: saved,
    svc: createIntegrationsService({
      prisma,
      crypto,
      runtimeConfig,
      env,
      fetchFn,
      mailTransporter,
    }),
    rows,
  };
}

describe.skipIf(!hasDb)(
  'Integrations screen: credentials are saved encrypted and never shown',
  () => {
    let ctx, hr, plain;
    const run = randomUUID().slice(0, 6);

    beforeAll(async () => {
      ctx = makeApp();
      const { prisma } = ctx;
      const [a, b] = await Promise.all([
        createUser(prisma, `int-hr-${run}@example.test`),
        createUser(prisma, `int-plain-${run}@example.test`),
      ]);
      await prisma.userRole.deleteMany({ where: { userId: { in: [a.id, b.id] } } });
      await prisma.userRole.create({
        data: {
          userId: a.id,
          roleId: (await prisma.role.findUniqueOrThrow({ where: { key: 'ADMIN' } })).id,
        },
      });
      await ctx.access.invalidateAll();
      [hr, plain] = await Promise.all([sessionCookie(ctx, a.id), sessionCookie(ctx, b.id)]);
      await ctx.prisma.integrationCredential.deleteMany({ where: { key: 'email' } });
    });
    afterAll(async () => {
      await ctx.prisma.integrationCredential.deleteMany({ where: { key: 'email' } });
      await ctx.prisma.$disconnect();
    });

    it('is only for people with integration.manage', async () => {
      expect(
        (await request(ctx.app).get('/api/v1/admin/integrations').set('Cookie', plain)).status,
      ).toBe(403);
    });

    it('lists the three cards without any secret value', async () => {
      const res = await request(ctx.app).get('/api/v1/admin/integrations').set('Cookie', hr);
      expect(res.status).toBe(200);
      expect(res.body.data.map((c) => c.key)).toEqual(['email', 'telegram', 'whatsapp']);
      const token = res.body.data[0].fields.find((f) => f.name === 'password');
      expect(token).toMatchObject({ secret: true, isSet: false });
      expect(token).not.toHaveProperty('value');
      expect(res.body.data[0].isConfigured).toBe(false);
    });

    it('refuses to turn a channel on while required fields are missing', async () => {
      const res = await put(ctx.app, '/api/v1/admin/integrations/email', hr).send({
        isEnabled: true,
      });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/host, port, username, password/);
    });

    it('saves encrypted, keeps a blank secret, and the audit log holds names only', async () => {
      const pw = `p@ss word ${run}`;
      const saved = await put(ctx.app, '/api/v1/admin/integrations/email', hr).send({
        isEnabled: true,
        fields: {
          host: 'smtp.example.test',
          port: '465',
          username: 'hr@example.test',
          password: pw,
        },
      });
      expect(saved.status).toBe(200);
      expect(JSON.stringify(saved.body)).not.toContain(run);
      expect(saved.body.data.fields.find((f) => f.name === 'password').isSet).toBe(true);
      const row = await ctx.prisma.integrationCredential.findUniqueOrThrow({
        where: { key: 'email' },
      });
      expect(Buffer.from(row.configEnc).toString()).not.toContain(run);
      expect(row.isEnabled).toBe(true);

      await put(ctx.app, '/api/v1/admin/integrations/email', hr).send({
        fields: { password: '', username: 'jobs@example.test' },
      });
      const cfg = createRuntimeConfig({ ...ctx, env });
      expect(await cfg.get('email')).toMatchObject({
        password: pw,
        username: 'jobs@example.test',
        enabled: true,
      });

      const log = await ctx.prisma.auditLog.findFirst({
        where: { action: 'integration.update', entityId: 'email' },
        orderBy: { id: 'desc' },
      });
      expect(JSON.stringify(log, (_, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain(
        run,
      );
      expect(log.after.changedFields).toContain('username');
    });

    it('test connection (Email) sends a test email and explains a wrong password in plain words', async () => {
      const sentMail = [];
      let fail = false;
      const authError = () =>
        Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
      const transporter = {
        verify: async () => {
          if (fail) throw authError();
        },
        sendMail: async (m) => {
          if (fail)
            throw Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
          sentMail.push(m);
          return { messageId: 'm1' };
        },
      };
      const { svc } = fakeService(
        {
          email: {
            host: 'smtp.example.test',
            port: '465',
            username: 'hr@example.test',
            password: 'secret-pw',
          },
        },
        undefined,
        transporter,
      );
      expect(await svc.test({}, 'email', { to: 'me@example.test' })).toMatchObject({ ok: true });
      expect(sentMail[0]).toMatchObject({ from: 'hr@example.test', to: 'me@example.test' });
      fail = true;
      const bad = await svc.test({}, 'email', { to: 'me@example.test' });
      expect(bad.ok).toBe(false);
      expect(bad.message).toMatch(/email address or the password/);
    });

    it('test connection (WhatsApp) calls the provider with the saved token and remembers the result', async () => {
      const { svc, rows } = fakeService({
        whatsapp: { token: 'wa-token', phoneId: '999' },
      });
      const r = await svc.test({}, 'whatsapp');
      expect(r).toMatchObject({ ok: true });
      expect(r.message).toMatch(/\+880 1700 000000/);
      expect(calls.at(-1).url).toContain('/999');
      expect(calls.at(-1).opts.headers.authorization).toBe('Bearer wa-token');
      expect(rows.checked).toBe(true);
    });

    it('Telegram: the username and webhook secret are filled in by SAF; a wrong token gets a plain message without the token', async () => {
      const { svc, store } = fakeService(
        { telegram: { botToken: '123:SECRETTOKEN' } },
        async () => ({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, result: { username: 'saf_bot' } }),
        }),
      );
      expect(await svc.test({}, 'telegram')).toMatchObject({
        ok: true,
        message: 'Connected as @saf_bot',
      });
      expect(store.telegram.botUsername).toBe('saf_bot');
      expect(store.telegram.webhookSecret).toHaveLength(48);
      await expect(svc.registerTelegramWebhook()).rejects.toThrow(/https/);

      const bad = fakeService({ telegram: { botToken: '123:SECRETTOKEN' } }, async () => ({
        ok: false,
        status: 401,
        json: async () => ({ ok: false, description: 'Unauthorized' }),
      }));
      const r = await bad.svc.test({}, 'telegram');
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/BotFather/);
      expect(r.message).not.toContain('SECRETTOKEN');
    });
  },
);
