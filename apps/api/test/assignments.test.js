import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { addDays } from '../src/lib/time.js';
import { registerAssignmentBlocker } from '../src/modules/circulars/assignments.service.js';

describe.skipIf(!hasDb)('circular assignments (AS-01 … AS-05)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, mkt, formVersion, applicationVersion;

  const role = async (user, key, departmentId = null) => {
    await prisma.userRole.deleteMany({ where: { userId: user.id, role: { key } } });
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        departmentId,
      },
    });
  };
  const only = async (user, key, departmentId = null) => {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await role(user, key, departmentId);
  };
  async function circular(dept, { tech = false } = {}) {
    const made = await post(app, '/api/v1/circulars', c.hr).send({
      versionId: formVersion.id,
      departmentId: dept.id,
      answers: {
        title: `Assign Test ${run}`,
        work_mode: 'ON_SITE',
        employment_type: 'FULL_TIME',
        vacancies: 1,
        deadline: addDays(dhakaToday(), 10),
        qualifications: 'BSc',
        responsibilities: 'Build',
        is_tech_role: tech,
      },
    });
    await post(app, `/api/v1/circulars/${made.body.data.id}/submit`, c.hr).send({});
    await post(app, `/api/v1/circulars/${made.body.data.id}/approve`, c.hr).send({});
    return made.body.data;
  }
  const assign = (cookie, id, body) =>
    post(app, `/api/v1/circulars/${id}/assignments`, cookie).send(body);
  const list = (cookie, id) =>
    request(app).get(`/api/v1/circulars/${id}/assignments`).set('Cookie', cookie);

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'ASENG' },
      update: {},
      create: { code: 'ASENG', name: 'Engineering (assign test)' },
    });
    mkt = await prisma.department.upsert({
      where: { code: 'ASMKT' },
      update: {},
      create: { code: 'ASMKT', name: 'Marketing (assign test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of [
      'hr',
      'supEng',
      'supMkt',
      'sorterEng',
      'sorterMkt',
      'sorterGlobal',
      'interviewer',
      'reviewer',
      'plain',
    ])
      u[k] = await createUser(prisma, `as-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.supEng, 'SUPERVISOR', eng.id);
    await only(u.supMkt, 'SUPERVISOR', mkt.id);
    await only(u.sorterEng, 'CV_SORTER', eng.id);
    await only(u.sorterMkt, 'CV_SORTER', mkt.id);
    await only(u.sorterGlobal, 'CV_SORTER', null);
    await only(u.interviewer, 'INTERVIEWER', eng.id);
    await only(u.reviewer, 'TECH_REVIEWER', null);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => prisma.$disconnect());

  it('lists eligible people per role: department or global holders, never the wrong role or other departments', async () => {
    const job = await circular(eng, { tech: true });
    const res = (await list(c.hr, job.id)).body.data;
    const ids = (r) => res.eligible[r].map((x) => x.id);
    expect(ids('CV_SORTER')).toEqual(expect.arrayContaining([u.sorterEng.id, u.sorterGlobal.id]));
    expect(ids('CV_SORTER')).not.toContain(u.sorterMkt.id);
    expect(ids('CV_SORTER')).not.toContain(u.plain.id);
    expect(ids('INTERVIEWER')).toContain(u.interviewer.id);
    expect(ids('TECH_REVIEWER')).toContain(u.reviewer.id);
    expect(res.canAssign).toBe(true);
    const nonTech = (await list(c.hr, (await circular(eng)).id)).body.data;
    expect(nonTech.eligible.TECH_REVIEWER).toEqual([]);
  });

  it('AS-01: someone without the role cannot be assigned; AS-02: a tech reviewer only on a tech circular', async () => {
    const job = await circular(eng);
    const bad = await assign(c.hr, job.id, { userId: u.plain.id, role: 'CV_SORTER' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/do not hold that role/);
    expect((await assign(c.hr, job.id, { userId: u.sorterMkt.id, role: 'CV_SORTER' })).status).toBe(
      400,
    ); // other department's sorter
    expect(
      (await assign(c.hr, job.id, { userId: u.interviewer.id, role: 'CV_SORTER' })).status,
    ).toBe(400); // right person, wrong role
    const noTech = await assign(c.hr, job.id, { userId: u.reviewer.id, role: 'TECH_REVIEWER' });
    expect(noTech.status).toBe(400);
    expect(noTech.body.error.details[0].message).toMatch(/not a tech role/);
    const tech = await circular(eng, { tech: true });
    expect(
      (await assign(c.hr, tech.id, { userId: u.reviewer.id, role: 'TECH_REVIEWER' })).status,
    ).toBe(201);
  });

  it('assigns, lists, rejects a repeat, and audits; a removed person can be assigned again', async () => {
    const job = await circular(eng);
    const ok = await assign(c.hr, job.id, { userId: u.sorterGlobal.id, role: 'CV_SORTER' });
    expect(ok.status).toBe(201);
    expect(ok.body.data.user.id).toBe(u.sorterGlobal.id);
    expect(
      (await assign(c.hr, job.id, { userId: u.sorterGlobal.id, role: 'CV_SORTER' })).status,
    ).toBe(409); // already assigned
    const listed = (await list(c.hr, job.id)).body.data;
    expect(listed.assignments.map((a) => a.user.id)).toEqual([u.sorterGlobal.id]);
    expect(listed.eligible.CV_SORTER.map((x) => x.id)).not.toContain(u.sorterGlobal.id);
    expect(
      await prisma.auditLog.count({ where: { action: 'circular.assign', entityId: job.id } }),
    ).toBe(1);
    const del = await request(app)
      .delete(`/api/v1/circulars/${job.id}/assignments/${ok.body.data.id}`)
      .set(CSRF)
      .set('Cookie', c.hr);
    expect(del.status).toBe(204);
    expect((await list(c.hr, job.id)).body.data.assignments).toEqual([]);
    expect(
      (await assign(c.hr, job.id, { userId: u.sorterGlobal.id, role: 'CV_SORTER' })).status,
    ).toBe(201);
    expect(
      await prisma.auditLog.count({ where: { action: 'circular.unassign', entityId: job.id } }),
    ).toBe(1);
  });

  it('AS-03: a supervisor can assign on their own department, not on another; others cannot assign at all', async () => {
    const engJob = await circular(eng);
    expect(
      (await assign(c.supEng, engJob.id, { userId: u.sorterEng.id, role: 'CV_SORTER' })).status,
    ).toBe(201);
    expect(
      (await assign(c.supMkt, engJob.id, { userId: u.interviewer.id, role: 'INTERVIEWER' })).status,
    ).toBe(404); // not even visible
    expect((await list(c.supEng, engJob.id)).body.data.canAssign).toBe(true);
    expect(
      (await assign(c.sorterEng, engJob.id, { userId: u.interviewer.id, role: 'INTERVIEWER' }))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get(`/api/v1/circulars/${engJob.id}`).set('Cookie', c.supEng)).body.data
        .allowedActions,
    ).toContain('assign');
    const a = (await list(c.hr, engJob.id)).body.data.assignments[0];
    expect(
      (
        await request(app)
          .delete(`/api/v1/circulars/${engJob.id}/assignments/${a.id}`)
          .set(CSRF)
          .set('Cookie', c.supMkt)
      ).status,
    ).toBe(404);
  });

  it('AS-04: a module can block a removal (interviews will, for a booked future interview)', async () => {
    const job = await circular(eng);
    const added = await assign(c.hr, job.id, { userId: u.interviewer.id, role: 'INTERVIEWER' });
    registerAssignmentBlocker(async (_tx, a) =>
      a.userId === u.interviewer.id && a.circularId === job.id
        ? 'They own a booked interview. Reschedule it first.'
        : null,
    );
    const res = await request(app)
      .delete(`/api/v1/circulars/${job.id}/assignments/${added.body.data.id}`)
      .set(CSRF)
      .set('Cookie', c.hr);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'INVALID_STATE',
      message: expect.stringContaining('booked interview'),
    });
    expect((await list(c.hr, job.id)).body.data.assignments).toHaveLength(1);
  });

  it('AS-05: assigning a sorter while applications are unsorted opens their sorting reminder; removing closes it', async () => {
    const job = await circular(eng);
    for (let i = 0; i < 4; i++) {
      const person = await prisma.candidate.create({
        data: { fullName: `Unsorted ${i}`, email: `unsorted-${run}-${i}@example.test` },
      });
      const sub = await prisma.formSubmission.create({
        data: {
          versionId: applicationVersion.id,
          subjectType: 'APPLICATION',
          subjectId: randomUUID(),
          answers: {},
        },
      });
      await prisma.application.create({
        data: { circularId: job.id, candidateId: person.id, submissionId: sub.id },
      });
    }
    const a = await assign(c.hr, job.id, { userId: u.sorterEng.id, role: 'CV_SORTER' });
    const reminder = await prisma.reminder.findFirstOrThrow({
      where: { entityId: job.id, kind: 'applications.sort', recipientUserId: u.sorterEng.id },
    });
    expect(reminder).toMatchObject({
      status: 'ACTIVE',
      title: `Sort 4 applications: Assign Test ${run}`,
      actionUrl: `/app/circulars/${job.id}/sort`,
    });
    await request(app)
      .delete(`/api/v1/circulars/${job.id}/assignments/${a.body.data.id}`)
      .set(CSRF)
      .set('Cookie', c.hr);
    expect((await prisma.reminder.findUniqueOrThrow({ where: { id: reminder.id } })).status).toBe(
      'DONE',
    );
    // no unsorted applications → no reminder
    const empty = await circular(eng);
    await assign(c.hr, empty.id, { userId: u.sorterEng.id, role: 'CV_SORTER' });
    expect(
      await prisma.reminder.count({ where: { entityId: empty.id, kind: 'applications.sort' } }),
    ).toBe(0);
    // an interviewer never gets a sorting reminder
    await assign(c.hr, job.id, { userId: u.interviewer.id, role: 'INTERVIEWER' });
    expect(
      await prisma.reminder.count({
        where: { entityId: job.id, recipientUserId: u.interviewer.id },
      }),
    ).toBe(0);
  });
});
