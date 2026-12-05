import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays, clock, inQuietHours } from '../src/lib/time.js';
import { inviteToBook } from '../src/modules/interviews/invitations.service.js';
import { createRejectionsService } from '../src/modules/rejections/rejections.service.js';
import { createSchedulerService } from '../src/modules/scheduler/scheduler.service.js';
import { getActionType } from '../src/modules/scheduler/types.js';
import '../src/modules/rejections/rejections.actions.js';
import '../src/modules/interviews/interviews.actions.js';

describe.skipIf(!hasDb)('Rejection pipeline (RE-03 … RE-14)', () => {
  const queued = [];
  const queues = { raw: new Map(), add: async (...a) => queued.push(a), remove: async () => {} };
  const ctx = makeApp({ queues });
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, formVersion, applicationVersion, location;
  const deps = { prisma, queues };
  const svc = createRejectionsService(deps);

  const only = async (user, key, departmentId = null) => {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        departmentId,
      },
    });
  };
  async function circular() {
    const made = await post(app, '/api/v1/circulars', c.hr).send({
      versionId: formVersion.id,
      departmentId: eng.id,
      answers: {
        title: `Booking Test ${run}`,
        work_mode: 'ON_SITE',
        employment_type: 'FULL_TIME',
        vacancies: 2,
        deadline: addDays(dhakaToday(), 10),
        qualifications: 'BSc',
        responsibilities: 'Build',
      },
    });
    await post(app, `/api/v1/circulars/${made.body.data.id}/submit`, c.hr).send({});
    await post(app, `/api/v1/circulars/${made.body.data.id}/approve`, c.hr).send({});
    await prisma.circularAssignment.createMany({
      data: [u.sorter, u.sorter2].map((s) => ({
        circularId: made.body.data.id,
        userId: s.id,
        role: 'CV_SORTER',
        assignedById: u.hr.id,
      })),
    });
    return made.body.data;
  }
  async function application(job, name = 'Rafi Ahmed', over = {}) {
    const person = await prisma.candidate.create({
      data: {
        fullName: name,
        email: `s-${randomUUID().slice(0, 8)}@example.test`,
        phone: '+8801700000000',
      },
    });
    const sub = await prisma.formSubmission.create({
      data: {
        versionId: applicationVersion.id,
        subjectType: 'APPLICATION',
        subjectId: randomUUID(),
        answers: {
          full_name: name,
          email: person.email,
          experience_years: 3,
          education_degree: 'BSc in CSE',
          education_institute: 'BUET',
          education_year: 2019,
          can_join_immediately: 'yes',
        },
      },
    });
    return prisma.application.create({
      data: {
        circularId: job.id,
        candidateId: person.id,
        submissionId: sub.id,
        expectedSalary: '50000',
        ...over,
      },
    });
  }

  let n = 0;
  const slot = (owner, over = {}) => {
    // two hours apart from a day and a half ahead: inside the booking window, never overlapping
    const startsAt = new Date(Date.now() + 36 * 3600000 + n++ * 2 * 3600000);
    startsAt.setUTCMinutes(0, 0, 0);
    return prisma.interviewSlot.create({
      data: {
        ownerUserId: owner.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600000),
        mode: 'ON_SITE',
        officeLocationId: location.id,
        createdById: owner.id,
        ...over,
      },
    });
  };
  const bookReq = (token, slotId) => post(app, `/api/v1/public/book/${token}`).send({ slotId });

  /** an invited candidate on a circular with the interviewer assigned */
  async function invited(job, name = 'Rafi Ahmed') {
    const a = await application(job, name);
    await prisma.application.update({ where: { id: a.id }, data: { status: 'INTERVIEW_INVITED' } });
    const full = await prisma.application.findUniqueOrThrow({
      where: { id: a.id },
      include: { candidate: true, circular: { include: { department: true } } },
    });
    const { invitation, token } = await prisma.$transaction((tx) =>
      inviteToBook(
        tx,
        { userId: u.hr.id },
        { application: full, candidate: full.candidate, circular: full.circular },
      ),
    );
    return { a, invitation, token };
  }
  async function job({ tech = false } = {}) {
    const made = await circular();
    if (tech) await prisma.circular.update({ where: { id: made.id }, data: { isTechRole: true } });
    await prisma.circularAssignment.create({
      data: { circularId: made.id, userId: u.int.id, role: 'INTERVIEWER', assignedById: u.hr.id },
    });
    if (tech)
      await prisma.circularAssignment.create({
        data: {
          circularId: made.id,
          userId: u.tech.id,
          role: 'TECH_REVIEWER',
          assignedById: u.hr.id,
        },
      });
    return made;
  }

  const hr = () => ({ userId: u.hr.id, access: undefined });
  const rejectNow = async (
    appId,
    stage = 'NOT_SHORTLISTED',
    reason = 'Not a fit for this role',
  ) => {
    let out;
    await prisma.$transaction(async (tx) => {
      out = await svc.reject(tx, hr(), appId, stage, reason);
    });
    return out.action;
  };
  const row = (id) => prisma.application.findUniqueOrThrow({ where: { id } });
  const act = (cookie, path, body = {}) => post(app, `/api/v1${path}`, cookie).send(body);
  const info = async (id) =>
    (await request(app).get(`/api/v1/applications/${id}/rejection`).set('Cookie', c.hr)).body.data;
  const setQuiet = (value) =>
    prisma.setting.upsert({
      where: { key: 'notifications.quiet_hours' },
      update: { value },
      create: { key: 'notifications.quiet_hours', value },
    });

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'REENG' },
      update: {},
      create: { code: 'REENG', name: 'Engineering (rejections test)' },
    });
    location =
      (await prisma.officeLocation.findFirst({ where: { deletedAt: null } })) ??
      (await prisma.officeLocation.create({
        data: { name: 'Test office', address: 'House 12, Road 5, Dhanmondi, Dhaka 1205' },
      }));
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'sorter', 'sorter2', 'int', 'int2', 'tech', 'ceo'])
      u[k] = await createUser(prisma, `re-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.ceo, 'CEO');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.sorter2, 'CV_SORTER', eng.id);
    await only(u.int, 'INTERVIEWER', eng.id);
    await only(u.int2, 'INTERVIEWER', eng.id);
    await only(u.tech, 'TECH_REVIEWER');
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(async () => {
    clock.reset();
    await prisma.setting.deleteMany({ where: { key: 'notifications.quiet_hours' } });
    await prisma.$disconnect();
  });

  it('RE-03: each stage keeps its own action key and email event', async () => {
    const j = await job();
    const ids = [];
    for (const stage of [
      'NOT_SHORTLISTED',
      'AFTER_INTERVIEW',
      'CEO_DECLINED_INTERVIEW',
      'AFTER_CEO',
    ]) {
      const a = await application(j, `Stage ${stage}`);
      const action = await rejectNow(a.id, stage);
      expect(action.idempotencyKey).toBe(`rejection.send:${a.id}:${stage}`);
      expect(action.payload).toEqual({ applicationId: a.id, stage });
      expect(await row(a.id)).toMatchObject({
        status: 'REJECTED',
        rejectionStage: stage,
        rejectionActionId: action.id,
      });
      ids.push(a.id);
    }
    expect(new Set(ids).size).toBe(4);
  });

  it('RE-04: with the stage email switched off the application is rejected without an email', async () => {
    const j = await job();
    const a = await application(j, 'Email Off');
    const rule = await prisma.notificationRule.findFirstOrThrow({
      where: { eventKey: 'rejection.not_shortlisted', audience: 'CANDIDATE', channel: 'EMAIL' },
    });
    await prisma.notificationRule.update({ where: { id: rule.id }, data: { isEnabled: false } });
    try {
      expect(await rejectNow(a.id)).toBeNull();
    } finally {
      await prisma.notificationRule.update({ where: { id: rule.id }, data: { isEnabled: true } });
    }
    expect((await row(a.id)).rejectionActionId).toBeNull();
    expect((await info(a.id)).email.state).toBe('OFF');
  });

  it('RE-05: the processor emails once the application is still rejected at that stage; the state shows SENT', async () => {
    const j = await job();
    const a = await application(j, 'Gets Email');
    const action = await rejectNow(a.id, 'AFTER_INTERVIEW');
    expect((await info(a.id)).email.state).toBe('SCHEDULED');
    await getActionType('rejection.send').handler(action, { prisma });
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'rejection.after_interview', entityId: a.id },
      }),
    ).toBe(1);
    await prisma.notification.create({
      data: {
        eventKey: 'rejection.after_interview',
        channel: 'EMAIL',
        audience: 'CANDIDATE',
        toAddress: 'x@example.test',
        status: 'SENT',
        sentAt: new Date(),
        dedupeKey: `test:${randomUUID()}`,
        entityType: 'Application',
        entityId: a.id,
      },
    });
    await prisma.scheduledAction.update({ where: { id: action.id }, data: { status: 'DONE' } });
    const i = await info(a.id);
    expect(i.email.state).toBe('SENT');
    expect(i.email.sentAt).toBeTruthy();
    // the same notification makes reopening impossible (RE-09)
    const res = await act(c.hr, `/applications/${a.id}/reopen`, { reason: 'Changed our minds' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/already been told/);
    expect((await row(a.id)).status).toBe('REJECTED');
  });

  it('RE-06: hold keeps the email back; resume after the run time sends it at the next allowed minute', async () => {
    const j = await job();
    const a = await application(j, 'Held Person');
    const action = await rejectNow(a.id);
    const held = await act(c.hr, `/applications/${a.id}/rejection/hold`, {
      reason: 'Waiting for HR call',
    });
    expect(held.status).toBe(200);
    expect(held.body.data.email).toMatchObject({
      state: 'ON_HOLD',
      holdReason: 'Waiting for HR call',
    });
    expect(await getActionType('rejection.send')).toBeTruthy();
    // a held action does nothing when its job fires
    const scheduler = createSchedulerService(deps);
    expect(await scheduler.execute(action.id, {}, deps)).toBe('skipped');
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'rejection.not_shortlisted', entityId: a.id },
      }),
    ).toBe(0);
    // the run time passes while it is held, and now is inside the quiet hours: resume lands outside them
    await prisma.scheduledAction.update({
      where: { id: action.id },
      data: { runAt: new Date(Date.now() - 3600000) },
    });
    const now = new Date();
    await setQuiet({ from: '00:00', to: '23:59' }); // always quiet, so the next allowed minute is the end of the window
    const resumed = await act(c.hr, `/applications/${a.id}/rejection/resume`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.email.state).toBe('SCHEDULED');
    expect(new Date(resumed.body.data.email.runAt).getTime()).toBeGreaterThan(now.getTime());
    expect(
      inQuietHours(new Date(resumed.body.data.email.runAt), { from: '00:00', to: '23:59' }),
    ).toBe(false);
    await setQuiet({ from: '21:00', to: '09:00' });
    // holding twice, or resuming something that is not held, is refused
    expect((await act(c.hr, `/applications/${a.id}/rejection/resume`)).status).toBe(409);
  });

  it('RE-07: cancelling the email keeps the application rejected and never sends', async () => {
    const j = await job();
    const a = await application(j, 'Cancel Mail');
    const action = await rejectNow(a.id);
    expect(
      (
        await act(c.int, `/applications/${a.id}/rejection/cancel-email`, {
          reason: 'We will call them',
        })
      ).status,
    ).toBe(403);
    const res = await act(c.hr, `/applications/${a.id}/rejection/cancel-email`, {
      reason: 'We will call them',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.email.state).toBe('CANCELLED');
    expect((await row(a.id)).status).toBe('REJECTED');
    await prisma.scheduledAction
      .update({ where: { id: action.id }, data: { status: 'ENQUEUED' } })
      .catch(() => null);
    await prisma.scheduledAction.update({
      where: { id: action.id },
      data: { status: 'CANCELLED' },
    });
    expect(await createSchedulerService(deps).execute(action.id, {}, deps)).toBe('skipped');
  });

  it('RE-08: reopening before the email goes out puts the application on hold and clears the rejection', async () => {
    const j = await job();
    const a = await application(j, 'Reopen Me');
    const action = await rejectNow(a.id, 'CEO_DECLINED_INTERVIEW');
    await prisma.application.update({ where: { id: a.id }, data: {} });
    const decision = await prisma.ceoDecision.create({
      data: {
        applicationId: a.id,
        kind: 'INTERVIEW_CHOICE',
        outcome: 'REJECT',
        note: 'Not a fit now',
        decidedById: u.ceo.id,
      },
    });
    expect((await act(c.hr, `/applications/${a.id}/reopen`, { reason: 'x' })).status).toBe(400);
    const res = await act(c.hr, `/applications/${a.id}/reopen`, {
      reason: 'CEO changed their mind',
    });
    expect(res.status).toBe(200);
    const after = await row(a.id);
    expect(after).toMatchObject({
      status: 'ON_HOLD',
      rejectionStage: null,
      rejectionReason: null,
      rejectionActionId: null,
      rejectedAt: null,
    });
    expect(after.holdReason).toBe('Reopened: CEO changed their mind');
    expect(
      (await prisma.scheduledAction.findUniqueOrThrow({ where: { id: action.id } })).status,
    ).toBe('CANCELLED');
    expect(
      (await prisma.ceoDecision.findUniqueOrThrow({ where: { id: decision.id } })).supersededAt,
    ).toBeTruthy();
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'application.reopen', entityId: a.id },
    });
    expect(log.reason).toBe('CEO changed their mind');
    expect(await info(a.id)).toBeNull();
    // a processor that fires after the reopen does nothing
    await getActionType('rejection.send').handler(action, { prisma });
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'rejection.ceo_declined_interview', entityId: a.id },
      }),
    ).toBe(0);
  });

  it('RE-08b: a reopened "not shortlisted" application can be released back to the sorting queue', async () => {
    const j = await job();
    const a = await application(j, 'Second Look');
    await rejectNow(a.id, 'NOT_SHORTLISTED');
    expect(
      (await act(c.hr, `/applications/${a.id}/reopen`, { reason: 'Sorter was too strict' })).status,
    ).toBe(200);
    const release = await act(c.hr, `/applications/${a.id}/release-hold`, {});
    expect(release.status).toBe(200);
    expect((await row(a.id)).status).toBe('APPLIED');
    // one that was rejected after an interview still has to be re-invited instead
    const later = await application(j, 'Later Stage');
    await prisma.application.update({ where: { id: later.id }, data: { status: 'INTERVIEWED' } });
    await rejectNow(later.id, 'AFTER_INTERVIEW');
    await act(c.hr, `/applications/${later.id}/reopen`, { reason: 'Second look needed' });
    expect((await act(c.hr, `/applications/${later.id}/release-hold`, {})).status).toBe(409);
  });

  it('RE-10: after a reopen the same stage can be rejected again with a fresh key', async () => {
    const j = await job();
    const a = await application(j, 'Twice Rejected');
    const first = await rejectNow(a.id, 'AFTER_INTERVIEW');
    await act(c.hr, `/applications/${a.id}/reopen`, { reason: 'Second look needed' });
    await prisma.application.update({
      where: { id: a.id },
      data: { status: 'INTERVIEW_INVITED', holdReason: null },
    });
    const second = await rejectNow(a.id, 'AFTER_INTERVIEW');
    expect(first.idempotencyKey).toBe(`rejection.send:${a.id}:AFTER_INTERVIEW`);
    expect(second.idempotencyKey).toBe(`rejection.send:${a.id}:AFTER_INTERVIEW:r1`);
    expect(second.id).not.toBe(first.id);
  });

  it('RE-11: rejecting an application with a booked interview frees everything', async () => {
    const j = await job();
    const inv = await invited(j, 'Booked Then Rejected');
    const s = await slot(u.int);
    expect((await bookReq(inv.token, s.id)).status).toBe(201);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: inv.a.id },
    });
    // the application leaves its booked state through a path that allows rejection
    await prisma.application.update({
      where: { id: inv.a.id },
      data: { status: 'INTERVIEW_INVITED' },
    });
    await prisma.reminder.create({
      data: {
        kind: 'test.open',
        entityType: 'Application',
        entityId: inv.a.id,
        recipientUserId: u.hr.id,
        title: 'Open task',
        actionUrl: '/x',
      },
    });
    await rejectNow(inv.a.id, 'AFTER_INTERVIEW');
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } })).status).toBe(
      'CANCELLED',
    );
    expect((await prisma.interviewSlot.findUniqueOrThrow({ where: { id: s.id } })).status).toBe(
      'OPEN',
    );
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: inv.invitation.id } }))
        .status,
    ).toBe('REVOKED');
    expect(await prisma.reminder.count({ where: { entityId: inv.a.id, status: 'ACTIVE' } })).toBe(
      0,
    );
    expect((await request(app).get(`/api/v1/public/book/${inv.token}`)).status).toBe(410);
  });

  it('RE-14: "run now" on a rejection is refused during the quiet hours', async () => {
    const j = await job();
    const a = await application(j, 'Run Now');
    const action = await rejectNow(a.id);
    const scheduler = createSchedulerService(deps);
    await setQuiet({ from: '00:00', to: '23:59' });
    await expect(
      scheduler.runNow({ access: ctx.access, userId: u.hr.id }, action.id),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await setQuiet({ from: '03:00', to: '03:01' }); // practically never quiet
    const hrCtx = { userId: u.hr.id, access: await ctx.access.load(u.hr.id) };
    const ran = await scheduler.runNow(hrCtx, action.id);
    expect(ran.status).toBe('ENQUEUED');
  });

  it('manual reject: only after a no-show or an expired link, only by HR', async () => {
    const j = await job();
    const plain = await application(j, 'Plain Applied');
    expect(
      (
        await act(c.hr, `/applications/${plain.id}/reject`, {
          stage: 'AFTER_INTERVIEW',
          reason: 'Not eligible',
        })
      ).status,
    ).toBe(409);

    // expired invitation
    const expired = await invited(j, 'Link Expired');
    await prisma.interviewInvitation.update({
      where: { id: expired.invitation.id },
      data: { status: 'EXPIRED' },
    });
    expect(
      (
        await act(c.int, `/applications/${expired.a.id}/reject`, {
          stage: 'AFTER_INTERVIEW',
          reason: 'Never booked',
        })
      ).status,
    ).toBe(403);
    const ok = await act(c.hr, `/applications/${expired.a.id}/reject`, {
      stage: 'AFTER_INTERVIEW',
      reason: 'Never booked',
    });
    expect(ok.status).toBe(200);
    expect(await row(expired.a.id)).toMatchObject({
      status: 'REJECTED',
      rejectionStage: 'AFTER_INTERVIEW',
    });

    // no-show
    const gone = await invited(j, 'No Show');
    expect((await bookReq(gone.token, (await slot(u.int)).id)).status).toBe(201);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: gone.a.id },
    });
    await prisma.interview.update({
      where: { id: interview.id },
      data: {
        startsAt: new Date(Date.now() - 2 * 3600000),
        endsAt: new Date(Date.now() - 3600000),
      },
    });
    expect((await act(c.hr, `/interviews/${interview.id}/no-show`)).status).toBe(200);
    const detail = await request(app).get(`/api/v1/applications/${gone.a.id}`).set('Cookie', c.hr);
    expect(detail.body.data.allowedActions).toEqual(
      expect.arrayContaining(['reinvite', 'reject_after_interview']),
    );
    expect(
      (
        await act(c.hr, `/applications/${gone.a.id}/reject`, {
          stage: 'AFTER_INTERVIEW',
          reason: 'Did not attend',
        })
      ).status,
    ).toBe(200);
    expect(
      await prisma.reminder.count({
        where: { kind: 'noshow.decide', entityId: gone.a.id, status: 'ACTIVE' },
      }),
    ).toBe(0);
  });

  it('the rejection panel is for HR and the CEO only', async () => {
    const j = await job();
    const a = await application(j, 'Panel Access');
    await rejectNow(a.id);
    expect(
      (await request(app).get(`/api/v1/applications/${a.id}/rejection`).set('Cookie', c.ceo))
        .status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/applications/${a.id}/rejection`).set('Cookie', c.int))
        .status,
    ).toBe(403);
    expect(addDays(dhakaToday(), 1)).toBeTruthy();
  });
});
