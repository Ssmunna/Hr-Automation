import { emit } from '../../lib/outbox.js';
import { clock } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { issueToken } from '../../lib/tokens.js';

const DAY_MS = 24 * 3600 * 1000;

/**
 * Invites one application to book an interview round: the invitation row, its booking token (same link is used to
 * book, change and cancel until it expires) and the `interview.invited` event. In the caller's transaction;
 * the caller moves the application's status.
 */
export async function inviteToBook(tx, ctx, { application, candidate, circular, round = 'FIRST' }) {
  const now = clock.now();
  const days = await getSetting(tx, 'hiring.booking_window_days');
  const expiresAt = new Date(now.getTime() + days * DAY_MS);
  const invitation = await tx.interviewInvitation.create({
    data: {
      applicationId: application.id,
      round,
      invitedAt: now,
      expiresAt,
      createdById: ctx?.userId ?? null,
    },
  });
  const token = await issueToken(tx, {
    purpose: 'INTERVIEW_BOOKING',
    subjectType: 'INVITATION',
    subjectId: invitation.id,
    ttlMs: days * DAY_MS,
    maxUses: 0,
  });
  const row = await tx.actionToken.findFirstOrThrow({
    where: { purpose: 'INTERVIEW_BOOKING', subjectType: 'INVITATION', subjectId: invitation.id },
    select: { id: true },
  });
  await tx.interviewInvitation.update({ where: { id: invitation.id }, data: { tokenId: row.id } });
  await emit(
    tx,
    round === 'FIRST' ? 'interview.invited' : 'final_interview.invited',
    { entityType: 'Application', entityId: application.id },
    {
      candidate: {
        id: candidate.id,
        name: candidate.fullName,
        email: candidate.email,
        phone: candidate.phone,
        whatsappConsent: candidate.whatsappConsent,
      },
      circularTitle: circular.title,
      departmentName: circular.department?.name ?? '',
      token,
      expiresAt: expiresAt.toISOString(),
    },
  );
  return { invitation, token };
}
