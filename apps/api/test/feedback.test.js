import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays, clock } from '../src/lib/time.js';
import { inviteToBook } from '../src/modules/interviews/invitations.service.js';
import { route } from '../src/modules/interviews/routing.js';
import { createTemplatesService } from '../src/modules/templates/templates.service.js';
import '../src/modules/interviews/interviews.actions.js';

describe('route() (FR-01)', () => {
  it.each([
    [2, 2, 2, 'ALL_LIKE'],
    [2, 2, 1, 'SOME_LIKE'],
    [2, 2, 0, 'NONE_LIKE'],
    [2, 1, 1, null],
    [0, 0, 0, 'BLOCKED'],
    [1, 1, 1, 'ALL_LIKE'],
    [1, 1, 0, 'NONE_LIKE'],
    [3, 3, 2, 'SOME_LIKE'],
  ])('expected %i, submitted %i, likes %i → %s', (expected, submitted, likes, out) => {
    expect(route({ expected, submitted, likes })).toBe(out);
  });
});

describe.skipIf(!hasDb)('Feedback and routing (FR-02 … FR-13)', () => {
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

  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;

  /** a booked first interview with u.int as owner and u.int2 added, already started */
  async function started(j, name = 'Rafi Ahmed', { addPanel = true } = {}) {
    const inv = await invited(j, name);
    const s = await slot(u.int);
    expect((await bookReq(inv.token, s.id)).status).toBe(201);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: inv.a.id },
    });
    if (addPanel)
      expect(
        (await act(c.hr, `/interviews/${interview.id}/panel`, { userId: u.int2.id })).status,
      ).toBe(201);
    await startInPast(interview);
    return { ...inv, interview };
  }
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

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'FRENG' },
      update: {},
      create: { code: 'FRENG', name: 'Engineering (feedback test)' },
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
    for (const k of ['hr', 'sorter', 'sorter2', 'int', 'int2', 'int3', 'tech', 'ceo'])
      u[k] = await createUser(prisma, `fr-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.ceo, 'CEO');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.sorter2, 'CV_SORTER', eng.id);
    for (const k of ['int', 'int2', 'int3']) await only(u[k], 'INTERVIEWER', eng.id);
    await only(u.tech, 'TECH_REVIEWER');
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => {
    clock.reset();
    return prisma.$disconnect();
  });

  // int2 must be assigned to the circular to join the panel
  const jobWithPanel = async (opts) => {
    const j = await job(opts);
    await prisma.circularAssignment.create({
      data: { circularId: j.id, userId: u.int2.id, role: 'INTERVIEWER', assignedById: u.hr.id },
    });
    return j;
  };

  it('FR-02: both reviewers like → final interview invitation', async () => {
    const j = await jobWithPanel();
    const { a, interview } = await started(j);
    const first = await give(c.int, interview.id, 'like');
    expect(first.status).toBe(201);
    expect(first.body.data.routing).toBeNull();
    expect(await statusOf(a.id)).toBe('INTERVIEW_BOOKED'); // not routed yet, completion still pending
    const second = await give(c.int2, interview.id, 'like');
    expect(second.body.data.routing).toBe('ALL_LIKE');
    expect(await statusOf(a.id)).toBe('FINAL_INVITED');
    const row = await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } });
    expect(row).toMatchObject({ status: 'COMPLETED', routingOutcome: 'ALL_LIKE' });
    expect(row.routedAt).toBeTruthy();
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
      await prisma.outboxEvent.count({
        where: { eventKey: 'routing.result', entityId: interview.id },
      }),
    ).toBe(1);
    expect(
      await prisma.reminder.count({
        where: { kind: 'feedback.submit', entityId: interview.id, status: 'ACTIVE' },
      }),
    ).toBe(0);
  });

  it('FR-03: split → the CEO is asked to choose', async () => {
    const j = await jobWithPanel();
    const { a, interview } = await started(j);
    await give(c.int, interview.id, 'like');
    const res = await give(c.int2, interview.id, 'dislike');
    expect(res.body.data.routing).toBe('SOME_LIKE');
    expect(await statusOf(a.id)).toBe('CEO_CHOICE_PENDING');
    expect(
      await prisma.reminder.count({
        where: { kind: 'ceo.choice', entityId: a.id, recipientUserId: u.ceo.id, status: 'ACTIVE' },
      }),
    ).toBe(1);
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'ceo.interview_choice_requested', entityId: a.id },
      }),
    ).toBe(1);
  });

  it('FR-04: nobody likes → rejected after interview, email scheduled', async () => {
    const j = await jobWithPanel();
    const { a, interview } = await started(j);
    await give(c.int, interview.id, 'dislike');
    const res = await give(c.int2, interview.id, 'dislike');
    expect(res.body.data.routing).toBe('NONE_LIKE');
    const app = await prisma.application.findUniqueOrThrow({ where: { id: a.id } });
    expect(app).toMatchObject({ status: 'REJECTED', rejectionStage: 'AFTER_INTERVIEW' });
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { id: app.rejectionActionId },
    });
    expect(action.type).toBe('rejection.send');
    const detail = (await getAs(c.hr, `/interviews/${interview.id}`)).body.data;
    expect(detail.routing).toMatchObject({ outcome: 'NONE_LIKE' });
    expect(detail.routing.rejectionEmailAt).toBeTruthy();
  });

  it('FR-05: the last two reviewers at the same moment route exactly once', async () => {
    const j = await jobWithPanel();
    const { a, interview } = await started(j);
    const forms = await Promise.all(
      [c.int, c.int2].map((cookie) => getAs(cookie, `/interviews/${interview.id}/feedback/form`)),
    );
    const results = await Promise.all(
      [c.int, c.int2].map((cookie, n) =>
        act(cookie, `/interviews/${interview.id}/feedback`, {
          versionId: forms[n].body.data.versionId,
          answers: answers('like'),
        }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results.map((r) => r.body.data.routing).filter(Boolean)).toEqual(['ALL_LIKE']);
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'routing.result', entityId: interview.id },
      }),
    ).toBe(1);
    expect(
      await prisma.interviewInvitation.count({ where: { applicationId: a.id, round: 'FINAL' } }),
    ).toBe(1);
  });

  it('FR-06 and FR-07: not before the start, not twice', async () => {
    const j = await jobWithPanel();
    const inv = await invited(j);
    await bookReq(inv.token, (await slot(u.int)).id);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: inv.a.id },
    });
    await act(c.hr, `/interviews/${interview.id}/panel`, { userId: u.int2.id });
    expect((await getAs(c.int, `/interviews/${interview.id}/feedback/form`)).status).toBe(409);
    expect(
      (
        await act(c.int, `/interviews/${interview.id}/feedback`, {
          versionId: randomUUID(),
          answers: {},
        })
      ).status,
    ).toBe(409);
    await startInPast(interview);
    expect((await give(c.int, interview.id, 'like')).status).toBe(201);
    const again = await give(c.int, interview.id, 'like').catch(() => null);
    expect(again).toBeNull(); // the form is no longer offered
    const direct = await act(c.int, `/interviews/${interview.id}/feedback`, {
      versionId: randomUUID(),
      answers: {},
    });
    expect(direct.status).toBe(409);
    expect(direct.body.error.code).toBe('CONFLICT');
    // someone not on the panel
    expect((await getAs(c.int3, `/interviews/${interview.id}/feedback/form`)).status).toBe(404);
  });

  it('FR-08: a member sees the others only after giving their own', async () => {
    const j = await jobWithPanel();
    const { interview } = await started(j);
    await give(c.int, interview.id, 'like');
    expect((await getAs(c.int2, `/interviews/${interview.id}/feedback`)).status).toBe(403);
    expect((await getAs(c.int3, `/interviews/${interview.id}/feedback`)).status).toBe(404);
    const own = await getAs(c.int, `/interviews/${interview.id}/feedback`);
    expect(own.status).toBe(200);
    expect(own.body.data.items).toHaveLength(1);
    expect(own.body.data.items[0]).toMatchObject({ verdict: 'LIKE', role: 'OWNER' });
    expect(own.body.data.items[0].answers.map((x) => x.label)).toContain('Communication');
    for (const cookie of [c.hr, c.ceo])
      expect((await getAs(cookie, `/interviews/${interview.id}/feedback`)).status).toBe(200);
    await give(c.int2, interview.id, 'like');
    expect(
      (await getAs(c.int2, `/interviews/${interview.id}/feedback`)).body.data.items,
    ).toHaveLength(2);
  });

  it('FR-09: excusing the only missing reviewer routes on the rest', async () => {
    const j = await jobWithPanel();
    const { a, interview } = await started(j);
    await give(c.int, interview.id, 'like');
    expect(
      (
        await act(c.int, `/interviews/${interview.id}/panel/${u.int2.id}/excuse`, {
          reason: 'On leave this week',
        })
      ).status,
    ).toBe(403);
    const res = await act(c.hr, `/interviews/${interview.id}/panel/${u.int2.id}/excuse`, {
      reason: 'On leave this week',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.routing).toBe('ALL_LIKE');
    expect(await statusOf(a.id)).toBe('FINAL_INVITED');
    expect(
      await prisma.reminder.count({
        where: {
          kind: 'feedback.submit',
          entityId: interview.id,
          recipientUserId: u.int2.id,
          status: 'ACTIVE',
        },
      }),
    ).toBe(0);
    // routed: nothing more to change
    expect(
      (
        await act(c.hr, `/interviews/${interview.id}/panel/${u.int.id}/excuse`, {
          reason: 'Too late to excuse',
        })
      ).status,
    ).toBe(409);
  });

  it('FR-10: excusing everyone blocks routing and tasks HR', async () => {
    const j = await jobWithPanel();
    const { a, interview } = await started(j);
    for (const user of [u.int, u.int2])
      await act(c.hr, `/interviews/${interview.id}/panel/${user.id}/excuse`, {
        reason: 'Nobody available',
      });
    const row = await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } });
    expect(row.routedAt).toBeNull();
    expect(await statusOf(a.id)).toBe('INTERVIEWED');
    expect(
      await prisma.reminder.count({
        where: {
          kind: 'routing.blocked',
          entityId: interview.id,
          recipientUserId: u.hr.id,
          status: 'ACTIVE',
        },
      }),
    ).toBe(1);
  });

  it('FR-11: HR reopens feedback before routing, not after', async () => {
    const j = await jobWithPanel();
    const { interview } = await started(j);
    await give(c.int, interview.id, 'dislike');
    expect(
      (
        await act(c.int, `/interviews/${interview.id}/feedback/${u.int.id}/reopen`, {
          reason: 'Wrong button pressed',
        })
      ).status,
    ).toBe(403);
    const res = await act(c.hr, `/interviews/${interview.id}/feedback/${u.int.id}/reopen`, {
      reason: 'Wrong button pressed',
    });
    expect(res.status).toBe(204);
    expect(await prisma.interviewFeedback.count({ where: { interviewId: interview.id } })).toBe(0);
    expect(
      await prisma.reminder.count({
        where: {
          kind: 'feedback.submit',
          entityId: interview.id,
          recipientUserId: u.int.id,
          status: 'ACTIVE',
        },
      }),
    ).toBe(1);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'interview.feedback_reopen', entityId: interview.id },
    });
    expect(log.before.verdict).toBe('DISLIKE');
    // give it again, finish routing, then reopening is refused
    await give(c.int, interview.id, 'like');
    await give(c.int2, interview.id, 'like');
    expect(
      (
        await act(c.hr, `/interviews/${interview.id}/feedback/${u.int.id}/reopen`, {
          reason: 'Too late to reopen',
        })
      ).status,
    ).toBe(409);
    expect(await give(c.int, interview.id, 'like').catch(() => null)).toBeNull();
  });

  it('FR-12: on a tech circular a tech reviewer’s Dislike makes it split', async () => {
    const j = await job({ tech: true });
    const { a, interview } = await started(j, 'Rafi Ahmed', { addPanel: false });
    const form = await getAs(c.tech, `/interviews/${interview.id}/feedback/form`);
    expect(form.body.data.role).toBe('TECH_REVIEWER');
    expect(form.body.data.snapshot.fields.map((f) => f.key)).toContain('technical_skill');
    expect(
      (
        await getAs(c.int, `/interviews/${interview.id}/feedback/form`)
      ).body.data.snapshot.fields.map((f) => f.key),
    ).toContain('culture_fit');
    await give(c.int, interview.id, 'like');
    const res = await give(c.tech, interview.id, 'dislike', { tech: true });
    expect(res.body.data.routing).toBe('SOME_LIKE');
    expect(await statusOf(a.id)).toBe('CEO_CHOICE_PENDING');
  });

  it('feedback needs a verdict and a reason of 10+ characters', async () => {
    const j = await jobWithPanel();
    const { interview } = await started(j);
    const form = await getAs(c.int, `/interviews/${interview.id}/feedback/form`);
    const bad = await act(c.int, `/interviews/${interview.id}/feedback`, {
      versionId: form.body.data.versionId,
      answers: { ...answers('like'), comments: 'short' },
    });
    expect(bad.status).toBe(400);
    expect(await prisma.interviewFeedback.count({ where: { interviewId: interview.id } })).toBe(0);
  });

  it('FR-13: a final-interview invitation may not say "selected"', async () => {
    const templates = createTemplatesService({ prisma });
    const t = await prisma.messageTemplate.findFirstOrThrow({
      where: { eventKey: 'final_interview.invited', channel: 'EMAIL' },
    });
    const version = await prisma.messageTemplateVersion.create({
      data: {
        templateId: t.id,
        version: 900 + Math.floor(Math.random() * 99),
        subject: 'You are selected for {{circular.title}}',
        bodyHtml: '<p>Dear {{candidate.firstName}}, you have been selected. {{book.url}}</p>',
        createdById: u.hr.id,
      },
    });
    await expect(templates.publish({ userId: u.hr.id }, version.id, 'try')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await prisma.messageTemplateVersion.delete({ where: { id: version.id } });
  });
});
