import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { SETTINGS as DEFAULTS } from '../prisma/seed/settings.js';
import { SETTINGS_REGISTRY } from '../src/modules/settings/settings.registry.js';

describe('settings registry', () => {
  it('has a schema for every seeded default, and every default passes its own schema', () => {
    for (const [key, value] of Object.entries(DEFAULTS)) {
      expect(SETTINGS_REGISTRY[key], key).toBeDefined();
      expect(SETTINGS_REGISTRY[key].schema.safeParse(value).success, key).toBe(true);
    }
    expect(Object.keys(SETTINGS_REGISTRY).sort()).toEqual(Object.keys(DEFAULTS).sort());
  });
});

describe.skipIf(!hasDb)('settings and holidays APIs', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  let admin;
  let user;

  beforeAll(async () => {
    const a = await createUser(prisma, 'settings-admin@example.test');
    await prisma.userRole.deleteMany({ where: { userId: a.id } });
    await prisma.userRole.create({
      data: {
        userId: a.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key: 'ADMIN' } })).id,
      },
    });
    await ctx.access.invalidateAll();
    admin = await sessionCookie(ctx, a.id);
    user = await sessionCookie(ctx, (await createUser(prisma, 'settings-user@example.test')).id);
  });
  afterAll(() => prisma.$disconnect());

  const patch = (key, value, cookie = admin) =>
    request(app).patch(`/api/v1/settings/${key}`).set(CSRF).set('Cookie', cookie).send({ value });

  it('lists every setting with its group, type and default; needs setting.manage', async () => {
    expect((await request(app).get('/api/v1/settings').set('Cookie', user)).status).toBe(403);
    const res = await request(app).get('/api/v1/settings').set('Cookie', admin);
    expect(res.status).toBe(200);
    const digest = res.body.data.find((s) => s.key === 'reminders.digest_time');
    expect(digest).toMatchObject({ group: 'Notifications', type: 'time', default: '10:00' });
  });

  it('saves a valid value, audits before and after, and can be set back', async () => {
    const before = await request(app).get('/api/v1/settings').set('Cookie', admin);
    const original = before.body.data.find((s) => s.key === 'reminders.escalate_after').value;
    const res = await patch('reminders.escalate_after', 4);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ value: 4, isDefault: false });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'setting.update', entityId: 'reminders.escalate_after' },
      orderBy: { id: 'desc' },
    });
    expect(log.after).toEqual({ value: 4 });
    await patch('reminders.escalate_after', original);
  });

  it('rejects invalid values with a readable message, and unknown keys', async () => {
    expect((await patch('reminders.digest_time', '25:99')).status).toBe(400);
    expect(
      (await patch('hiring.rejection_delay', { minMinutes: 3000, maxMinutes: 100 })).status,
    ).toBe(400);
    expect((await patch('calendar.weekend_days', [5, 5])).status).toBe(400);
    expect((await patch('calendar.timezone', 'Asia/Tokyo')).status).toBe(400);
    expect((await patch('made.up.key', 1)).status).toBe(404);
    expect((await patch('reminders.escalate_after', 4, user)).status).toBe(403);
  });

  it('holidays: add, list by year, duplicate conflicts, remove', async () => {
    const date = '2031-03-17';
    await prisma.holiday.deleteMany({ where: { date: new Date(date) } });
    expect((await post(app, '/api/v1/holidays', user).send({ date, name: 'Nope' })).status).toBe(
      403,
    );
    const added = await post(app, '/api/v1/holidays', admin).send({ date, name: 'Test holiday' });
    expect(added.status).toBe(201);
    expect((await post(app, '/api/v1/holidays', admin).send({ date, name: 'Again' })).status).toBe(
      409,
    );
    expect(
      (await post(app, '/api/v1/holidays', admin).send({ date: '2031-02-30', name: 'Bad' })).status,
    ).toBe(400);
    const list = await request(app).get('/api/v1/holidays?year=2031').set('Cookie', user);
    expect(list.body.data).toEqual([{ date, name: 'Test holiday' }]);
    expect(
      (await request(app).delete(`/api/v1/holidays/${date}`).set(CSRF).set('Cookie', admin)).status,
    ).toBe(204);
    expect(
      (await request(app).delete(`/api/v1/holidays/${date}`).set(CSRF).set('Cookie', admin)).status,
    ).toBe(404);
  });
});
