import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import { makeApp, hasDb } from './helpers/app.js';
import { clock } from '../src/lib/time.js';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')]);
const EXE = Buffer.concat([
  Buffer.from('MZ'),
  Buffer.alloc(62),
  Buffer.from([0x80, 0, 0, 0]),
  Buffer.alloc(200),
]);

describe.skipIf(!hasDb)('files (SE-02, SE-03)', () => {
  const ctx = makeApp();
  let alice, bob;
  beforeAll(async () => {
    const mk = (email) =>
      ctx.prisma.user.upsert({ where: { email }, update: {}, create: { email, name: email } });
    alice = await mk('alice-files@example.test');
    bob = await mk('bob-files@example.test');
  });
  afterEach(() => clock.reset());
  afterAll(() => ctx.prisma.$disconnect());

  const upload = (buf, name, user = alice.id) =>
    request(ctx.app).post('/api/v1/files').set('x-test-user', user).attach('file', buf, name);

  it('stores a real PDF and records the detected type and hash', async () => {
    const res = await upload(PDF, 'cv.pdf');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ mimeType: 'application/pdf', name: 'cv.pdf' });
    const row = await ctx.prisma.file.findUniqueOrThrow({ where: { id: res.body.data.id } });
    expect(row.sha256).toHaveLength(64);
    expect(ctx.storage.objects.has(row.objectKey)).toBe(true);
  });

  it('SE-02: rejects an .exe renamed .pdf', async () => {
    const res = await upload(EXE, 'resume.pdf');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects plain text with no recognisable signature', async () => {
    const res = await upload(Buffer.from('hello world'), 'a.pdf');
    expect(res.status).toBe(400);
  });

  it('downloads through a signed link with safe headers', async () => {
    const up = await upload(PDF, 'cv.pdf');
    const link = await request(ctx.app)
      .get(`/api/v1/files/${up.body.data.id}/link`)
      .set('x-test-user', alice.id);
    const dl = await request(ctx.app).get(link.body.data.url).set('x-test-user', alice.id);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(dl.body, PDF)).toBe(0);
  });

  it('SE-03: link expires after 5 minutes (410) and is useless to another user (404)', async () => {
    const up = await upload(PDF, 'cv.pdf');
    const link = await request(ctx.app)
      .get(`/api/v1/files/${up.body.data.id}/link`)
      .set('x-test-user', alice.id);
    const other = await request(ctx.app).get(link.body.data.url).set('x-test-user', bob.id);
    expect(other.status).toBe(404);
    clock.advance(5 * 60 * 1000 + 1000);
    const late = await request(ctx.app).get(link.body.data.url).set('x-test-user', alice.id);
    expect(late.status).toBe(410);
    expect(late.body.error.code).toBe('TOKEN_INVALID');
  });

  it('rejects a tampered link', async () => {
    const up = await upload(PDF, 'cv.pdf');
    const link = await request(ctx.app)
      .get(`/api/v1/files/${up.body.data.id}/link`)
      .set('x-test-user', alice.id);
    const bad = await request(ctx.app)
      .get(link.body.data.url.slice(0, -2) + 'zz')
      .set('x-test-user', alice.id);
    expect(bad.status).toBe(410);
  });

  it('does not create a link to someone else’s file', async () => {
    const up = await upload(PDF, 'cv.pdf');
    const res = await request(ctx.app)
      .get(`/api/v1/files/${up.body.data.id}/link`)
      .set('x-test-user', bob.id);
    expect(res.status).toBe(404);
  });
});
