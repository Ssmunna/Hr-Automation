import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays, clock } from '../src/lib/time.js';
import { inviteToBook } from '../src/modules/interviews/invitations.service.js';
import { getActionType } from '../src/modules/scheduler/types.js';
import '../src/modules/interviews/interviews.actions.js';

describe.skipIf(!hasDb)('CEO decisions (CE-01 … CE-10)', () => {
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

  const getAs = (cookie, path) => request(app).get(`/api/v1${path}`).set('Cookie', cookie);
  const act = (cookie, path, body = {}) => post(app, `/api/v1${path}`, cookie).send(body);

  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;

  const answers = (verdict, tech = false) =>
    tech
      ? { verdict, technical_skill: 4, problem_solving: 4, comments: 'Solid answers on the whole.' }
      : {
          verdict,
          technical_depth: 4,
          communication: 4,
          problem_solving: 3,
          culture_fit: 5,
          comments: 'Good conversation overall.',
        };
  async function give(cookie, interviewId, verdict, { tech = false } = {}) {
    const form = await getAs(cookie, `/interviews/${interviewId}/feedback/form`);
    expect(form.status).toBe(200);
    return act(cookie, `/interviews/${interviewId}/feedback`, {
      versionId: form.body.data.versionId,
      answers: answers(verdict, tech),
    });
  }

  const decide = (cookie, applicationId, kind, body, key) => {
    const r = post(app, `/api/v1/decisions/${applicationId}/${kind}`, cookie);
    return (key ? r.set('Idempotency-Key', key) : r).send(body);
  };

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'CEENG' },
      update: {},
      create: { code: 'CEENG', name: 'Engineering (CEO test)' },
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
    for (const k of ['hr', 'sorter', 'sorter2', 'int', 'int2', 'tech', 'ceo', 'deleg', 'outsider'])
      u[k] = await createUser(prisma, `ce-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.ceo, 'CEO');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.sorter2, 'CV_SORTER', eng.id);
    for (const k of ['int', 'int2']) await only(u[k], 'INTERVIEWER', eng.id);
    await only(u.tech, 'TECH_REVIEWER');
    await only(u.deleg, 'SUPERVISOR', eng.id);
    await only(u.outsider, 'CV_SORTER', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => {
    clock.reset();
    return prisma.$disconnect();
  });

  let ceoHour = 30;
  const ceoSlotTime = () => {
    // one hour apart, so the CEO's own slots never overlap
    ceoHour += 2;
    const startsAt = new Date(Date.now() + ceoHour * 3600000);
    startsAt.setUTCMinutes(0, 0, 0);
    return { startsAt, endsAt: new Date(startsAt.getTime() + 3600000) };
  };
  const noDelegation = async () => {
    await prisma.approvalDelegation.deleteMany({ where: { delegateId: u.deleg.id } });
    await ctx.access.invalidateAll();
  };
  const delegate = async (over = {}) => {
    await noDelegation();
    await prisma.approvalDelegation.create({
      data: {
        delegatorId: u.ceo.id,
        delegateId: u.deleg.id,
        permissionKeys: ['selection.decide'],
        startsAt: new Date(Date.now() - 3600000),
        endsAt: new Date(Date.now() + 3600000),
        reason: 'CEO travelling',
        ...over,
      },
    });
    await ctx.access.invalidateAll();
  };
  const jobWithPanel = async () => {
    const j = await job();
    await prisma.circularAssignment.create({
      data: { circularId: j.id, userId: u.int2.id, role: 'INTERVIEWER', assignedById: u.hr.id },
    });
    return j;
  };
  /** a candidate whose reviewers were split: waiting for the CEO to choose */
  async function split(name = 'Rafi Ahmed') {
    const j = await jobWithPanel();
    const inv = await invited(j, name);
    expect((await bookReq(inv.token, (await slot(u.int)).id)).status).toBe(201);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: inv.a.id },
    });
    await post(app, `/api/v1/interviews/${interview.id}/panel`, c.hr).send({ userId: u.int2.id });
    await prisma.interview.update({
      where: { id: interview.id },
      data: {
        startsAt: new Date(Date.now() - 2 * 3600000),
        endsAt: new Date(Date.now() - 3600000),
      },
    });
    await give(c.int, interview.id, 'like');
    await give(c.int2, interview.id, 'dislike');
    return { ...inv, interview, j };
  }

  it('CE-01: the CEO takes the final interview', async () => {
    const { a } = await split();
    expect(await statusOf(a.id)).toBe('CEO_CHOICE_PENDING');
    const res = await decide(c.ceo, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' });
    expect(res.status).toBe(200);
    expect(res.body.data.application.status).toBe('FINAL_INVITED');
    const inv = await prisma.interviewInvitation.findFirstOrThrow({
      where: { applicationId: a.id, round: 'FINAL' },
    });
    expect(inv.status).toBe('OPEN');
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'final_interview.invited', entityId: a.id },
      }),
    ).toBe(1);
    expect(
      await prisma.reminder.count({
        where: { kind: 'ceo.choice', entityId: a.id, status: 'ACTIVE' },
      }),
    ).toBe(0);
    const d = await prisma.ceoDecision.findFirstOrThrow({ where: { applicationId: a.id } });
    expect(d).toMatchObject({
      kind: 'INTERVIEW_CHOICE',
      outcome: 'TAKE_INTERVIEW',
      decidedById: u.ceo.id,
    });
  });

  it('CE-02: rejecting needs a note and schedules a polite email', async () => {
    const { a } = await split('Nusrat Jahan');
    expect((await decide(c.ceo, a.id, 'choice', { outcome: 'REJECT' })).status).toBe(400);
    expect((await decide(c.ceo, a.id, 'choice', { outcome: 'REJECT', note: 'no' })).status).toBe(
      400,
    );
    expect(await statusOf(a.id)).toBe('CEO_CHOICE_PENDING');
    const res = await decide(c.ceo, a.id, 'choice', {
      outcome: 'REJECT',
      note: 'Not the right profile for us',
    });
    expect(res.status).toBe(200);
    const row = await prisma.application.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ status: 'REJECTED', rejectionStage: 'CEO_DECLINED_INTERVIEW' });
    expect(row.rejectionActionId).toBeTruthy();
    expect(row.rejectionReason).toBe('Not the right profile for us');
  });

  it('CE-04: the CEO and a delegate at the same moment — one decision, the other told who decided', async () => {
    const { a } = await split('Imran Hossain');
    await delegate();
    const [r1, r2] = await Promise.all([
      decide(c.ceo, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' }),
      decide(c.deleg, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('INVALID_STATE');
    expect(loser.body.error.details.decidedBy).toBeTruthy();
    expect(await prisma.ceoDecision.count({ where: { applicationId: a.id } })).toBe(1);
    expect(
      await prisma.interviewInvitation.count({ where: { applicationId: a.id, round: 'FINAL' } }),
    ).toBe(1);
  });

  it('CE-05: a delegate decides on behalf of the CEO during the delegation, not after it', async () => {
    await noDelegation();
    const { a } = await split('Tasnim Rahman');
    expect((await decide(c.deleg, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' })).status).toBe(403);
    await delegate();
    const res = await decide(c.deleg, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' });
    expect(res.status).toBe(200);
    const d = await prisma.ceoDecision.findFirstOrThrow({ where: { applicationId: a.id } });
    expect(d).toMatchObject({ decidedById: u.deleg.id, onBehalfOfUserId: u.ceo.id });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'ceo.decision', entityId: a.id },
    });
    expect(log.onBehalfOfUserId).toBe(u.ceo.id);
    await prisma.approvalDelegation.updateMany({
      where: { delegateId: u.deleg.id },
      data: { endsAt: new Date(Date.now() - 1000) },
    });
    await ctx.access.invalidateAll();
    const other = await split('After Delegation');
    expect(
      (await decide(c.deleg, other.a.id, 'choice', { outcome: 'TAKE_INTERVIEW' })).status,
    ).toBe(403);
  });

  it('the same Idempotency-Key twice gives one decision and the same answer', async () => {
    const { a } = await split('Replay Person');
    const key = `choice-${run}-12345678`;
    const first = await decide(c.ceo, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' }, key);
    const replay = await decide(c.ceo, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' }, key);
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await prisma.ceoDecision.count({ where: { applicationId: a.id } })).toBe(1);
  });

  it('CE-10: with no CEO final slots, the CEO and HR are asked to add some and the candidate sees the empty state', async () => {
    // The test database is shared: other suites leave open final slots of their own CEO users behind.
    await prisma.interviewSlot.updateMany({
      where: { round: 'FINAL', status: 'OPEN', ownerUserId: { not: u.ceo.id } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    const { a, j } = await split('No Slots');
    await decide(c.ceo, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' });
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'slots.needed', entityId: j.id },
    });
    expect(ev.payload.panelUserIds).toContain(u.ceo.id);
    const inv = await prisma.interviewInvitation.findFirstOrThrow({
      where: { applicationId: a.id, round: 'FINAL' },
    });
    const full = await prisma.actionToken.findFirstOrThrow({ where: { id: inv.tokenId } });
    expect(full.purpose).toBe('INTERVIEW_BOOKING');
    const page = await request(app).get(
      `/api/v1/public/book/${(await prisma.outboxEvent.findFirstOrThrow({ where: { eventKey: 'final_interview.invited', entityId: a.id } })).payload.token}`,
    );
    expect(page.status).toBe(200);
    expect(page.body.data).toMatchObject({ round: 'FINAL', slots: [] });
  });

  /** from CEO choice to a completed final interview */
  async function afterFinal(name) {
    const { a, j } = await split(name);
    const ceoSlot = await prisma.interviewSlot.create({
      data: {
        ownerUserId: u.ceo.id,
        round: 'FINAL',
        ...ceoSlotTime(),
        mode: 'ONLINE',
        meetingUrl: 'https://meet.example.com/ceo',
        createdById: u.ceo.id,
      },
    });
    await decide(c.ceo, a.id, 'choice', { outcome: 'TAKE_INTERVIEW' });
    const token = (
      await prisma.outboxEvent.findFirstOrThrow({
        where: { eventKey: 'final_interview.invited', entityId: a.id },
      })
    ).payload.token;
    expect((await bookReq(token, ceoSlot.id)).status).toBe(201);
    expect(await statusOf(a.id)).toBe('FINAL_BOOKED');
    const final = await prisma.interview.findFirstOrThrow({
      where: { applicationId: a.id, round: 'FINAL' },
    });
    await prisma.interview.update({
      where: { id: final.id },
      data: {
        startsAt: new Date(Date.now() - 2 * 3600000),
        endsAt: new Date(Date.now() - 3600000),
      },
    });
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { idempotencyKey: `interview.complete:${final.id}` },
    });
    await getActionType('interview.complete').handler(action, { prisma });
    return { a, j, final };
  }

  it('CE-07: when the final interview is over the CEO (and a delegate) are asked for the final decision', async () => {
    await delegate();
    const { a } = await afterFinal('Final Person');
    expect(await statusOf(a.id)).toBe('CEO_DECISION_PENDING');
    const tasks = await prisma.reminder.findMany({
      where: { kind: 'ceo.decide', entityId: a.id, status: 'ACTIVE' },
    });
    const who = tasks.map((t) => t.recipientUserId);
    expect(who).toContain(u.ceo.id);
    expect(who).toContain(u.deleg.id);
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'ceo.decision_requested', entityId: a.id },
      }),
    ).toBe(1);
    const waiting = await request(app).get('/api/v1/decisions?kind=final').set('Cookie', c.ceo);
    expect(waiting.body.data.map((r) => r.applicationId)).toContain(a.id);
  });

  it('CE-08: Select makes the candidate SELECTED, tells HR and the CEO, and nobody else', async () => {
    const { a } = await afterFinal('Selected Person');
    expect((await decide(c.hr, a.id, 'final', { outcome: 'SELECT' })).status).toBe(403);
    const res = await decide(c.ceo, a.id, 'final', { outcome: 'SELECT' });
    expect(res.status).toBe(200);
    expect(await statusOf(a.id)).toBe('SELECTED');
    expect(
      await prisma.reminder.count({
        where: { kind: 'ceo.decide', entityId: a.id, status: 'ACTIVE' },
      }),
    ).toBe(0);
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'selection.selected', entityId: a.id },
    });
    expect(ev.payload.candidate.email).toBeUndefined(); // the candidate is not an audience here
    expect(
      (
        await prisma.notificationEvent.findUniqueOrThrow({
          where: { key: 'selection.selected' },
          include: { rules: true },
        })
      ).rules
        .map((r) => r.audience)
        .sort(),
    ).toEqual(['CEO', 'CEO', 'HR', 'HR']);
    expect((await decide(c.ceo, a.id, 'final', { outcome: 'SELECT' })).status).toBe(409);
    const detail = await request(app).get(`/api/v1/decisions/${a.id}`).set('Cookie', c.hr);
    expect(detail.status).toBe(200);
    expect(detail.body.data.decisions.map((d) => d.outcome)).toEqual(['TAKE_INTERVIEW', 'SELECT']);
    expect(detail.body.data.canDecide).toBe(false);
  });

  it('a final Reject needs a note and schedules the polite email (AFTER_CEO)', async () => {
    const { a } = await afterFinal('Rejected Person');
    expect((await decide(c.ceo, a.id, 'final', { outcome: 'REJECT' })).status).toBe(400);
    expect(
      (
        await decide(c.ceo, a.id, 'final', {
          outcome: 'REJECT',
          note: 'Salary expectations too high',
        })
      ).status,
    ).toBe(200);
    const row = await prisma.application.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ status: 'REJECTED', rejectionStage: 'AFTER_CEO' });
    expect(row.rejectionActionId).toBeTruthy();
  });

  it('the choice and the final decision cannot be mixed up or made on the wrong state', async () => {
    const { a } = await split('Wrong Kind');
    const res = await decide(c.ceo, a.id, 'final', { outcome: 'SELECT' });
    expect(res.status).toBe(409);
    expect(await statusOf(a.id)).toBe('CEO_CHOICE_PENDING');
    expect(
      (await decide(c.ceo, randomUUID(), 'choice', { outcome: 'TAKE_INTERVIEW' })).status,
    ).toBe(404);
  });

  it('the detail shows the reviewers side by side; the inbox and detail are for the CEO, delegates and HR only', async () => {
    const { a } = await split('Detail Person');
    const res = await request(app).get(`/api/v1/decisions/${a.id}`).set('Cookie', c.ceo);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.kind).toBe('choice');
    expect(d.candidate).toMatchObject({ name: 'Detail Person', expectedSalary: '50000' });
    expect(d.feedback.map((f) => f.verdict).sort()).toEqual(['DISLIKE', 'LIKE']);
    expect(d.feedback[0].ratings.map((r) => r.label)).toContain('Communication');
    expect(d.firstInterview).toBeTruthy();
    expect(d.canDecide).toBe(true);
    expect(
      (await request(app).get(`/api/v1/decisions/${a.id}`).set('Cookie', c.hr)).body.data.canDecide,
    ).toBe(false);
    for (const who of [c.int, c.sorter, c.outsider])
      expect((await request(app).get(`/api/v1/decisions/${a.id}`).set('Cookie', who)).status).toBe(
        403,
      );
    expect((await request(app).get('/api/v1/decisions').set('Cookie', c.int)).status).toBe(403);
    const list = (await request(app).get('/api/v1/decisions?kind=choice').set('Cookie', c.hr)).body
      .data;
    expect(list.find((r) => r.applicationId === a.id)).toMatchObject({
      kind: 'choice',
      candidateName: 'Detail Person',
    });
  });

  it('final invitations of a circular list the invited candidates and the CEO’s open slots', async () => {
    const { a, j } = await afterFinal('Invited Person');
    const open = await prisma.interviewSlot.create({
      data: {
        ownerUserId: u.ceo.id,
        round: 'FINAL',
        ...ceoSlotTime(),
        mode: 'ONLINE',
        meetingUrl: 'https://meet.example.com/ceo2',
        createdById: u.ceo.id,
      },
    });
    const res = await request(app)
      .get(`/api/v1/circulars/${j.id}/final-invitations`)
      .set('Cookie', c.hr);
    expect(res.status).toBe(200);
    expect(res.body.data.invitations.map((i) => i.applicationId)).toEqual([a.id]);
    expect(res.body.data.openSlots.map((s) => s.id)).toContain(open.id);
    expect(
      (await request(app).get(`/api/v1/circulars/${j.id}/final-invitations`).set('Cookie', c.int))
        .status,
    ).toBe(403);
  });
});
