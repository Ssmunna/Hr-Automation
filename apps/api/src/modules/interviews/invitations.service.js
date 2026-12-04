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
      // A second invitation (re-invite) is a new message, not a repeat of the first.
      discriminator: invitation.id,
    },
  );
  if (round === 'FINAL') await warnIfNoFinalSlots(tx, circular, expiresAt);
  return { invitation, token };
}

/** The CEO has no open FINAL slots before the link expires: ask the CEO (and HR) to add some. */
async function warnIfNoFinalSlots(tx, circular, expiresAt) {
  const ceo = await tx.userRole.findMany({
    where: { role: { key: 'CEO' }, user: { status: 'ACTIVE' } },
    select: { userId: true },
  });
  const open = await tx.interviewSlot.count({
    where: {
      round: 'FINAL',
      status: 'OPEN',
      ownerUserId: { in: ceo.map((c) => c.userId) },
      startsAt: { gt: clock.now(), lte: expiresAt },
    },
  });
  if (open > 0) return;
  await emit(
    tx,
    'slots.needed',
    { entityType: 'Circular', entityId: circular.id },
    {
      title: circular.title,
      shortlistedCount: 1,
      openSlots: 0,
      panelUserIds: ceo.map((c) => c.userId),
      discriminator: `final:${clock.now().toISOString()}`,
    },
  );
}
