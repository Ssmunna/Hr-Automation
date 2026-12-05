import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF, env } from './helpers/app.js';
import { addDays } from '../src/lib/time.js';
import { createCircularsService, slugify } from '../src/modules/circulars/circulars.service.js';

describe('slugify', () => {
  it('builds a url-safe slug ending in the lower-case code', () => {
    expect(slugify('Backend Engineer (Node.js)', 'CIR-2026-014')).toBe(
      'backend-engineer-node-js-cir-2026-014',
    );
    expect(slugify('সফটওয়্যার', 'CIR-2026-001')).toBe('job-cir-2026-001');
    expect(slugify('  --Weird   Title!! ', 'CIR-2026-002')).toBe('weird-title-cir-2026-002');
  });
});

describe.skipIf(!hasDb)('circulars (CI-01 … CI-12)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const service = createCircularsService({
    prisma,
    crypto: ctx.crypto,
    env: { APP_URL: 'https://saf.test' },
  });
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, mkt, formVersion;

  const answers = (over = {}) => ({
    title: `Backend Engineer ${run}`,
    work_mode: 'ON_SITE',
    employment_type: 'FULL_TIME',
    vacancies: 2,
    deadline: addDays(dhakaToday(), 14),
    qualifications: 'BSc in CSE\n3 years of Node.js',
    responsibilities: 'Build APIs\nReview code',
    ...over,
  });
  const create = (cookie, departmentId, over = {}, extra = {}) =>
    post(app, '/api/v1/circulars', cookie).send({
      versionId: formVersion.id,
      departmentId,
      answers: answers(over),
      ...extra,
    });
  const act = (cookie, id, action, body = {}, headers = {}) => {
    const r = post(app, `/api/v1/circulars/${id}/${action}`, cookie);
    for (const [k, v] of Object.entries(headers)) r.set(k, v);
    return r.send(body);
  };
  const getC = (cookie, id) => request(app).get(`/api/v1/circulars/${id}`).set('Cookie', cookie);
  const events = (key, entityId) =>
    prisma.outboxEvent.findMany({ where: { eventKey: key, entityId }, orderBy: { id: 'asc' } });
  const role = async (user, key, departmentId = null) => {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        departmentId,
      },
    });
  };
  async function published(cookieCreator = c.sup, over = {}) {
    const made = await create(cookieCreator, eng.id, over);
    await act(cookieCreator, made.body.data.id, 'submit');
    const ok = await act(c.hr, made.body.data.id, 'approve');
    return ok.body.data;
  }

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'CIRENG' },
      update: {},
      create: { code: 'CIRENG', name: 'Engineering (test)' },
    });
    mkt = await prisma.department.upsert({
      where: { code: 'CIRMKT' },
      update: {},
      create: { code: 'CIRMKT', name: 'Marketing (test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    for (const k of ['sup', 'sup2', 'supMkt', 'hr', 'hr2'])
      u[k] = await createUser(prisma, `circ-${k}-${run}@example.test`);
    await role(u.sup, 'SUPERVISOR', eng.id);
    await role(u.sup2, 'SUPERVISOR', eng.id);
    await role(u.supMkt, 'SUPERVISOR', mkt.id);
    await role(u.hr, 'HR');
    await role(u.hr2, 'HR');
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => prisma.$disconnect());

  it('the circular form is served to anyone who may create circulars', async () => {
    const res = await request(app).get('/api/v1/circulars/form').set('Cookie', c.sup);
    expect(res.body.data.versionId).toBe(formVersion.id);
    expect(res.body.data.snapshot.fields.map((f) => f.key)).toContain('qualifications');
    const none = await sessionCookie(
      ctx,
      (await createUser(prisma, `circ-nocreate-${run}@example.test`)).id,
    );
    expect((await request(app).get('/api/v1/circulars/form').set('Cookie', none)).status).toBe(403);
  });

  it('formatted descriptions are cleaned before they are stored', async () => {
    const field = (key) => formVersion.snapshot.fields.find((f) => f.key === key);
    expect(field('qualifications').type).toBe('RICH_TEXT');
    const dirty =
      '<ul><li><strong>BSc</strong> in CSE</li></ul><script>alert(1)</script><p onclick="x()">3 years</p>';
    const res = await create(c.sup, eng.id, { qualifications: dirty });
    expect(res.status).toBe(201);
    const stored = (await getC(c.sup, res.body.data.id)).body.data.answers.qualifications;
    expect(stored).toBe('<ul><li><strong>BSc</strong> in CSE</li></ul><p>3 years</p>');
    // an empty editor (<p></p>) is not an answer
    const empty = await create(c.sup, eng.id, { qualifications: '<p></p>' });
    expect(empty.status).toBe(400);
  });

  it('CI-01: a supervisor cannot create a circular for another department', async () => {
    expect((await create(c.sup, mkt.id)).status).toBe(403);
    expect((await create(c.sup, eng.id)).status).toBe(201);
  });

  it('creates a DRAFT with a code, slug, mapped columns and an audit row', async () => {
    const res = await create(c.sup, eng.id, {
      designation: 'backend_engineer',
      is_tech_role: true,
      salary_min: '60000',
      salary_max: '90000',
      show_salary: true,
    });
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(d).toMatchObject({
      status: 'DRAFT',
      vacancies: 2,
      workMode: 'ON_SITE',
      employmentType: 'FULL_TIME',
      designationKey: 'backend_engineer',
      isTechRole: true,
      showSalary: true,
    });
    expect(d.code).toMatch(/^CIR-\d{4}-\d{3,}$/);
    expect(d.slug).toBe(`backend-engineer-${run}-${d.code.toLowerCase()}`);
    expect(d.allowedActions).toEqual(['edit', 'submit', 'delete', 'assign']);
    expect(
      await prisma.auditLog.count({ where: { action: 'circular.create', entityId: d.id } }),
    ).toBe(1);
  });

  it('validates answers, department and the salary range', async () => {
    expect((await create(c.sup, eng.id, { vacancies: 0 })).status).toBe(400);
    expect(
      (await create(c.sup, eng.id, { deadline: dhakaToday() })).body.error.details[0].path,
    ).toBe('answers.deadline');
    expect((await create(c.sup, eng.id, { salary_min: '90000', salary_max: '60000' })).status).toBe(
      400,
    );
    expect((await create(c.sup, 999999)).status).toBe(403);
    expect((await create(c.hr, 999999)).status).toBe(400);
    const wrongForm = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    expect(
      (
        await post(app, '/api/v1/circulars', c.sup).send({
          versionId: wrongForm.id,
          departmentId: eng.id,
          answers: {},
        })
      ).status,
    ).toBe(400);
  });

  it('CI-06: codes run in sequence (never repeated, even when created at the same moment) and slugs are unique', async () => {
    const made = await Promise.all(
      Array.from({ length: 5 }, () => create(c.sup, eng.id, { title: 'Same Title' })),
    );
    const rows = made.map((r) => r.body.data);
    const numbers = rows.map((r) => Number(r.code.split('-')[2]));
    expect(new Set(numbers).size).toBe(5);
    expect(new Set(rows.map((r) => r.slug)).size).toBe(5);
    // other test files create circulars at the same time, so the numbers rise but are not necessarily consecutive
    const a = (await create(c.sup, eng.id, { title: 'Later' })).body.data;
    expect(Number(a.code.split('-')[2])).toBeGreaterThan(Math.max(...numbers));
  });

  it('CI-02: submit moves to PENDING_APPROVAL, opens one reminder per HR user and emits circular.submitted', async () => {
    const made = (await create(c.sup, eng.id)).body.data;
    const res = await act(c.sup, made.id, 'submit');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('PENDING_APPROVAL');
    for (const hr of [u.hr, u.hr2]) {
      expect(
        await prisma.reminder.count({
          where: {
            entityId: made.id,
            kind: 'circular.approve',
            recipientUserId: hr.id,
            status: 'ACTIVE',
          },
        }),
      ).toBe(1);
    }
    expect(
      await prisma.reminder.count({ where: { entityId: made.id, recipientUserId: u.sup.id } }),
    ).toBe(0);
    const [ev] = await events('circular.submitted', made.id);
    expect(ev.payload).toMatchObject({ code: made.code, departmentName: eng.name });
    expect((await act(c.sup, made.id, 'submit')).status).toBe(409); // already submitted
  });

  it('CI-03: HR must give a comment to return; returning closes the reminders and tells the creator; the creator can resubmit', async () => {
    const made = (await create(c.sup, eng.id)).body.data;
    await act(c.sup, made.id, 'submit');
    expect((await act(c.hr, made.id, 'return', {})).status).toBe(400);
    expect((await act(c.hr, made.id, 'return', { comment: 'no' })).status).toBe(400);
    const res = await act(c.hr, made.id, 'return', { comment: 'Please add the salary range.' });
    expect(res.body.data).toMatchObject({
      status: 'RETURNED',
      returnComment: 'Please add the salary range.',
    });
    expect(await prisma.reminder.count({ where: { entityId: made.id, status: 'ACTIVE' } })).toBe(0);
    const [ev] = await events('circular.returned', made.id);
    expect(ev.payload).toMatchObject({
      userId: u.sup.id,
      returnComment: 'Please add the salary range.',
    });
    expect((await act(c.sup, made.id, 'submit')).body.data.status).toBe('PENDING_APPROVAL');
    expect(
      (await prisma.circular.findUniqueOrThrow({ where: { id: made.id } })).returnComment,
    ).toBeNull();
  });

  it('CI-04: HR edits a pending circular, then approves: published, audited, creator and supervisors told', async () => {
    const made = (await create(c.sup, eng.id)).body.data;
    await act(c.sup, made.id, 'submit');
    const pending = (await getC(c.hr, made.id)).body.data;
    expect(pending.allowedActions).toEqual(expect.arrayContaining(['edit', 'approve', 'return']));
    expect(
      (
        await request(app)
          .patch(`/api/v1/circulars/${made.id}`)
          .set(CSRF)
          .set('Cookie', c.sup)
          .send({ answers: answers(), version: pending.version })
      ).status,
    ).toBe(403); // creator cannot edit once submitted
    const edited = await request(app)
      .patch(`/api/v1/circulars/${made.id}`)
      .set(CSRF)
      .set('Cookie', c.hr)
      .send({
        answers: answers({ title: `Senior Backend Engineer ${run}`, vacancies: 3 }),
        version: pending.version,
      });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({
      title: `Senior Backend Engineer ${run}`,
      vacancies: 3,
      version: pending.version + 1,
    });
    const ok = await act(c.hr, made.id, 'approve');
    expect(ok.body.data).toMatchObject({ status: 'PUBLISHED', approvedById: u.hr.id });
    expect(ok.body.data.publishedAt).toBeTruthy();
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'circular.update', entityId: made.id },
    });
    expect(log.before.title).toBe(`Backend Engineer ${run}`);
    expect(log.after.title).toBe(`Senior Backend Engineer ${run}`);
    const [ev] = await events('circular.published', made.id);
    expect(ev.payload).toMatchObject({
      userId: u.sup.id,
      departmentId: eng.id,
      jobPath: `/jobs/${made.slug}`,
    });
    expect((await act(c.sup, made.id, 'approve')).status).toBe(403);
  });

  it('CI-05: approving twice with the same Idempotency-Key replays the response and audits once', async () => {
    const made = (await create(c.sup, eng.id)).body.data;
    await act(c.sup, made.id, 'submit');
    const key = `approve-${randomUUID()}`;
    const first = await act(c.hr, made.id, 'approve', {}, { 'Idempotency-Key': key });
    const again = await act(c.hr, made.id, 'approve', {}, { 'Idempotency-Key': key });
    expect(again.status).toBe(first.status);
    expect(again.body).toEqual(first.body);
    expect(
      await prisma.auditLog.count({ where: { action: 'circular.approve', entityId: made.id } }),
    ).toBe(1);
    expect((await act(c.hr, made.id, 'approve')).status).toBe(409); // without a key it is simply a repeat
  });

  it('visibility: another department’s supervisor gets 404, lists are scoped, HR sees everything', async () => {
    const made = (await create(c.sup, eng.id, { title: `Scoped ${run}` })).body.data;
    expect((await getC(c.supMkt, made.id)).status).toBe(404);
    expect((await getC(c.sup2, made.id)).status).toBe(200);
    const mine = await request(app)
      .get(`/api/v1/circulars?q=${encodeURIComponent(`Scoped ${run}`)}`)
      .set('Cookie', c.supMkt);
    expect(mine.body.data).toEqual([]);
    const hrList = await request(app)
      .get(`/api/v1/circulars?q=${encodeURIComponent(`Scoped ${run}`)}`)
      .set('Cookie', c.hr);
    expect(hrList.body.data.map((x) => x.id)).toEqual([made.id]);
    expect(hrList.body.counts.DRAFT).toBeGreaterThan(0);
    expect(
      (
        await request(app)
          .get('/api/v1/circulars')
          .set(
            'Cookie',
            await sessionCookie(
              ctx,
              (await createUser(prisma, `circ-none-${run}@example.test`)).id,
            ),
          )
      ).status,
    ).toBe(403);
  });

  it('edits: optimistic lock, other supervisors cannot edit, closed circulars are read only', async () => {
    const made = (await create(c.sup, eng.id)).body.data;
    const patch = (cookie, body) =>
      request(app).patch(`/api/v1/circulars/${made.id}`).set(CSRF).set('Cookie', cookie).send(body);
    expect((await patch(c.sup, { answers: answers(), version: made.version + 5 })).status).toBe(
      409,
    );
    expect((await patch(c.sup2, { answers: answers(), version: made.version })).status).toBe(403);
    expect(
      (await patch(c.sup, { answers: answers({ title: `Renamed ${run}` }), version: made.version }))
        .body.data.title,
    ).toBe(`Renamed ${run}`);
    const live = await published();
    await act(c.hr, live.id, 'close');
    expect((await patch.call(null, c.hr, { answers: answers(), version: 99 })).status).not.toBe(
      200,
    );
    const closed = (await getC(c.hr, live.id)).body.data;
    const res = await request(app)
      .patch(`/api/v1/circulars/${live.id}`)
      .set(CSRF)
      .set('Cookie', c.hr)
      .send({ answers: answers(), version: closed.version });
    expect(res.status).toBe(409);
  });

  it('the slug stays fixed after publishing even when the title changes', async () => {
    const live = await published();
    const cur = (await getC(c.hr, live.id)).body.data;
    const res = await request(app)
      .patch(`/api/v1/circulars/${live.id}`)
      .set(CSRF)
      .set('Cookie', c.hr)
      .send({ answers: answers({ title: `Completely New Title ${run}` }), version: cur.version });
    expect(res.body.data.title).toBe(`Completely New Title ${run}`);
    expect(res.body.data.slug).toBe(live.slug);
  });

  it('delete: only a never-submitted draft, only by its creator', async () => {
    const made = (await create(c.sup, eng.id)).body.data;
    expect(
      (await request(app).delete(`/api/v1/circulars/${made.id}`).set(CSRF).set('Cookie', c.sup2))
        .status,
    ).toBe(403);
    expect(
      (await request(app).delete(`/api/v1/circulars/${made.id}`).set(CSRF).set('Cookie', c.sup))
        .status,
    ).toBe(204);
    expect((await getC(c.hr, made.id)).status).toBe(404);
    const sent = (await create(c.sup, eng.id)).body.data;
    await act(c.sup, sent.id, 'submit');
    expect(
      (await request(app).delete(`/api/v1/circulars/${sent.id}`).set(CSRF).set('Cookie', c.hr))
        .status,
    ).toBe(409);
  });

  it('CI-07: department, application form and tech flag lock once the first application arrives', async () => {
    const live = await published();
    const person = await prisma.candidate.create({
      data: { fullName: 'Rafi', email: `lock-${randomUUID().slice(0, 8)}@example.test` },
    });
    const sub = await prisma.formSubmission.create({
      data: {
        versionId: (
          await prisma.formVersion.findFirstOrThrow({
            where: { status: 'PUBLISHED', form: { key: 'application.default' } },
          })
        ).id,
        subjectType: 'APPLICATION',
        subjectId: randomUUID(),
        answers: {},
      },
    });
    await prisma.application.create({
      data: { circularId: live.id, candidateId: person.id, submissionId: sub.id },
    });
    const cur = (await getC(c.hr, live.id)).body.data;
    const patch = (body) =>
      request(app).patch(`/api/v1/circulars/${live.id}`).set(CSRF).set('Cookie', c.hr).send(body);
    const dept = await patch({ answers: answers(), version: cur.version, departmentId: mkt.id });
    expect(dept.status).toBe(409);
    expect(dept.body.error.code).toBe('INVALID_STATE');
    expect(dept.body.error.details[0]).toMatchObject({
      path: 'departmentId',
      reason: 'FIELD_LOCKED',
    });
    expect(
      (await patch({ answers: answers({ is_tech_role: true }), version: cur.version })).status,
    ).toBe(409);
    expect(
      (await patch({ answers: answers({ qualifications: 'Changed text' }), version: cur.version }))
        .status,
    ).toBe(200); // ordinary fields stay editable
    const pipe = await request(app)
      .get(`/api/v1/circulars/${live.id}/pipeline`)
      .set('Cookie', c.hr);
    expect(pipe.body.data).toEqual([{ status: 'APPLIED', count: 1 }]);
    expect(
      (await request(app).get(`/api/v1/circulars/${live.id}/pipeline`).set('Cookie', c.supMkt))
        .status,
    ).toBe(404);
  });

  it('close: HR and the department supervisor may; another department may not; the close event carries counts', async () => {
    const live = await published();
    expect((await act(c.supMkt, live.id, 'close')).status).toBe(404);
    expect(
      (await act(c.sup, live.id, 'close', { reason: 'Enough applicants' })).body.data.status,
    ).toBe('CLOSED');
    expect((await act(c.hr, live.id, 'close')).status).toBe(409);
    const [ev] = await events('circular.closed', live.id);
    expect(ev.payload).toMatchObject({ applicationsCount: 0, unsortedCount: 0, userId: u.sup.id });
    expect(await events('sorting.requested', live.id)).toHaveLength(0);
  });

  it('CI-08: the deadline job closes past-deadline circulars; sorting.requested only with unsorted applications and sorters', async () => {
    const past = async (withApplication, withSorter) => {
      const live = await published();
      await prisma.circular.update({
        where: { id: live.id },
        data: { deadline: new Date(addDays(dhakaToday(), -1)) },
      });
      if (withApplication) {
        const person = await prisma.candidate.create({
          data: { fullName: 'Late', email: `late-${randomUUID().slice(0, 8)}@example.test` },
        });
        const sub = await prisma.formSubmission.create({
          data: {
            versionId: formVersion.id,
            subjectType: 'APPLICATION',
            subjectId: randomUUID(),
            answers: {},
          },
        });
        await prisma.application.create({
          data: { circularId: live.id, candidateId: person.id, submissionId: sub.id },
        });
      }
      if (withSorter)
        await prisma.circularAssignment.create({
          data: {
            circularId: live.id,
            userId: u.sup2.id,
            role: 'CV_SORTER',
            assignedById: u.hr.id,
          },
        });
      return live.id;
    };
    const [a, b, d] = [await past(true, true), await past(true, false), await past(false, false)];
    const live = await published(); // deadline in the future stays open
    const result = await service.closeExpired();
    expect(result.closed).toBeGreaterThanOrEqual(3);
    for (const id of [a, b, d]) {
      const row = await prisma.circular.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('CLOSED');
      expect(row.closedById).toBeNull();
    }
    expect((await prisma.circular.findUniqueOrThrow({ where: { id: live.id } })).status).toBe(
      'PUBLISHED',
    );
    const [ev] = await events('sorting.requested', a);
    expect(ev.payload).toMatchObject({ unsortedCount: 1, sorterIds: [u.sup2.id] });
    expect(await events('sorting.requested', b)).toHaveLength(0);
    expect(await events('sorting.requested', d)).toHaveLength(0);
    expect((await service.closeExpired()).closed).toBe(0); // idempotent
  });

  it('CI-09: reopening needs a future deadline and a reason; it is audited', async () => {
    const live = await published();
    await act(c.hr, live.id, 'close');
    expect(
      (await act(c.hr, live.id, 'reopen', { deadline: dhakaToday(), reason: 'More time needed' }))
        .status,
    ).toBe(400);
    expect(
      (
        await act(c.sup, live.id, 'reopen', {
          deadline: addDays(dhakaToday(), 7),
          reason: 'More time needed',
        })
      ).status,
    ).toBe(403);
    const ok = await act(c.hr, live.id, 'reopen', {
      deadline: addDays(dhakaToday(), 7),
      reason: 'More time needed',
    });
    expect(ok.body.data).toMatchObject({ status: 'PUBLISHED', closedAt: null });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'circular.reopen', entityId: live.id },
    });
    expect(log.reason).toBe('More time needed');
    expect(log.after.deadline).toBe(addDays(dhakaToday(), 7));
  });

  it('CI-12: share text has the title, deadline and job URL; only for published circulars', async () => {
    const draft = (await create(c.sup, eng.id)).body.data;
    expect(
      (
        await request(app)
          .get(`/api/v1/circulars/${draft.id}/share-text?channel=facebook`)
          .set('Cookie', c.sup)
      ).status,
    ).toBe(409);
    const live = await published();
    for (const channel of ['facebook', 'linkedin', 'bdjobs']) {
      const res = await request(app)
        .get(`/api/v1/circulars/${live.id}/share-text?channel=${channel}`)
        .set('Cookie', c.sup);
      expect(res.status).toBe(200);
      expect(res.body.data.text).toContain(`Backend Engineer ${run}`);
      expect(res.body.data.text).toContain(`${env.APP_URL}/jobs/${live.slug}`);
      expect(res.body.data.text).toMatch(/\d{1,2} \w{3} 20\d\d/);
    }
    expect(
      (
        await request(app)
          .get(`/api/v1/circulars/${live.id}/share-text?channel=tiktok`)
          .set('Cookie', c.sup)
      ).status,
    ).toBe(400);
  });

  it('every circular event has a registered template that renders its sample', async () => {
    const { createTemplatesService } =
      await import('../src/modules/templates/templates.service.js');
    const templates = createTemplatesService({ prisma });
    const rows = await prisma.messageTemplate.findMany({
      where: {
        eventKey: {
          in: [
            'circular.submitted',
            'circular.returned',
            'circular.published',
            'circular.closed',
            'sorting.requested',
          ],
        },
      },
      include: { versions: true },
    });
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const t of rows)
      expect((await templates.preview(t.versions[0].id)).text.length).toBeGreaterThan(5);
    for (const key of ['share.facebook', 'share.linkedin', 'share.bdjobs']) {
      const t = await prisma.messageTemplate.findUniqueOrThrow({
        where: { key },
        include: { versions: true },
      });
      expect(t.versions[0].status).toBe('PUBLISHED');
    }
  });
});
