import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';

describe.skipIf(!hasDb)('Template editor API (H-19)', () => {
  const sent = [];
  const channels = { EMAIL: { send: async (m) => sent.push(m) } };
  const ctx = makeApp({ channels });
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  let hr, other, cookie, otherCookie, template, draft;

  const patch = (path, body) =>
    request(app).patch(`/api/v1${path}`).set(CSRF).set('Cookie', cookie).send(body);
  const get = (path, c = cookie) => request(app).get(`/api/v1${path}`).set('Cookie', c);

  beforeAll(async () => {
    hr = await createUser(prisma, `te-hr-${run}@example.test`);
    other = await createUser(prisma, `te-other-${run}@example.test`);
    for (const [u, key] of [
      [hr, 'HR'],
      [other, 'CV_SORTER'],
    ]) {
      await prisma.userRole.deleteMany({ where: { userId: u.id } });
      await prisma.userRole.create({
        data: {
          userId: u.id,
          roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        },
      });
    }
    await ctx.access.invalidateAll();
    cookie = await sessionCookie(ctx, hr.id);
    otherCookie = await sessionCookie(ctx, other.id);
    template = await prisma.messageTemplate.findFirstOrThrow({
      where: { key: 'rejection.not_shortlisted.email' },
      include: { versions: true },
    });
    const made = await post(app, `/api/v1/templates/${template.id}/versions`, cookie).send({});
    draft =
      made.status === 201 ? made.body.data : template.versions.find((v) => v.status === 'DRAFT');
  });
  afterAll(async () => {
    // leave the shared template as the seed made it
    await prisma.messageTemplateVersion.deleteMany({
      where: { templateId: template.id, status: 'DRAFT' },
    });
    await prisma.$disconnect();
  });

  it('lists the events with the variables a template may use, and which ones are secret links', async () => {
    const res = await get('/events');
    expect(res.status).toBe(200);
    const invited = res.body.data.find((e) => e.key === 'interview.invited');
    expect(invited.variables.map((v) => v.path)).toEqual(
      expect.arrayContaining(['candidate.firstName', 'book.url', 'company.name']),
    );
    expect(invited.secret).toContain('book.url');
    expect((await get('/events', otherCookie)).status).toBe(403);
  });

  it('reads the content of a version, for managers only', async () => {
    const res = await get(`/template-versions/${draft.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: draft.id, status: 'DRAFT' });
    expect(res.body.data.subject).toBeTruthy();
    expect((await get(`/template-versions/${draft.id}`, otherCookie)).status).toBe(403);
  });

  it('validate reports unknown variables and syntax errors without throwing', async () => {
    await patch(`/template-versions/${draft.id}`, { bodyHtml: '<p>Dear {{candidate.salary}}</p>' });
    const bad = await post(app, `/api/v1/template-versions/${draft.id}/validate`, cookie).send({});
    expect(bad.status).toBe(200);
    expect(bad.body.data.ok).toBe(false);
    expect(bad.body.data.errors[0].message).toMatch(/candidate\.salary/);
    await patch(`/template-versions/${draft.id}`, {
      bodyHtml: '<p>Dear {{candidate.firstName}} {{#if x}}</p>',
    });
    const broken = await post(app, `/api/v1/template-versions/${draft.id}/validate`, cookie).send(
      {},
    );
    expect(broken.body.data.ok).toBe(false);
    await patch(`/template-versions/${draft.id}`, {
      bodyHtml: '<p>Dear {{candidate.firstName}}, thank you.</p>',
    });
    const good = await post(app, `/api/v1/template-versions/${draft.id}/validate`, cookie).send({});
    expect(good.body.data).toEqual({ ok: true, errors: [] });
  });

  it('a test send goes to the editor only, with sample data and a [Test] subject', async () => {
    sent.length = 0;
    const res = await post(app, `/api/v1/template-versions/${draft.id}/test-send`, cookie).send({});
    expect(res.status).toBe(202);
    expect(res.body.data.sentTo).toBe(hr.email);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(hr.email);
    expect(sent[0].subject).toMatch(/^\[Test\] /);
    expect(sent[0].html).toContain('Dear Rafi');
    expect(
      (await post(app, `/api/v1/template-versions/${draft.id}/test-send`, otherCookie).send({}))
        .status,
    ).toBe(403);
  });

  it('a template can be switched off and on, audited', async () => {
    const off = await patch(`/templates/${template.id}`, { isEnabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data.isEnabled).toBe(false);
    expect(
      (await patch(`/templates/${template.id}`, { isEnabled: true })).body.data.isEnabled,
    ).toBe(true);
    const log = await prisma.auditLog.findFirst({
      where: { action: 'template.toggle', entityId: String(template.id) },
    });
    expect(log).toBeTruthy();
  });
});
