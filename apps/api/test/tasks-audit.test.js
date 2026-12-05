import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie } from './helpers/app.js';
import { reminders } from '../src/modules/reminders/reminders.service.js';
import { audit } from '../src/modules/audit/audit.service.js';
import { fieldDiff } from '../src/modules/audit/audit.read.js';

describe('field diff (TS-06)', () => {
  it('shows changed fields only and hides identity and secret values', () => {
    const d = fieldDiff(
      { name: 'Rafi', nid: '1234567890', bankAccount: '0011', phone: '+8801711000000', same: 1 },
      {
        name: 'Rafi Ahmed',
        nid: '9999999999',
        bankAccount: '0022',
        phone: '+8801711000000',
        same: 1,
        extra: { a: 1 },
      },
    );
    expect(d).toEqual(
      expect.arrayContaining([
        { field: 'name', before: 'Rafi', after: 'Rafi Ahmed' },
        { field: 'nid', before: '••••', after: '••••' },
        { field: 'bankAccount', before: '••••', after: '••••' },
        { field: 'extra', before: null, after: '{"a":1}' },
      ]),
    );
    expect(d.find((x) => x.field === 'same')).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain('1234567890');
  });
});

describe.skipIf(!hasDb)('My tasks and the audit viewer (TS-01 … TS-06)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  let hr, other, solo, hrCookie, otherCookie, soloCookie;
  const get = (path, c) => request(app).get(`/api/v1${path}`).set('Cookie', c);
  const open = (user, kind, title, extra = {}) =>
    prisma.$transaction((tx) =>
      reminders.open(tx, {
        kind,
        entityType: 'Test',
        entityId: `${run}-${kind}-${title}`,
        recipientUserId: user.id,
        title,
        actionUrl: '/app/x',
        ...extra,
      }),
    );

  beforeAll(async () => {
    hr = await createUser(prisma, `ta-hr-${run}@example.test`);
    other = await createUser(prisma, `ta-other-${run}@example.test`);
    // nobody else's test broadcasts to this role, so a count here is only what this file opened
    solo = await createUser(prisma, `ta-solo-${run}@example.test`);
    for (const [u, key] of [
      [hr, 'HR'],
      [other, 'CV_SORTER'],
      [solo, 'EMPLOYEE'],
    ]) {
      await prisma.userRole.deleteMany({ where: { userId: u.id } });
      await prisma.userRole.create({
        data: {
          userId: u.id,
          roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        },
      });
    }
    await ctx.access.invalidateAll();
    [hrCookie, otherCookie, soloCookie] = await Promise.all([
      sessionCookie(ctx, hr.id),
      sessionCookie(ctx, other.id),
      sessionCookie(ctx, solo.id),
    ]);
  });
  afterAll(() => prisma.$disconnect());

  it('TS-01: tasks come grouped in the design order, with a count', async () => {
    await open(solo, 'feedback.submit', 'Give feedback: Rafi');
    await open(solo, 'circular.approve', 'Approve circular: Backend');
    await open(solo, 'shortlist.approve', 'Approve shortlist: Marketing');
    await open(solo, 'shortlist.approve', 'Approve shortlist: Sales');
    await open(solo, 'test.unknown', 'Something else');
    const res = await get('/tasks/mine', soloCookie);
    expect(res.status).toBe(200);
    expect(res.body.data.map((g) => g.label)).toEqual([
      'Approve circular',
      'Approve shortlist',
      'Give feedback',
      'test.unknown',
    ]);
    const shortlist = res.body.data.find((g) => g.label === 'Approve shortlist');
    expect(shortlist.items.map((i) => i.title).sort()).toEqual([
      'Approve shortlist: Marketing',
      'Approve shortlist: Sales',
    ]);
    expect(shortlist.items[0]).toMatchObject({ actionUrl: '/app/x', escalated: false });
    expect(shortlist.items[0].waitingSince).toBeTruthy();
    expect((await get('/tasks/mine/count', soloCookie)).body.data.count).toBe(5);
    expect((await get('/tasks/mine', otherCookie)).body.data).toEqual([]);
    expect((await get('/tasks/mine/count', otherCookie)).body.data.count).toBe(0);
    expect((await request(app).get('/api/v1/tasks/mine')).status).toBe(401);
  });

  it('TS-02: an ignored task is marked escalated and HR sees it under Escalated; others do not', async () => {
    await open(other, 'applications.sort', 'Sort applications: Late one');
    await prisma.reminder.updateMany({
      where: { recipientUserId: other.id, kind: 'applications.sort' },
      data: { escalatedAt: new Date() },
    });
    const mine = (await get('/tasks/mine', otherCookie)).body.data;
    expect(mine[0].items[0].escalated).toBe(true);
    const esc = await get('/tasks/escalated', hrCookie);
    expect(esc.status).toBe(200);
    const items = esc.body.data.flatMap((g) => g.items);
    expect(
      items.find((i) => i.title === 'Sort applications: Late one' && i.owner === other.name),
    ).toMatchObject({
      owner: other.name,
      escalated: true,
    });
    expect((await get('/tasks/escalated', otherCookie)).status).toBe(403);
  });

  it('audit: filters, readable actor names, keyset paging; only for audit.view', async () => {
    const entityId = randomUUID();
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < 3; i++)
        await audit(
          tx,
          { userId: hr.id },
          { action: `test.step${i}`, entityType: 'TestThing', entityId, after: { i } },
        );
      await audit(
        tx,
        { userId: hr.id, onBehalfOfUserId: other.id },
        { action: 'test.proxy', entityType: 'TestThing', entityId, reason: 'CEO away' },
      );
      await audit(tx, null, { action: 'test.system', entityType: 'TestThing', entityId });
    });
    const all = await get(`/audit?entityType=TestThing&entityId=${entityId}`, hrCookie);
    expect(all.status).toBe(200);
    expect(all.body.data.map((r) => r.action)).toEqual([
      'test.system',
      'test.proxy',
      'test.step2',
      'test.step1',
      'test.step0',
    ]);
    expect(all.body.data[0].actor).toBe('System');
    expect(all.body.data[1]).toMatchObject({
      actor: hr.name,
      onBehalfOf: other.name,
      reason: 'CEO away',
    });
    expect(all.body.meta.next).toBeNull();
    const byAction = await get(`/audit?entityId=${entityId}&action=step1`, hrCookie);
    expect(byAction.body.data.map((r) => r.action)).toEqual(['test.step1']);
    const byActor = await get(`/audit?entityId=${entityId}&actorId=${other.id}`, hrCookie);
    expect(byActor.body.data).toEqual([]);
    expect((await get('/audit', otherCookie)).status).toBe(403);

    // keyset paging: 55 more rows, two pages, no overlap
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < 55; i++)
        await audit(
          tx,
          { userId: hr.id },
          { action: 'test.bulk', entityType: 'TestPaging', entityId },
        );
    });
    const p1 = await get(`/audit?entityType=TestPaging&entityId=${entityId}`, hrCookie);
    expect(p1.body.data).toHaveLength(50);
    const p2 = await get(
      `/audit?entityType=TestPaging&entityId=${entityId}&after=${p1.body.meta.next}`,
      hrCookie,
    );
    expect(p2.body.data).toHaveLength(5);
    expect(new Set([...p1.body.data, ...p2.body.data].map((r) => r.id)).size).toBe(55);
    expect(p2.body.meta.next).toBeNull();
  });

  it('TS-06: the drawer of an edit shows what changed with the NID masked', async () => {
    const entityId = randomUUID();
    await prisma.$transaction((tx) =>
      audit(
        tx,
        { userId: hr.id },
        {
          action: 'application.edit',
          entityType: 'Application',
          entityId,
          before: { expected_salary: 30000, nid: '1234567890123', note: 'x' },
          after: { expected_salary: 35000, nid: '3210987654321', note: 'x' },
          reason: 'Candidate corrected the form',
        },
      ),
    );
    const row = (await get(`/audit?entityId=${entityId}`, hrCookie)).body.data[0];
    const detail = await get(`/audit/${row.id}`, hrCookie);
    expect(detail.status).toBe(200);
    expect(detail.body.data.diff).toEqual([
      { field: 'expected_salary', before: 30000, after: 35000 },
      { field: 'nid', before: '••••', after: '••••' },
    ]);
    expect(JSON.stringify(detail.body)).not.toMatch(/1234567890123|3210987654321/);
    expect((await get(`/audit/${row.id}`, otherCookie)).status).toBe(403);
    expect((await get('/audit/999999999999', hrCookie)).status).toBe(404);
    expect((await get('/audit/abc', hrCookie)).status).toBe(400);
  });
});
