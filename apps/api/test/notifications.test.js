import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { fakeQueues } from './helpers/queues.js';
import { clock } from '../src/lib/time.js';
import { createNotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createTemplatesService } from '../src/modules/templates/templates.service.js';
import { registerEvent } from '../src/modules/notifications/events.registry.js';
import { PermanentError, RetryableError } from '../src/modules/notifications/channels/errors.js';
import { createGmailAdapter, withRedirect } from '../src/modules/notifications/channels/email.js';
import { findUnknownVariables, render } from '../src/modules/templates/template.engine.js';

describe('template engine', () => {
  const sample = {
    company: { name: 'SS' },
    invite: { url: 'u' },
    items: [{ title: 't', url: 'x' }],
    when: '2026-12-07T04:00:00Z',
  };

  it('finds variables that the sample does not provide, in scope', () => {
    expect(findUnknownVariables('Hi {{company.name}} {{invite.url}}', sample)).toEqual([]);
    expect(findUnknownVariables('{{candidate.salary}} and {{company.name}}', sample)).toEqual([
      'candidate.salary',
    ]);
    expect(findUnknownVariables('{{#each items}}{{title}} {{url}}{{/each}}', sample)).toEqual([]);
    expect(findUnknownVariables('{{#each items}}{{nope}}{{/each}}', sample)).toEqual(['nope']);
    expect(findUnknownVariables('{{#each items}}{{../company.name}}{{/each}}', sample)).toEqual([]);
    expect(
      findUnknownVariables(
        '{{#if invite}}{{formatDate when}}{{/if}} {{formatDateTime missing}}',
        sample,
      ),
    ).toEqual(['missing']);
  });

  it('NT-10: escapes HTML in variable values', () => {
    expect(render('<p>{{name}}</p>', { name: '<script>alert(1)</script>' })).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
  });

  it('strict mode throws on a missing variable; helpers format in Dhaka time', () => {
    expect(() => render('{{missing.thing}}', {})).toThrow();
    expect(render('{{formatDateTime d}}', { d: '2026-12-07T20:30:00Z' })).toBe(
      '8 Dec 2026, 2:30 AM',
    );
    expect(render('{{money n}}', { n: 30000 })).toBe('BDT 30,000.00');
  });
});

describe('channel adapters', () => {
  it('gmail: 503 and network errors retry, 400 is permanent, success returns the id', async () => {
    const mk = (request) => createGmailAdapter({ sender: 'hr@example.test', request });
    const msg = { to: 'a@example.test', subject: 'Hi', html: '<p>x</p>', text: 'x' };
    await expect(
      mk(async () => {
        throw Object.assign(new Error('unavailable'), { response: { status: 503 } });
      }).send(msg),
    ).rejects.toBeInstanceOf(RetryableError);
    await expect(
      mk(async () => {
        throw Object.assign(new Error('slow down'), { response: { status: 429 } });
      }).send(msg),
    ).rejects.toBeInstanceOf(RetryableError);
    await expect(
      mk(async () => {
        throw new Error('ECONNRESET');
      }).send(msg),
    ).rejects.toBeInstanceOf(RetryableError);
    await expect(
      mk(async () => {
        throw Object.assign(new Error('Invalid To header'), { response: { status: 400 } });
      }).send(msg),
    ).rejects.toBeInstanceOf(PermanentError);
    const calls = [];
    const ok = await mk(async (o) => {
      calls.push(o);
      return { data: { id: 'gm-1' } };
    }).send(msg);
    expect(ok.providerMessageId).toBe('gm-1');
    expect(Buffer.from(calls[0].data.raw, 'base64url').toString()).toContain('Subject: Hi');
  });

  it('NT-11: with MAIL_REDIRECT_TO every email goes to the test inbox, never the real address', async () => {
    const sent = [];
    const adapter = withRedirect({ send: async (m) => void sent.push(m) }, 'qa@example.test');
    await adapter.send({ to: 'real.person@example.test', subject: 'Offer', html: 'x' });
    expect(sent[0].to).toBe('qa@example.test');
    expect(sent[0].subject).toContain('real.person@example.test');
  });
});

describe.skipIf(!hasDb)('notification engine (NT-01 … NT-10)', () => {
  const sent = { EMAIL: [], TELEGRAM: [], WHATSAPP: [] };
  let script = []; // errors (or undefined = success) the email adapter plays back
  const channels = {
    EMAIL: {
      send: async (m) => {
        sent.EMAIL.push(m);
        const e = script.shift();
        if (e) throw e;
        return { providerMessageId: `m-${sent.EMAIL.length}` };
      },
    },
    TELEGRAM: { send: async (m) => (sent.TELEGRAM.push(m), { providerMessageId: 't-1' }) },
    WHATSAPP: { send: async (m) => (sent.WHATSAPP.push(m), { providerMessageId: 'w-1' }) },
  };
  const ctx = makeApp({ channels });
  const { prisma, redis } = ctx;
  const queues = fakeQueues();
  const deps = {
    prisma,
    queues,
    redis,
    channels,
    env: { APP_URL: 'https://saf.test' },
    logger: { warn() {}, info() {}, error() {} },
  };
  const service = createNotificationsService(deps);
  const templates = createTemplatesService({ prisma });
  const run = randomUUID().slice(0, 8);
  let user, admin, adminCookie, userCookie;

  const outbox = (eventKey, payload, entityId = randomUUID(), entityType = 'Test') =>
    prisma.outboxEvent.create({ data: { eventKey, entityType, entityId, payload } });
  const rows = (entityId) =>
    prisma.notification.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } });

  async function makeEvent(key, rules, extra = {}) {
    registerEvent(key, {
      variables: (p) => ({ candidate: { firstName: p.candidate?.name ?? 'X' } }),
      sample: { candidate: { firstName: 'Sample' } },
      ...extra.reg,
    });
    await prisma.notificationEvent.upsert({
      where: { key },
      update: {
        isEnabled: true,
        delayMinMinutes: null,
        delayMaxMinutes: null,
        respectQuietHours: true,
        ...extra.row,
      },
      create: { key, name: key, category: 'RECRUITMENT', ...extra.row },
    });
    await prisma.notificationRule.deleteMany({ where: { eventKey: key } });
    for (const [audience, channel, isEnabled] of rules)
      await prisma.notificationRule.create({
        data: { eventKey: key, audience, channel, isEnabled },
      });
  }
  async function makeTemplate(eventKey, channel, fields, over = {}) {
    const key = `${eventKey}.${channel}.${randomUUID().slice(0, 6)}`;
    const t = await prisma.messageTemplate.create({
      data: {
        key,
        name: key,
        category: 'RECRUITMENT',
        eventKey,
        channel,
        ...over,
        versions: {
          create: {
            version: 1,
            status: 'PUBLISHED',
            createdById: admin.id,
            publishedAt: new Date(),
            ...fields,
          },
        },
      },
      include: { versions: true },
    });
    return t;
  }

  beforeAll(async () => {
    user = await createUser(prisma, `nt-user-${run}@example.test`);
    admin = await createUser(prisma, `nt-admin-${run}@example.test`);
    await prisma.userRole.deleteMany({ where: { userId: admin.id } });
    await prisma.userRole.create({
      data: {
        userId: admin.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key: 'ADMIN' } })).id,
      },
    });
    await ctx.access.invalidateAll();
    adminCookie = await sessionCookie(ctx, admin.id);
    userCookie = await sessionCookie(ctx, user.id);
    await prisma.integrationCredential.upsert({
      where: { key: 'whatsapp' },
      update: { isEnabled: true },
      create: { key: 'whatsapp', isEnabled: true, configEnc: Buffer.alloc(0) },
    });
    await prisma.integrationCredential.upsert({
      where: { key: 'telegram' },
      update: { isEnabled: false },
      create: { key: 'telegram', isEnabled: false, configEnc: Buffer.alloc(0) },
    });
  });
  beforeEach(() => {
    for (const k of Object.keys(sent)) sent[k].length = 0;
    script = [];
    queues.clear();
  });
  afterEach(async () => {
    clock.reset();
    await redis.flushall();
  });
  afterAll(() => prisma.$disconnect());

  const candidate = (over = {}) => ({
    name: 'Rafi',
    email: 'rafi@example.test',
    phone: '+8801700000000',
    whatsappConsent: true,
    ...over,
  });

  it('NT-01: dispatching the same outbox row twice creates one notification per recipient and channel', async () => {
    const key = `test.nt01.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    await makeTemplate(key, 'EMAIL', {
      subject: 'Hello {{candidate.firstName}}',
      bodyHtml: '<p>Hi</p>',
    });
    const ob = await outbox(key, { candidate: candidate() });
    expect(await service.dispatch(ob.id)).toEqual({ created: 1 });
    expect(await service.dispatch(ob.id)).toEqual({ created: 0 });
    expect(await rows(ob.entityId)).toHaveLength(1);
    expect(queues.jobs.size).toBe(1);
  });

  it('NT-02: a disabled WhatsApp rule still sends the email and logs the WhatsApp row as SKIPPED', async () => {
    const key = `test.nt02.${run}`;
    await makeEvent(key, [
      ['CANDIDATE', 'EMAIL', true],
      ['CANDIDATE', 'WHATSAPP', false],
    ]);
    const ob = await outbox(key, { candidate: candidate() });
    await service.dispatch(ob.id);
    const [email, wa] = [
      await prisma.notification.findFirst({ where: { entityId: ob.entityId, channel: 'EMAIL' } }),
      await prisma.notification.findFirst({
        where: { entityId: ob.entityId, channel: 'WHATSAPP' },
      }),
    ];
    expect(email.status).toBe('PENDING');
    expect(wa).toMatchObject({ status: 'SKIPPED', lastError: 'rule_disabled' });
  });

  it('NT-03: a candidate without WhatsApp consent is skipped (no_consent); integration off is skipped too', async () => {
    const key = `test.nt03.${run}`;
    await makeEvent(key, [
      ['CANDIDATE', 'WHATSAPP', true],
      ['CANDIDATE', 'TELEGRAM', true],
    ]);
    const ob = await outbox(key, { candidate: candidate({ whatsappConsent: false }) });
    await service.dispatch(ob.id);
    const byChannel = Object.fromEntries((await rows(ob.entityId)).map((n) => [n.channel, n]));
    expect(byChannel.WHATSAPP).toMatchObject({ status: 'SKIPPED', lastError: 'no_consent' });
    expect(byChannel.TELEGRAM).toMatchObject({
      status: 'SKIPPED',
      lastError: 'integration_disabled',
    });
    const consenting = await outbox(key, { candidate: candidate() });
    await service.dispatch(consenting.id);
    expect(
      (
        await prisma.notification.findFirst({
          where: { entityId: consenting.entityId, channel: 'WHATSAPP' },
        })
      ).status,
    ).toBe('PENDING');
  });

  it('NT-04: a 600-minute delay from 14:00 is moved out of quiet hours to 09:00 the next day; in-app is never delayed', async () => {
    const key = `test.nt04.${run}`;
    await makeEvent(
      key,
      [
        ['CANDIDATE', 'EMAIL', true],
        ['USER', 'IN_APP', true],
      ],
      { row: { delayMinMinutes: 600, delayMaxMinutes: 600 } },
    );
    const ob = await outbox(key, { candidate: candidate(), userId: user.id });
    await prisma.outboxEvent.update({
      where: { id: ob.id },
      data: { createdAt: new Date('2026-12-07T14:00:00+06:00') },
    });
    await service.dispatch(ob.id);
    const [email, inApp] = [
      await prisma.notification.findFirst({ where: { entityId: ob.entityId, channel: 'EMAIL' } }),
      await prisma.notification.findFirst({ where: { entityId: ob.entityId, channel: 'IN_APP' } }),
    ];
    expect(email.scheduledFor.toISOString()).toBe(
      new Date('2026-12-08T09:00:00+06:00').toISOString(),
    );
    expect(inApp.scheduledFor.toISOString()).toBe(
      new Date('2026-12-07T14:00:00+06:00').toISOString(),
    );
  });

  it('events that are unregistered or disabled dispatch nothing', async () => {
    const unknown = await outbox(`test.unregistered.${run}`, {});
    expect(await service.dispatch(unknown.id)).toBe('unregistered');
    const key = `test.disabled.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]], { row: { isEnabled: false } });
    const ob = await outbox(key, { candidate: candidate() });
    expect(await service.dispatch(ob.id)).toBe('event_disabled');
  });

  it('sends: renders subject and body, wraps email in the layout, records SENT and the template version', async () => {
    const key = `test.send.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    const t = await makeTemplate(key, 'EMAIL', {
      subject: 'Hello {{candidate.firstName}}',
      bodyHtml: '<p>Dear {{candidate.firstName}}</p>',
    });
    const ob = await outbox(key, { candidate: candidate({ name: 'Rafi' }) });
    await service.dispatch(ob.id);
    const n = (await rows(ob.entityId))[0];
    expect(await service.send(n.id)).toBe('sent');
    expect(await service.send(n.id)).toBe('skipped'); // idempotent
    expect(sent.EMAIL).toHaveLength(1);
    expect(sent.EMAIL[0]).toMatchObject({ to: 'rafi@example.test', subject: 'Hello Rafi' });
    expect(sent.EMAIL[0].html).toContain('<p>Dear Rafi</p>');
    expect(sent.EMAIL[0].html).toContain('Second Source'); // layout footer
    const after = await prisma.notification.findUniqueOrThrow({ where: { id: n.id } });
    expect(after).toMatchObject({ status: 'SENT', templateVersionId: t.versions[0].id });
  });

  it('NT-08: 503, 503, then 200 → SENT after 3 attempts with 3 attempt rows', async () => {
    const key = `test.nt08.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    await makeTemplate(key, 'EMAIL', { subject: 's', bodyHtml: '<p>x</p>' });
    const ob = await outbox(key, { candidate: candidate() });
    await service.dispatch(ob.id);
    const n = (await rows(ob.entityId))[0];
    script = [new RetryableError('503'), new RetryableError('503')];
    await expect(service.send(n.id, { attemptsMade: 0 })).rejects.toThrow('503');
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).status).toBe(
      'PENDING',
    );
    await expect(service.send(n.id, { attemptsMade: 1 })).rejects.toThrow('503');
    expect(await service.send(n.id, { attemptsMade: 2 })).toBe('sent');
    const attempts = await prisma.notificationAttempt.findMany({
      where: { notificationId: n.id },
      orderBy: { attemptNo: 'asc' },
    });
    expect(attempts.map((a) => a.success)).toEqual([false, false, true]);
  });

  it('retries run out → FAILED', async () => {
    const key = `test.exhaust.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    await makeTemplate(key, 'EMAIL', { subject: 's', bodyHtml: '<p>x</p>' });
    const ob = await outbox(key, { candidate: candidate() });
    await service.dispatch(ob.id);
    const n = (await rows(ob.entityId))[0];
    script = [new RetryableError('503')];
    expect(await service.send(n.id, { attemptsMade: 4, attempts: 5 })).toBe('failed');
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).status).toBe(
      'FAILED',
    );
  });

  it('NT-09: an invalid recipient (permanent) fails at once and raises one admin alert per hour', async () => {
    const key = `test.nt09.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    await makeTemplate(key, 'EMAIL', { subject: 's', bodyHtml: '<p>x</p>' });
    const before = await prisma.outboxEvent.count({ where: { eventKey: 'integration.failed' } });
    for (let i = 0; i < 2; i++) {
      const ob = await outbox(key, { candidate: candidate() });
      await service.dispatch(ob.id);
      script = [new PermanentError('Invalid To header')];
      const n = (await rows(ob.entityId))[0];
      expect(await service.send(n.id)).toBe('failed');
      expect(
        (await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).attemptCount,
      ).toBe(1);
    }
    expect(await prisma.outboxEvent.count({ where: { eventKey: 'integration.failed' } })).toBe(
      before + 1,
    );
  });

  it('a render error fails without retrying; a missing template fails permanently', async () => {
    const key = `test.render.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    const ob = await outbox(key, { candidate: candidate() });
    await service.dispatch(ob.id);
    const n = (await rows(ob.entityId))[0];
    expect(await service.send(n.id)).toBe('failed');
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).lastError,
    ).toMatch(/No published EMAIL template/);
  });

  it('NT-07: the department and role specific template beats the generic one', async () => {
    const key = `test.nt07.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    const dept = await prisma.department.upsert({
      where: { code: 'NT07' },
      update: {},
      create: { code: 'NT07', name: 'NT07' },
    });
    await makeTemplate(key, 'EMAIL', { subject: 'generic', bodyHtml: '<p>g</p>' });
    await makeTemplate(
      key,
      'EMAIL',
      { subject: 'engineering', bodyHtml: '<p>e</p>' },
      { departmentId: dept.id },
    );
    await makeTemplate(
      key,
      'EMAIL',
      { subject: 'backend', bodyHtml: '<p>b</p>' },
      { departmentId: dept.id, designationKey: 'backend_engineer' },
    );
    const subjectFor = async (scope) => {
      const ob = await outbox(key, { candidate: candidate(), ...scope });
      await service.dispatch(ob.id);
      await service.send((await rows(ob.entityId))[0].id);
      return sent.EMAIL.at(-1).subject;
    };
    expect(await subjectFor({ departmentId: dept.id, designationKey: 'backend_engineer' })).toBe(
      'backend',
    );
    expect(await subjectFor({ departmentId: dept.id, designationKey: 'frontend' })).toBe(
      'engineering',
    );
    expect(await subjectFor({})).toBe('generic');
  });

  it('secret links reach the email but are wiped from the log, the variables and the outbox row afterwards', async () => {
    const ob = await outbox(
      'auth.invited',
      { userId: user.id, token: 'SECRET-INVITE-TOKEN' },
      user.id,
      'User',
    );
    await service.dispatch(ob.id);
    const mine = (await rows(user.id))
      .filter((n) => n.eventKey === 'auth.invited' && n.channel === 'EMAIL')
      .at(-1);
    await service.send(mine.id);
    expect(sent.EMAIL.at(-1).html).toContain('https://saf.test/set-password/SECRET-INVITE-TOKEN');
    const after = await prisma.notification.findUniqueOrThrow({ where: { id: mine.id } });
    expect(JSON.stringify(after)).not.toContain('SECRET-INVITE-TOKEN');
    expect(
      JSON.stringify(
        (await prisma.outboxEvent.findUniqueOrThrow({ where: { id: ob.id } })).payload,
      ),
    ).not.toContain('SECRET-INVITE-TOKEN');
    await expect(service.resend({ userId: admin.id }, mine.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });

  it('in-app: the bell counts unread, mark one and mark all read', async () => {
    const key = `test.inapp.${run}`;
    await makeEvent(key, [['USER', 'IN_APP', true]]);
    await makeTemplate(key, 'IN_APP', { subject: 'News', bodyText: 'Hello {{recipient.name}}' });
    await prisma.notification.updateMany({
      where: { recipientUserId: user.id, channel: 'IN_APP' },
      data: { status: 'CANCELLED' },
    });
    for (let i = 0; i < 3; i++) {
      const ob = await outbox(key, { userId: user.id });
      await service.dispatch(ob.id);
      await service.send((await rows(ob.entityId))[0].id);
    }
    const count = () =>
      request(ctx.app)
        .get('/api/v1/notifications/unread-count')
        .set('Cookie', userCookie)
        .then((r) => r.body.data.count);
    expect(await count()).toBe(3);
    const list = await request(ctx.app).get('/api/v1/notifications/mine').set('Cookie', userCookie);
    expect(list.body.data[0]).toMatchObject({ subject: 'News', body: `Hello ${user.name}` });
    expect(
      (await post(ctx.app, `/api/v1/notifications/${list.body.data[0].id}/read`, userCookie).send())
        .status,
    ).toBe(204);
    expect(await count()).toBe(2);
    expect(
      (await post(ctx.app, '/api/v1/notifications/read-all', userCookie).send()).body.data.count,
    ).toBe(2);
    expect(await count()).toBe(0);
    const others = await request(ctx.app)
      .get('/api/v1/notifications/mine')
      .set('Cookie', adminCookie);
    expect(others.body.data.every((n) => n.subject !== 'News')).toBe(true);
  });

  it('NT-06: publishing a template with an unknown variable is refused and names it', async () => {
    const key = `test.nt06.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    const created = await post(ctx.app, '/api/v1/templates', adminCookie).send({
      key: `${key}.email`,
      name: 'NT06',
      category: 'RECRUITMENT',
      eventKey: key,
      channel: 'EMAIL',
      subject: 'Hi',
      bodyHtml: '<p>Salary {{candidate.salary}}</p>',
    });
    expect(created.status).toBe(201);
    const versionId = created.body.data.versions[0].id;
    const res = await post(
      ctx.app,
      `/api/v1/template-versions/${versionId}/publish`,
      adminCookie,
    ).send({ changeNote: 'first' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('candidate.salary');
    const fixed = await request(ctx.app)
      .patch(`/api/v1/template-versions/${versionId}`)
      .set(CSRF)
      .set('Cookie', adminCookie)
      .send({ bodyHtml: '<p>Dear {{candidate.firstName}}</p><script>alert(1)</script>' });
    expect(fixed.body.data.bodyHtml).not.toContain('<script>');
    const ok = await post(
      ctx.app,
      `/api/v1/template-versions/${versionId}/publish`,
      adminCookie,
    ).send({ changeNote: 'first' });
    expect(ok.status).toBe(200);
    const preview = await post(
      ctx.app,
      `/api/v1/template-versions/${versionId}/preview`,
      adminCookie,
    ).send({});
    expect(preview.body.data.html).toContain('Dear Sample');
    // published versions are frozen; edits need a new draft
    expect(
      (
        await request(ctx.app)
          .patch(`/api/v1/template-versions/${versionId}`)
          .set(CSRF)
          .set('Cookie', adminCookie)
          .send({ subject: 'x' })
      ).status,
    ).toBe(409);
    const draft = await post(
      ctx.app,
      `/api/v1/templates/${created.body.data.id}/versions`,
      adminCookie,
    ).send();
    expect(draft.body.data.version).toBe(2);
  });

  it('every seeded template for a registered event publishes cleanly and renders its sample', async () => {
    const seeded = await prisma.messageTemplate.findMany({
      where: {
        eventKey: {
          in: [
            'auth.invited',
            'auth.password_reset_requested',
            'reminder.digest',
            'reminder.escalated',
            'scheduled_action.failed',
            'integration.failed',
            'delegation.created',
          ],
        },
      },
      include: { versions: true },
    });
    expect(seeded.length).toBeGreaterThanOrEqual(10);
    for (const t of seeded) {
      const out = await templates.preview(t.versions[0].id);
      expect((out.html ?? out.text).length).toBeGreaterThan(5);
    }
  });

  it('rules matrix: editable by notification_rule.manage only; the delivery log needs job.monitor', async () => {
    const matrix = await request(ctx.app)
      .get('/api/v1/notification-rules')
      .set('Cookie', adminCookie);
    expect(matrix.status).toBe(200);
    expect(matrix.body.data.events.length).toBeGreaterThan(40);
    const rule = matrix.body.data.rules.find((r) => r.channel === 'WHATSAPP');
    expect(
      (
        await request(ctx.app)
          .patch(`/api/v1/notification-rules/${rule.id}`)
          .set(CSRF)
          .set('Cookie', userCookie)
          .send({ isEnabled: true })
      ).status,
    ).toBe(403);
    const ok = await request(ctx.app)
      .patch(`/api/v1/notification-rules/${rule.id}`)
      .set(CSRF)
      .set('Cookie', adminCookie)
      .send({ isEnabled: true });
    expect(ok.body.data.isEnabled).toBe(true);
    await request(ctx.app)
      .patch(`/api/v1/notification-rules/${rule.id}`)
      .set(CSRF)
      .set('Cookie', adminCookie)
      .send({ isEnabled: false });
    const badDelay = await request(ctx.app)
      .patch('/api/v1/notification-events/offer.sent')
      .set(CSRF)
      .set('Cookie', adminCookie)
      .send({ delayMinMinutes: 100, delayMaxMinutes: 50 });
    expect(badDelay.status).toBe(400);
    const log = await request(ctx.app)
      .get('/api/v1/notifications?status=FAILED')
      .set('Cookie', adminCookie);
    expect(log.status).toBe(200);
    expect(
      (await request(ctx.app).get('/api/v1/notifications').set('Cookie', userCookie)).status,
    ).toBe(403);
  });

  it('reconcile re-queues PENDING rows whose job was lost; resend creates a new notification', async () => {
    const key = `test.resend.${run}`;
    await makeEvent(key, [['CANDIDATE', 'EMAIL', true]]);
    await makeTemplate(key, 'EMAIL', { subject: 's', bodyHtml: '<p>x</p>' });
    const ob = await outbox(key, { candidate: candidate() });
    await service.dispatch(ob.id);
    const n = (await rows(ob.entityId))[0];
    queues.clear();
    await prisma.notification.update({
      where: { id: n.id },
      data: { createdAt: new Date(Date.now() - 5 * 60 * 1000) },
    });
    await service.reconcile();
    expect(queues.jobs.has(`notifications:notif-${n.id}`)).toBe(true);
    await service.send(n.id);
    const again = await service.resend({ userId: admin.id }, n.id);
    expect(again.dedupeKey).toMatch(/:resend:1$/);
    await service.send(again.id);
    expect(sent.EMAIL).toHaveLength(2);
  });

  it('an invited person (cannot log in yet) still receives the invite email with the set-password link', async () => {
    const invited = await createUser(prisma, `nt-invited-${run}@example.test`, {
      status: 'INVITED',
    });
    const ob = await outbox(
      'auth.invited',
      { userId: invited.id, token: 'tok-123' },
      invited.id,
      'User',
    );
    expect(await service.dispatch(ob.id)).toEqual({ created: 1 });
    const [n] = await rows(invited.id);
    expect(n).toMatchObject({ channel: 'EMAIL', toAddress: invited.email, status: 'PENDING' });
    await service.send(n.id);
    const mail = sent.EMAIL.at(-1);
    expect(mail.to).toBe(invited.email);
    expect(`${mail.html}${mail.text}`).toContain('https://saf.test/set-password/tok-123');
  });

  it('resending an invite sends a second email: each new link is its own message', async () => {
    const invited = await createUser(prisma, `nt-resend-${run}@example.test`, {
      status: 'INVITED',
    });
    await prisma.$transaction((tx) => ctx.auth.issueInvite(tx, invited));
    await prisma.$transaction((tx) => ctx.auth.issueInvite(tx, invited));
    const events = await prisma.outboxEvent.findMany({
      where: { eventKey: 'auth.invited', entityId: invited.id },
      orderBy: { id: 'asc' },
    });
    expect(events).toHaveLength(2);
    for (const ob of events) expect(await service.dispatch(ob.id)).toEqual({ created: 1 });
    expect(await rows(invited.id)).toHaveLength(2);
  });
});
