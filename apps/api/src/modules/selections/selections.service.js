import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { createFileToken } from '../../lib/signedLink.js';
import { audit } from '../audit/audit.service.js';
import { check, departmentScope } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { inviteToBook } from '../interviews/invitations.service.js';
import { createRejectionsService } from '../rejections/rejections.service.js';

const WAITING = { choice: 'CEO_CHOICE_PENDING', final: 'CEO_DECISION_PENDING' };

/** The CEO's decisions (and a delegate's): whether to take the final interview, and the final Select / Reject (H-14, H-16). */
export function createSelectionsService(deps) {
  const { prisma, env } = deps;
  const rejections = createRejectionsService(deps);

  const canDecide = (ctx) => check(ctx.access, 'selection.decide').allowed;
  const canRead = (ctx) =>
    canDecide(ctx) || departmentScope(ctx.access, 'application.view') === 'ALL';
  function assertRead(ctx) {
    if (!canRead(ctx)) throw new AppError('FORBIDDEN', 'You do not have permission to do this');
  }

  async function list(ctx, { kind }) {
    assertRead(ctx);
    const statuses = kind ? [WAITING[kind]] : Object.values(WAITING);
    const apps = await prisma.application.findMany({
      where: { status: { in: statuses } },
      include: {
        candidate: { select: { fullName: true } },
        circular: { select: { id: true, title: true } },
        interviews: {
          where: { round: 'FIRST', status: { in: ['COMPLETED', 'NO_SHOW'] } },
          select: { feedback: { select: { verdict: true } } },
          orderBy: { startsAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { statusChangedAt: 'asc' },
      take: 200,
    });
    return apps.map((a) => ({
      applicationId: a.id,
      kind: a.status === WAITING.choice ? 'choice' : 'final',
      candidateName: a.candidate.fullName,
      circular: a.circular,
      waitingSince: a.statusChangedAt,
      verdicts: (a.interviews[0]?.feedback ?? []).map((f) => f.verdict),
    }));
  }

  async function detail(ctx, applicationId) {
    assertRead(ctx);
    const a = await prisma.application.findUnique({
      where: { id: applicationId },
      include: {
        candidate: true,
        cvFile: true,
        circular: { select: { id: true, title: true, code: true } },
        ceoDecisions: {
          orderBy: { decidedAt: 'asc' },
          include: { decidedBy: { select: { name: true } } },
        },
        interviews: {
          orderBy: { startsAt: 'asc' },
          include: {
            officeLocation: { select: { name: true, address: true, mapUrl: true } },
            feedback: {
              include: {
                reviewer: { select: { name: true } },
                submission: { include: { version: true } },
              },
              orderBy: { submittedAt: 'asc' },
            },
          },
        },
        invitations: { where: { round: 'FINAL' }, orderBy: { invitedAt: 'desc' }, take: 1 },
      },
    });
    const decidable = a && [WAITING.choice, WAITING.final].includes(a.status);
    const hasDecision = a?.ceoDecisions.length > 0;
    if (!a || !(decidable || hasDecision || ['FINAL_INVITED', 'FINAL_BOOKED'].includes(a.status)))
      throw new AppError('NOT_FOUND', 'Nothing to decide on this application');
    const first = [...a.interviews].reverse().find((i) => i.round === 'FIRST' && i.feedback.length);
    const final = [...a.interviews].reverse().find((i) => i.round === 'FINAL');
    const live = a.ceoDecisions.filter((d) => !d.supersededAt);
    const place = (i) => ({
      id: i.id,
      status: i.status,
      startsAt: i.startsAt,
      endsAt: i.endsAt,
      mode: i.mode,
      meetingUrl: i.meetingUrl,
      location: i.officeLocation,
    });
    return {
      applicationId: a.id,
      status: a.status,
      kind: a.status === WAITING.final ? 'final' : a.status === WAITING.choice ? 'choice' : null,
      candidate: {
        name: a.candidate.fullName,
        email: a.candidate.email,
        phone: a.candidate.phone,
        expectedSalary: a.expectedSalary?.toString() ?? null,
      },
      circular: a.circular,
      cv: a.cvFile
        ? {
            name: a.cvFile.originalName,
            url: `/api/v1/files/download?t=${createFileToken(env.SESSION_SECRET, { fileId: a.cvFile.id, userId: ctx.userId }).token}`,
          }
        : null,
      firstInterview: first ? place(first) : null,
      feedback: (first?.feedback ?? []).map((f) => ({
        id: f.id,
        reviewer: f.reviewer.name,
        role: f.role,
        verdict: f.verdict,
        reasoning: f.reasoning,
        ratings: f.submission.version.snapshot.fields
          .filter((fl) => fl.type === 'RATING' && f.submission.answers[fl.key] != null)
          .map((fl) => ({ label: fl.label, value: f.submission.answers[fl.key] })),
      })),
      finalInterview: final ? place(final) : null,
      finalInvitation: a.invitations[0]
        ? {
            status: a.invitations[0].status,
            invitedAt: a.invitations[0].invitedAt,
            expiresAt: a.invitations[0].expiresAt,
          }
        : null,
      decisions: live.map((d) => ({
        id: d.id,
        kind: d.kind,
        outcome: d.outcome,
        note: d.note,
        decidedBy: d.decidedBy.name,
        decidedAt: d.decidedAt,
        onBehalf: Boolean(d.onBehalfOfUserId),
      })),
      canDecide: canDecide(ctx) && Boolean(decidable),
    };
  }

  /** Locks the application so a double click or two deciders cannot both act, then checks the state and the earlier decision. */
  async function lockFor(tx, applicationId, kind) {
    await tx.$executeRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
    const app = await tx.application.findUnique({
      where: { id: applicationId },
      include: { candidate: true, circular: { include: { department: true } } },
    });
    if (!app) throw new AppError('NOT_FOUND', 'Application not found');
    const dkind = kind === 'choice' ? 'INTERVIEW_CHOICE' : 'FINAL';
    const prior = await tx.ceoDecision.findFirst({
      where: { applicationId, kind: dkind, supersededAt: null },
      include: { decidedBy: { select: { name: true } } },
    });
    if (prior)
      throw new AppError('INVALID_STATE', `Already decided by ${prior.decidedBy.name}`, {
        decidedBy: prior.decidedBy.name,
        decidedAt: prior.decidedAt,
        outcome: prior.outcome,
      });
    if (app.status !== WAITING[kind])
      throw new AppError('INVALID_STATE', `The application is ${app.status}`);
    return { app, dkind };
  }

  async function decide(ctx, applicationId, kind, { outcome, note }) {
    const actions = [];
    const out = await prisma.$transaction(async (tx) => {
      const { app, dkind } = await lockFor(tx, applicationId, kind);
      const decision = await tx.ceoDecision.create({
        data: {
          applicationId,
          kind: dkind,
          outcome,
          note: note || null,
          decidedById: ctx.userId,
          onBehalfOfUserId: ctx.onBehalfOfUserId ?? null,
        },
      });
      await reminders.close(tx, {
        kind: kind === 'choice' ? 'ceo.choice' : 'ceo.decide',
        entityType: 'Application',
        entityId: applicationId,
      });
      if (outcome === 'TAKE_INTERVIEW') {
        await transition(tx, ctx, applicationId, 'FINAL_INVITED', {
          from: ['CEO_CHOICE_PENDING'],
          reason: 'The CEO chose to take the final interview',
        });
        await inviteToBook(tx, ctx, {
          application: app,
          candidate: app.candidate,
          circular: app.circular,
          round: 'FINAL',
        });
      } else if (outcome === 'SELECT') {
        await transition(tx, ctx, applicationId, 'SELECTED', {
          from: ['CEO_DECISION_PENDING'],
          reason: 'Selected by the CEO',
        });
        const decider = await tx.user.findUnique({
          where: { id: ctx.userId },
          select: { name: true },
        });
        const onBehalf = ctx.onBehalfOfUserId
          ? await tx.user.findUnique({
              where: { id: ctx.onBehalfOfUserId },
              select: { name: true },
            })
          : null;
        await emit(
          tx,
          'selection.selected',
          { entityType: 'Application', entityId: applicationId },
          {
            candidate: { name: app.candidate.fullName },
            circularTitle: app.circular.title,
            decidedByName: decider.name,
            onBehalfOfName: onBehalf?.name ?? '',
            actionUrl: `/app/applications/${applicationId}`,
          },
        );
      } else {
        const stage = kind === 'choice' ? 'CEO_DECLINED_INTERVIEW' : 'AFTER_CEO';
        const { action } = await rejections.reject(tx, ctx, applicationId, stage, note);
        actions.push(action);
      }
      await audit(tx, ctx, {
        action: 'ceo.decision',
        entityType: 'Application',
        entityId: applicationId,
        after: { kind: dkind, outcome },
        reason: note,
      });
      return decision;
    });
    await rejections.enqueue(actions);
    return {
      decision: { id: out.id, kind: out.kind, outcome: out.outcome, decidedAt: out.decidedAt },
      application: await prisma.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: { id: true, status: true },
      }),
    };
  }

  /** Final-interview invitations of a circular, and the CEO's open FINAL slots (what the candidate sees). */
  async function finalInvitations(ctx, circularId) {
    assertRead(ctx);
    const [rows, ceo] = await Promise.all([
      prisma.interviewInvitation.findMany({
        where: { round: 'FINAL', application: { circularId } },
        include: { application: { include: { candidate: { select: { fullName: true } } } } },
        orderBy: { invitedAt: 'desc' },
      }),
      prisma.userRole.findMany({
        where: { role: { key: 'CEO' }, user: { status: 'ACTIVE' } },
        select: { userId: true },
      }),
    ]);
    const slots = await prisma.interviewSlot.findMany({
      where: {
        round: 'FINAL',
        status: 'OPEN',
        ownerUserId: { in: ceo.map((c) => c.userId) },
        startsAt: { gt: clock.now() },
      },
      include: { officeLocation: { select: { name: true } } },
      orderBy: { startsAt: 'asc' },
      take: 50,
    });
    return {
      invitations: rows.map((i) => ({
        id: i.id,
        applicationId: i.applicationId,
        candidateName: i.application.candidate.fullName,
        status: i.status,
        invitedAt: i.invitedAt,
        expiresAt: i.expiresAt,
      })),
      openSlots: slots.map((s) => ({
        id: s.id,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        mode: s.mode,
        locationName: s.officeLocation?.name ?? null,
      })),
    };
  }

  return {
    list,
    detail,
    finalInvitations,
    choice: (ctx, id, body) => decide(ctx, id, 'choice', body),
    final: (ctx, id, body) => decide(ctx, id, 'final', body),
  };
}
