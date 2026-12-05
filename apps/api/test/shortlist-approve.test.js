import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { addDays, clock, inQuietHours } from '../src/lib/time.js';
import { getActionType } from '../src/modules/scheduler/types.js';
import '../src/modules/rejections/rejections.actions.js';

describe.skipIf(!hasDb)('Shortlist approval (SO-09 … SO-14)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, formVersion, applicationVersion;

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
        title: `Approve Test ${run}`,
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

  const mark = (cookie, id, appId, body) =>
    request(app)
      .put(`/api/v1/circulars/${id}/sorting/${appId}`)
      .set(CSRF)
      .set('Cookie', cookie)
      .send(body);
  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;
  const approve = (cookie, id, body = {}) =>
    post(app, `/api/v1/shortlists/${id}/approve`, cookie).send(body);

  /** circular with an interviewer, 2 shortlisted and 1 not shortlisted, submitted. */
  async function submitted({ interviewer = true } = {}) {
    const job = await circular();
    if (interviewer)
      await prisma.circularAssignment.create({
        data: { circularId: job.id, userId: u.int.id, role: 'INTERVIEWER', assignedById: u.hr.id },
      });
    const a1 = await application(job, 'Rafi Ahmed');
    const a2 = await application(job, 'Nusrat Jahan');
    const a3 = await application(job, 'Imran Hossain');
    await mark(c.sorter, job.id, a1.id, { decision: 'SHORTLIST' });
    await mark(c.sorter, job.id, a2.id, { decision: 'SHORTLIST' });
    await mark(c.sorter, job.id, a3.id, { decision: 'NOT_SHORTLIST', note: 'Experience too low' });
    const sub = await post(app, `/api/v1/circulars/${job.id}/shortlists/submit`, c.sorter).send({});
    expect(sub.status).toBe(200);
    return { job, a1, a2, a3, id: sub.body.data.shortlist.id };
  }

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'APENG' },
      update: {},
      create: { code: 'APENG', name: 'Engineering (approve test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'ceo', 'sorter', 'sorter2', 'int', 'deleg', 'outsider'])
      u[k] = await createUser(prisma, `ap-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.ceo, 'CEO');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.sorter2, 'CV_SORTER', eng.id);
    await only(u.int, 'INTERVIEWER', eng.id);
    await only(u.deleg, 'SUPERVISOR', eng.id);
    await only(u.outsider, 'CV_SORTER', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => {
    clock.reset();
    return prisma.$disconnect();
  });

  it('SO-10: approve invites the shortlisted, rejects the rest later, and closes the reminders', async () => {
    const { job, a1, a2, a3, id } = await submitted();
    const before = Date.now();
    const res = await approve(c.hr, id);
    expect(res.status).toBe(200);
    expect(res.body.data.invited.sort()).toEqual([a1.id, a2.id].sort());
    expect(res.body.data.rejected).toEqual([a3.id]);
    expect(await statusOf(a1.id)).toBe('INTERVIEW_INVITED');
    expect(await statusOf(a3.id)).toBe('REJECTED');

    const inv = await prisma.interviewInvitation.findMany({
      where: { applicationId: { in: [a1.id, a2.id] } },
    });
    expect(inv).toHaveLength(2);
    for (const i of inv) {
      expect(i.round).toBe('FIRST');
      expect(i.status).toBe('OPEN');
      expect(i.tokenId).toBeTruthy();
      expect(i.expiresAt.getTime() - i.invitedAt.getTime()).toBe(7 * 86400000);
    }
    const tokens = await prisma.actionToken.findMany({
      where: { id: { in: inv.map((i) => i.tokenId) } },
    });
    expect(tokens.every((t) => t.purpose === 'INTERVIEW_BOOKING' && t.maxUses === 0)).toBe(true);
    const events = await prisma.outboxEvent.findMany({
      where: { eventKey: 'interview.invited', entityId: { in: [a1.id, a2.id] } },
    });
    expect(events).toHaveLength(2);

    const rejected = await prisma.application.findUniqueOrThrow({ where: { id: a3.id } });
    expect(rejected.rejectionStage).toBe('NOT_SHORTLISTED');
    expect(rejected.rejectionReason).toBe('Experience too low');
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { id: rejected.rejectionActionId },
    });
    expect(action.type).toBe('rejection.send');
    const hours = (action.runAt.getTime() - before) / 3600000;
    expect(hours).toBeGreaterThanOrEqual(19.9);
    expect(hours).toBeLessThanOrEqual(48.1);
    expect(inQuietHours(action.runAt, { from: '21:00', to: '09:00' })).toBe(false);

    const batch = await prisma.shortlist.findUniqueOrThrow({ where: { id } });
    expect(batch.status).toBe('APPROVED');
    expect(batch.decidedById).toBe(u.hr.id);
    expect(
      await prisma.reminder.count({
        where: { kind: 'shortlist.approve', entityId: id, status: 'ACTIVE' },
      }),
    ).toBe(0);
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'shortlist.approved', entityId: id } }),
    ).toBe(1);
    expect(job.id).toBeTruthy();
  });

  it('the rejection email is sent only if the application is still rejected at that stage', async () => {
    const { a3, id } = await submitted();
    await approve(c.hr, id);
    const row = await prisma.application.findUniqueOrThrow({ where: { id: a3.id } });
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { id: row.rejectionActionId },
    });
    const handler = getActionType('rejection.send').handler;
    await handler(action, { prisma });
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'rejection.not_shortlisted', entityId: a3.id },
      }),
    ).toBe(1);
    // reopened by HR meanwhile: nothing more is sent
    await prisma.application.update({
      where: { id: a3.id },
      data: { status: 'ON_HOLD', holdReason: 'Reopened', rejectionStage: null, rejectedAt: null },
    });
    await handler(action, { prisma });
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'rejection.not_shortlisted', entityId: a3.id },
      }),
    ).toBe(1);
  });

  it('SO-09: HR approves, then the CEO is told who already handled it', async () => {
    const { id } = await submitted();
    expect((await approve(c.hr, id)).status).toBe(200);
    const second = await approve(c.ceo, id);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('INVALID_STATE');
    expect(second.body.error.details.decidedBy).toBeTruthy();
    expect(second.body.error.message).toMatch(/Already approved by/);
  });

  it('two approvers at the same moment: one wins, one is told it was handled', async () => {
    const { id } = await submitted();
    const results = await Promise.all([approve(c.hr, id), approve(c.ceo, id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await prisma.interviewInvitation.count({
        where: { application: { shortlistItems: { some: { shortlistId: id } } } },
      }),
    ).toBe(2);
  });

  it('SO-11: approving with no interviewer assigned is refused and nothing changes', async () => {
    const { a1, id } = await submitted({ interviewer: false });
    const res = await approve(c.hr, id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
    expect(await statusOf(a1.id)).toBe('SHORTLIST_PENDING');
    expect((await prisma.shortlist.findUniqueOrThrow({ where: { id } })).status).toBe('SUBMITTED');
    const detail = await request(app).get(`/api/v1/shortlists/${id}`).set('Cookie', c.hr);
    expect(detail.body.data.warnings.noInterviewer).toBe(true);
  });

  it('SO-12: an application put on hold after submit is skipped and listed', async () => {
    const { a1, a2, id } = await submitted();
    await prisma.application.update({
      where: { id: a1.id },
      data: { status: 'ON_HOLD', holdReason: 'Waiting for documents' },
    });
    const res = await approve(c.hr, id);
    expect(res.status).toBe(200);
    expect(res.body.data.skipped).toEqual([{ applicationId: a1.id, status: 'ON_HOLD' }]);
    expect(res.body.data.invited).toEqual([a2.id]);
  });

  it('SO-13: return needs a comment; applications go back to APPLIED, reminders close, sorters are told', async () => {
    const { a1, a2, id } = await submitted();
    expect(
      (await post(app, `/api/v1/shortlists/${id}/return`, c.ceo).send({ comment: 'no' })).status,
    ).toBe(400);
    const res = await post(app, `/api/v1/shortlists/${id}/return`, c.ceo).send({
      comment: 'Please re-check the second one',
    });
    expect(res.status).toBe(200);
    expect(await statusOf(a1.id)).toBe('APPLIED');
    expect(await statusOf(a2.id)).toBe('APPLIED');
    const batch = await prisma.shortlist.findUniqueOrThrow({ where: { id } });
    expect(batch.status).toBe('RETURNED');
    expect(batch.returnComment).toBe('Please re-check the second one');
    expect(
      await prisma.reminder.count({
        where: { kind: 'shortlist.approve', entityId: id, status: 'ACTIVE' },
      }),
    ).toBe(0);
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'shortlist.returned', entityId: id } }),
    ).toBe(1);
    expect((await approve(c.hr, id)).status).toBe(409); // returned, not waiting
  });

  it('SO-14: a delegate with shortlist.approve approves on behalf of the CEO', async () => {
    const { id } = await submitted();
    await prisma.approvalDelegation.create({
      data: {
        delegatorId: u.ceo.id,
        delegateId: u.deleg.id,
        permissionKeys: ['shortlist.approve'],
        startsAt: new Date(Date.now() - 3600000),
        endsAt: new Date(Date.now() + 3600000),
        reason: 'CEO travelling',
      },
    });
    await ctx.access.invalidateAll();
    const res = await approve(c.deleg, id);
    expect(res.status).toBe(200);
    const batch = await prisma.shortlist.findUniqueOrThrow({ where: { id } });
    expect(batch.decidedById).toBe(u.deleg.id);
    expect(batch.onBehalfOfUserId).toBe(u.ceo.id);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'shortlist.approve', entityId: id },
    });
    expect(audit.onBehalfOfUserId).toBe(u.ceo.id);
  });

  it('only approvers can decide; sorters can read their own batch, strangers cannot; idempotent replay', async () => {
    const { job, id } = await submitted();
    expect((await approve(c.sorter, id)).status).toBe(403);
    expect((await approve(c.int, id)).status).toBe(403);
    expect(
      (await request(app).get(`/api/v1/shortlists/${id}`).set('Cookie', c.sorter)).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/shortlists/${id}`).set('Cookie', c.sorter2)).status,
    ).toBe(200); // the other assigned sorter
    expect(
      (await request(app).get(`/api/v1/shortlists/${id}`).set('Cookie', c.outsider)).status,
    ).toBe(404); // not assigned
    expect((await request(app).get(`/api/v1/shortlists/${id}`).set('Cookie', c.int)).status).toBe(
      404,
    );
    const list = await request(app)
      .get(`/api/v1/circulars/${job.id}/shortlists`)
      .set('Cookie', c.hr);
    expect(list.body.data[0]).toMatchObject({
      status: 'SUBMITTED',
      counts: { shortlisted: 2, notShortlisted: 1, onHold: 0 },
    });
    const key = { 'Idempotency-Key': `key-${run}-12345678` };
    const first = await post(app, `/api/v1/shortlists/${id}/approve`, c.hr).set(key).send({});
    const replay = await post(app, `/api/v1/shortlists/${id}/approve`, c.hr).set(key).send({});
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(
      await prisma.interviewInvitation.count({
        where: { application: { shortlistItems: { some: { shortlistId: id } } } },
      }),
    ).toBe(2);
  });

  it('warns when the interviewers have fewer open slots than shortlisted candidates', async () => {
    const { id } = await submitted();
    let detail = await request(app).get(`/api/v1/shortlists/${id}`).set('Cookie', c.hr);
    expect(detail.body.data.warnings).toMatchObject({
      noInterviewer: false,
      slotShortage: true,
      openSlots: 0,
    });
    const approved = await approve(c.hr, id);
    expect(approved.status).toBe(200);
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'slots.needed', entityId: id } }),
    ).toBe(1);
    expect(addDays(dhakaToday(), 1)).toBeTruthy();
  });
});
