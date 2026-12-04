import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

// Admin must always be able to manage users and roles, or nobody could repair a bad edit.
const ADMIN_LOCKED = ['user.manage', 'role.manage'];

export function createRolesService({ prisma, access }) {
  return {
    async list() {
      const [roles, permissions] = await Promise.all([
        prisma.role.findMany({
          orderBy: { id: 'asc' },
          include: { permissions: { include: { permission: true } } },
        }),
        prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { key: 'asc' }] }),
      ]);
      return {
        roles: roles.map((r) => ({
          id: r.id,
          key: r.key,
          name: r.name,
          scope: r.scope,
          isSystem: r.isSystem,
          description: r.description,
          permissionKeys: r.permissions.map((p) => p.permission.key).sort(),
        })),
        permissions,
      };
    },

    async setPermissions(ctx, roleId, keys) {
      const result = await prisma.$transaction(async (tx) => {
        const role = await tx.role.findUnique({
          where: { id: roleId },
          include: { permissions: { include: { permission: true } } },
        });
        if (!role) throw new AppError('NOT_FOUND', 'Role not found');
        const unique = [...new Set(keys)];
        const perms = await tx.permission.findMany({ where: { key: { in: unique } } });
        const unknown = unique.filter((k) => !perms.some((p) => p.key === k));
        if (unknown.length)
          throw new AppError('VALIDATION_FAILED', `Unknown permissions: ${unknown.join(', ')}`);
        if (role.key === 'ADMIN' && ADMIN_LOCKED.some((k) => !unique.includes(k))) {
          throw new AppError('INVALID_STATE', 'Admin must keep user.manage and role.manage');
        }
        const before = role.permissions.map((p) => p.permission.key).sort();
        await tx.rolePermission.deleteMany({ where: { roleId } });
        await tx.rolePermission.createMany({
          data: perms.map((p) => ({ roleId, permissionId: p.id })),
        });
        await audit(tx, ctx, {
          action: 'role.permissions_changed',
          entityType: 'Role',
          entityId: roleId,
          before: { permissionKeys: before },
          after: { permissionKeys: unique.sort() },
        });
        return { id: roleId, permissionKeys: unique };
      });
      await access.invalidateAll();
      return result;
    },
  };
}
