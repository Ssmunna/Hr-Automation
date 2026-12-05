import { AppError } from '../../lib/errors.js';
import { pageArgs, meta } from '../../lib/pagination.js';
import { audit } from '../audit/audit.service.js';

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  phone: u.phone,
  status: u.status,
  lastLoginAt: u.lastLoginAt,
  roles: (u.roles ?? []).map((r) => ({
    id: r.id,
    roleId: r.roleId,
    roleKey: r.role?.key,
    departmentId: r.departmentId,
  })),
});

export function createUsersService({ prisma, auth, access }) {
  const getUser = async (tx, id) => {
    const user = await tx.user.findUnique({
      where: { id },
      include: { roles: { include: { role: true } } },
    });
    if (!user) throw new AppError('NOT_FOUND', 'User not found');
    return user;
  };

  return {
    /** Active people for pickers (delegations). Names and emails only. */
    directory: (excludeUserId) =>
      prisma.user.findMany({
        where: { status: 'ACTIVE', id: { not: excludeUserId } },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
      }),

    async list(query) {
      const where = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { email: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        prisma.user.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          include: { roles: { include: { role: true } } },
          ...pageArgs(query),
        }),
        prisma.user.count({ where }),
      ]);
      return { data: rows.map(publicUser), meta: meta(query, total) };
    },

    async get(id) {
      return publicUser(await getUser(prisma, id));
    },

    create: (ctx, input) =>
      prisma.$transaction(async (tx) => {
        if (await tx.user.findUnique({ where: { email: input.email } }))
          throw new AppError('CONFLICT', 'A user with this email already exists');
        const user = await tx.user.create({ data: { ...input, status: 'INVITED' } });
        await auth.issueInvite(tx, user);
        await audit(tx, ctx, {
          action: 'user.create',
          entityType: 'User',
          entityId: user.id,
          after: { email: user.email, name: user.name },
        });
        return publicUser(await getUser(tx, user.id));
      }),

    async update(ctx, id, input) {
      return prisma.$transaction(async (tx) => {
        const before = await getUser(tx, id);
        await tx.user.update({ where: { id }, data: input });
        const after = await getUser(tx, id);
        await audit(tx, ctx, {
          action: 'user.update',
          entityType: 'User',
          entityId: id,
          before: { name: before.name, phone: before.phone },
          after: { name: after.name, phone: after.phone },
        });
        return publicUser(after);
      });
    },

    async grantRole(ctx, id, { roleId, departmentId }) {
      const result = await prisma.$transaction(async (tx) => {
        await getUser(tx, id);
        const role = await tx.role.findUnique({ where: { id: roleId } });
        if (!role) throw new AppError('NOT_FOUND', 'Role not found');
        if (role.scope === 'GLOBAL' && departmentId != null)
          throw new AppError(
            'VALIDATION_FAILED',
            `${role.name} is a global role and cannot be limited to a department`,
          );
        if (
          departmentId != null &&
          !(await tx.department.findFirst({ where: { id: departmentId, deletedAt: null } }))
        )
          throw new AppError('NOT_FOUND', 'Department not found');
        const exists = await tx.userRole.findFirst({
          where: { userId: id, roleId, departmentId: departmentId ?? null },
        });
        if (exists) throw new AppError('CONFLICT', 'The user already has this role');
        const grant = await tx.userRole.create({
          data: { userId: id, roleId, departmentId: departmentId ?? null, grantedById: ctx.userId },
        });
        await audit(tx, ctx, {
          action: 'user.role_granted',
          entityType: 'User',
          entityId: id,
          after: { role: role.key, departmentId: departmentId ?? null },
        });
        return { id: grant.id, roleKey: role.key, departmentId: grant.departmentId };
      });
      await access.invalidateUser(id);
      return result;
    },

    async revokeRole(ctx, id, userRoleId) {
      await prisma.$transaction(async (tx) => {
        const grant = await tx.userRole.findFirst({
          where: { id: userRoleId, userId: id },
          include: { role: true },
        });
        if (!grant) throw new AppError('NOT_FOUND', 'Role assignment not found');
        if (id === ctx.userId && grant.role.key === 'ADMIN')
          throw new AppError('INVALID_STATE', 'You cannot remove your own Admin role');
        await tx.userRole.delete({ where: { id: userRoleId } });
        await audit(tx, ctx, {
          action: 'user.role_revoked',
          entityType: 'User',
          entityId: id,
          before: { role: grant.role.key, departmentId: grant.departmentId },
        });
      });
      await access.invalidateUser(id);
    },

    /**
     * Removes a person for good. Only possible while nothing else points at them: a person who has acted in
     * hiring (circulars, interviews, decisions…) keeps their record and is disabled instead.
     */
    async remove(ctx, id) {
      let removed;
      try {
        removed = await prisma.$transaction(async (tx) => {
          const user = await getUser(tx, id);
          if (id === ctx.userId)
            throw new AppError('INVALID_STATE', 'You cannot delete your own account');
          const isAdmin = user.roles.some((r) => r.role.key === 'ADMIN' && r.departmentId == null);
          if (isAdmin) {
            const others = await tx.user.count({
              where: {
                id: { not: id },
                status: 'ACTIVE',
                roles: { some: { role: { key: 'ADMIN' }, departmentId: null } },
              },
            });
            if (!others)
              throw new AppError(
                'INVALID_STATE',
                'This is the last active admin, so it cannot be deleted',
              );
          }
          await tx.userRole.deleteMany({ where: { userId: id } });
          await tx.session.deleteMany({ where: { userId: id } });
          await tx.userChannelLink.deleteMany({ where: { userId: id } });
          await tx.user.delete({ where: { id } });
          await audit(tx, ctx, {
            action: 'user.delete',
            entityType: 'User',
            entityId: id,
            before: { email: user.email, name: user.name, status: user.status },
          });
          return user;
        });
      } catch (err) {
        if (err.code === 'P2003' || err.code === 'P2014')
          throw new AppError(
            'INVALID_STATE',
            'This person already has history in SAF (circulars, interviews or approvals), so they cannot be deleted. Disable the account instead.',
          );
        throw err;
      }
      await access.invalidateUser(removed.id);
    },

    async disable(ctx, id, reason) {
      await prisma.$transaction(async (tx) => {
        const user = await getUser(tx, id);
        if (id === ctx.userId)
          throw new AppError('INVALID_STATE', 'You cannot disable your own account');
        if (user.status === 'DISABLED')
          throw new AppError('INVALID_STATE', 'The user is already disabled');
        await tx.user.update({ where: { id }, data: { status: 'DISABLED' } });
        await auth.revokeAllSessions(tx, id);
        await audit(tx, ctx, {
          action: 'user.disable',
          entityType: 'User',
          entityId: id,
          before: { status: user.status },
          after: { status: 'DISABLED' },
          reason,
        });
      });
      await access.invalidateUser(id);
    },

    async enable(ctx, id) {
      await prisma.$transaction(async (tx) => {
        const user = await getUser(tx, id);
        if (user.status !== 'DISABLED')
          throw new AppError('INVALID_STATE', 'The user is not disabled');
        // Never activated (no password yet) → back to INVITED with a fresh invite link.
        const status = user.passwordHash ? 'ACTIVE' : 'INVITED';
        await tx.user.update({
          where: { id },
          data: { status, failedLoginCount: 0, lockedUntil: null },
        });
        if (status === 'INVITED') await auth.issueInvite(tx, user);
        await audit(tx, ctx, {
          action: 'user.enable',
          entityType: 'User',
          entityId: id,
          before: { status: 'DISABLED' },
          after: { status },
        });
      });
      await access.invalidateUser(id);
    },

    async resendInvite(ctx, id) {
      await prisma.$transaction(async (tx) => {
        const user = await getUser(tx, id);
        if (user.status !== 'INVITED')
          throw new AppError('INVALID_STATE', 'Only invited users can be sent a new invite');
        await auth.issueInvite(tx, user);
        await audit(tx, ctx, { action: 'user.invite_resent', entityType: 'User', entityId: id });
      });
    },
  };
}
