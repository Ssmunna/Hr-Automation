import { emit } from '../../lib/outbox.js';
import { clock } from '../../lib/time.js';
import { audit } from '../audit/audit.service.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';

/**
 * BOOKED → COMPLETED, the application moves on, and every panel member who has to give feedback gets a task.
 * Safe to call twice and from inside a transaction that already holds the interview row lock. Returns true when it acted.
 */
export async function completeInterview(tx, id) {
  const i = await tx.interview.findUnique({
    where: { id },
    include: { panel: true, application: { include: { candidate: true, circular: true } } },
  });
  if (!i || i.status !== 'BOOKED') return false;
  const ctx = { actorType: 'SYSTEM' };
  await tx.interview.update({
    where: { id },
    data: { status: 'COMPLETED', completedAt: clock.now() },
  });
  await transition(
    tx,
    ctx,
    i.applicationId,
    i.round === 'FIRST' ? 'INTERVIEWED' : 'CEO_DECISION_PENDING',
    {
      from: [i.round === 'FIRST' ? 'INTERVIEW_BOOKED' : 'FINAL_BOOKED'],
      meta: { interviewId: id },
    },
  );
  await audit(tx, ctx, { action: 'interview.complete', entityType: 'Interview', entityId: id });
  if (i.round !== 'FIRST') return true;
  // Someone who already gave feedback before the interview was marked complete needs no task.
  const given = new Set(
    (
      await tx.interviewFeedback.findMany({
        where: { interviewId: id },
        select: { reviewerUserId: true },
      })
    ).map((f) => f.reviewerUserId),
  );
  const expected = i.panel.filter((m) => !m.excusedAt && !given.has(m.userId));
  for (const m of expected)
    await reminders.open(tx, {
      kind: 'feedback.submit',
      entityType: 'Interview',
      entityId: id,
      recipientUserId: m.userId,
      title: `Give feedback: ${i.application.candidate.fullName} (${i.application.circular.title})`,
      actionUrl: `/app/interviews/${id}/feedback`,
    });
  await emit(
    tx,
    'interview.feedback_requested',
    { entityType: 'Interview', entityId: id },
    {
      candidate: { name: i.application.candidate.fullName },
      circularTitle: i.application.circular.title,
      actionUrl: `/app/interviews/${id}/feedback`,
      panelUserIds: expected.map((m) => m.userId),
    },
  );
  return true;
}
