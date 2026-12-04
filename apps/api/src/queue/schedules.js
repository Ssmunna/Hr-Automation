import { getSetting } from '../lib/settings.js';

const TZ = 'Asia/Dhaka';

/** Repeatable jobs. Calling it again with changed settings updates them in place (upsertJobScheduler). */
export async function upsertSchedules({ queues, prisma }) {
  const digest = await getSetting(prisma, 'reminders.digest_time');
  const [h, m] = digest.split(':').map(Number);
  const q = (name) => queues.raw.get(name);

  await q('outbox').upsertJobScheduler('outbox-relay', { every: 2000 }, { name: 'relay' });
  await q('scheduled-actions').upsertJobScheduler(
    'scheduled-actions-reconcile',
    { every: 5 * 60 * 1000 },
    { name: 'reconcile' },
  );
  await q('notifications').upsertJobScheduler(
    'notifications-reconcile',
    { every: 5 * 60 * 1000 },
    { name: 'reconcile' },
  );
  // Fires every day; the job itself skips weekend days and holidays, so those settings need no reschedule.
  await q('reminders').upsertJobScheduler(
    'reminders-digest',
    { pattern: `${m} ${h} * * *`, tz: TZ },
    { name: 'digest' },
  );
  await q('maintenance').upsertJobScheduler(
    'maintenance-tokens',
    { pattern: '0 3 * * *', tz: TZ },
    { name: 'tokens.cleanup' },
  );
  await q('maintenance').upsertJobScheduler(
    'maintenance-sessions',
    { pattern: '5 3 * * *', tz: TZ },
    { name: 'sessions.cleanup' },
  );
  await q('maintenance').upsertJobScheduler(
    'maintenance-idempotency',
    { pattern: '10 3 * * *', tz: TZ },
    { name: 'idempotency.cleanup' },
  );
  await q('maintenance').upsertJobScheduler(
    'maintenance-outbox',
    { pattern: '15 3 * * *', tz: TZ },
    { name: 'outbox.prune' },
  );
}
