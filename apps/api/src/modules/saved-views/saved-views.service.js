import { AppError } from '../../lib/errors.js';

// Which filter keys each list page accepts. Anything else is dropped on save, so a stale or invented key never reaches a query.
const PAGES = {
  applications: {
    keys: ['circularId', 'status', 'q', 'source', 'sorterId', 'sort'],
    dynamic: /^a\.[a-z][a-z0-9_]{1,59}(\.(gte|lte))?$/,
  },
};

export function cleanFilters(pageKey, filters) {
  const page = PAGES[pageKey];
  if (!page)
    throw new AppError('VALIDATION_FAILED', `Unknown page "${pageKey}"`, [
      { path: 'pageKey', message: 'Unknown page' },
    ]);
  const out = {};
  for (const [k, v] of Object.entries(filters ?? {})) {
    if (
      (page.keys.includes(k) || page.dynamic.test(k)) &&
      v !== undefined &&
      v !== null &&
      v !== ''
    )
      out[k] = v;
  }
  return out;
}

export function createSavedViewsService({ prisma }) {
  const own = async (tx, userId, id) => {
    const v = await tx.savedView.findFirst({ where: { id, userId } });
    if (!v) throw new AppError('NOT_FOUND', 'Saved view not found');
    return v;
  };
  const view = (v) => ({
    id: v.id,
    pageKey: v.pageKey,
    name: v.name,
    filters: v.filters,
    isDefault: v.isDefault,
  });
  const clearDefault = (tx, userId, pageKey, exceptId) =>
    tx.savedView.updateMany({
      where: { userId, pageKey, isDefault: true, ...(exceptId ? { id: { not: exceptId } } : {}) },
      data: { isDefault: false },
    });
  const nameTaken = () =>
    new AppError('CONFLICT', 'You already have a saved view with this name', [
      { path: 'name', message: 'Choose another name' },
    ]);

  return {
    list: async (userId, pageKey) =>
      (
        await prisma.savedView.findMany({
          where: { userId, pageKey },
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        })
      ).map(view),

    create: (userId, { pageKey, name, filters, isDefault }) =>
      prisma.$transaction(async (tx) => {
        const clean = cleanFilters(pageKey, filters);
        if (isDefault) await clearDefault(tx, userId, pageKey);
        try {
          return view(
            await tx.savedView.create({
              data: { userId, pageKey, name, filters: clean, isDefault: Boolean(isDefault) },
            }),
          );
        } catch (e) {
          throw e.code === 'P2002' ? nameTaken() : e;
        }
      }),

    update: (userId, id, input) =>
      prisma.$transaction(async (tx) => {
        const v = await own(tx, userId, id);
        if (input.isDefault) await clearDefault(tx, userId, v.pageKey, id);
        try {
          return view(
            await tx.savedView.update({
              where: { id },
              data: {
                ...(input.name ? { name: input.name } : {}),
                ...(input.filters ? { filters: cleanFilters(v.pageKey, input.filters) } : {}),
                ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
              },
            }),
          );
        } catch (e) {
          throw e.code === 'P2002' ? nameTaken() : e;
        }
      }),

    remove: async (userId, id) => {
      await own(prisma, userId, id);
      await prisma.savedView.delete({ where: { id } });
    },
  };
}
