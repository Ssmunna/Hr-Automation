import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

export function createDepartmentsService({ prisma }) {
  const find = async (tx, id) => {
    const row = await tx.department.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw new AppError('NOT_FOUND', 'Department not found');
    return row;
  };
  return {
    list: () =>
      prisma.department.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } }),

    create: (ctx, input) =>
      prisma.$transaction(async (tx) => {
        if (await tx.department.findUnique({ where: { code: input.code } })) {
          throw new AppError('CONFLICT', `Department code ${input.code} already exists`);
        }
        const dept = await tx.department.create({ data: input });
        await audit(tx, ctx, {
          action: 'department.create',
          entityType: 'Department',
          entityId: dept.id,
          after: dept,
        });
        return dept;
      }),

    update: (ctx, id, input) =>
      prisma.$transaction(async (tx) => {
        const before = await find(tx, id);
        if (
          input.code &&
          input.code !== before.code &&
          (await tx.department.findUnique({ where: { code: input.code } }))
        ) {
          throw new AppError('CONFLICT', `Department code ${input.code} already exists`);
        }
        const after = await tx.department.update({ where: { id }, data: input });
        await audit(tx, ctx, {
          action: 'department.update',
          entityType: 'Department',
          entityId: id,
          before,
          after,
        });
        return after;
      }),

    // Later phases also refuse while open circulars or active employees use the department.
    remove: (ctx, id) =>
      prisma.$transaction(async (tx) => {
        const before = await find(tx, id);
        if (await tx.userRole.count({ where: { departmentId: id } })) {
          throw new AppError('INVALID_STATE', 'Remove the roles granted in this department first');
        }
        const after = await tx.department.update({
          where: { id },
          data: { isActive: false, deletedAt: new Date() },
        });
        await audit(tx, ctx, {
          action: 'department.delete',
          entityType: 'Department',
          entityId: id,
          before,
          after,
        });
      }),
  };
}
