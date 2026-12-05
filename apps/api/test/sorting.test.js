import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { addDays } from '../src/lib/time.js';
import { issueToken } from '../src/lib/tokens.js';

describe.skipIf(!hasDb)('CV sorting and shortlist submit (SO-01 … SO-08)', () => {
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
        title: `Sorting Test ${run}`,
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
  const sorting = (cookie, id, qs = '') =>
    request(app).get(`/api/v1/circulars/${id}/sorting${qs}`).set('Cookie', cookie);
  const mark = (cookie, id, appId, body) =>
    request(app)
      .put(`/api/v1/circulars/${id}/sorting/${appId}`)
      .set(CSRF)
      .set('Cookie', cookie)
      .send(body);
  const submit = (cookie, id) =>
    post(app, `/api/v1/circulars/${id}/shortlists/submit`, cookie).send({});
  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'SOENG' },
      update: {},
      create: { code: 'SOENG', name: 'Engineering (sorting test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'hr2', 'ceo', 'sorter', 'sorter2', 'outsider', 'candidate'])
      u[k] = await createUser(prisma, `so-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.hr2, 'HR');
    await only(u.ceo, 'CEO');
    for (const k of ['sorter', 'sorter2', 'outsider']) await only(u[k], 'CV_SORTER', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => prisma.$disconnect());

  it('SO-01: only HR and assigned sorters can open it; everyone else gets 404', async () => {
    const job = await circular();
    await application(job);
    expect((await sorting(c.sorter, job.id)).status).toBe(200);
    expect((await sorting(c.hr, job.id)).status).toBe(200);
    expect((await sorting(c.outsider, job.id)).status).toBe(404); // right role, not assigned
    expect((await sorting(c.ceo, job.id)).status).toBe(404);
    expect((await request(app).get(`/api/v1/circulars/${job.id}/sorting`)).status).toBe(401);
    const a = await application(job);
    expect((await mark(c.outsider, job.id, a.id, { decision: 'SHORTLIST' })).status).toBe(404);
    expect((await submit(c.outsider, job.id)).status).toBe(404);
    expect(await statusOf(a.id)).toBe('APPLIED');
    await prisma.circularAssignment.updateMany({
      where: { circularId: job.id, userId: u.sorter2.id },
      data: { removedAt: new Date() },
    });
    expect((await sorting(c.sorter2, job.id)).status).toBe(404); // removed
  });

  it('the queue is oldest first, shows only what the sorter needs, with counters; a draft circular is not sortable', async () => {
    const job = await circular();
    const [first, second] = [
      await application(job, 'Zed First', { appliedAt: new Date('2026-12-01T05:00:00Z') }),
      await application(job, 'Abe Second', { appliedAt: new Date('2026-12-02T05:00:00Z') }),
    ];
    const res = (await sorting(c.sorter, job.id)).body.data;
    expect(res.queue.map((q) => q.id)).toEqual([first.id, second.id]);
    expect(res.counts).toEqual({ toSort: 2, shortlisted: 0, notShortlisted: 0, onHold: 0 });
    expect(res.batch).toBeNull();
    expect(res.queue[0]).toMatchObject({
      candidateName: 'Zed First',
      expectedSalary: '50000',
      experienceYears: 3,
    });
    const detail = (
      await request(app)
        .get(`/api/v1/circulars/${job.id}/sorting/${first.id}`)
        .set('Cookie', c.sorter)
    ).body.data;
    const keys = detail.answers.map((a) => a.key);
    expect(keys).toEqual(expect.arrayContaining(['experience_years', 'education_degree']));
    for (const hidden of ['email', 'phone', 'nid', 'address', 'father_name', 'full_name'])
      expect(keys).not.toContain(hidden);
    const draft = await post(app, '/api/v1/circulars', c.hr).send({
      versionId: formVersion.id,
      departmentId: eng.id,
      answers: {
        title: 'Draft',
        work_mode: 'ON_SITE',
        employment_type: 'FULL_TIME',
        vacancies: 1,
        deadline: addDays(dhakaToday(), 5),
        qualifications: 'x',
        responsibilities: 'y',
      },
    });
    expect((await sorting(c.hr, draft.body.data.id)).status).toBe(409);
  });

  it('SO-02: not shortlisted and hold need a note of 5+ characters; shortlist does not', async () => {
    const job = await circular();
    const a = await application(job);
    expect((await mark(c.sorter, job.id, a.id, { decision: 'NOT_SHORTLIST' })).status).toBe(400);
    expect(
      (await mark(c.sorter, job.id, a.id, { decision: 'NOT_SHORTLIST', note: 'no' })).status,
    ).toBe(400);
    expect((await mark(c.sorter, job.id, a.id, { decision: 'HOLD', note: '   ' })).status).toBe(
      400,
    );
    expect(await statusOf(a.id)).toBe('APPLIED');
    expect(await prisma.shortlist.count({ where: { circularId: job.id } })).toBe(0); // a refused mark leaves no batch behind
    const ok = await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({
      item: { decision: 'SHORTLIST', note: null },
      status: 'APPLIED',
      batch: { batchNo: 1 },
      counts: { shortlisted: 1, toSort: 0 },
    });
  });

  it('SO-03: hold applies at once: ON_HOLD with the note as the reason, out of the queue; changing the mark releases it', async () => {
    const job = await circular();
    const a = await application(job);
    const held = await mark(c.sorter, job.id, a.id, {
      decision: 'HOLD',
      note: 'Waiting for the portfolio',
    });
    expect(held.body.data).toMatchObject({ status: 'ON_HOLD', counts: { onHold: 1, toSort: 0 } });
    expect(await prisma.application.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      status: 'ON_HOLD',
      holdReason: 'Waiting for the portfolio',
    });
    const res = (await sorting(c.sorter, job.id)).body.data;
    expect(res.queue.map((q) => q.id)).not.toContain(a.id);
    expect(res.marked.find((m) => m.id === a.id).mark).toMatchObject({
      decision: 'HOLD',
      note: 'Waiting for the portfolio',
    });
    const changed = await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    expect(changed.body.data).toMatchObject({
      status: 'APPLIED',
      counts: { onHold: 0, shortlisted: 1 },
    });
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: a.id } })).holdReason,
    ).toBeNull();
    expect(await prisma.shortlistItem.count({ where: { applicationId: a.id } })).toBe(1);
  });

  it('un-marking removes the item and the application returns to the queue (a hold is released)', async () => {
    const job = await circular();
    const [a, b] = [await application(job), await application(job)];
    await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    await mark(c.sorter, job.id, b.id, { decision: 'HOLD', note: 'Need to ask HR' });
    const del = (id) =>
      request(app)
        .delete(`/api/v1/circulars/${job.id}/sorting/${id}`)
        .set(CSRF)
        .set('Cookie', c.sorter);
    expect((await del(a.id)).body.data.counts).toMatchObject({ shortlisted: 0, toSort: 1 });
    const res = await del(b.id);
    expect(res.body.data.counts).toMatchObject({ onHold: 0, toSort: 2 });
    expect(await statusOf(b.id)).toBe('APPLIED');
    expect((await del(a.id)).status).toBe(409); // not marked any more
  });

  it('SO-04: two sorters marking one application differently leave one item, the last mark wins, and both are audited', async () => {
    const job = await circular();
    const a = await application(job);
    await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    await mark(c.sorter2, job.id, a.id, {
      decision: 'NOT_SHORTLIST',
      note: 'Experience is too low',
    });
    const items = await prisma.shortlistItem.findMany({ where: { applicationId: a.id } });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      decision: 'NOT_SHORTLIST',
      note: 'Experience is too low',
      decidedById: u.sorter2.id,
    });
    const log = await prisma.auditLog.findMany({
      where: { action: 'sorting.mark', entityId: a.id },
      orderBy: { id: 'asc' },
    });
    expect(log).toHaveLength(2);
    expect(log[0].after.decision).toBe('SHORTLIST');
    expect(log[1].before).toMatchObject({ decision: 'SHORTLIST', by: u.sorter.id });
    expect(log[1].after.decision).toBe('NOT_SHORTLIST');
    expect(log[1].actorUserId).toBe(u.sorter2.id);
  });

  it('two sorters making the very first marks at the same moment share one batch', async () => {
    const job = await circular();
    const [a, b] = [await application(job), await application(job)];
    const [r1, r2] = await Promise.all([
      mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' }),
      mark(c.sorter2, job.id, b.id, { decision: 'SHORTLIST' }),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(await prisma.shortlist.count({ where: { circularId: job.id } })).toBe(1);
    expect(await prisma.shortlistItem.count({ where: { shortlist: { circularId: job.id } } })).toBe(
      2,
    );
  });

  it('SO-05: the first mark ends candidate editing (editable_until set, status page says no)', async () => {
    const job = await circular();
    const a = await application(job);
    const token = await prisma.$transaction((tx) =>
      issueToken(tx, {
        purpose: 'APPLICATION_STATUS',
        subjectType: 'APPLICATION',
        subjectId: a.id,
        maxUses: 0,
        ttlMs: 86400000,
        revokeOld: false,
      }),
    );
    expect((await request(app).get(`/api/v1/public/status/${token}`)).body.data.canEdit).toBe(true);
    await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: a.id } })).editableUntil,
    ).not.toBeNull();
    expect((await request(app).get(`/api/v1/public/status/${token}`)).body.data.canEdit).toBe(
      false,
    );
    expect((await request(app).get(`/api/v1/public/status/${token}/application`)).status).toBe(409);
  });

  it('an application that is no longer waiting cannot be marked; one that was already sorted into a waiting batch is not remarked', async () => {
    const job = await circular();
    const [a, b] = [
      await application(job),
      await application(job, 'Booked', { status: 'INTERVIEW_BOOKED' }),
    ];
    expect((await mark(c.sorter, job.id, b.id, { decision: 'SHORTLIST' })).status).toBe(409);
    await mark(c.sorter, job.id, a.id, {
      decision: 'NOT_SHORTLIST',
      note: 'Not a fit for this role',
    });
    await submit(c.sorter, job.id);
    expect((await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' })).status).toBe(409);
    expect((await mark(c.sorter, job.id, randomUUID(), { decision: 'SHORTLIST' })).status).toBe(
      404,
    );
  });

  it('SO-06: an empty batch (or one with only holds) cannot be submitted', async () => {
    const job = await circular();
    expect((await submit(c.sorter, job.id)).status).toBe(409);
    const a = await application(job);
    await mark(c.sorter, job.id, a.id, { decision: 'HOLD', note: 'Waiting for the other batch' });
    const res = await submit(c.sorter, job.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/at least one/);
  });

  it('SO-07: submitting sends the batch for approval: shortlisted wait as SHORTLIST_PENDING, the rest stay APPLIED, HR and CEO get reminders and the event', async () => {
    const job = await circular();
    const [s1, s2, n1, h1] = [
      await application(job),
      await application(job),
      await application(job),
      await application(job),
    ];
    await prisma.$transaction((tx) =>
      import('../src/modules/reminders/reminders.service.js').then(({ reminders }) =>
        reminders.open(tx, {
          kind: 'applications.sort',
          entityType: 'Circular',
          entityId: job.id,
          recipientUserId: u.sorter.id,
          title: 'Sort',
          actionUrl: '/x',
        }),
      ),
    );
    await mark(c.sorter, job.id, s1.id, { decision: 'SHORTLIST' });
    await mark(c.sorter2, job.id, s2.id, { decision: 'SHORTLIST', note: 'Strong portfolio' });
    await mark(c.sorter, job.id, n1.id, {
      decision: 'NOT_SHORTLIST',
      note: 'Experience is too low',
    });
    await mark(c.sorter, job.id, h1.id, { decision: 'HOLD', note: 'Waiting for the portfolio' });
    const res = await submit(c.sorter, job.id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      shortlisted: 2,
      notShortlisted: 1,
      onHold: 1,
      shortlist: { status: 'SUBMITTED', batchNo: 1 },
    });
    expect(await statusOf(s1.id)).toBe('SHORTLIST_PENDING');
    expect(await statusOf(s2.id)).toBe('SHORTLIST_PENDING');
    expect(await statusOf(n1.id)).toBe('APPLIED');
    expect(await statusOf(h1.id)).toBe('ON_HOLD');
    const batch = await prisma.shortlist.findUniqueOrThrow({
      where: { id: res.body.data.shortlist.id },
    });
    expect(batch).toMatchObject({ status: 'SUBMITTED', submittedById: u.sorter.id });
    for (const approver of [u.hr, u.hr2, u.ceo]) {
      expect(
        await prisma.reminder.count({
          where: {
            entityId: batch.id,
            kind: 'shortlist.approve',
            recipientUserId: approver.id,
            status: 'ACTIVE',
          },
        }),
      ).toBe(1);
    }
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'shortlist.submitted', entityId: batch.id },
    });
    expect(ev.payload).toMatchObject({
      shortlistedCount: 2,
      notShortlistedCount: 1,
      actionUrl: `/app/circulars/${job.id}/shortlist`,
    });
    expect(
      await prisma.applicationStatusHistory.count({
        where: { applicationId: s1.id, toStatus: 'SHORTLIST_PENDING' },
      }),
    ).toBe(1);
    // nothing left to sort: the sorters' reminder closes
    expect(
      await prisma.reminder.count({
        where: { entityId: job.id, kind: 'applications.sort', status: 'ACTIVE' },
      }),
    ).toBe(0);
    expect((await submit(c.sorter, job.id)).status).toBe(409); // nothing editable any more
  });

  it('the sorters’ reminder stays open while applications are still unsorted', async () => {
    const job = await circular();
    const [a] = [await application(job), await application(job)];
    await prisma.$transaction((tx) =>
      import('../src/modules/reminders/reminders.service.js').then(({ reminders }) =>
        reminders.open(tx, {
          kind: 'applications.sort',
          entityType: 'Circular',
          entityId: job.id,
          recipientUserId: u.sorter.id,
          title: 'Sort',
          actionUrl: '/x',
        }),
      ),
    );
    await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    await submit(c.sorter, job.id);
    expect(
      await prisma.reminder.count({
        where: { entityId: job.id, kind: 'applications.sort', status: 'ACTIVE' },
      }),
    ).toBe(1);
  });

  it('SO-08: while a batch waits for approval new marks go into the next batch', async () => {
    const job = await circular();
    const [a, b] = [await application(job), await application(job)];
    await mark(c.sorter, job.id, a.id, { decision: 'SHORTLIST' });
    await submit(c.sorter, job.id);
    const res = await mark(c.sorter, job.id, b.id, { decision: 'SHORTLIST' });
    expect(res.body.data.batch.batchNo).toBe(2);
    const batches = await prisma.shortlist.findMany({
      where: { circularId: job.id },
      orderBy: { batchNo: 'asc' },
    });
    expect(batches.map((x) => `${x.batchNo}:${x.status}`)).toEqual(['1:SUBMITTED', '2:DRAFT']);
    const overview = (await sorting(c.sorter, job.id)).body.data;
    expect(overview.batch).toMatchObject({ batchNo: 2, status: 'DRAFT' });
    expect(overview.counts).toEqual({ toSort: 0, shortlisted: 1, notShortlisted: 0, onHold: 0 });
    expect(overview.queue).toEqual([]); // the one waiting in batch 1 is not offered again
  });

  it('HR releasing a hold that a sorter marked also clears the mark', async () => {
    const job = await circular();
    const a = await application(job);
    await mark(c.sorter, job.id, a.id, { decision: 'HOLD', note: 'Waiting for the portfolio' });
    expect(
      (await post(app, `/api/v1/applications/${a.id}/release-hold`, c.hr).send({})).status,
    ).toBe(200);
    expect(await prisma.shortlistItem.count({ where: { applicationId: a.id } })).toBe(0);
    expect((await sorting(c.sorter, job.id)).body.data.queue.map((q) => q.id)).toContain(a.id);
  });

  it('pages the queue 20 at a time', async () => {
    const job = await circular();
    for (let i = 0; i < 22; i++) await application(job, `Person ${i}`);
    const p1 = (await sorting(c.hr, job.id)).body.data;
    const p2 = (await sorting(c.hr, job.id, '?page=2')).body.data;
    expect([p1.queue.length, p2.queue.length, p1.pages]).toEqual([20, 2, 2]);
  });

  it('the circular detail offers "sort" to HR and assigned sorters only', async () => {
    const job = await circular();
    const actions = async (cookie) =>
      (await request(app).get(`/api/v1/circulars/${job.id}`).set('Cookie', cookie)).body.data
        ?.allowedActions ?? [];
    expect(await actions(c.sorter)).toContain('sort');
    expect(await actions(c.hr)).toContain('sort');
    expect(await actions(c.outsider)).not.toContain('sort');
  });
});
