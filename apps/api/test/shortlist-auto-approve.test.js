import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { fakeQueues } from './helpers/queues.js';
import { addDays } from '../src/lib/time.js';
import { getActionType } from '../src/modules/scheduler/types.js';
import '../src/modules/shortlists/shortlists.actions.js';
import '../src/modules/rejections/rejections.actions.js';

describe.skipIf(!hasDb)('Shortlist approves itself after the time limit (auto-approve)', () => {
  const queues = fakeQueues();
  const ctx = makeApp({ queues });
  const { app, prisma } = ctx;
  const deps = {
    prisma,
    queues,
    redis: ctx.redis,
    crypto: ctx.crypto,
    env: { APP_URL: 'https://saf.test' },
    logger: { info() {}, warn() {}, error() {} },
  };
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
  async function circular({ hours = 24, interviewer = true } = {}) {
    const made = await post(app, '/api/v1/circulars', c.hr).send({
      versionId: formVersion.id,
      departmentId: eng.id,
      answers: {
        title: `Auto Approve ${run}`,
        work_mode: 'ON_SITE',
        employment_type: 'FULL_TIME',
        vacancies: 2,
        deadline: addDays(dhakaToday(), 10),
        qualifications: 'BSc',
        responsibilities: 'Build',
      },
    });
    const id = made.body.data.id;
    await post(app, `/api/v1/circulars/${id}/submit`, c.hr).send({});
    await post(app, `/api/v1/circulars/${id}/approve`, c.hr).send({});
    await prisma.circularAssignment.create({
      data: { circularId: id, userId: u.sorter.id, role: 'CV_SORTER', assignedById: u.hr.id },
    });
    if (interviewer)
      await prisma.circularAssignment.create({
        data: { circularId: id, userId: u.int.id, role: 'INTERVIEWER', assignedById: u.hr.id },
      });
    if (hours !== undefined)
      expect(
        (
          await request(app)
            .put(`/api/v1/circulars/${id}/shortlist-auto-approve`)
            .set(CSRF)
            .set('Cookie', c.hr)
            .send({ hours })
        ).status,
      ).toBe(200);
    return id;
  }
  async function application(circularId, name) {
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
        answers: { full_name: name, email: person.email },
      },
    });
    return prisma.application.create({
      data: { circularId, candidateId: person.id, submissionId: sub.id, expectedSalary: '50000' },
    });
  }
  const mark = (cookie, id, appId, body) =>
    request(app)
      .put(`/api/v1/circulars/${id}/sorting/${appId}`)
      .set(CSRF)
      .set('Cookie', cookie)
      .send(body);
  /** a submitted shortlist: one shortlisted, one not shortlisted. */
  async function submitted(options) {
    const id = await circular(options);
    const a1 = await application(id, 'Rafi Ahmed');
    const a2 = await application(id, 'Imran Hossain');
    await mark(c.sorter, id, a1.id, { decision: 'SHORTLIST' });
    await mark(c.sorter, id, a2.id, { decision: 'NOT_SHORTLIST', note: 'Experience too low' });
    const res = await post(app, `/api/v1/circulars/${id}/shortlists/submit`, c.sorter).send({});
    expect(res.status).toBe(200);
    return { id, a1, a2, shortlistId: res.body.data.shortlist.id };
  }
  const actionOf = (shortlistId) =>
    prisma.scheduledAction.findFirst({
      where: { type: 'shortlist.auto_approve', entityId: shortlistId },
    });
  const runAction = async (shortlistId) => {
    const action = await actionOf(shortlistId);
    return getActionType('shortlist.auto_approve').handler(action, deps);
  };
  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'AAENG' },
      update: {},
      create: { code: 'AAENG', name: 'Engineering (auto approve test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'sorter', 'int'])
      u[k] = await createUser(prisma, `aa-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.int, 'INTERVIEWER', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => prisma.$disconnect());

  it('only HR or the CEO can switch it on, and only for 1 to 168 hours', async () => {
    const id = await circular({ hours: undefined });
    const put = (cookie, body) =>
      request(app)
        .put(`/api/v1/circulars/${id}/shortlist-auto-approve`)
        .set(CSRF)
        .set('Cookie', cookie)
        .send(body);
    expect((await put(c.sorter, { hours: 24 })).status).toBe(403);
    expect((await put(c.hr, { hours: 0 })).status).toBe(400);
    expect((await put(c.hr, { hours: 169 })).status).toBe(400);
    expect((await put(c.hr, { hours: 24 })).body.data).toEqual({ shortlistAutoApproveHours: 24 });
    expect((await put(c.hr, { hours: null })).body.data).toEqual({
      shortlistAutoApproveHours: null,
    });
    const log = await prisma.auditLog.findFirst({
      where: { action: 'circular.shortlist_auto_approve', entityId: id },
      orderBy: { id: 'desc' },
    });
    expect(log.after).toEqual({ hours: null });
  });

  it('submitting schedules the approval after the limit, tells the approvers, and shows the time on the shortlist', async () => {
    const { id, shortlistId } = await submitted({ hours: 24 });
    const s = await prisma.shortlist.findUniqueOrThrow({ where: { id: shortlistId } });
    const gap = s.autoApproveAt.getTime() - s.submittedAt.getTime();
    expect(gap).toBe(24 * 3600 * 1000);
    const action = await actionOf(shortlistId);
    expect(action).toMatchObject({
      status: expect.stringMatching(/PENDING|ENQUEUED/),
      runAt: s.autoApproveAt,
    });
    expect(s.autoApproveActionId).toBe(action.id);
    const task = await prisma.reminder.findFirst({
      where: { kind: 'shortlist.approve', entityId: shortlistId, recipientUserId: u.hr.id },
    });
    expect(task.title).toMatch(/approves itself .* if nobody acts/);
    const detail = await request(app).get(`/api/v1/shortlists/${shortlistId}`).set('Cookie', c.hr);
    expect(detail.body.data.autoApproveAt).toBe(s.autoApproveAt.toISOString());
    void id;
  });

  it('without the setting nothing is scheduled', async () => {
    const { shortlistId } = await submitted({ hours: null });
    expect(await actionOf(shortlistId)).toBeNull();
    const s = await prisma.shortlist.findUniqueOrThrow({ where: { id: shortlistId } });
    expect(s.autoApproveAt).toBeNull();
  });

  it('when nobody acts, the action approves: invitations go out and the record says SAF did it', async () => {
    const { a1, a2, shortlistId } = await submitted({ hours: 24 });
    await runAction(shortlistId);
    const s = await prisma.shortlist.findUniqueOrThrow({ where: { id: shortlistId } });
    expect(s).toMatchObject({ status: 'APPROVED', decidedById: null });
    expect(await statusOf(a1.id)).toBe('INTERVIEW_INVITED');
    expect(await statusOf(a2.id)).toBe('REJECTED');
    const log = await prisma.auditLog.findFirst({
      where: { action: 'shortlist.approve', entityId: shortlistId },
    });
    expect(log).toMatchObject({ actorType: 'SYSTEM', reason: 'auto_approve' });
    const event = await prisma.outboxEvent.findFirst({
      where: { eventKey: 'shortlist.approved', entityId: shortlistId },
    });
    expect(event.payload.decidedByName).toBe('SAF (automatic approval)');
    expect(await prisma.interviewInvitation.count({ where: { applicationId: a1.id } })).toBe(1);
  });

  it('a person approving first cancels the timer; running it later does nothing more', async () => {
    const { a1, shortlistId } = await submitted({ hours: 24 });
    const res = await post(app, `/api/v1/shortlists/${shortlistId}/approve`, c.hr).send({});
    expect(res.status).toBe(200);
    expect((await actionOf(shortlistId)).status).toBe('CANCELLED');
    await runAction(shortlistId); // a late run
    expect(await prisma.interviewInvitation.count({ where: { applicationId: a1.id } })).toBe(1);
    const s = await prisma.shortlist.findUniqueOrThrow({ where: { id: shortlistId } });
    expect(s.decidedById).toBe(u.hr.id); // still decided by the person
  });

  it('returning the shortlist cancels the timer too, and submitting again starts a new one', async () => {
    const { id, a1, shortlistId } = await submitted({ hours: 24 });
    const ret = await post(app, `/api/v1/shortlists/${shortlistId}/return`, c.hr).send({
      comment: 'Please look again',
    });
    expect(ret.status).toBe(200);
    expect((await actionOf(shortlistId)).status).toBe('CANCELLED');
    await runAction(shortlistId);
    expect((await prisma.shortlist.findUniqueOrThrow({ where: { id: shortlistId } })).status).toBe(
      'RETURNED',
    );
    // the sorter fixes it and submits again
    await mark(c.sorter, id, a1.id, { decision: 'SHORTLIST' });
    const again = await post(app, `/api/v1/circulars/${id}/shortlists/submit`, c.sorter).send({});
    expect(again.status).toBe(200);
    const actions = await prisma.scheduledAction.findMany({
      where: { type: 'shortlist.auto_approve', entityId: again.body.data.shortlist.id },
    });
    expect(actions.map((a) => a.status).sort()).toEqual(expect.arrayContaining(['CANCELLED']));
    expect(actions.some((a) => ['PENDING', 'ENQUEUED'].includes(a.status))).toBe(true);
  });

  it('with no interviewer on the circular the approval fails loudly instead of inviting nobody', async () => {
    const { a1, shortlistId } = await submitted({ hours: 24, interviewer: false });
    await expect(runAction(shortlistId)).rejects.toThrow(/Assign at least one interviewer/);
    expect((await prisma.shortlist.findUniqueOrThrow({ where: { id: shortlistId } })).status).toBe(
      'SUBMITTED',
    );
    expect(await statusOf(a1.id)).toBe('SHORTLIST_PENDING');
  });
});
