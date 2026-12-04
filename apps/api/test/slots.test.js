import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays, fromDhaka } from '../src/lib/time.js';

describe('fromDhaka (SL-07)', () => {
  it('turns a Dhaka wall-clock time into the right instant', () => {
    expect(fromDhaka('2026-12-08', '10:00').toISOString()).toBe('2026-12-08T04:00:00.000Z');
  });
});

describe.skipIf(!hasDb)('Interviewer availability (SL-01 … SL-06)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let location;
  // Each test works on its own day so slots never collide across tests.
  let dayN = Math.floor(Math.random() * 3000);
  const day = () => addDays(dhakaToday(), (dayN += 40));

  const only = async (user, key, departmentId = null) => {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        departmentId,
      },
    });
  };
  const body = (date, over = {}) => ({
    date,
    startTime: '10:00',
    durationMin: 30,
    round: 'FIRST',
    mode: 'ON_SITE',
    officeLocationId: location.id,
    ...over,
  });
  const create = (cookie, payload) => post(app, '/api/v1/slots', cookie).send(payload);
  const list = (cookie, from, to, qs = '') =>
    request(app).get(`/api/v1/slots?from=${from}&to=${to}${qs}`).set('Cookie', cookie);

  beforeAll(async () => {
    location =
      (await prisma.officeLocation.findFirst({ where: { deletedAt: null } })) ??
      (await prisma.officeLocation.create({
        data: { name: 'Test office', address: 'House 12, Road 5, Dhanmondi, Dhaka 1205' },
      }));
    for (const k of ['int', 'int2', 'ceo', 'hr', 'cand'])
      u[k] = await createUser(prisma, `sl-${k}-${run}@example.test`);
    // interviewers hold their role for a department, as in real use
    const dept = await prisma.department.upsert({
      where: { code: 'SLENG' },
      update: {},
      create: { code: 'SLENG', name: 'Engineering (slots test)' },
    });
    await only(u.int, 'INTERVIEWER', dept.id);
    await only(u.int2, 'INTERVIEWER', dept.id);
    await only(u.ceo, 'CEO');
    await only(u.hr, 'HR');
    await only(u.cand, 'CV_SORTER');
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => prisma.$disconnect());

  it('SL-01: an overlapping slot is refused and names the clashing one', async () => {
    const d = day();
    expect((await create(c.int, body(d))).status).toBe(201);
    const res = await create(c.int, body(d, { startTime: '10:15' }));
    expect(res.status).toBe(409);
    expect(res.body.error.details.reason).toBe('SLOT_OVERLAP');
    expect(res.body.error.details.clash.startsAt).toBe(fromDhaka(d, '10:00').toISOString());
    expect(res.body.error.message).toContain('10:00–10:30');
    expect((await list(c.int, d, d)).body.data).toHaveLength(1);
  });

  it('SL-01b: another interviewer can use the same time', async () => {
    const d = day();
    expect((await create(c.int, body(d))).status).toBe(201);
    expect((await create(c.int2, body(d))).status).toBe(201);
  });

  it('SL-02: back-to-back slots are fine', async () => {
    const d = day();
    expect((await create(c.int, body(d))).status).toBe(201);
    expect((await create(c.int, body(d, { startTime: '10:30' }))).status).toBe(201);
    expect((await list(c.int, d, d)).body.data).toHaveLength(2);
  });

  it('SL-03: a weekly series with one clash creates nothing', async () => {
    const d = day();
    // block week 3
    expect((await create(c.int, body(addDays(d, 14)))).status).toBe(201);
    const res = await create(c.int, body(d, { repeatWeeks: 3 }));
    expect(res.status).toBe(409);
    expect(res.body.error.details.reason).toBe('SLOT_OVERLAP');
    const all = await list(c.int, d, addDays(d, 30));
    expect(all.body.data).toHaveLength(1); // only the blocker
  });

  it('SL-03b: a clean weekly series creates one slot per week sharing a series id', async () => {
    const d = day();
    const res = await create(c.int, body(d, { repeatWeeks: 3 }));
    expect(res.status).toBe(201);
    expect(res.body.data).toHaveLength(4);
    expect(new Set(res.body.data.map((s) => s.seriesId)).size).toBe(1);
    expect(res.body.data[3].startsAt).toBe(fromDhaka(addDays(d, 21), '10:00').toISOString());
  });

  it('SL-04: an online slot needs an https link; on-site needs a location', async () => {
    const d = day();
    expect(
      (
        await create(
          c.int,
          body(d, {
            mode: 'ONLINE',
            meetingUrl: 'http://x.example/a',
            officeLocationId: undefined,
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await create(c.int, body(d, { mode: 'ONLINE', officeLocationId: undefined }))).status,
    ).toBe(400);
    expect((await create(c.int, body(d, { officeLocationId: undefined }))).status).toBe(400);
    const ok = await create(
      c.int,
      body(d, {
        mode: 'ONLINE',
        meetingUrl: 'https://meet.example.com/abc',
        officeLocationId: undefined,
      }),
    );
    expect(ok.status).toBe(201);
    expect(ok.body.data[0].meetingUrl).toBe('https://meet.example.com/abc');
  });

  it('SL-05: only the CEO can offer a FINAL-round slot', async () => {
    const d = day();
    expect((await create(c.int, body(d, { round: 'FINAL' }))).status).toBe(403);
    expect((await create(c.ceo, body(d, { round: 'FINAL' }))).status).toBe(201);
    // HR creating a FINAL slot for an interviewer is refused too
    expect((await create(c.hr, body(d, { round: 'FINAL', ownerId: u.int.id }))).status).toBe(403);
  });

  it('SL-06: a booked slot cannot be cancelled; a free one can', async () => {
    const d = day();
    const made = (await create(c.int, body(d))).body.data[0];
    await prisma.interviewSlot.update({ where: { id: made.id }, data: { status: 'BOOKED' } });
    const no = await post(app, `/api/v1/slots/${made.id}/cancel`, c.int).send({});
    expect(no.status).toBe(409);
    expect(no.body.error.code).toBe('INVALID_STATE');
    const free = (await create(c.int, body(d, { startTime: '12:00' }))).body.data[0];
    const yes = await post(app, `/api/v1/slots/${free.id}/cancel`, c.int).send({});
    expect(yes.status).toBe(200);
    expect(yes.body.data.cancelled).toEqual([free.id]);
    // cancelled slots disappear and free the time
    expect((await list(c.int, d, d)).body.data.map((s) => s.id)).toEqual([made.id]);
    expect((await create(c.int, body(d, { startTime: '12:00' }))).status).toBe(201);
  });

  it('cancelling "following" removes the rest of the series and leaves booked ones', async () => {
    const d = day();
    const made = (await create(c.int, body(d, { repeatWeeks: 3 }))).body.data;
    await prisma.interviewSlot.update({ where: { id: made[3].id }, data: { status: 'BOOKED' } });
    const res = await post(app, `/api/v1/slots/${made[1].id}/cancel`, c.int).send({
      series: 'following',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.cancelled.sort()).toEqual([made[1].id, made[2].id].sort());
    expect(res.body.data.skipped).toEqual([made[3].id]);
    const left = (await list(c.int, d, addDays(d, 30))).body.data.map((s) => s.id);
    expect(left).toEqual([made[0].id, made[3].id]);
  });

  it('a slot must be in the future and the length must be allowed', async () => {
    expect((await create(c.int, body(addDays(dhakaToday(), -1)))).status).toBe(400);
    expect((await create(c.int, body(day(), { durationMin: 50 }))).status).toBe(400);
    expect((await create(c.int, body(day(), { repeatWeeks: 12 }))).status).toBe(400);
  });

  it('permissions: nobody manages someone else’s slots except HR; users without the permission are refused', async () => {
    const d = day();
    const mine = (await create(c.int, body(d))).body.data[0];
    expect((await list(c.int2, d, d, `&ownerId=${u.int.id}`)).status).toBe(403);
    expect((await post(app, `/api/v1/slots/${mine.id}/cancel`, c.int2).send({})).status).toBe(403);
    expect((await create(c.int2, body(d, { ownerId: u.int.id, startTime: '14:00' }))).status).toBe(
      403,
    );
    expect((await create(c.cand, body(d))).status).toBe(403);
    expect((await request(app).get(`/api/v1/slots?from=${d}&to=${d}`)).status).toBe(401);
    // HR can see and create for the interviewer
    expect((await list(c.hr, d, d, `&ownerId=${u.int.id}`)).body.data).toHaveLength(1);
    const forHim = await create(c.hr, body(d, { ownerId: u.int.id, startTime: '14:00' }));
    expect(forHim.status).toBe(201);
    expect(forHim.body.data[0].ownerId).toBe(u.int.id);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'slot.create', entityId: forHim.body.data[0].id },
    });
    expect(audit.actorUserId).toBe(u.hr.id);
    // the interviewer's own list stays only theirs
    expect((await list(c.int2, d, d)).body.data).toEqual([]);
  });

  it('two parallel creates of the same time: one wins, one gets 409, never a 500', async () => {
    const d = day();
    const results = await Promise.all([create(c.int, body(d)), create(c.int, body(d))]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});
