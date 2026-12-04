import { randomUUID } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { addDays, clock, fromDhaka, startOfDhakaDay } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { audit } from '../audit/audit.service.js';
import { can, hasAnywhere } from '../auth/policy.js';

const LIVE = ['BOOKED', 'COMPLETED', 'NO_SHOW'];

const shape = (s) => {
  const live = s.interviews?.find((i) => LIVE.includes(i.status));
  return {
    id: s.id,
    ownerId: s.ownerUserId,
    ownerName: s.owner?.name,
    round: s.round,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    mode: s.mode,
    officeLocationId: s.officeLocationId,
    locationName: s.officeLocation?.name ?? null,
    meetingUrl: s.meetingUrl,
    circularId: s.circularId,
    seriesId: s.seriesId,
    status: s.status,
    booking: live
      ? {
          interviewId: live.id,
          applicationId: live.applicationId,
          candidateName: live.application.candidate.fullName,
          status: live.status,
        }
      : null,
  };
};

const include = {
  owner: { select: { name: true } },
  officeLocation: { select: { name: true } },
  interviews: {
    where: { status: { in: LIVE } },
    select: {
      id: true,
      status: true,
      applicationId: true,
      application: { select: { candidate: { select: { fullName: true } } } },
    },
  },
};

const dhakaTime = (d) => new Date(d.getTime() + 6 * 3600 * 1000).toISOString().slice(11, 16);

/** Interviewer availability: the calendar of open slots candidates book from (H-10). */
export function createSlotsService({ prisma }) {
  /** Own slots need slot.manage_own; slots of someone else need HR's slot.manage_any. */
  function authorise(ctx, ownerId) {
    if (ownerId === ctx.userId) {
      if (!hasAnywhere(ctx.access, 'slot.manage_own'))
        throw new AppError('FORBIDDEN', 'Not allowed');
    } else if (!can(ctx.access, 'slot.manage_any')) {
      throw new AppError('FORBIDDEN', 'You can only manage your own slots');
    }
  }

  async function list(ctx, { from, to, ownerId }) {
    const owner = ownerId ?? ctx.userId;
    authorise(ctx, owner);
    const rows = await prisma.interviewSlot.findMany({
      where: {
        ownerUserId: owner,
        status: { not: 'CANCELLED' },
        startsAt: { gte: startOfDhakaDay(from), lt: startOfDhakaDay(addDays(to, 1)) },
      },
      include,
      orderBy: { startsAt: 'asc' },
      take: 500,
    });
    return rows.map(shape);
  }

  async function create(ctx, body) {
    const ownerId = body.ownerId ?? ctx.userId;
    authorise(ctx, ownerId);

    const [durations, maxWeeks] = await Promise.all([
      getSetting(prisma, 'hiring.slot_durations'),
      getSetting(prisma, 'hiring.max_repeat_weeks'),
    ]);
    if (!durations.includes(body.durationMin))
      throw new AppError('VALIDATION_FAILED', 'Pick one of the allowed interview lengths', [
        { path: 'durationMin', message: `Use ${durations.join(', ')} minutes` },
      ]);
    if (body.repeatWeeks > maxWeeks)
      throw new AppError('VALIDATION_FAILED', `Repeat at most ${maxWeeks} weeks`, [
        { path: 'repeatWeeks', message: `At most ${maxWeeks} weeks` },
      ]);

    const owner = await prisma.user.findFirst({
      where: { id: ownerId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!owner) throw new AppError('NOT_FOUND', 'Interviewer not found');
    if (body.round === 'FINAL') {
      const ceo = await prisma.userRole.findFirst({
        where: { userId: ownerId, role: { key: 'CEO' } },
        select: { userId: true },
      });
      if (!ceo) throw new AppError('FORBIDDEN', 'Only the CEO can offer final-interview slots');
    }
    if (body.circularId) {
      const c = await prisma.circular.findUnique({
        where: { id: body.circularId },
        select: { id: true },
      });
      if (!c) throw new AppError('NOT_FOUND', 'Circular not found');
    }

    const now = clock.now();
    const seriesId = body.repeatWeeks > 0 ? randomUUID() : null;
    const data = [];
    for (let i = 0; i <= body.repeatWeeks; i++) {
      const startsAt = fromDhaka(addDays(body.date, 7 * i), body.startTime);
      if (startsAt <= now)
        throw new AppError('VALIDATION_FAILED', 'A slot must start in the future', [
          { path: 'date', message: 'Choose a future time' },
        ]);
      data.push({
        ownerUserId: ownerId,
        round: body.round,
        startsAt,
        endsAt: new Date(startsAt.getTime() + body.durationMin * 60000),
        mode: body.mode,
        officeLocationId: body.mode === 'ON_SITE' ? body.officeLocationId : null,
        meetingUrl: body.mode === 'ONLINE' ? body.meetingUrl : null,
        circularId: body.circularId ?? null,
        seriesId,
        createdById: ctx.userId,
      });
    }

    const clash = (s) =>
      new AppError(
        'CONFLICT',
        `This overlaps the ${dhakaTime(s.startsAt)}–${dhakaTime(s.endsAt)} slot`,
        { reason: 'SLOT_OVERLAP', clash: { id: s.id, startsAt: s.startsAt, endsAt: s.endsAt } },
      );
    try {
      return await prisma.$transaction(async (tx) => {
        // Check every occurrence first so a weekly series creates all of it or nothing, and the message names the clash.
        for (const d of data) {
          const hit = await tx.interviewSlot.findFirst({
            where: {
              ownerUserId: ownerId,
              status: { not: 'CANCELLED' },
              startsAt: { lt: d.endsAt },
              endsAt: { gt: d.startsAt },
            },
          });
          if (hit) throw clash(hit);
        }
        const made = [];
        for (const d of data) {
          made.push(await tx.interviewSlot.create({ data: d, include }));
        }
        await audit(tx, ctx, {
          action: 'slot.create',
          entityType: 'InterviewSlot',
          entityId: made[0].id,
          after: { ownerId, count: made.length, startsAt: made[0].startsAt, round: body.round },
        });
        return made.map(shape);
      });
    } catch (e) {
      // Two requests racing past the check: the database exclusion constraint has the last word.
      if (!(e instanceof AppError) && /exclusion|ex_interview_slots_owner_overlap/i.test(e.message))
        throw new AppError('CONFLICT', 'This overlaps another of your slots', {
          reason: 'SLOT_OVERLAP',
        });
      throw e;
    }
  }

  async function cancel(ctx, id, { series = 'this' } = {}) {
    const slot = await prisma.interviewSlot.findUnique({ where: { id } });
    if (!slot) throw new AppError('NOT_FOUND', 'Slot not found');
    authorise(ctx, slot.ownerUserId);
    if (slot.status === 'BOOKED')
      throw new AppError(
        'INVALID_STATE',
        'This slot is booked. Open the interview to reschedule or cancel it.',
      );
    if (slot.status === 'CANCELLED') return { cancelled: [], skipped: [] };

    return prisma.$transaction(async (tx) => {
      const where =
        series === 'following' && slot.seriesId
          ? { seriesId: slot.seriesId, startsAt: { gte: slot.startsAt } }
          : { id };
      const targets = await tx.interviewSlot.findMany({
        where: { ...where, status: { not: 'CANCELLED' } },
        select: { id: true, status: true },
      });
      const open = targets.filter((t) => t.status === 'OPEN').map((t) => t.id);
      const skipped = targets.filter((t) => t.status === 'BOOKED').map((t) => t.id);
      // The status guard keeps a booking that landed a moment ago from being cancelled under the candidate.
      await tx.interviewSlot.updateMany({
        where: { id: { in: open }, status: 'OPEN' },
        data: { status: 'CANCELLED', cancelledAt: clock.now() },
      });
      await audit(tx, ctx, {
        action: 'slot.cancel',
        entityType: 'InterviewSlot',
        entityId: id,
        after: { cancelled: open.length, skipped: skipped.length },
      });
      return { cancelled: open, skipped };
    });
  }

  return { list, create, cancel };
}
