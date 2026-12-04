import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { env, makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { PermanentError } from '../src/lib/errors.js';
import { createNotificationsService } from '../src/modules/notifications/notifications.service.js';
import { getEvent } from '../src/modules/notifications/events.registry.js';

describe.skipIf(!hasDb)('Telegram: linking, webhook, blocked bot, digest (CH-01 … CH-06)', () => {
  const sent = [];
  let blocked = false;
  const channels = {
    TELEGRAM: {
      send: async (m) => {
        if (blocked) throw new PermanentError('Forbidden: bot was blocked by the user');
        sent.push(m);
        return { providerMessageId: '1' };
      },
    },
  };
  const queues = { raw: new Map(), add: async () => {}, remove: async () => {} };
  const ctx = makeApp({ channels, queues });
  const { app, prisma, redis } = ctx;
  const run = randomUUID().slice(0, 6);
  let u1, u2, c1, c2;
  const chat = () => String(900000000 + Math.floor(Math.random() * 99999999));
  const hook = (update, secret = 'telegram-test-secret') => {
    const r = request(app).post('/webhooks/telegram').send(update);
    return secret ? r.set('X-Telegram-Bot-Api-Secret-Token', secret) : r;
  };
  const start = (chatId, token) => ({
    message: { chat: { id: Number(chatId), type: 'private' }, text: `/start ${token}` },
  });
  const link = async (cookie) =>
    (await post(app, '/api/v1/me/channels/telegram/link', cookie).send({})).body.data;
  const tokenOf = (deepLink) => deepLink.split('start=')[1];

  beforeAll(async () => {
    u1 = await createUser(prisma, `tg-1-${run}@example.test`);
    u2 = await createUser(prisma, `tg-2-${run}@example.test`);
    for (const u of [u1, u2]) {
      await prisma.userRole.deleteMany({ where: { userId: u.id } });
      await prisma.userRole.create({
        data: {
          userId: u.id,
          roleId: (await prisma.role.findUniqueOrThrow({ where: { key: 'HR' } })).id,
        },
      });
    }
    await ctx.access.invalidateAll();
    [c1, c2] = await Promise.all([sessionCookie(ctx, u1.id), sessionCookie(ctx, u2.id)]);
    await prisma.notificationRule.updateMany({
      where: { eventKey: 'reminder.digest', audience: 'USER', channel: 'TELEGRAM' },
      data: { isEnabled: true },
    });
    await prisma.integrationCredential.upsert({
      where: { key: 'telegram' },
      update: { isEnabled: true },
      create: { key: 'telegram', isEnabled: true, configEnc: Buffer.from('x') },
    });
  });
  afterAll(async () => {
    await prisma.integrationCredential.deleteMany({ where: { key: 'telegram' } });
    await prisma.$disconnect();
  });

  it('CH-01: the webhook refuses a missing or wrong secret and processes nothing', async () => {
    const id = chat();
    const { deepLink } = await link(c1);
    sent.length = 0;
    expect((await hook(start(id, tokenOf(deepLink)), null)).status).toBe(401);
    expect((await hook(start(id, tokenOf(deepLink)), 'wrong-secret-value')).status).toBe(401);
    expect(sent).toHaveLength(0);
    expect(await prisma.userChannelLink.count({ where: { externalId: id } })).toBe(0);
  });

  it('CH-02: /start with a valid token connects the chat, greets by name and uses the token up', async () => {
    const id = chat();
    const res = await post(app, '/api/v1/me/channels/telegram/link', c1).send({});
    expect(res.status).toBe(201);
    expect(res.body.data.deepLink).toMatch(/^https:\/\/t\.me\/saf_test_bot\?start=.{20,}/);
    expect(new Date(res.body.data.expiresAt).getTime()).toBeGreaterThan(Date.now() + 10 * 60000);
    sent.length = 0;
    const token = tokenOf(res.body.data.deepLink);
    expect((await hook(start(id, token))).status).toBe(200);
    const row = await prisma.userChannelLink.findFirstOrThrow({
      where: { userId: u1.id, channel: 'TELEGRAM' },
    });
    expect(row).toMatchObject({ externalId: id, isEnabled: true });
    expect(sent[0]).toMatchObject({ chatId: id });
    expect(sent[0].text).toContain('Connected to SAF as');
    const mine = (await request(app).get('/api/v1/me/channels').set('Cookie', c1)).body.data;
    expect(mine.telegram).toMatchObject({ available: true, connected: true });
    // the token works once
    sent.length = 0;
    await hook(start(chat(), token));
    expect(sent[0].text).toMatch(/expired or was already used/);
  });

  it('CH-03: an expired token does not link and the chat is told', async () => {
    const { deepLink } = await link(c2);
    const token = tokenOf(deepLink);
    await prisma.actionToken.updateMany({
      where: { purpose: 'TELEGRAM_LINK', subjectId: u2.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const id = chat();
    sent.length = 0;
    await hook(start(id, token));
    expect(await prisma.userChannelLink.count({ where: { userId: u2.id } })).toBe(0);
    expect(sent[0].text).toMatch(/expired/);
  });

  it('CH-04: a chat already used by another person cannot be linked to a second one', async () => {
    const id = (await prisma.userChannelLink.findFirstOrThrow({ where: { userId: u1.id } }))
      .externalId;
    const { deepLink } = await link(c2);
    sent.length = 0;
    await hook(start(id, tokenOf(deepLink)));
    expect(await prisma.userChannelLink.count({ where: { userId: u2.id } })).toBe(0);
    expect(sent[0].text).toMatch(/already connected to another/);
  });

  it('/stop and "Disconnect" remove the link', async () => {
    const id = (await prisma.userChannelLink.findFirstOrThrow({ where: { userId: u1.id } }))
      .externalId;
    sent.length = 0;
    await hook({ message: { chat: { id: Number(id), type: 'private' }, text: '/stop' } });
    expect(await prisma.userChannelLink.count({ where: { userId: u1.id } })).toBe(0);
    expect(sent[0].text).toMatch(/Disconnected/);
    // connect again from SAF, then disconnect from SAF
    const { deepLink } = await link(c1);
    await hook(start(chat(), tokenOf(deepLink)));
    expect(await prisma.userChannelLink.count({ where: { userId: u1.id } })).toBe(1);
    const del = await request(app)
      .delete('/api/v1/me/channels/telegram')
      .set(CSRF)
      .set('Cookie', c1);
    expect(del.status).toBe(204);
    expect(await prisma.userChannelLink.count({ where: { userId: u1.id } })).toBe(0);
    expect((await request(app).get('/api/v1/me/channels')).status).toBe(401);
  });

  it('CH-06: the digest reaches a linked person on Telegram as one message with every item', async () => {
    const id = chat();
    await prisma.userChannelLink.upsert({
      where: { userId_channel: { userId: u1.id, channel: 'TELEGRAM' } },
      update: { externalId: id, isEnabled: true },
      create: { userId: u1.id, channel: 'TELEGRAM', externalId: id },
    });
    const ev = await prisma.$transaction((tx) =>
      tx.outboxEvent.create({
        data: {
          eventKey: 'reminder.digest',
          entityType: 'User',
          entityId: u1.id,
          payload: {
            userId: u1.id,
            date: '2026-12-07',
            items: [
              {
                title: 'Approve shortlist: Backend Engineer',
                actionUrl: '/app/circulars/x/shortlist',
                remindCount: 1,
              },
              {
                title: 'Sort applications: Marketing',
                actionUrl: '/app/circulars/y/sort',
                remindCount: 2,
              },
            ],
          },
        },
      }),
    );
    const service = createNotificationsService({
      prisma,
      queues,
      redis,
      channels,
      logger: undefined,
      env,
    });
    await service.dispatch(ev.id);
    const rows = await prisma.notification.findMany({
      where: { eventKey: 'reminder.digest', entityId: u1.id, channel: 'TELEGRAM' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].toAddress).toBe(id);
    await prisma.notification.update({
      where: { id: rows[0].id },
      data: { scheduledFor: new Date() },
    });
    sent.length = 0;
    expect(await service.send(rows[0].id)).toBe('sent');
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('Approve shortlist: Backend Engineer');
    expect(sent[0].text).toContain('Sort applications: Marketing');
    // dispatching the same event again does not send a second message
    await service.dispatch(ev.id);
    expect(
      await prisma.notification.count({
        where: { eventKey: 'reminder.digest', entityId: u1.id, channel: 'TELEGRAM' },
      }),
    ).toBe(1);
    expect(getEvent('reminder.digest')).toBeTruthy();
  });

  it('CH-05: a blocked bot disables the link and tells the person in the app', async () => {
    const id = chat();
    await prisma.userChannelLink.upsert({
      where: { userId_channel: { userId: u2.id, channel: 'TELEGRAM' } },
      update: { externalId: id, isEnabled: true },
      create: { userId: u2.id, channel: 'TELEGRAM', externalId: id },
    });
    const n = await prisma.notification.create({
      data: {
        eventKey: 'reminder.digest',
        channel: 'TELEGRAM',
        audience: 'USER',
        recipientUserId: u2.id,
        toAddress: id,
        status: 'PENDING',
        variables: {
          ...getEvent('reminder.digest').sample,
          company: { name: 'Second Source' },
          recipient: { name: 'x' },
        },
        dedupeKey: `t:${run}:${randomUUID()}`,
        entityType: 'User',
        entityId: u2.id,
      },
    });
    const service = createNotificationsService({
      prisma,
      queues,
      redis,
      channels,
      logger: undefined,
      env,
    });
    blocked = true;
    try {
      expect(await service.send(n.id)).toBe('failed');
    } finally {
      blocked = false;
    }
    const linkRow = await prisma.userChannelLink.findFirstOrThrow({ where: { userId: u2.id } });
    expect(linkRow.isEnabled).toBe(false);
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'channel.telegram_disabled', entityId: u2.id },
      }),
    ).toBe(1);
    const mine = (await request(app).get('/api/v1/me/channels').set('Cookie', c2)).body.data;
    expect(mine.telegram).toMatchObject({ connected: false, disabled: true });
    // a disabled link is not used for the next message
    const audiences = await import('../src/modules/notifications/audiences.js');
    const resolve = audiences.createAudienceResolver({ prisma });
    expect((await resolve('USER', { userId: u2.id }))[0].telegramChatId).toBeUndefined();
  });
});
