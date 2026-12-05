import { getSetting } from '../lib/settings.js';

const TZ = 'Asia/Dhaka';

/** Repeatable jobs. Calling it again with changed settings updates them in place (upsertJobScheduler). */
export async function upsertSchedules({ queues, prisma }) {
  const digest = await getSetting(prisma, 'reminders.digest_time');
  const [h, m] = digest.split(':').map(Number);
  // "job ID already exists" means this schedule's next run is already queued (a second registration at the
  // same moment): nothing is missing, so it is not an error. Anything else still is.
  const q = (name) => ({
    upsertJobScheduler: async (...args) => {
      try {
        await queues.raw.get(name).upsertJobScheduler(...args);
      } catch (err) {
        if (!/job ID already exists/i.test(err.message)) throw err;
      }
    },
  });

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
  // Interview jobs (H-13). Hourly at different minutes so they never run together.
  await q('reminders').upsertJobScheduler(
    'interview-booking-reminders',
    { pattern: '0 * * * *', tz: TZ },
    { name: 'interview.booking_reminders' },
  );
  await q('reminders').upsertJobScheduler(
    'interview-upcoming',
    { pattern: '5 * * * *', tz: TZ },
    { name: 'interview.upcoming' },
  );
  await q('reminders').upsertJobScheduler(
    'interview-expire-invitations',
    { pattern: '10 * * * *', tz: TZ },
    { name: 'interview.expire_invitations' },
  );
  await q('reminders').upsertJobScheduler(
    'interview-complete-sweep',
    { every: 15 * 60 * 1000 },
    { name: 'interview.complete_sweep' },
  );
  // A circular closes at the end of its deadline day (23:59 Dhaka), so shortly after midnight.
  await q('maintenance').upsertJobScheduler(
    'circulars-close-expired',
    { pattern: '5 0 * * *', tz: TZ },
    { name: 'circulars.close_expired' },
  );
  await q('maintenance').upsertJobScheduler(
    'candidates-anonymize',
    { pattern: '30 3 * * *', tz: TZ },
    { name: 'candidates.anonymize' },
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
