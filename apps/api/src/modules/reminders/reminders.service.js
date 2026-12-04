import { calendarRules } from '../../lib/settings.js';
import { clock, dhakaDate, isWorkingDay, startOfDhakaDay } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { audit } from '../audit/audit.service.js';

/** Business services call open/close inside their own transaction. */
export const reminders = {
  /** A second open() for the same (kind, entity, recipient) is a no-op: the partial unique index ignores it. */
  async open(
    tx,
    { kind, entityType, entityId, recipientUserId, title, actionUrl, escalateAfter = 3 },
  ) {
    await tx.reminder.createMany({
      data: [
        {
          kind,
          entityType,
          entityId: String(entityId),
          recipientUserId,
          title,
          actionUrl,
          escalateAfter,
          dueFrom: clock.now(),
        },
      ],
      skipDuplicates: true,
    });
  },

  async close(tx, { kind, entityType, entityId, recipientUserId }) {
    const { count } = await tx.reminder.updateMany({
      where: {
        status: 'ACTIVE',
        entityType,
        entityId: String(entityId),
        ...(kind ? { kind } : {}),
        ...(recipientUserId ? { recipientUserId } : {}),
      },
      data: { status: 'DONE', completedAt: clock.now() },
    });
    return count;
  },
};

export function createRemindersService({ prisma }) {
  return {
    listMine: (userId) =>
      prisma.reminder.findMany({
        where: { recipientUserId: userId, status: 'ACTIVE' },
        orderBy: { dueFrom: 'asc' },
      }),

    /**
     * Daily digest, run at 10:00 Dhaka time. The claim (remind_count + 1, last_reminded_on = today) is one UPDATE,
     * so running the job twice on the same day sends nothing the second time. Reminders created today start tomorrow.
     */
    async digest() {
      const today = dhakaDate();
      if (!isWorkingDay(today, await calendarRules(prisma))) return { skipped: 'non-working day' };
      const before = startOfDhakaDay(today);

      return prisma.$transaction(async (tx) => {
        const claimed = await tx.$queryRaw`
          UPDATE reminders
             SET remind_count = remind_count + 1, last_reminded_on = ${today}::date
           WHERE status = 'ACTIVE' AND due_from < ${before}
             AND (last_reminded_on IS NULL OR last_reminded_on < ${today}::date)
          RETURNING id, kind, recipient_user_id AS "recipientUserId", title, action_url AS "actionUrl",
                    remind_count AS "remindCount", escalate_after AS "escalateAfter", escalated_at AS "escalatedAt"`;

        const byUser = new Map();
        for (const r of claimed)
          byUser.set(r.recipientUserId, [...(byUser.get(r.recipientUserId) ?? []), r]);
        for (const [userId, items] of byUser) {
          await emit(
            tx,
            'reminder.digest',
            { entityType: 'User', entityId: userId },
            {
              userId,
              date: today,
              items: items.map(({ title, actionUrl, remindCount }) => ({
                title,
                actionUrl,
                remindCount,
              })),
            },
          );
        }

        // Ignored long enough: HR hears about it once (the CEO's items go to HR as an FYI).
        const overdue = claimed.filter(
          (r) => r.escalateAfter != null && r.remindCount >= r.escalateAfter && !r.escalatedAt,
        );
        for (const r of overdue) {
          await tx.reminder.update({ where: { id: r.id }, data: { escalatedAt: clock.now() } });
          await emit(
            tx,
            'reminder.escalated',
            { entityType: 'Reminder', entityId: r.id },
            {
              reminderId: r.id,
              kind: r.kind,
              title: r.title,
              actionUrl: r.actionUrl,
              recipientUserId: r.recipientUserId,
              daysIgnored: r.remindCount,
            },
          );
          await audit(tx, null, {
            action: 'reminder.escalated',
            entityType: 'Reminder',
            entityId: r.id,
          });
        }
        return { users: byUser.size, items: claimed.length, escalated: overdue.length };
      });
    },
  };
}
