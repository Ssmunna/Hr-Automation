import { clock } from '../../lib/time.js';
import { registerAssignmentBlocker } from '../circulars/assignments.service.js';
import { registerActionType } from '../scheduler/types.js';
import { completeInterview } from './lifecycle.js';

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

/** At the end time of an interview. A cancelled, rescheduled or already completed interview is left alone. */
registerActionType('interview.complete', {
  permission: 'interview.reschedule',
  handler: async (action, { prisma }) => {
    await prisma.$transaction(async (tx) => {
      const id = action.payload.interviewId;
      await tx.$executeRaw`SELECT id FROM interviews WHERE id = ${id}::uuid FOR UPDATE`;
      await completeInterview(tx, id);
    });
  },
});
