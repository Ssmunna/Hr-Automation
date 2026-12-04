import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie } from './helpers/app.js';
import { clock } from '../src/lib/time.js';
import { reminders, createRemindersService } from '../src/modules/reminders/reminders.service.js';

// Fixed dates (Dhaka, weekend Fri+Sat, 16 Dec Victory Day): Sun 6, Mon 7, Tue 8, Wed 9, Thu 10, Fri 11, Wed 16 Dec 2026.
const at = (day) => new Date(`2026-12-${day}T10:00:00+06:00`);

describe.skipIf(!hasDb)('reminders and digest (RM-01 … RM-05)', () => {
  const ctx = makeApp();
  const { prisma } = ctx;
  const service = createRemindersService({ prisma });
  let user;
  let lastOutbox = 0n;

  const open = (entityId, over = {}) =>
    prisma.$transaction((tx) =>
      reminders.open(tx, {
        kind: 'test.act',
        entityType: 'Test',
        entityId,
        recipientUserId: user.id,
        title: `Task ${entityId}`,
        actionUrl: `/app/t/${entityId}`,
        ...over,
      }),
    );
  // Other test files create reminders in the same database at the same time, so everything is judged for this user only.
  const events = async (key) =>
    (
      await prisma.outboxEvent.findMany({
        where: { eventKey: key, id: { gt: lastOutbox } },
        orderBy: { id: 'asc' },
      })
    ).filter((e) => (e.payload.userId ?? e.payload.recipientUserId) === user.id);
  /** Runs the digest and reports what it did for this user. */
  const digest = async () => {
    const before = (await prisma.outboxEvent.aggregate({ _max: { id: true } }))._max.id ?? 0n;
    const result = await service.digest();
    if (result.skipped) return result;
    const mine = (key) =>
      prisma.outboxEvent
        .findMany({ where: { eventKey: key, id: { gt: before } } })
        .then((rows) =>
          rows.filter((e) => (e.payload.userId ?? e.payload.recipientUserId) === user.id),
        );
    const [digests, escalations] = await Promise.all([
      mine('reminder.digest'),
      mine('reminder.escalated'),
    ]);
    return {
      items: digests.reduce((n, d) => n + d.payload.items.length, 0),
      digests: digests.length,
      escalated: escalations.length,
    };
  };

  beforeEach(async () => {
    user = await createUser(prisma, 'rm-user@example.test');
    await prisma.reminder.updateMany({
      where: { status: 'ACTIVE' },
      data: { status: 'CANCELLED' },
    });
    lastOutbox = (await prisma.outboxEvent.aggregate({ _max: { id: true } }))._max.id ?? 0n;
  });
  afterEach(() => clock.reset());
  afterAll(() => prisma.$disconnect());

  it('RM-01: one digest per user listing all 4 items; remind_count + 1 each', async () => {
    clock.freeze(at('06'));
    for (const n of ['a', 'b', 'c', 'd']) await open(n);
    clock.freeze(at('07'));
    expect(await digest()).toMatchObject({ digests: 1, items: 4, escalated: 0 });
    const [sent] = await events('reminder.digest');
    expect(sent.payload.items).toHaveLength(4);
    expect(sent.payload.userId).toBe(user.id);
    const rows = await prisma.reminder.findMany({
      where: { recipientUserId: user.id, status: 'ACTIVE' },
    });
    expect(rows.every((r) => r.remindCount === 1)).toBe(true);
  });

  it('a reminder created today waits for the next working day', async () => {
    clock.freeze(at('07'));
    await open('today');
    expect((await digest()).items).toBe(0);
    clock.freeze(at('08'));
    expect((await digest()).items).toBe(1);
  });

  it('RM-02: running the digest twice on one day sends nothing the second time', async () => {
    clock.freeze(at('06'));
    await open('a');
    clock.freeze(at('07'));
    expect((await digest()).items).toBe(1);
    expect((await digest()).items).toBe(0);
    expect(await events('reminder.digest')).toHaveLength(1);
  });

  it('RM-03: nothing is sent on a weekend day or a holiday', async () => {
    clock.freeze(at('06'));
    await open('a');
    clock.freeze(at('11')); // Friday
    expect(await digest()).toEqual({ skipped: 'non-working day' });
    clock.freeze(at('16')); // Victory Day
    expect(await digest()).toEqual({ skipped: 'non-working day' });
    expect(await events('reminder.digest')).toHaveLength(0);
  });

  it('RM-04: ignored for 3 working days → exactly one escalation to HR, not repeated on day 4', async () => {
    clock.freeze(at('06'));
    await open('esc');
    for (const day of ['07', '08']) {
      clock.freeze(at(day));
      expect((await digest()).escalated).toBe(0);
    }
    clock.freeze(at('09'));
    expect((await digest()).escalated).toBe(1);
    clock.freeze(at('10'));
    expect((await digest()).escalated).toBe(0);
    const esc = await events('reminder.escalated');
    expect(esc).toHaveLength(1);
    expect(esc[0].payload).toMatchObject({
      kind: 'test.act',
      recipientUserId: user.id,
      daysIgnored: 3,
    });
  });

  it('a reminder with escalateAfter = null never escalates', async () => {
    clock.freeze(at('06'));
    await open('never', { escalateAfter: null });
    for (const day of ['07', '08', '09', '10']) {
      clock.freeze(at(day));
      await digest();
    }
    expect(await events('reminder.escalated')).toHaveLength(0);
  });

  it('RM-05: opening the same reminder twice leaves one ACTIVE row; close completes it', async () => {
    const id = randomUUID();
    await open(id);
    await open(id);
    expect(await prisma.reminder.count({ where: { entityId: id, status: 'ACTIVE' } })).toBe(1);
    expect(
      await prisma.$transaction((tx) =>
        reminders.close(tx, { kind: 'test.act', entityType: 'Test', entityId: id }),
      ),
    ).toBe(1);
    expect(await prisma.reminder.count({ where: { entityId: id, status: 'ACTIVE' } })).toBe(0);
    await open(id); // may be opened again after it was closed
    expect(await prisma.reminder.count({ where: { entityId: id, status: 'ACTIVE' } })).toBe(1);
  });

  it('GET /tasks/mine lists only my active reminders', async () => {
    await open('mine');
    const other = await createUser(prisma, 'rm-other@example.test');
    await prisma.$transaction((tx) =>
      reminders.open(tx, {
        kind: 'test.act',
        entityType: 'Test',
        entityId: 'theirs',
        recipientUserId: other.id,
        title: 'Theirs',
        actionUrl: '/x',
      }),
    );
    const res = await request(ctx.app)
      .get('/api/v1/tasks/mine')
      .set('Cookie', await sessionCookie(ctx, user.id));
    expect(res.body.data.flatMap((g) => g.items.map((r) => r.title))).toEqual(['Task mine']);
  });
});
