import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { env, makeCrypto, makeApp, hasDb, createUser, sessionCookie, CSRF } from './helpers/app.js';
import { createIntegrationsService } from '../src/modules/integrations/integrations.service.js';
import { createRuntimeConfig } from '../src/lib/runtimeConfig.js';

const calls = [];
const put = (app, path, cookie) => request(app).put(path).set('Cookie', cookie).set(CSRF);

/** The service over an in-memory store, so these cases never touch the shared whatsapp/telegram rows. */
function fakeService(saved, fetchOverride) {
  const crypto = makeCrypto();
  const rows = { checked: false };
  const prisma = {
    integrationCredential: {
      findUnique: async ({ where }) =>
        saved[where.key]
          ? { isEnabled: true, configEnc: Buffer.from(crypto.encryptJson(saved[where.key])) }
          : null,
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
  return { svc: createIntegrationsService({ prisma, crypto, runtimeConfig, env, fetchFn }), rows };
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
      await ctx.prisma.integrationCredential.deleteMany({ where: { key: 'gmail' } });
    });
    afterAll(async () => {
      await ctx.prisma.integrationCredential.deleteMany({ where: { key: 'gmail' } });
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
      expect(res.body.data.map((c) => c.key)).toEqual(['gmail', 'telegram', 'whatsapp']);
      const token = res.body.data[0].fields.find((f) => f.name === 'serviceAccountJson');
      expect(token).toMatchObject({ secret: true, isSet: false });
      expect(token).not.toHaveProperty('value');
      expect(res.body.data[0].isConfigured).toBe(false);
    });

    it('refuses to turn a channel on while required fields are missing', async () => {
      const res = await put(ctx.app, '/api/v1/admin/integrations/gmail', hr).send({
        isEnabled: true,
      });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/sender, serviceAccountJson/);
    });

    it('saves encrypted, keeps a blank secret, and the audit log holds names only', async () => {
      const key = JSON.stringify({
        client_email: 'sa@x.iam.gserviceaccount.com',
        private_key: `pk-${run}`,
      });
      const saved = await put(ctx.app, '/api/v1/admin/integrations/gmail', hr).send({
        isEnabled: true,
        fields: { sender: 'hr@example.test', serviceAccountJson: key },
      });
      expect(saved.status).toBe(200);
      expect(JSON.stringify(saved.body)).not.toContain(`pk-${run}`);
      expect(saved.body.data.fields.find((f) => f.name === 'serviceAccountJson').isSet).toBe(true);
      const row = await ctx.prisma.integrationCredential.findUniqueOrThrow({
        where: { key: 'gmail' },
      });
      expect(Buffer.from(row.configEnc).toString()).not.toContain(`pk-${run}`);
      expect(row.isEnabled).toBe(true);

      await put(ctx.app, '/api/v1/admin/integrations/gmail', hr).send({
        fields: { serviceAccountJson: '', sender: 'jobs@example.test' },
      });
      const cfg = createRuntimeConfig({ ...ctx, env });
      expect(await cfg.get('gmail')).toMatchObject({
        serviceAccountJson: key,
        sender: 'jobs@example.test',
        enabled: true,
      });

      const log = await ctx.prisma.auditLog.findFirst({
        where: { action: 'integration.update', entityId: 'gmail' },
        orderBy: { id: 'desc' },
      });
      expect(JSON.stringify(log, (_, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain(
        `pk-${run}`,
      );
      expect(log.after.changedFields).toContain('sender');
    });

    it('rejects a file that is not a service account key', async () => {
      const res = await put(ctx.app, '/api/v1/admin/integrations/gmail', hr).send({
        fields: { serviceAccountJson: '{"hello":1}' },
      });
      expect(res.status).toBe(400);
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

    it('a Telegram token that belongs to another bot is reported, without leaking the token', async () => {
      const { svc } = fakeService(
        {
          telegram: {
            botToken: '123:SECRETTOKEN',
            botUsername: 'mine_bot',
            webhookSecret: 'x'.repeat(20),
          },
        },
        async () => ({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, result: { username: 'other_bot' } }),
        }),
      );
      const r = await svc.test({}, 'telegram');
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/other_bot/);
      expect(r.message).not.toContain('SECRETTOKEN');
      await expect(svc.registerTelegramWebhook()).rejects.toThrow(/https/);
    });
  },
);
