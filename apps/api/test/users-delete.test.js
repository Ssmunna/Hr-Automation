import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createUsersService } from '../src/modules/users/users.service.js';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';

describe.skipIf(!hasDb)(
  'Delete a user (typed confirmation, only when nothing depends on them)',
  () => {
    const ctx = makeApp();
    const { prisma } = ctx;
    const run = randomUUID().slice(0, 6);
    let admin, other, cookie;

    const role = (key) => prisma.role.findUniqueOrThrow({ where: { key } });
    const grant = async (user, key) =>
      prisma.userRole.create({ data: { userId: user.id, roleId: (await role(key)).id } });
    const del = (id, body = { confirm: 'delete' }) =>
      post(ctx.app, `/api/v1/users/${id}/delete`, cookie).send(body);

    beforeAll(async () => {
      admin = await createUser(prisma, `ud-admin-${run}@example.test`);
      other = await createUser(prisma, `ud-other-${run}@example.test`);
      await prisma.userRole.deleteMany({ where: { userId: { in: [admin.id, other.id] } } });
      await grant(admin, 'ADMIN');
      await ctx.access.invalidateAll();
      cookie = await sessionCookie(ctx, admin.id);
    });
    afterAll(async () => {
      await prisma.approvalDelegation.deleteMany({ where: { reason: `ud-${run}` } });
      await prisma.$disconnect();
    });

    it('refuses without the typed word', async () => {
      const victim = await createUser(prisma, `ud-v1-${run}@example.test`, { status: 'INVITED' });
      expect((await del(victim.id, {})).status).toBe(400);
      expect((await del(victim.id, { confirm: 'Delete me' })).status).toBe(400);
      expect(await prisma.user.count({ where: { id: victim.id } })).toBe(1);
    });

    it('deletes an invited person with their roles and sessions, and writes an audit row', async () => {
      const victim = await createUser(prisma, `ud-v2-${run}@example.test`, { status: 'INVITED' });
      await grant(victim, 'EMPLOYEE');
      await prisma.session.create({
        data: {
          tokenHash: `${run}`.padEnd(64, '0'),
          userId: victim.id,
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      const res = await del(victim.id);
      expect(res.status).toBe(204);
      expect(await prisma.user.count({ where: { id: victim.id } })).toBe(0);
      expect(await prisma.userRole.count({ where: { userId: victim.id } })).toBe(0);
      const log = await prisma.auditLog.findFirst({
        where: { action: 'user.delete', entityId: victim.id },
      });
      expect(log.before).toMatchObject({ email: victim.email, status: 'INVITED' });
      expect(log.actorUserId).toBe(admin.id);
    });

    it('keeps a person who already has history and says to disable instead', async () => {
      const worked = await createUser(prisma, `ud-v3-${run}@example.test`);
      await prisma.approvalDelegation.create({
        data: {
          delegatorId: worked.id,
          delegateId: other.id,
          permissionKeys: ['payroll.approve'],
          startsAt: new Date(),
          endsAt: new Date(Date.now() + 3600_000),
          reason: `ud-${run}`,
        },
      });
      const res = await del(worked.id);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/Disable the account instead/);
      expect(await prisma.user.count({ where: { id: worked.id } })).toBe(1);
    });

    it('cannot delete yourself, and not the last active admin', async () => {
      const self = await del(admin.id);
      expect(self.status).toBe(409);
      expect(self.body.error.message).toMatch(/own account/);
    });

    it('refuses to delete the last active admin', async () => {
      const adminRow = {
        id: 'u-admin',
        email: 'a@x.test',
        name: 'A',
        status: 'ACTIVE',
        roles: [{ role: { key: 'ADMIN' }, departmentId: null }],
      };
      const tx = { user: { findUnique: async () => adminRow, count: async () => 0 } };
      const service = createUsersService({
        prisma: { $transaction: (fn) => fn(tx) },
        auth: {},
        access: { invalidateUser: async () => {} },
      });
      await expect(service.remove({ userId: 'someone-else' }, 'u-admin')).rejects.toThrow(
        /last active admin/,
      );
    });

    it('needs the user.manage permission', async () => {
      const plain = await createUser(prisma, `ud-plain-${run}@example.test`);
      const victim = await createUser(prisma, `ud-v4-${run}@example.test`, { status: 'INVITED' });
      const plainCookie = await sessionCookie(ctx, plain.id);
      const res = await post(ctx.app, `/api/v1/users/${victim.id}/delete`, plainCookie).send({
        confirm: 'delete',
      });
      expect(res.status).toBe(403);
    });
  },
);
