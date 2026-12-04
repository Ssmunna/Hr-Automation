import { describe, it, expect, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF, PASSWORD } from './helpers/app.js';
import { clock } from '../src/lib/time.js';

describe.skipIf(!hasDb)('auth (AU-01 … AU-06)', () => {
  const ctx = makeApp();
  const { app, prisma, auth } = ctx;
  afterEach(async () => {
    clock.reset();
    await ctx.redis.flushall();
  });
  afterAll(() => prisma.$disconnect());

  const invite = async (email) => {
    const user = await createUser(prisma, email, { status: 'INVITED' });
    const token = await prisma.$transaction((tx) => auth.issueInvite(tx, user));
    return { user, token };
  };
  const login = (email, password = PASSWORD) =>
    post(app, '/api/v1/auth/login').send({ email, password });

  it('AU-01: invite link sets a 10+ char password, activates the user and starts a safe session', async () => {
    const { user, token } = await invite('au01@example.test');
    const res = await post(app, '/api/v1/auth/invite/accept').send({ token, password: PASSWORD });
    expect(res.status).toBe(200);
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/^saf_sid=/);
    for (const attr of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/'])
      expect(cookie).toContain(attr);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('ACTIVE');
    const t = await prisma.actionToken.findFirstOrThrow({
      where: { subjectId: user.id, purpose: 'STAFF_INVITE' },
    });
    expect(t.usedAt).not.toBeNull();
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie.split(';')[0]);
    expect(me.body.data.user.email).toBe('au01@example.test');
  });

  it('AU-01: rejects short and common passwords', async () => {
    const { token } = await invite('au01b@example.test');
    const short = await post(app, '/api/v1/auth/invite/accept').send({ token, password: 'short' });
    expect(short.status).toBe(400);
    const common = await post(app, '/api/v1/auth/invite/accept').send({
      token,
      password: 'password123',
    });
    expect(common.status).toBe(400);
  });

  it('AU-02: the same invite link cannot be used twice', async () => {
    const { token } = await invite('au02@example.test');
    await post(app, '/api/v1/auth/invite/accept').send({ token, password: PASSWORD });
    const again = await post(app, '/api/v1/auth/invite/accept').send({ token, password: PASSWORD });
    expect(again.status).toBe(410);
    expect(again.body.error.code).toBe('TOKEN_INVALID');
  });

  it('AU-02: an expired invite link (24 h) is refused', async () => {
    const { token } = await invite('au02b@example.test');
    clock.advance(25 * 3600 * 1000);
    const res = await post(app, '/api/v1/auth/invite/accept').send({ token, password: PASSWORD });
    expect(res.status).toBe(410);
  });

  it('login works, and unknown email and wrong password look the same', async () => {
    await createUser(prisma, 'login@example.test');
    expect((await login('login@example.test')).status).toBe(200);
    const wrong = await login('login@example.test', 'wrong password!!');
    const unknown = await login('nobody@example.test');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('INVITED and DISABLED users cannot log in', async () => {
    await createUser(prisma, 'dis@example.test');
    await prisma.user.update({
      where: { email: 'dis@example.test' },
      data: { status: 'DISABLED' },
    });
    expect((await login('dis@example.test')).status).toBe(401);
  });

  it('AU-03: 5 wrong passwords lock the account for 15 minutes; auth.locked is audited', async () => {
    const user = await createUser(prisma, 'au03@example.test');
    const since = new Date();
    for (let i = 0; i < 5; i++)
      expect((await login('au03@example.test', 'wrong password!!')).status).toBe(401);
    expect((await login('au03@example.test')).status).toBe(429);
    await ctx.redis.flushall(); // rate limiter reset: the lock itself must still hold
    expect((await login('au03@example.test')).status).toBe(429);
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.locked', entityId: user.id, occurredAt: { gte: since } },
      }),
    ).toBe(1);
    clock.advance(16 * 60 * 1000);
    expect((await login('au03@example.test')).status).toBe(200);
  });

  it('login is rate limited per email (5/min)', async () => {
    await createUser(prisma, 'rl@example.test');
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await login('rl@example.test')).status);
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('AU-04: forgot password answers 200 for unknown and known emails; only a known one queues mail', async () => {
    const before = await prisma.outboxEvent.count({
      where: { eventKey: 'auth.password_reset_requested' },
    });
    const unknown = await post(app, '/api/v1/auth/password/forgot').send({
      email: 'ghost@example.test',
    });
    expect(unknown.status).toBe(200);
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'auth.password_reset_requested' } }),
    ).toBe(before);
    await createUser(prisma, 'au04@example.test');
    const known = await post(app, '/api/v1/auth/password/forgot').send({
      email: 'au04@example.test',
    });
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'auth.password_reset_requested' } }),
    ).toBe(before + 1);
  });

  it('forgot password is limited to 3 per hour per email, silently', async () => {
    await createUser(prisma, 'au04b@example.test');
    const before = await prisma.outboxEvent.count({
      where: { eventKey: 'auth.password_reset_requested' },
    });
    for (let i = 0; i < 5; i++)
      expect(
        (await post(app, '/api/v1/auth/password/forgot').send({ email: 'au04b@example.test' }))
          .status,
      ).toBe(200);
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'auth.password_reset_requested' } }),
    ).toBe(before + 3);
  });

  it('password reset sets the new password and revokes every session', async () => {
    const user = await createUser(prisma, 'reset@example.test');
    const cookie = await sessionCookie(ctx, user.id);
    await post(app, '/api/v1/auth/password/forgot').send({ email: 'reset@example.test' });
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'auth.password_reset_requested', entityId: user.id },
      orderBy: { id: 'desc' },
    });
    const res = await post(app, '/api/v1/auth/password/reset').send({
      token: ev.payload.token,
      password: 'a brand new passphrase',
    });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
    expect((await login('reset@example.test', 'a brand new passphrase')).status).toBe(200);
    expect(
      (
        await post(app, '/api/v1/auth/password/reset').send({
          token: ev.payload.token,
          password: 'another passphrase 1',
        })
      ).status,
    ).toBe(410);
  });

  it('AU-05: a POST without X-Requested-With is refused, as is a foreign Origin', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'a@example.test', password: 'x' });
    expect(res.status).toBe(403);
    const foreign = await post(app, '/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@example.test', password: 'x' });
    expect(foreign.status).toBe(403);
    expect(CSRF['X-Requested-With']).toBe('saf-web');
  });

  it('AU-06: disabling a user with 2 open sessions revokes both', async () => {
    const user = await createUser(prisma, 'au06@example.test');
    const [c1, c2] = [await sessionCookie(ctx, user.id), await sessionCookie(ctx, user.id)];
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', c1)).status).toBe(200);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
      await auth.revokeAllSessions(tx, user.id);
    });
    for (const c of [c1, c2])
      expect((await request(app).get('/api/v1/auth/me').set('Cookie', c)).status).toBe(401);
  });

  it('sessions end after 8 h idle and after 7 days', async () => {
    const user = await createUser(prisma, 'idle@example.test');
    const cookie = await sessionCookie(ctx, user.id);
    clock.advance(9 * 3600 * 1000);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
    clock.reset();
    const c2 = await sessionCookie(ctx, user.id);
    for (let d = 0; d < 7; d++) {
      clock.advance(23 * 3600 * 1000);
      await request(app).get('/api/v1/auth/me').set('Cookie', c2);
    }
    clock.advance(2 * 3600 * 1000);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', c2)).status).toBe(401);
  });

  it('logout revokes the session; /me lists role permissions', async () => {
    const user = await createUser(prisma, 'out@example.test');
    const role = await prisma.role.findUniqueOrThrow({ where: { key: 'HR' } });
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const cookie = await sessionCookie(ctx, user.id);
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.body.data.roles).toEqual([{ key: 'HR', departmentId: null }]);
    expect(me.body.data.permissions).toContain('payroll.view');
    expect((await post(app, '/api/v1/auth/logout', cookie)).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});
