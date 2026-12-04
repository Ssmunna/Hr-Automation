import { AppError } from '../../lib/errors.js';
import { SETTINGS as DEFAULTS } from '../../../prisma/seed/settings.js';
import { upsertSchedules } from '../../queue/schedules.js';
import { audit } from '../audit/audit.service.js';
import { SETTINGS_REGISTRY } from './settings.registry.js';

export function createSettingsService({ prisma, queues }) {
  const view = (key, value, updatedAt) => {
    const { schema: _schema, ...meta } = SETTINGS_REGISTRY[key];
    return { key, value, default: DEFAULTS[key], isDefault: updatedAt == null, updatedAt, ...meta };
  };
  return {
    async list() {
      const rows = new Map((await prisma.setting.findMany()).map((r) => [r.key, r]));
      return Object.keys(SETTINGS_REGISTRY).map((key) =>
        view(key, rows.get(key)?.value ?? DEFAULTS[key], rows.get(key)?.updatedAt ?? null),
      );
    },

    async set(ctx, key, value) {
      const entry = SETTINGS_REGISTRY[key];
      if (!entry) throw new AppError('NOT_FOUND', `Unknown setting ${key}`);
      const parsed = entry.schema.safeParse(value);
      if (!parsed.success)
        throw new AppError(
          'VALIDATION_FAILED',
          parsed.error.issues[0].message,
          parsed.error.issues.map((i) => ({
            path: ['value', ...i.path].join('.'),
            message: i.message,
          })),
        );
      const result = await prisma.$transaction(async (tx) => {
        const before = await tx.setting.findUnique({ where: { key } });
        const row = await tx.setting.upsert({
          where: { key },
          update: { value: parsed.data, updatedById: ctx.userId },
          create: { key, value: parsed.data, updatedById: ctx.userId },
        });
        await audit(tx, ctx, {
          action: 'setting.update',
          entityType: 'Setting',
          entityId: key,
          before: { value: before?.value ?? DEFAULTS[key] },
          after: { value: row.value },
        });
        return view(key, row.value, row.updatedAt);
      });
      // Schedules are built from settings: a changed time takes effect at once, without a restart.
      if (entry.reschedules && queues) await upsertSchedules({ queues, prisma });
      return result;
    },
  };
}
