import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

export function createLocationsService({ prisma }) {
  const find = async (tx, id) => {
    const row = await tx.officeLocation.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw new AppError('NOT_FOUND', 'Location not found');
    return row;
  };
  // A partial unique index allows one default, so the old one is cleared before the new one is written.
  const clearDefault = (tx, exceptId) =>
    tx.officeLocation.updateMany({
      where: { isDefault: true, deletedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
      data: { isDefault: false },
    });

  return {
    list: () =>
      prisma.officeLocation.findMany({
        where: { deletedAt: null },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      }),

    create: (ctx, input) =>
      prisma.$transaction(async (tx) => {
        if (input.isDefault) await clearDefault(tx);
        const row = await tx.officeLocation.create({ data: input });
        await audit(tx, ctx, {
          action: 'location.create',
          entityType: 'OfficeLocation',
          entityId: row.id,
          after: row,
        });
        return row;
      }),

    update: (ctx, id, input) =>
      prisma.$transaction(async (tx) => {
        const before = await find(tx, id);
        if (input.isDefault) await clearDefault(tx, id);
        const after = await tx.officeLocation.update({ where: { id }, data: input });
        await audit(tx, ctx, {
          action: 'location.update',
          entityType: 'OfficeLocation',
          entityId: id,
          before,
          after,
        });
        return after;
      }),

    remove: (ctx, id) =>
      prisma.$transaction(async (tx) => {
        const before = await find(tx, id);
        await tx.officeLocation.update({
          where: { id },
          data: { deletedAt: new Date(), isDefault: false },
        });
        await audit(tx, ctx, {
          action: 'location.delete',
          entityType: 'OfficeLocation',
          entityId: id,
          before,
        });
      }),
  };
}
