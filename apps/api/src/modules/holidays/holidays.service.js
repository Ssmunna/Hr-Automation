import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

const iso = (d) => d.toISOString().slice(0, 10);

export function createHolidaysService({ prisma }) {
  return {
    async list(year) {
      const rows = await prisma.holiday.findMany({
        where: { date: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } },
        orderBy: { date: 'asc' },
      });
      return rows.map((h) => ({ date: iso(h.date), name: h.name }));
    },
    add: (ctx, { date, name }) =>
      prisma.$transaction(async (tx) => {
        if (await tx.holiday.findUnique({ where: { date: new Date(date) } }))
          throw new AppError('CONFLICT', 'That date is already a holiday');
        const h = await tx.holiday.create({ data: { date: new Date(date), name } });
        await audit(tx, ctx, {
          action: 'holiday.add',
          entityType: 'Holiday',
          entityId: date,
          after: { name },
        });
        return { date: iso(h.date), name: h.name };
      }),
    remove: (ctx, date) =>
      prisma.$transaction(async (tx) => {
        const h = await tx.holiday.findUnique({ where: { date: new Date(date) } });
        if (!h) throw new AppError('NOT_FOUND', 'Holiday not found');
        await tx.holiday.delete({ where: { date: new Date(date) } });
        await audit(tx, ctx, {
          action: 'holiday.remove',
          entityType: 'Holiday',
          entityId: date,
          before: { name: h.name },
        });
      }),
  };
}
