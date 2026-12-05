import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays } from '../src/lib/time.js';

const INDEX =
  '<!doctype html><html><head><title>SAF</title></head><body><div id="root"></div></body></html>';

describe.skipIf(!hasDb)('public jobs (CI-10, CI-11)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saf-web-'));
  const webIndexPath = join(dir, 'index.html');
  writeFileSync(webIndexPath, INDEX);
  const ctx = makeApp({ webIndexPath });
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  let hr, eng, mkt, formVersion;

  const answers = (over = {}) => ({
    title: `Public Job ${run}`,
    work_mode: 'ON_SITE',
    employment_type: 'FULL_TIME',
    vacancies: 2,
    deadline: addDays(dhakaToday(), 10),
    qualifications: 'BSc in CSE\n2+ years of Node.js',
    responsibilities: 'Build APIs\nReview code',
    ...over,
  });
  async function job({ over = {}, dept = eng, publish = true, extra = {} } = {}) {
    const made = await post(app, '/api/v1/circulars', hr).send({
      versionId: formVersion.id,
      departmentId: dept.id,
      answers: answers(over),
      ...extra,
    });
    expect(made.status).toBe(201);
    if (publish) {
      await post(app, `/api/v1/circulars/${made.body.data.id}/submit`, hr).send({});
      await post(app, `/api/v1/circulars/${made.body.data.id}/approve`, hr).send({});
    }
    return made.body.data;
  }
  const list = (qs = '') => request(app).get(`/api/v1/public/jobs${qs}`);
  const one = (slug) => request(app).get(`/api/v1/public/jobs/${slug}`);

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'PUBENG' },
      update: {},
      create: { code: 'PUBENG', name: 'Engineering (public test)' },
    });
    mkt = await prisma.department.upsert({
      where: { code: 'PUBMKT' },
      update: {},
      create: { code: 'PUBMKT', name: 'Marketing (public test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    const user = await createUser(prisma, `public-hr-${run}@example.test`);
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key: 'HR' } })).id,
      },
    });
    await ctx.access.invalidateAll();
    hr = await sessionCookie(ctx, user.id);
  });
  afterAll(() => prisma.$disconnect());

  it('CI-10: lists only published circulars whose deadline has not passed, with no internal fields, and needs no login', async () => {
    const live = await job();
    const draft = await job({ over: { title: `Draft Job ${run}` }, publish: false });
    const pending = await job({ over: { title: `Pending Job ${run}` }, publish: false });
    await post(app, `/api/v1/circulars/${pending.id}/submit`, hr).send({});
    const expired = await job({ over: { title: `Expired Job ${run}` } });
    await prisma.circular.update({
      where: { id: expired.id },
      data: { deadline: new Date(addDays(dhakaToday(), -1)) },
    });
    const todayOnly = await job({ over: { title: `Today Job ${run}` } });
    await prisma.circular.update({
      where: { id: todayOnly.id },
      data: { deadline: new Date(dhakaToday()) },
    });

    const res = await list(`?q=${encodeURIComponent(run)}`);
    expect(res.status).toBe(200);
    const slugs = res.body.data.jobs.map((j) => j.slug);
    expect(slugs).toContain(live.slug);
    expect(slugs).toContain(todayOnly.slug); // the deadline day itself is still open
    for (const hidden of [draft, pending, expired]) expect(slugs).not.toContain(hidden.slug);
    const item = res.body.data.jobs.find((j) => j.slug === live.slug);
    expect(Object.keys(item).sort()).toEqual(
      ['department', 'deadline', 'employmentType', 'slug', 'title', 'workMode'].sort(),
    );
    expect(JSON.stringify(res.body)).not.toMatch(
      /createdBy|approvedBy|returnComment|"id":"[0-9a-f-]{36}"/,
    );
    expect(res.body.data.company).toMatchObject({
      name: expect.any(String),
      area: expect.any(String),
      address: expect.any(String),
      email: expect.any(String),
    });
  });

  it('searches by position or department name and filters by department id', async () => {
    const e = await job({ over: { title: `Searchable Engine ${run}` }, dept: eng });
    const m = await job({ over: { title: `Plain Role ${run}` }, dept: mkt });
    const byTitle = await list(`?q=${encodeURIComponent(`Searchable Engine ${run}`)}`);
    expect(byTitle.body.data.jobs.map((j) => j.slug)).toEqual([e.slug]);
    const byDept = await list(`?q=${encodeURIComponent('Marketing (public test)')}`);
    expect(byDept.body.data.jobs.map((j) => j.slug)).toContain(m.slug);
    expect(byDept.body.data.jobs.map((j) => j.slug)).not.toContain(e.slug);
    const byId = await list(`?departmentId=${mkt.id}`);
    expect(byId.body.data.jobs.every((j) => j.department.id === mkt.id)).toBe(true);
  });

  it('the job page has the cards the design shows; bullets come from the lines; salary only when show_salary', async () => {
    const hidden = await job({
      over: { salary_min: '60000', salary_max: '90000', experience_years: 2 },
    });
    const shown = await job({
      over: {
        salary_min: '60000',
        salary_max: '90000',
        show_salary: true,
        benefits: 'Lunch\nBonus',
      },
      extra: {},
    });
    const a = (await one(hidden.slug)).body.data;
    expect(a).toMatchObject({
      isOpen: true,
      title: `Public Job ${run}`,
      department: { name: eng.name },
      workMode: 'ON_SITE',
      employmentType: 'FULL_TIME',
      vacancies: 2,
      experienceYears: 2,
    });
    // older, plain-text answers (one item per line) are turned into a list; the page gets safe HTML
    expect(a.qualifications).toBe('<ul><li>BSc in CSE</li><li>2+ years of Node.js</li></ul>');
    expect(a.responsibilities).toBe('<ul><li>Build APIs</li><li>Review code</li></ul>');
    expect(a.salary).toBeNull();
    const b = (await one(shown.slug)).body.data;
    expect(b.salary).toEqual({ min: '60000', max: '90000' });
    expect(b.benefits).toBe('<ul><li>Lunch</li><li>Bonus</li></ul>');
    expect(b.deadline).toBe(addDays(dhakaToday(), 10));
  });

  it('CI-11: a closed position says so and shows no details; drafts and unknown slugs are 404', async () => {
    const live = await job();
    await post(app, `/api/v1/circulars/${live.id}/close`, hr).send({});
    const res = await one(live.slug);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isOpen: false, title: `Public Job ${run}` });
    expect(res.body.data.qualifications).toBeUndefined();
    expect(res.body.data.deadline).toBeUndefined();
    const draft = await job({ publish: false });
    expect((await one(draft.slug)).status).toBe(404);
    expect((await one('no-such-job-cir-2026-999')).status).toBe(404);
    expect((await one('Not A Slug')).status).toBe(400);
    expect((await list()).body.data.jobs.map((j) => j.slug)).not.toContain(live.slug);
    const past = await job();
    await prisma.circular.update({
      where: { id: past.id },
      data: { deadline: new Date(addDays(dhakaToday(), -2)) },
    });
    expect((await one(past.slug)).body.data.isOpen).toBe(false); // the deadline job has not run yet, but the page already says closed
  });

  it('serves the company details for the header and footer', async () => {
    const res = await request(app).get('/api/v1/public/company');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: 'Second Source',
      area: expect.any(String),
      address: expect.any(String),
      email: expect.any(String),
    });
  });

  it('is rate limited per IP', async () => {
    await ctx.redis.flushall(); // earlier tests in this file used up part of the window
    const codes = [];
    for (let i = 0; i < 125; i++) codes.push((await list()).status);
    expect(codes.slice(0, 120).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });

  it('/jobs/:slug carries the job title and Open Graph tags (escaped) for shared links; a missing job is a 404 page', async () => {
    const live = await job({ over: { title: `Dev <b>& "Ops" ${run}` } });
    const res = await request(app).get(`/jobs/${live.slug}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toContain(
      `<title>Dev &lt;b&gt;&amp; &quot;Ops&quot; ${run} · Second Source</title>`,
    );
    expect(res.text).toContain('property="og:title"');
    expect(res.text).toContain(
      `property="og:url" content="http://localhost:5173/jobs/${live.slug}"`,
    );
    expect(res.text).not.toContain('<b>&');
    expect(res.text).toContain('<div id="root">');
    expect((await request(app).get('/jobs/nope-cir-2026-000')).status).toBe(404);
  });
});
