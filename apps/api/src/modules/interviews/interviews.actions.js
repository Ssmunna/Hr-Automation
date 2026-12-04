import { emit } from '../../lib/outbox.js';
import { clock } from '../../lib/time.js';
import { audit } from '../audit/audit.service.js';
import { registerAssignmentBlocker } from '../circulars/assignments.service.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { registerActionType } from '../scheduler/types.js';

// An interviewer who owns a booked interview in the future cannot be taken off the circular.
registerAssignmentBlocker(async (tx, assignment) => {
  if (assignment.role !== 'INTERVIEWER') return null;
  const n = await tx.interview.count({
    where: {
      status: 'BOOKED',
      startsAt: { gt: clock.now() },
      application: { circularId: assignment.circularId },
      slot: { ownerUserId: assignment.userId },
    },
  });
  return n
    ? 'This interviewer has booked interviews coming up. Reschedule or cancel them first.'
    : null;
});

/**
 * At the end time of an interview: BOOKED → COMPLETED, the application moves on, and every panel member who has to
 * give feedback gets a task. A cancelled, rescheduled or already completed interview is left alone.
 */
registerActionType('interview.complete', {
  permission: 'interview.reschedule',
  handler: async (action, { prisma }) => {
    await prisma.$transaction(async (tx) => {
      const id = action.payload.interviewId;
      await tx.$executeRaw`SELECT id FROM interviews WHERE id = ${id}::uuid FOR UPDATE`;
      const i = await tx.interview.findUnique({
        where: { id },
        include: {
          panel: true,
          application: { include: { candidate: true, circular: true } },
        },
      });
      if (!i || i.status !== 'BOOKED') return;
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
      await audit(tx, ctx, {
        action: 'interview.complete',
        entityType: 'Interview',
        entityId: id,
      });
      if (i.round !== 'FIRST') return;
      const expected = i.panel.filter((m) => !m.excusedAt);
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
    });
  },
});
