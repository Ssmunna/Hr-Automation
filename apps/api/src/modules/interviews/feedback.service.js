import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { audit } from '../audit/audit.service.js';
import { can, departmentScope } from '../auth/policy.js';
import { createSubmissionsService } from '../forms/submissions.service.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { createRejectionsService } from '../rejections/rejections.service.js';
import { inviteToBook } from './invitations.service.js';
import { completeInterview } from './lifecycle.js';
import { route } from './routing.js';

const PURPOSE = {
  TECH_REVIEWER: 'TECH_REVIEW',
  OWNER: 'INTERVIEW_FEEDBACK',
  PANEL: 'INTERVIEW_FEEDBACK',
};

/** Panel feedback on first-round interviews and what happens when the last one arrives (H-12). */
export function createFeedbackService(deps) {
  const { prisma, crypto } = deps;
  const submissions = createSubmissionsService({ crypto });
  const rejections = createRejectionsService(deps);

  const isHr = (ctx) => can(ctx.access, 'slot.manage_any');
  const sees = (ctx) => departmentScope(ctx.access, 'application.view') === 'ALL';

  async function loadFor(db, id) {
    const i = await db.interview.findUnique({
      where: { id },
      include: {
        panel: true,
        feedback: true,
        application: { include: { candidate: true, circular: { include: { department: true } } } },
      },
    });
    if (!i) throw new AppError('NOT_FOUND', 'Interview not found');
    return i;
  }

  const lock = (tx, id) =>
    tx.$executeRaw`SELECT id FROM interviews WHERE id = ${id}::uuid FOR UPDATE`;

  async function latestVersion(db, purpose) {
    const def = await db.formDefinition.findFirst({
      where: { purpose, departmentId: null, deletedAt: null },
      orderBy: { id: 'asc' },
    });
    const v =
      def && (await db.formVersion.findFirst({ where: { formId: def.id, status: 'PUBLISHED' } }));
    if (!v) throw new AppError('INVALID_STATE', 'The feedback form is not available right now');
    return v;
  }

  /** The caller's own seat, if they may give feedback right now. */
  function seatOf(ctx, i, { forSubmit }) {
    const seat = i.panel.find((m) => m.userId === ctx.userId);
    if (!seat) throw new AppError('NOT_FOUND', 'Interview not found');
    if (seat.excusedAt) throw new AppError('INVALID_STATE', 'You were excused from this feedback');
    if (i.round !== 'FIRST')
      throw new AppError('INVALID_STATE', 'Feedback is only collected for first interviews');
    if (!['BOOKED', 'COMPLETED'].includes(i.status) || i.startsAt > clock.now())
      throw new AppError('INVALID_STATE', 'Feedback opens once the interview has started');
    if (i.routedAt) throw new AppError('INVALID_STATE', 'Feedback is final: the decision was made');
    if (i.feedback.some((f) => f.reviewerUserId === ctx.userId))
      throw new AppError(forSubmit ? 'CONFLICT' : 'INVALID_STATE', 'You already gave feedback');
    return seat;
  }

  async function form(ctx, id) {
    const i = await loadFor(prisma, id);
    const seat = seatOf(ctx, i, { forSubmit: false });
    const v = await latestVersion(prisma, PURPOSE[seat.role]);
    return {
      versionId: v.id,
      snapshot: v.snapshot,
      role: seat.role,
      candidate: { name: i.application.candidate.fullName },
      circular: { id: i.application.circular.id, title: i.application.circular.title },
      applicationId: i.applicationId,
    };
  }

  /** Runs inside the interview's row lock; returns the outcome when routing happened. */
  async function routeIfReady(tx, ctx, id) {
    const i = await loadFor(tx, id);
    if (i.routedAt || i.round !== 'FIRST' || !['BOOKED', 'COMPLETED'].includes(i.status))
      return null;
    const expected = i.panel.filter((m) => !m.excusedAt);
    const given = i.feedback.filter((f) => expected.some((m) => m.userId === f.reviewerUserId));
    const outcome = route({
      expected: expected.length,
      submitted: given.length,
      likes: given.filter((f) => f.verdict === 'LIKE').length,
    });
    if (outcome === null) return null;
    const { application: app } = i;
    const circular = app.circular;
    if (outcome === 'BLOCKED') {
      await completeInterview(tx, id);
      const hr = await tx.user.findMany({
        where: { status: 'ACTIVE', roles: { some: { role: { key: 'HR' }, departmentId: null } } },
        select: { id: true },
      });
      for (const u of hr)
        await reminders.open(tx, {
          kind: 'routing.blocked',
          entityType: 'Interview',
          entityId: id,
          recipientUserId: u.id,
          title: `Nobody left to review ${app.candidate.fullName}: add a reviewer`,
          actionUrl: `/app/interviews/${id}`,
        });
      return 'BLOCKED';
    }
    await reminders.close(tx, { kind: 'routing.blocked', entityType: 'Interview', entityId: id });
    // The interview may not be COMPLETED yet when the last feedback comes in before its end time.
    await completeInterview(tx, id);
    await tx.interview.update({
      where: { id },
      data: { routingOutcome: outcome, routedAt: clock.now() },
    });
    let action = null;
    if (outcome === 'ALL_LIKE') {
      await transition(tx, ctx, app.id, 'FINAL_INVITED', {
        from: ['INTERVIEWED'],
        reason: 'All reviewers liked the candidate',
      });
      await inviteToBook(tx, ctx, {
        application: app,
        candidate: app.candidate,
        circular,
        round: 'FINAL',
      });
    } else if (outcome === 'SOME_LIKE') {
      await transition(tx, ctx, app.id, 'CEO_CHOICE_PENDING', {
        from: ['INTERVIEWED'],
        reason: 'Reviewers were split',
      });
      const now = clock.now();
      const ceo = await tx.user.findMany({
        where: { status: 'ACTIVE', roles: { some: { role: { key: 'CEO' }, departmentId: null } } },
        select: { id: true },
      });
      const delegates = await tx.approvalDelegation.findMany({
        where: {
          revokedAt: null,
          startsAt: { lte: now },
          endsAt: { gt: now },
          permissionKeys: { has: 'selection.decide' },
        },
        select: { delegateId: true },
      });
      const ids = new Set([...ceo.map((u) => u.id), ...delegates.map((d) => d.delegateId)]);
      for (const userId of ids)
        await reminders.open(tx, {
          kind: 'ceo.choice',
          entityType: 'Application',
          entityId: app.id,
          recipientUserId: userId,
          title: `Choose: ${app.candidate.fullName} (${circular.title}), reviewers were split`,
          actionUrl: `/app/applications/${app.id}`,
        });
      await emit(
        tx,
        'ceo.interview_choice_requested',
        { entityType: 'Application', entityId: app.id },
        {
          candidate: { name: app.candidate.fullName },
          circularTitle: circular.title,
          likes: given.filter((f) => f.verdict === 'LIKE').length,
          reviewers: expected.length,
          actionUrl: `/app/applications/${app.id}`,
        },
      );
    } else {
      ({ action } = await rejections.reject(
        tx,
        ctx,
        app.id,
        'AFTER_INTERVIEW',
        'No reviewer liked the candidate',
      ));
    }
    await audit(tx, ctx, {
      action: 'interview.routed',
      entityType: 'Interview',
      entityId: id,
      after: { outcome },
    });
    await emit(
      tx,
      'routing.result',
      { entityType: 'Interview', entityId: id },
      {
        candidate: { name: app.candidate.fullName },
        circularTitle: circular.title,
        departmentId: circular.departmentId,
        outcome,
        actionUrl: `/app/interviews/${id}`,
      },
    );
    return { outcome, action };
  }

  const finish = async (routed) => {
    if (routed?.action) await rejections.enqueue([routed.action]);
    return routed?.outcome ?? (routed === 'BLOCKED' ? 'BLOCKED' : null);
  };

  async function submit(ctx, id, { versionId, answers }) {
    let routed = null;
    const feedback = await prisma.$transaction(async (tx) => {
      await lock(tx, id);
      const i = await loadFor(tx, id);
      const seat = seatOf(ctx, i, { forSubmit: true });
      const version = await tx.formVersion.findUnique({
        where: { id: versionId },
        include: { form: true },
      });
      if (!version || version.form.purpose !== PURPOSE[seat.role])
        throw new AppError('VALIDATION_FAILED', 'Use the feedback form', [
          { path: 'versionId', message: 'Not the right form' },
        ]);
      const { submission, systemValues } = await submissions.submit(tx, ctx, {
        formVersionId: versionId,
        subjectType: 'INTERVIEW',
        subjectId: id,
        answers,
      });
      const row = await tx.interviewFeedback.create({
        data: {
          interviewId: id,
          reviewerUserId: ctx.userId,
          role: seat.role,
          submissionId: submission.id,
          verdict: systemValues['feedback.verdict'] === 'like' ? 'LIKE' : 'DISLIKE',
          reasoning: systemValues['feedback.reasoning'],
        },
      });
      await reminders.close(tx, {
        kind: 'feedback.submit',
        entityType: 'Interview',
        entityId: id,
        recipientUserId: ctx.userId,
      });
      await audit(tx, ctx, {
        action: 'interview.feedback',
        entityType: 'Interview',
        entityId: id,
        after: { verdict: row.verdict },
      });
      routed = await routeIfReady(tx, ctx, id);
      return row;
    });
    const outcome = await finish(routed);
    return { id: feedback.id, verdict: feedback.verdict, routing: outcome };
  }

  async function list(ctx, id) {
    const i = await loadFor(prisma, id);
    const mine = i.panel.some((m) => m.userId === ctx.userId);
    const privileged = isHr(ctx) || sees(ctx) || deptSupervisor(ctx, i);
    if (!privileged) {
      if (!mine) throw new AppError('NOT_FOUND', 'Interview not found');
      if (!i.feedback.some((f) => f.reviewerUserId === ctx.userId))
        throw new AppError('FORBIDDEN', 'Give your own feedback first to see the others');
    }
    const rows = await prisma.interviewFeedback.findMany({
      where: { interviewId: id },
      include: {
        reviewer: { select: { id: true, name: true } },
        submission: { include: { version: true } },
      },
      orderBy: { submittedAt: 'asc' },
    });
    return {
      routing: i.routingOutcome ? { outcome: i.routingOutcome, routedAt: i.routedAt } : null,
      items: rows.map((f) => ({
        id: f.id,
        reviewer: f.reviewer,
        role: f.role,
        verdict: f.verdict,
        reasoning: f.reasoning,
        submittedAt: f.submittedAt,
        answers: f.submission.version.snapshot.fields
          .filter((fl) => !fl.systemKey && f.submission.answers[fl.key] != null)
          .map((fl) => ({ label: fl.label, type: fl.type, value: f.submission.answers[fl.key] })),
      })),
    };
  }

  function deptSupervisor(ctx, i) {
    const scope = departmentScope(ctx.access, 'application.view');
    return scope !== 'ALL' && scope.includes(i.application.circular.departmentId);
  }

  async function excuse(ctx, id, userId, { reason }) {
    let routed = null;
    await prisma.$transaction(async (tx) => {
      await lock(tx, id);
      const i = await loadFor(tx, id);
      if (i.routedAt)
        throw new AppError('INVALID_STATE', 'Feedback is final: the decision was made');
      const seat = i.panel.find((m) => m.userId === userId);
      if (!seat) throw new AppError('NOT_FOUND', 'That person is not on the panel');
      if (seat.excusedAt) throw new AppError('CONFLICT', 'Already excused');
      if (i.feedback.some((f) => f.reviewerUserId === userId))
        throw new AppError('INVALID_STATE', 'That person already gave feedback');
      await tx.interviewPanelMember.update({
        where: { interviewId_userId: { interviewId: id, userId } },
        data: { excusedAt: clock.now(), excusedById: ctx.userId, excusedReason: reason },
      });
      await reminders.close(tx, {
        kind: 'feedback.submit',
        entityType: 'Interview',
        entityId: id,
        recipientUserId: userId,
      });
      await audit(tx, ctx, {
        action: 'interview.excuse',
        entityType: 'Interview',
        entityId: id,
        after: { userId },
        reason,
      });
      routed = await routeIfReady(tx, ctx, id);
    });
    return { routing: await finish(routed) };
  }

  async function reopen(ctx, id, reviewerId, { reason }) {
    await prisma.$transaction(async (tx) => {
      await lock(tx, id);
      const i = await loadFor(tx, id);
      if (i.routedAt)
        throw new AppError('INVALID_STATE', 'Feedback is final: the decision was made');
      const f = await tx.interviewFeedback.findUnique({
        where: { interviewId_reviewerUserId: { interviewId: id, reviewerUserId: reviewerId } },
        include: { submission: true },
      });
      if (!f) throw new AppError('NOT_FOUND', 'No feedback to reopen');
      await tx.interviewFeedback.delete({ where: { id: f.id } });
      await tx.formSubmission.delete({ where: { id: f.submissionId } });
      await reminders.open(tx, {
        kind: 'feedback.submit',
        entityType: 'Interview',
        entityId: id,
        recipientUserId: reviewerId,
        title: `Give feedback again: ${i.application.candidate.fullName} (${i.application.circular.title})`,
        actionUrl: `/app/interviews/${id}/feedback`,
      });
      await audit(tx, ctx, {
        action: 'interview.feedback_reopen',
        entityType: 'Interview',
        entityId: id,
        before: {
          reviewerUserId: reviewerId,
          verdict: f.verdict,
          reasoning: f.reasoning,
          answers: f.submission.answers,
        },
        reason,
      });
    });
  }

  return { form, submit, list, excuse, reopen };
}
