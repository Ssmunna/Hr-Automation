import { SETTINGS as DEFAULTS } from '../../prisma/seed/settings.js';

/** Reads one setting; the seeded default applies while the row is missing. */
export async function getSetting(prisma, key) {
  const row = await prisma.setting.findUnique({ where: { key } });
  return row ? row.value : DEFAULTS[key];
}

export async function calendarRules(prisma) {
  const [weekendDays, holidays] = await Promise.all([
    getSetting(prisma, 'calendar.weekend_days'),
    prisma.holiday.findMany({ select: { date: true } }),
  ]);
  return { weekendDays, holidays: new Set(holidays.map((h) => h.date.toISOString().slice(0, 10))) };
}
