import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { addDays, clock } from '../src/lib/time.js';
import { inviteToBook } from '../src/modules/interviews/invitations.service.js';
import { getActionType } from '../src/modules/scheduler/types.js';
import '../src/modules/interviews/interviews.actions.js';

describe.skipIf(!hasDb)('Staff interviews (IV-01 … IV-07)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, formVersion, applicationVersion, location;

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
          education: 'BSc in CSE',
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
  const get = (token, path = '') => request(app).get(`/api/v1/public/book/${token}${path}`);
  const bookReq = (token, slotId) => post(app, `/api/v1/public/book/${token}`).send({ slotId });
  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;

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

  const getAs = (cookie, path) => request(app).get(`/api/v1${path}`).set('Cookie', cookie);
  const act = (cookie, path, body = {}) => post(app, `/api/v1${path}`, cookie).send(body);

  /** a booked first interview owned by u.int, candidate booked through the public link */
  async function booked(j, name = 'Rafi Ahmed') {
    const inv = await invited(j, name);
    const s = await slot(u.int);
    expect((await bookReq(inv.token, s.id)).status).toBe(201);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: inv.a.id },
    });
    return { ...inv, slot: s, interview };
  }
  const startInPast = (interview) =>
    prisma.interview.update({
      where: { id: interview.id },
      data: {
        startsAt: new Date(Date.now() - 2 * 3600000),
        endsAt: new Date(Date.now() - 3600000),
      },
    });

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'IVENG' },
      update: {},
      create: { code: 'IVENG', name: 'Engineering (interviews test)' },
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
    for (const k of ['hr', 'sorter', 'sorter2', 'int', 'int2', 'int3', 'tech', 'ceo', 'sup'])
      u[k] = await createUser(prisma, `iv-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.ceo, 'CEO');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.sorter2, 'CV_SORTER', eng.id);
    for (const k of ['int', 'int2', 'int3']) await only(u[k], 'INTERVIEWER', eng.id);
    await only(u.tech, 'TECH_REVIEWER');
    await only(u.sup, 'SUPERVISOR', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => {
    clock.reset();
    return prisma.$disconnect();
  });

  it('IV-01: HR sees every interview, a supervisor their department, an interviewer only their own', async () => {
    const j = await job();
    await prisma.circularAssignment.create({
      data: { circularId: j.id, userId: u.int2.id, role: 'INTERVIEWER', assignedById: u.hr.id },
    });
    const mine = await booked(j, 'Nusrat Jahan');
    const other = await invited(j, 'Imran Hossain');
    const s2 = await slot(u.int2);
    await bookReq(other.token, s2.id);
    const theirs = await prisma.interview.findFirstOrThrow({
      where: { applicationId: other.a.id },
    });
    const ids = async (cookie, qs = '') =>
      (await getAs(cookie, `/interviews?circularId=${j.id}${qs}`)).body.data
        .map((r) => r.id)
        .sort();
    expect(await ids(c.hr)).toEqual([mine.interview.id, theirs.id].sort());
    expect(await ids(c.sup)).toEqual([mine.interview.id, theirs.id].sort());
    expect(await ids(c.int)).toEqual([mine.interview.id]);
    expect(await ids(c.int2)).toEqual([theirs.id]);
    expect(await ids(c.int3)).toEqual([]);
    expect(await ids(c.hr, '&tab=past')).toEqual([]);
    const row = (await getAs(c.hr, `/interviews?circularId=${j.id}&round=FIRST`)).body.data[0];
    expect(row.panel[0].name).toBeTruthy();
    expect(row.feedback).toEqual({ submitted: 0, expected: 1 });
    expect((await getAs(c.int3, `/interviews/${mine.interview.id}`)).status).toBe(404);
    expect((await request(app).get('/api/v1/interviews')).status).toBe(401);
    // once it is over it moves to the past tab
    await startInPast(mine.interview);
    expect(await ids(c.hr, '&tab=past')).toContain(mine.interview.id);
    expect(await ids(c.hr, '&tab=upcoming')).not.toContain(mine.interview.id);
    expect(await ids(c.hr, '&tab=needs-feedback')).toContain(mine.interview.id);
  });

  it('IV-02: the detail shows candidate, panel and only the actions this person may take', async () => {
    const j = await job({ tech: true });
    const { interview, a } = await booked(j);
    const hr = (await getAs(c.hr, `/interviews/${interview.id}`)).body.data;
    expect(hr.application).toMatchObject({
      id: a.id,
      candidateName: 'Rafi Ahmed',
      status: 'INTERVIEW_BOOKED',
    });
    expect(hr.panel.map((m) => m.role).sort()).toEqual(['OWNER', 'TECH_REVIEWER']);
    expect(hr.actions).toMatchObject({
      reschedule: true,
      cancel: true,
      noShow: false,
      addPanel: true,
    });
    const owner = (await getAs(c.int, `/interviews/${interview.id}`)).body.data;
    expect(owner.actions).toMatchObject({ reschedule: true, cancel: true, addPanel: false });
    const reviewer = (await getAs(c.tech, `/interviews/${interview.id}`)).body.data;
    expect(reviewer.actions).toMatchObject({
      reschedule: false,
      cancel: false,
      noShow: false,
      addPanel: false,
    });
    await startInPast(interview);
    expect((await getAs(c.int, `/interviews/${interview.id}`)).body.data.actions.noShow).toBe(true);
    expect((await getAs(c.tech, `/interviews/${interview.id}`)).body.data.actions.noShow).toBe(
      false,
    );
    expect((await getAs(c.tech, `/interviews/${interview.id}`)).body.data.canGiveFeedback).toBe(
      true,
    );
  });

  it('IV-03: HR or the slot owner cancels; the slot reopens and the candidate and panel are told', async () => {
    const j = await job();
    const one = await booked(j, 'Nusrat Jahan');
    expect(
      (await act(c.hr, `/interviews/${one.interview.id}/cancel`, { reason: 'no' })).status,
    ).toBe(400);
    const res = await act(c.hr, `/interviews/${one.interview.id}/cancel`, {
      reason: 'Panel is not available',
    });
    expect(res.status).toBe(200);
    expect(
      (await prisma.interview.findUniqueOrThrow({ where: { id: one.interview.id } })).cancelReason,
    ).toBe('Panel is not available');
    expect(
      (await prisma.interviewSlot.findUniqueOrThrow({ where: { id: one.slot.id } })).status,
    ).toBe('OPEN');
    expect((await prisma.application.findUniqueOrThrow({ where: { id: one.a.id } })).status).toBe(
      'INTERVIEW_INVITED',
    );
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: one.invitation.id } }))
        .status,
    ).toBe('OPEN');
    for (const key of ['interview.cancelled', 'interview.panel_cancelled'])
      expect(await prisma.outboxEvent.count({ where: { eventKey: key, entityId: one.a.id } })).toBe(
        1,
      );
    expect(
      (await act(c.hr, `/interviews/${one.interview.id}/cancel`, { reason: 'again again' })).status,
    ).toBe(409);
    // the owner may cancel their own; another interviewer cannot even see it
    const two = await booked(j, 'Tasnim Rahman');
    expect(
      (await act(c.int3, `/interviews/${two.interview.id}/cancel`, { reason: 'not mine at all' }))
        .status,
    ).toBe(404);
    expect(
      (await act(c.int, `/interviews/${two.interview.id}/cancel`, { reason: 'I am unwell today' }))
        .status,
    ).toBe(200);
  });

  it('IV-04: HR reschedules to any open slot, even soon, and the candidate gets a new link', async () => {
    const j = await job();
    const { interview, a, slot: old } = await booked(j);
    const options = await getAs(c.hr, `/interviews/${interview.id}/slots`);
    expect(options.status).toBe(200);
    expect(options.body.data.some((x) => x.ownerName)).toBe(true);
    expect((await getAs(c.int3, `/interviews/${interview.id}/slots`)).status).toBe(404);
    const soon = new Date(Date.now() + 3 * 3600000);
    const near = await prisma.interviewSlot.create({
      data: {
        ownerUserId: u.int.id,
        startsAt: soon,
        endsAt: new Date(soon.getTime() + 1800000),
        mode: 'ONLINE',
        meetingUrl: 'https://meet.example.com/x',
        createdById: u.int.id,
      },
    });
    const res = await act(c.hr, `/interviews/${interview.id}/reschedule`, {
      slotId: near.id,
      reason: 'Candidate asked by phone',
    });
    expect(res.status).toBe(200);
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } })).status).toBe(
      'RESCHEDULED',
    );
    const now = await prisma.interview.findFirstOrThrow({
      where: { applicationId: a.id, status: 'BOOKED' },
    });
    expect(now).toMatchObject({
      slotId: near.id,
      replacesInterviewId: interview.id,
      mode: 'ONLINE',
    });
    expect((await prisma.interviewSlot.findUniqueOrThrow({ where: { id: old.id } })).status).toBe(
      'OPEN',
    );
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'interview.rescheduled', entityId: a.id },
    });
    expect(ev.payload.token).toBeTruthy();
    // the fresh link works, the earlier one is replaced
    const view = await request(app).get(`/api/v1/public/book/${ev.payload.token}`);
    expect(view.status).toBe(200);
    expect(view.body.data.booking.interviewId).toBe(now.id);
    // a taken slot is refused
    const taken = await slot(u.int, { status: 'BOOKED' });
    expect(
      (
        await act(c.hr, `/interviews/${now.id}/reschedule`, {
          slotId: taken.id,
          reason: 'try a booked slot',
        })
      ).status,
    ).toBe(409);
  });

  it('IV-05: no-show needs the start to have passed, puts the application on hold and tasks HR', async () => {
    const j = await job();
    const { interview, a } = await booked(j);
    expect((await act(c.int, `/interviews/${interview.id}/no-show`)).status).toBe(409); // not started
    await startInPast(interview);
    expect((await act(c.int3, `/interviews/${interview.id}/no-show`)).status).toBe(404);
    const res = await act(c.int, `/interviews/${interview.id}/no-show`);
    expect(res.status).toBe(200);
    const row = await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } });
    expect(row.status).toBe('NO_SHOW');
    expect(row.noShowById).toBe(u.int.id);
    const application = await prisma.application.findUniqueOrThrow({ where: { id: a.id } });
    expect(application.status).toBe('ON_HOLD');
    expect(application.holdReason).toMatch(/^No-show on /);
    expect(
      await prisma.reminder.count({
        where: {
          kind: 'noshow.decide',
          entityId: a.id,
          recipientUserId: u.hr.id,
          status: 'ACTIVE',
        },
      }),
    ).toBe(1);
    expect(
      (
        await prisma.scheduledAction.findUniqueOrThrow({
          where: { idempotencyKey: `interview.complete:${interview.id}` },
        })
      ).status,
    ).toBe('CANCELLED');
    expect((await act(c.hr, `/interviews/${interview.id}/no-show`)).status).toBe(409);
  });

  it('IV-05b: a no-show after completion also works, but not once feedback has routed', async () => {
    const j = await job();
    const done = await booked(j, 'Nusrat Jahan');
    await startInPast(done.interview);
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { idempotencyKey: `interview.complete:${done.interview.id}` },
    });
    await getActionType('interview.complete').handler(action, { prisma });
    expect((await prisma.application.findUniqueOrThrow({ where: { id: done.a.id } })).status).toBe(
      'INTERVIEWED',
    );
    expect((await act(c.hr, `/interviews/${done.interview.id}/no-show`)).status).toBe(200);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: done.a.id } })).status).toBe(
      'ON_HOLD',
    );
    expect(
      await prisma.reminder.count({
        where: { kind: 'feedback.submit', entityId: done.interview.id, status: 'ACTIVE' },
      }),
    ).toBe(0);

    const routed = await booked(j, 'Imran Hossain');
    await startInPast(routed.interview);
    await prisma.interview.update({
      where: { id: routed.interview.id },
      data: { routingOutcome: 'ALL_LIKE', routedAt: new Date() },
    });
    expect((await act(c.hr, `/interviews/${routed.interview.id}/no-show`)).status).toBe(409);
  });

  it('IV-06: HR re-invites after a no-show with a fresh link; only HR may', async () => {
    const j = await job();
    const { interview, a, invitation, token } = await booked(j);
    await startInPast(interview);
    await act(c.hr, `/interviews/${interview.id}/no-show`);
    expect(
      (
        await act(c.int, `/applications/${a.id}/reinvite`, {
          round: 'FIRST',
          reason: 'second chance',
        })
      ).status,
    ).toBe(403);
    expect(
      (await act(c.hr, `/applications/${a.id}/reinvite`, { round: 'FIRST', reason: 'x' })).status,
    ).toBe(400);
    const res = await act(c.hr, `/applications/${a.id}/reinvite`, {
      round: 'FIRST',
      reason: 'Candidate was ill',
    });
    expect(res.status).toBe(201);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: a.id } })).status).toBe(
      'INTERVIEW_INVITED',
    );
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: a.id } })).holdReason,
    ).toBeNull();
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).status,
    ).toBe('REVOKED');
    expect((await request(app).get(`/api/v1/public/book/${token}`)).status).toBe(410);
    const fresh = await prisma.interviewInvitation.findUniqueOrThrow({
      where: { id: res.body.data.invitationId },
    });
    expect(fresh.status).toBe('OPEN');
    expect(
      await prisma.reminder.count({
        where: { kind: 'noshow.decide', entityId: a.id, status: 'ACTIVE' },
      }),
    ).toBe(0);
    // a new invite email was queued, and a candidate in the wrong state cannot be re-invited
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'interview.invited', entityId: a.id } }),
    ).toBe(2);
    const applied = await application(j, 'Wrong State');
    expect(
      (
        await act(c.hr, `/applications/${applied.id}/reinvite`, {
          round: 'FIRST',
          reason: 'not invited yet',
        })
      ).status,
    ).toBe(409);
  });

  it('IV-07: HR adds an assigned interviewer to the panel and is warned about a clash', async () => {
    const j = await job();
    await prisma.circularAssignment.create({
      data: { circularId: j.id, userId: u.int2.id, role: 'INTERVIEWER', assignedById: u.hr.id },
    });
    const { interview } = await booked(j);
    expect(
      (await act(c.int, `/interviews/${interview.id}/panel`, { userId: u.int2.id })).status,
    ).toBe(403);
    expect(
      (await act(c.hr, `/interviews/${interview.id}/panel`, { userId: u.int3.id })).status,
    ).toBe(400); // not assigned
    await prisma.interviewSlot.create({
      data: {
        ownerUserId: u.int2.id,
        startsAt: interview.startsAt,
        endsAt: interview.endsAt,
        mode: 'ONLINE',
        meetingUrl: 'https://meet.example.com/y',
        createdById: u.int2.id,
      },
    });
    const res = await act(c.hr, `/interviews/${interview.id}/panel`, { userId: u.int2.id });
    expect(res.status).toBe(201);
    expect(res.body.data.panel.map((m) => m.userId).sort()).toEqual([u.int.id, u.int2.id].sort());
    expect(res.body.data.warnings).toEqual(['This person has their own slot at that time']);
    expect(
      (await act(c.hr, `/interviews/${interview.id}/panel`, { userId: u.int2.id })).status,
    ).toBe(409);
    expect((await getAs(c.int2, `/interviews/${interview.id}`)).status).toBe(200); // now sees it
  });
});
