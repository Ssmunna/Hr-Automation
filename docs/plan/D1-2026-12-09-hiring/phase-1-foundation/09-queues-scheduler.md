# D1 · P1 · 09 Queues, Scheduled Actions and Cron Jobs

## 1. Principles

1. **Postgres is the source of truth; Redis is the engine.** Every job can be rebuilt from Postgres. Losing Redis delays work but loses nothing.
2. **Every processor is idempotent.** It re-reads the row, checks status, and does nothing if the work is already done. Job ids are deterministic (row ids or `key:date`), so duplicates collapse in BullMQ.
3. **Every business effect is audited.** Jobs write `audit_logs` with `actor_type = SYSTEM` and the job id in `request_id`.
4. **Schedules come from settings.** Changing "attendance day" in the admin UI reschedules the repeatable job immediately (`upsertJobScheduler`).
5. **One worker process** (PM2 fork) runs all queues with per-queue concurrency. Crons therefore never run twice, and BullMQ job schedulers also dedupe.

## 2. Queues

| Queue | Job types | Concurrency | Attempts / backoff | Limiter |
|---|---|---|---|---|
| `outbox` | `relay` (repeatable every 2 s + nudged after commits) | 1 | 3 / fixed 5 s | — |
| `notifications` | `dispatch` (fan out an event), `send` (one notification) | 10 | `send`: 5 / exponential 60 s | per channel: email 2/s, WhatsApp 20/s, Telegram 25/s (separate group keys) |
| `scheduled-actions` | `execute` (jobId = action id), `reconcile` (every 5 min) | 5 | 5 / exponential 120 s | — |
| `reminders` | `digest` (daily), `escalate` (inside digest) | 2 | 3 / exponential 300 s | — |
| `integrations` | `gmail.poll` (5 min, D1), `kpi.pull` (D2), `attendance.import` (D2), `whatsapp.status` (webhook processing) | 2 | 3 / exponential 300 s | — |
| `documents` | `payslip.pdf`, `bank_sheet.xlsx`, `export.csv`, `idcard.zip` | 2 (Chrome memory) | 3 / exponential 60 s | — |
| `payroll` | `compute` (D2) | 1 | 1 (fails loudly; HR re-runs) | — |
| `maintenance` | `tokens.cleanup`, `idempotency.cleanup`, `sessions.cleanup`, `candidates.anonymize`, `outbox.prune` | 1 | 3 | — |

Default job options: `removeOnComplete: { age: 7 days }`, `removeOnFail: { age: 30 days }`. Failed jobs stay inspectable in bull-board (`/api/v1/admin/queues`, `job.monitor`).

## 3. Scheduled actions (delayed business actions)

Used for: send offer (10 h), send rejection (20–48 h random), send bank sheet (10th), send pay slips (bank + 5 h), expire offer (3 days), and anything else that must be holdable.

```mermaid
stateDiagram-v2
  [*] --> PENDING: schedule()
  PENDING --> ENQUEUED: BullMQ delayed job added (jobId = id)
  ENQUEUED --> RUNNING: delay elapsed, processor claims row
  RUNNING --> DONE: effect applied + event emitted
  RUNNING --> ENQUEUED: retryable error (attempt++)
  RUNNING --> FAILED: attempts exhausted / permanent error → alert
  PENDING --> ON_HOLD: hold(reason)
  ENQUEUED --> ON_HOLD: hold(reason) – job removed
  ON_HOLD --> ENQUEUED: resume (new runAt if past → now)
  PENDING --> CANCELLED: cancel(reason)
  ENQUEUED --> CANCELLED: cancel(reason) – job removed
  ON_HOLD --> CANCELLED
  ENQUEUED --> RUNNING: run-now
```

API (`scheduler.service.js`):
```js
schedule(tx, { type, entityType, entityId, runAt, payload, idempotencyKey })   // upsert by idempotencyKey; enqueue after commit
hold(ctx, id, reason)  resume(ctx, id)  cancel(ctx, id, reason)  runNow(ctx, id)
```

Processor (`scheduled-actions:execute`):
```js
export async function execute(job) {
  const claimed = await prisma.scheduledAction.updateMany({
    where: { id: job.id, status: 'ENQUEUED', runAt: { lte: new Date(Date.now() + 1000) } },
    data: { status: 'RUNNING', attemptCount: { increment: 1 } },
  });
  if (claimed.count === 0) return 'skipped';          // held, cancelled, done, or early
  const action = await prisma.scheduledAction.findUnique({ where: { id: job.id } });
  try {
    await handlers[action.type](action);              // handler checks business state again (e.g. offer still SUBMITTED)
    await prisma.scheduledAction.update({ where: { id: action.id }, data: { status: 'DONE', executedAt: new Date() } });
  } catch (err) {
    const permanent = err instanceof PermanentError || job.attemptsMade + 1 >= job.opts.attempts;
    await prisma.scheduledAction.update({
      where: { id: action.id },
      data: { status: permanent ? 'FAILED' : 'ENQUEUED', lastError: String(err.message).slice(0, 2000) },
    });
    if (permanent) { await alertAdmin(action, err); return 'failed'; }
    throw err;                                        // BullMQ retries with backoff
  }
}
```

**Reconciler** (every 5 min) catches anything Redis lost or that was scheduled while Redis was down:
- `PENDING` rows → enqueue.
- `ENQUEUED` rows whose `run_at` passed more than 2 minutes ago and whose BullMQ job is missing → re-enqueue with the same jobId.
- `RUNNING` rows older than 15 minutes (worker crashed mid-run) → back to `ENQUEUED`. Handlers must tolerate re-runs; each one's effect is guarded by a unique key such as the notification dedupe key or the bank sheet's sent flag.

## 4. Cron jobs (BullMQ job schedulers)

All times are Asia/Dhaka (`tz` option); all are editable in Settings.

| Job | Default schedule | Release | Notes |
|---|---|---|---|
| `outbox.relay` | every 2 s | D1 | Also triggered right after commits |
| `scheduled-actions.reconcile` | every 5 min | D1 | — |
| `reminders.digest` | 10:00 daily | D1 | Skips weekend days and holidays inside the job (cron fires daily so setting changes need no reschedule) |
| `maintenance.*` | 03:00 daily | D1 | Token/session/idempotency cleanup; outbox rows older than 30 days pruned |
| `candidates.anonymize` | 03:30 daily | D1 | Rejected/withdrawn > `retention.candidate_months` (12) |
| `gmail.poll` | every 5 min | D1 | `jobs@` intake |
| `interview.booking_reminders` | hourly | D1 | Invited but not booked after 48 h |
| `payroll.monthly_start` | day `payroll.attendance_day` (2) 10:00 | D2 | Creates the run, pulls KPI, asks HR for the attendance upload or imports it via API |
| `bank_sheet.schedule` | on payroll approval (event-driven) | D2 | Computes send date: day `bank.send_day` (10) at `bank.send_time` (10:00); weekend/holiday → previous working day; if already past → `bank_sheet.send_now_required` |
| Backups | 02:00 daily | D1 | OS cron (`/etc/cron.d/saf-backup`), not BullMQ, so backups run even if the app is down |

Working-day helper (`lib/time.js`), used by digest, bank date and any "N working days" rule:

```js
export function previousWorkingDay(date, { weekendDays, holidays }) {
  let d = date;
  while (weekendDays.includes(d.getDay()) || holidays.has(toISODate(d))) d = addDays(d, -1);
  return d;
}
```

## 5. Idempotency summary

| Risk | Guard |
|---|---|
| Outbox row relayed twice | Job id = outbox id; dispatch inserts notifications with unique `dedupe_key` |
| Notification job retried after the provider accepted it | `send` re-reads status and exits if SENT. The rare double send when the provider times out but did deliver is accepted for email; for the bank email the handler checks `bank_sheets.sent_at` inside a row lock (D2) |
| Scheduled action executed twice | Atomic claim `ENQUEUED → RUNNING`; handler re-checks business state |
| Same action scheduled twice | Unique `idempotency_key` (e.g. `offer.send:<offerId>`) |
| Same reminder opened twice | Partial unique `ux_reminders_active` |
| Digest sent twice in a day | `last_reminded_on = today` check in the same UPDATE |
| User double-clicks "Approve" | `Idempotency-Key` header + state check (`INVALID_STATE` if already approved) |

## 6. Monitoring

- `GET /api/v1/health` reports DB, Redis, MinIO, the oldest pending outbox age, the oldest overdue scheduled action, and failed jobs in the last 24 h.
- Admin dashboard tiles: failed notifications today, failed/overdue scheduled actions, last successful Gmail poll / KPI pull / backup.
- `integration.failed` and `scheduled_action.failed` alerts go to Admin by email and in-app, throttled to one per cause per hour.
- An external uptime monitor (free tier) pings `/api/v1/health` every 5 minutes.
