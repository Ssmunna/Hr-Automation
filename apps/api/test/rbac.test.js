import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { clock } from '../src/lib/time.js';
import { session } from '../src/middleware/session.js';
import { requirePermission } from '../src/middleware/requirePermission.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { check, departmentFilter, departmentScope } from '../src/modules/auth/policy.js';
import { delegationCreateSchema } from '@saf/schemas';

const DAY = 24 * 3600 * 1000;

describe('policy (pure)', () => {
  const access = {
    global: ['circular.view'],
    byDept: { 'circular.create': [3], 'application.view': [3, 5] },
    delegations: [],
  };

  it('AC-01: department roles produce a department filter, global grants produce none', () => {
    expect(departmentScope(access, 'application.view')).toEqual([3, 5]);
    expect(departmentFilter(access, 'application.view', 'departmentId')).toEqual({
      departmentId: { in: [3, 5] },
    });
    expect(departmentFilter(access, 'circular.view')).toEqual({});
    expect(departmentFilter(access, 'payroll.view')).toEqual({ departmentId: { in: [] } });
  });

  it('a department role only counts for its own department', () => {
    expect(check(access, 'circular.create', { departmentId: 3 }).allowed).toBe(true);
    expect(check(access, 'circular.create', { departmentId: 4 }).allowed).toBe(false);
    expect(check(access, 'circular.create').allowed).toBe(false);
  });

  it('AC-07: delegation schema rejects start >= end', () => {
    const base = {
      delegateId: '0190a000-0000-7000-8000-000000000001',
      permissionKeys: ['payroll.approve'],
      reason: 'on leave',
    };
    expect(
      delegationCreateSchema.safeParse({ ...base, startsAt: '2026-12-10', endsAt: '2026-12-10' })
        .success,
    ).toBe(false);
    expect(
      delegationCreateSchema.safeParse({ ...base, startsAt: '2026-12-10', endsAt: '2026-12-13' })
        .success,
    ).toBe(true);
  });
});

describe.skipIf(!hasDb)('RBAC, admin APIs, delegation (AC-02 … AC-07)', () => {
  const ctx = makeApp();
  const { app, prisma, auth, access } = ctx;
  const u = {};
  const c = {};
  const roleId = async (key) => (await prisma.role.findUniqueOrThrow({ where: { key } })).id;

  async function giveRole(user, key, departmentId = null) {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: await roleId(key), departmentId },
    });
  }

  beforeAll(async () => {
    for (const k of ['admin', 'hr', 'ceo', 'delegate', 'sup'])
      u[k] = await createUser(prisma, `rbac-${k}@example.test`);
    const dept = await prisma.department.upsert({
      where: { code: 'RBACT' },
      update: { deletedAt: null },
      create: { code: 'RBACT', name: 'RBAC test' },
    });
    u.dept = dept;
    await giveRole(u.admin, 'ADMIN');
    await giveRole(u.hr, 'HR');
    await giveRole(u.ceo, 'CEO');
    await giveRole(u.delegate, 'HR');
    await giveRole(u.sup, 'SUPERVISOR', dept.id);
    await prisma.approvalDelegation.deleteMany({ where: { delegatorId: u.ceo.id } }); // leftovers of earlier runs
    await ctx.redis.flushall();
    for (const k of ['admin', 'hr', 'ceo', 'delegate', 'sup'])
      c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterEach(async () => {
    clock.reset();
    await ctx.redis.flushall();
  });
  afterAll(() => prisma.$disconnect());

  // A tiny app with one protected probe route, wired exactly like the real one.
  const probeApp = (key) => {
    const a = express();
    a.use(session(auth, access, 'saf_sid'));
    a.get('/probe', requirePermission(key), (req, res) =>
      res.json({ onBehalfOfUserId: req.ctx.onBehalfOfUserId ?? null }),
    );
    a.use(errorHandler({ error() {} }));
    return a;
  };

  it('AC-03: Admin has no payroll, bank or salary permissions and is refused', async () => {
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', c.admin);
    const forbidden = me.body.data.permissions.filter((k) =>
      /^(payroll|bank_sheet|bank_template|salary_rule|payslip)\./.test(k),
    );
    expect(forbidden).toEqual([]);
    expect(
      (await request(probeApp('payroll.view')).get('/probe').set('Cookie', c.admin)).status,
    ).toBe(403);
    expect((await request(probeApp('payroll.view')).get('/probe').set('Cookie', c.hr)).status).toBe(
      200,
    );
  });

  it('AC-04/05: a delegate acts for the CEO during the period, not after, and not after revoke', async () => {
    const start = new Date(clock.now().getTime() - 1000);
    const res = await post(app, '/api/v1/delegations', c.ceo).send({
      delegateId: u.delegate.id,
      permissionKeys: ['payroll.approve', 'bank_sheet.release'],
      startsAt: start,
      endsAt: new Date(start.getTime() + 3 * DAY),
      reason: 'Travelling',
    });
    expect(res.status).toBe(201);
    const probe = probeApp('payroll.approve');
    expect((await request(probe).get('/probe').set('Cookie', c.hr)).status).toBe(403);

    clock.advance(2 * DAY);
    const day2Cookie = await sessionCookie(ctx, u.delegate.id); // sessions idle out after 8 h
    const day2 = await request(probe).get('/probe').set('Cookie', day2Cookie);
    expect(day2.status).toBe(200);
    expect(day2.body.onBehalfOfUserId).toBe(u.ceo.id);

    clock.advance(2 * DAY);
    const day4Cookie = await sessionCookie(ctx, u.delegate.id);
    expect((await request(probe).get('/probe').set('Cookie', day4Cookie)).status).toBe(403);

    clock.reset();
    await ctx.redis.flushall();
    const again = await post(app, `/api/v1/delegations/${res.body.data.id}/revoke`, c.ceo).send();
    expect(again.status).toBe(200);
    const afterRevoke = await sessionCookie(ctx, u.delegate.id);
    expect((await request(probe).get('/probe').set('Cookie', afterRevoke)).status).toBe(403);
    expect(
      await prisma.auditLog.count({
        where: { action: 'delegation.create', entityId: res.body.data.id },
      }),
    ).toBe(1);
  });

  it('delegation: only permissions the delegator holds, never to self, never an inverted period', async () => {
    const now = clock.now();
    const body = {
      delegateId: u.delegate.id,
      startsAt: now,
      endsAt: new Date(now.getTime() + DAY),
      reason: 'test run',
    };
    expect(
      (
        await post(app, '/api/v1/delegations', c.hr).send({
          ...body,
          permissionKeys: ['payroll.approve'],
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post(app, '/api/v1/delegations', c.ceo).send({
          ...body,
          delegateId: u.ceo.id,
          permissionKeys: ['payroll.approve'],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(app, '/api/v1/delegations', c.ceo).send({
          ...body,
          endsAt: now,
          permissionKeys: ['payroll.approve'],
        })
      ).status,
    ).toBe(400);
  });

  it('AC-07: the database also refuses a delegation to self or with an inverted period', async () => {
    const now = new Date();
    const base = { delegatorId: u.ceo.id, permissionKeys: ['payroll.approve'], reason: 'x' };
    await expect(
      prisma.approvalDelegation.create({
        data: {
          ...base,
          delegateId: u.ceo.id,
          startsAt: now,
          endsAt: new Date(now.getTime() + DAY),
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.approvalDelegation.create({
        data: { ...base, delegateId: u.hr.id, startsAt: now, endsAt: now },
      }),
    ).rejects.toThrow();
  });

  it('AC-06: a changed role permission takes effect on the very next request', async () => {
    const hrRole = await prisma.role.findUniqueOrThrow({
      where: { key: 'HR' },
      include: { permissions: { include: { permission: true } } },
    });
    const keys = hrRole.permissions.map((p) => p.permission.key);
    const without = keys.filter((k) => k !== 'kpi.manage');
    try {
      expect(
        (await request(app).get('/api/v1/auth/me').set('Cookie', c.hr)).body.data.permissions,
      ).toContain('kpi.manage'); // warms the cache
      const put = await request(app)
        .put(`/api/v1/roles/${hrRole.id}/permissions`)
        .set(CSRF)
        .set('Cookie', c.admin)
        .send({ permissionKeys: without });
      expect(put.status).toBe(200);
      expect(
        (await request(app).get('/api/v1/auth/me').set('Cookie', c.hr)).body.data.permissions,
      ).not.toContain('kpi.manage');
    } finally {
      await request(app)
        .put(`/api/v1/roles/${hrRole.id}/permissions`)
        .set(CSRF)
        .set('Cookie', c.admin)
        .send({ permissionKeys: keys });
    }
    expect(
      (await request(app).get('/api/v1/auth/me').set('Cookie', c.hr)).body.data.permissions,
    ).toContain('kpi.manage');
  });

  it('AC-06: granting a role to a user is effective at once; a supervisor gets a department scope', async () => {
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', c.sup);
    expect(me.body.data.permissions).not.toContain('circular.create');
    expect(me.body.data.departmentPermissions['circular.create']).toEqual([u.dept.id]);
  });

  it('roles: Admin cannot lose user.manage or role.manage; unknown keys are refused', async () => {
    const admin = await prisma.role.findUniqueOrThrow({ where: { key: 'ADMIN' } });
    const r1 = await request(app)
      .put(`/api/v1/roles/${admin.id}/permissions`)
      .set(CSRF)
      .set('Cookie', c.admin)
      .send({ permissionKeys: ['audit.view'] });
    expect(r1.status).toBe(409);
    const r2 = await request(app)
      .put(`/api/v1/roles/${admin.id}/permissions`)
      .set(CSRF)
      .set('Cookie', c.admin)
      .send({ permissionKeys: ['user.manage', 'role.manage', 'made.up'] });
    expect(r2.status).toBe(400);
  });

  it('users: create invites, list is permission-gated, duplicates conflict', async () => {
    const email = `new-${Date.now()}@example.test`;
    expect((await post(app, '/api/v1/users', c.hr).send({ email, name: 'Nobody' })).status).toBe(
      403,
    );
    const res = await post(app, '/api/v1/users', c.admin).send({ email, name: 'New Person' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('INVITED');
    const ev = await prisma.outboxEvent.findFirst({
      where: { eventKey: 'auth.invited', entityId: res.body.data.id },
    });
    expect(ev).not.toBeNull();
    expect(
      (await post(app, '/api/v1/users', c.admin).send({ email: email.toUpperCase(), name: 'Dup' }))
        .status,
    ).toBe(409);
    const list = await request(app).get('/api/v1/users?q=new-').set('Cookie', c.admin);
    expect(list.body.meta.total).toBeGreaterThan(0);
  });

  it('users: global roles cannot be department-scoped; duplicates conflict; revoke works', async () => {
    const target = await createUser(prisma, 'rbac-target@example.test');
    await prisma.userRole.deleteMany({ where: { userId: target.id } });
    const hr = await roleId('HR');
    expect(
      (
        await post(app, `/api/v1/users/${target.id}/roles`, c.admin).send({
          roleId: hr,
          departmentId: u.dept.id,
        })
      ).status,
    ).toBe(400);
    const ok = await post(app, `/api/v1/users/${target.id}/roles`, c.admin).send({ roleId: hr });
    expect(ok.status).toBe(201);
    expect(
      (await post(app, `/api/v1/users/${target.id}/roles`, c.admin).send({ roleId: hr })).status,
    ).toBe(409);
    const sup = await roleId('SUPERVISOR');
    expect(
      (
        await post(app, `/api/v1/users/${target.id}/roles`, c.admin).send({
          roleId: sup,
          departmentId: u.dept.id,
        })
      ).status,
    ).toBe(201);
    const del = await request(app)
      .delete(`/api/v1/users/${target.id}/roles/${ok.body.data.id}`)
      .set(CSRF)
      .set('Cookie', c.admin);
    expect(del.status).toBe(204);
  });

  it('users: disable revokes sessions and cannot target yourself; enable restores', async () => {
    const target = await createUser(prisma, 'rbac-disable@example.test');
    const [s1, s2] = [await sessionCookie(ctx, target.id), await sessionCookie(ctx, target.id)];
    expect(
      (await post(app, `/api/v1/users/${target.id}/disable`, c.admin).send({ reason: 'left' }))
        .status,
    ).toBe(204);
    for (const s of [s1, s2])
      expect((await request(app).get('/api/v1/auth/me').set('Cookie', s)).status).toBe(401);
    expect((await post(app, `/api/v1/users/${u.admin.id}/disable`, c.admin).send({})).status).toBe(
      409,
    );
    expect((await post(app, `/api/v1/users/${target.id}/enable`, c.admin).send()).status).toBe(204);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).status).toBe(
      'ACTIVE',
    );
  });

  it('departments and locations: CRUD, unique code, audit, permission gate', async () => {
    const code = `T${Date.now().toString().slice(-8)}`;
    expect((await post(app, '/api/v1/departments', c.hr).send({ code, name: 'Nope' })).status).toBe(
      403,
    );
    const created = await post(app, '/api/v1/departments', c.admin).send({
      code: code.toLowerCase(),
      name: 'Temp Dept',
    });
    expect(created.status).toBe(201);
    expect(created.body.data.code).toBe(code);
    expect(
      (await post(app, '/api/v1/departments', c.admin).send({ code, name: 'Again' })).status,
    ).toBe(409);
    const id = created.body.data.id;
    expect(
      (
        await request(app)
          .patch(`/api/v1/departments/${id}`)
          .set(CSRF)
          .set('Cookie', c.admin)
          .send({ name: 'Renamed' })
      ).body.data.name,
    ).toBe('Renamed');
    expect(
      (await request(app).delete(`/api/v1/departments/${id}`).set(CSRF).set('Cookie', c.admin))
        .status,
    ).toBe(204);
    const list = await request(app).get('/api/v1/departments').set('Cookie', c.hr);
    expect(list.body.data.some((d) => d.id === id)).toBe(false);
    expect(
      await prisma.auditLog.count({ where: { entityType: 'Department', entityId: String(id) } }),
    ).toBe(3);

    const loc = await post(app, '/api/v1/office-locations', c.admin).send({
      name: 'Test Office',
      address: 'Dhaka',
      isDefault: true,
    });
    expect(loc.status).toBe(201);
    const second = await post(app, '/api/v1/office-locations', c.admin).send({
      name: 'Second Office',
      address: 'Dhaka',
      isDefault: true,
    });
    const all = await request(app).get('/api/v1/office-locations').set('Cookie', c.hr);
    expect(all.body.data.filter((l) => l.isDefault)).toHaveLength(1);
    expect(all.body.data.find((l) => l.isDefault).id).toBe(second.body.data.id);
  });
});
