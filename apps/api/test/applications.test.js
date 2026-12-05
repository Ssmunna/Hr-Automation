import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { fakeQueues } from './helpers/queues.js';
import { addDays } from '../src/lib/time.js';
import { createApplicationsService } from '../src/modules/applications/applications.service.js';
import { createNotificationsService } from '../src/modules/notifications/notifications.service.js';
import { createTemplatesService } from '../src/modules/templates/templates.service.js';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const EXE = Buffer.concat([
  Buffer.from('MZ'),
  Buffer.alloc(62),
  Buffer.from([0x80, 0, 0, 0]),
  Buffer.alloc(200),
]);

describe.skipIf(!hasDb)('applying (AP-01 … AP-14)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const service = createApplicationsService({
    prisma,
    crypto: ctx.crypto,
    env: { APP_URL: 'http://localhost:5173', SESSION_SECRET: 'x'.repeat(40) },
  });
  const run = randomUUID().slice(0, 6);
  let hr, dept, circularFormVersion;
  let ipCounter = 0;

  const publish = async (over = {}) => {
    const made = await post(app, '/api/v1/circulars', hr).send({
      versionId: circularFormVersion.id,
      departmentId: dept.id,
      answers: {
        title: `Apply Test ${run}`,
        work_mode: 'ON_SITE',
        employment_type: 'FULL_TIME',
        vacancies: 2,
        deadline: addDays(dhakaToday(), 10),
        qualifications: 'BSc',
        responsibilities: 'Build',
        ...over,
      },
    });
    await post(app, `/api/v1/circulars/${made.body.data.id}/submit`, hr).send({});
    await post(app, `/api/v1/circulars/${made.body.data.id}/approve`, hr).send({});
    return made.body.data;
  };
  const get = (path) => request(app).get(`/api/v1${path}`);
  /** A fresh IP per call keeps the per-IP limits of one test from leaking into the next. */
  const ip = () => `10.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}.9`;
  const withIp = (r, address) => r.set('X-Forwarded-For', address);
  async function formOf(slug) {
    return (await get(`/public/jobs/${slug}/application-form`)).body.data;
  }
  async function uploadCv(form, buf = PDF, name = 'cv.pdf') {
    return request(app)
      .post('/api/v1/public/files')
      .set(CSRF)
      .set('X-Upload-Token', form.uploadToken)
      .attach('file', buf, name);
  }
  const answers = (over = {}) => ({
    full_name: 'Rafi Ahmed',
    email: `rafi-${randomUUID().slice(0, 8)}@example.test`,
    phone: '+8801700000000',
    father_name: 'Abdul Karim',
    address: 'House 1, Road 2, Dhaka',
    nid: '1990123456789',
    expected_salary: '60000',
    education_degree: 'BSc in CSE',
    education_institute: 'BUET',
    education_year: 2019,
    experience_years: 3,
    can_join_immediately: 'yes',
    consent_whatsapp: true,
    ...over,
  });
  /** Uploads a CV and submits. `over` overrides answers; `opts.form` reuses a form (upload session). */
  async function apply(slug, over = {}, opts = {}) {
    const form = opts.form ?? (await formOf(slug));
    const cv = over.cv ?? [(await uploadCv(form)).body.data.fileId];
    const r = post(app, `/api/v1/public/jobs/${slug}/applications`).set(
      'X-Upload-Token',
      opts.token ?? form.uploadToken,
    );
    return withIp(r, opts.ip ?? ip()).send({
      versionId: form.versionId,
      answers: answers({ cv, ...over }),
    });
  }

  beforeAll(async () => {
    dept = await prisma.department.upsert({
      where: { code: 'APPENG' },
      update: {},
      create: { code: 'APPENG', name: 'Engineering (apply test)' },
    });
    circularFormVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    const user = await createUser(prisma, `apply-hr-${run}@example.test`);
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
  beforeEach(() => ctx.redis.flushall());
  afterAll(() => prisma.$disconnect());

  it('the apply form comes with the version, the snapshot and an upload session', async () => {
    const job = await publish();
    const form = await formOf(job.slug);
    expect(form.snapshot.fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['full_name', 'nid', 'cv', 'consent_whatsapp']),
    );
    expect(form.uploadToken).toBeTruthy();
    expect(form.circular.title).toBe(`Apply Test ${run}`);
    expect((await get('/public/jobs/nope-cir-2026-000/application-form')).status).toBe(404);
  });

  it('AP-01: a valid application creates candidate, submission (NID encrypted), application, history, consent, status token and the event', async () => {
    const job = await publish();
    const email = `ap01-${randomUUID().slice(0, 8)}@example.test`;
    const res = await apply(job.slug, { email });
    expect(res.status).toBe(201);
    expect(res.body.data.statusUrl).toMatch(/^\/status\/[\w-]{30,}$/);

    const candidate = await prisma.candidate.findUniqueOrThrow({ where: { email } });
    expect(candidate).toMatchObject({
      fullName: 'Rafi Ahmed',
      phone: '+8801700000000',
      fatherName: 'Abdul Karim',
      whatsappConsent: true,
      nidLast4: '6789',
    });
    expect(candidate.nidHash).toMatch(/^[0-9a-f]{64}$/);
    expect(ctx.crypto.decrypt(Buffer.from(candidate.nidEnc).toString())).toBe('1990123456789');
    const application = await prisma.application.findFirstOrThrow({
      where: { candidateId: candidate.id, circularId: job.id },
      include: { submission: true, statusHistory: true },
    });
    expect(application).toMatchObject({ status: 'APPLIED', source: 'WEB_FORM' });
    expect(application.expectedSalary.toString()).toBe('60000');
    expect(application.cvFileId).toBeTruthy();
    expect(application.statusHistory).toMatchObject([
      { fromStatus: null, toStatus: 'APPLIED', actorType: 'CANDIDATE' },
    ]);
    expect(JSON.stringify(application.submission.answers)).not.toContain('1990123456789');
    expect(Buffer.from(application.submission.answersEnc).toString()).not.toContain(
      '1990123456789',
    );
    expect(application.submission.answers.nid).toBeUndefined();
    expect(
      await prisma.candidateConsent.count({
        where: { candidateId: candidate.id, granted: true, channel: 'WHATSAPP' },
      }),
    ).toBe(1);
    const token = await prisma.actionToken.findFirstOrThrow({
      where: { subjectId: application.id, purpose: 'APPLICATION_STATUS' },
    });
    expect(token).toMatchObject({ maxUses: 0 });
    expect(token.expiresAt.getTime() - Date.now()).toBeGreaterThan(179 * 86400000);
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'application.received', entityId: application.id },
    });
    expect(ev.payload).toMatchObject({
      circularTitle: `Apply Test ${run}`,
      candidate: { email, whatsappConsent: true },
    });
    expect(
      await prisma.auditLog.count({
        where: { action: 'application.submit', entityId: application.id },
      }),
    ).toBe(1);
  });

  it('invalid answers are reported per field, and the NID format is checked', async () => {
    const job = await publish();
    const form = await formOf(job.slug);
    const res = await apply(
      job.slug,
      { full_name: '', nid: '123', phone: '01700000000', cv: undefined },
      { form },
    );
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((d) => d.path).sort();
    expect(paths).toEqual(
      expect.arrayContaining(['answers.full_name', 'answers.nid', 'answers.phone']),
    );
  });

  it('AP-02: the same email in another case is a duplicate: 409, one application, status link emailed (not returned)', async () => {
    const job = await publish();
    const email = `ap02-${randomUUID().slice(0, 8)}@example.test`;
    expect((await apply(job.slug, { email })).status).toBe(201);
    const dup = await apply(job.slug, { email: email.toUpperCase() });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0]).toMatchObject({ reason: 'ALREADY_APPLIED' });
    expect(JSON.stringify(dup.body)).not.toMatch(/status\//);
    const candidate = await prisma.candidate.findUniqueOrThrow({ where: { email } });
    expect(
      await prisma.application.count({ where: { candidateId: candidate.id, circularId: job.id } }),
    ).toBe(1);
    const app1 = await prisma.application.findFirstOrThrow({
      where: { candidateId: candidate.id },
    });
    const resent = await prisma.outboxEvent.findMany({
      where: { eventKey: 'application.status_link_resent', entityId: app1.id },
    });
    expect(resent).toHaveLength(1);
    expect(resent[0].payload.candidate.email).toBe(email);
    expect(
      await prisma.actionToken.count({
        where: { subjectId: app1.id, purpose: 'APPLICATION_STATUS', revokedAt: null },
      }),
    ).toBe(2); // the first link keeps working
  });

  it('AP-03: the same email on another circular reuses the candidate and updates name and phone', async () => {
    const [a, b] = [
      await publish({ title: `First ${run}` }),
      await publish({ title: `Second ${run}` }),
    ];
    const email = `ap03-${randomUUID().slice(0, 8)}@example.test`;
    await apply(a.slug, { email, full_name: 'Rafi A', phone: '+8801711111111' });
    const res = await apply(b.slug, {
      email,
      full_name: 'Rafi Ahmed Khan',
      phone: '+8801722222222',
    });
    expect(res.status).toBe(201);
    const people = await prisma.candidate.findMany({ where: { email } });
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ fullName: 'Rafi Ahmed Khan', phone: '+8801722222222' });
    expect(await prisma.application.count({ where: { candidateId: people[0].id } })).toBe(2);
  });

  it('AP-04: a different email with the same NID is accepted and flagged for HR', async () => {
    const job = await publish();
    const nid = `19${Date.now().toString().slice(-11)}`;
    const e1 = `ap04a-${randomUUID().slice(0, 8)}@example.test`;
    const e2 = `ap04b-${randomUUID().slice(0, 8)}@example.test`;
    expect((await apply(job.slug, { email: e1, nid, full_name: 'First Person' })).status).toBe(201);
    expect((await apply(job.slug, { email: e2, nid, full_name: 'Second Person' })).status).toBe(
      201,
    );
    const second = await prisma.candidate.findUniqueOrThrow({ where: { email: e2 } });
    expect((await service.sameNid(second.id)).map((c) => c.fullName)).toEqual(['First Person']);
    const alone = await prisma.candidate
      .findUniqueOrThrow({ where: { email: `ap04a-nope@example.test` } })
      .catch(() => null);
    expect(alone).toBeNull();
  });

  it('AP-05: after the deadline (and for closed circulars) applying is refused', async () => {
    const job = await publish();
    const form = await formOf(job.slug);
    await prisma.circular.update({
      where: { id: job.id },
      data: { deadline: new Date(addDays(dhakaToday(), -1)) },
    });
    const res = await apply(job.slug, {}, { form });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
    expect((await get(`/public/jobs/${job.slug}/application-form`)).status).toBe(409);
    const todayJob = await publish();
    await prisma.circular.update({
      where: { id: todayJob.id },
      data: { deadline: new Date(dhakaToday()) },
    });
    expect((await apply(todayJob.slug)).status).toBe(201); // the deadline day itself is open
    const closed = await publish();
    await post(app, `/api/v1/circulars/${closed.id}/close`, hr).send({});
    expect((await get(`/public/jobs/${closed.slug}/application-form`)).status).toBe(409);
    const stale = await post(app, `/api/v1/public/jobs/${closed.slug}/applications`).send({
      versionId: form.versionId,
      answers: answers({ cv: [randomUUID()] }),
    });
    expect(stale.status).toBe(409);
  });

  it('AP-06: an .exe renamed .pdf is refused at upload; AP-07: a file from another upload session cannot be used', async () => {
    const job = await publish();
    const form = await formOf(job.slug);
    expect((await uploadCv(form, EXE, 'resume.pdf')).status).toBe(400);
    const other = await formOf(job.slug);
    const theirs = (await uploadCv(other)).body.data.fileId;
    const res = await apply(job.slug, { cv: [theirs] }, { form });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('answers.cv');
    expect(
      (await request(app).post('/api/v1/public/files').set(CSRF).attach('file', PDF, 'cv.pdf'))
        .status,
    ).toBe(410); // no upload session at all
    expect(
      (
        await request(app)
          .post('/api/v1/public/files')
          .set(CSRF)
          .set('X-Upload-Token', 'garbage.token')
          .attach('file', PDF, 'cv.pdf')
      ).status,
    ).toBe(410);
  });

  it('a stale form version is refused with a reload message', async () => {
    const job = await publish();
    const form = await formOf(job.slug);
    const res = await post(app, `/api/v1/public/jobs/${job.slug}/applications`)
      .set('X-Upload-Token', form.uploadToken)
      .send({
        versionId: randomUUID(),
        answers: answers({ cv: [(await uploadCv(form)).body.data.fileId] }),
      });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Reload/);
  });

  it('AP-08: the sixth submission from one IP in 10 minutes is rate limited', async () => {
    const job = await publish();
    const address = ip();
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await apply(job.slug, {}, { ip: address })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it('AP-09: a required field hidden by "show if" does not block, and its value is not stored', async () => {
    const job = await publish();
    const res = await apply(job.slug, { can_join_immediately: 'yes', notice_period_days: 45 });
    expect(res.status).toBe(201);
    const sub = await prisma.formSubmission.findFirstOrThrow({
      where: { subjectType: 'APPLICATION' },
      orderBy: { submittedAt: 'desc' },
    });
    expect(sub.answers.notice_period_days).toBeUndefined();
  });

  it('AP-14: without consent there is no consent row, and the WhatsApp message is skipped with "no_consent"', async () => {
    const job = await publish();
    const email = `ap14-${randomUUID().slice(0, 8)}@example.test`;
    expect((await apply(job.slug, { email, consent_whatsapp: false })).status).toBe(201);
    const candidate = await prisma.candidate.findUniqueOrThrow({ where: { email } });
    expect(candidate.whatsappConsent).toBe(false);
    expect(await prisma.candidateConsent.count({ where: { candidateId: candidate.id } })).toBe(0);
    await prisma.integrationCredential.upsert({
      where: { key: 'whatsapp' },
      update: { isEnabled: true },
      create: { key: 'whatsapp', isEnabled: true, configEnc: Buffer.alloc(0) },
    });
    const rule = await prisma.notificationRule.findFirstOrThrow({
      where: { eventKey: 'application.received', channel: 'WHATSAPP' },
    });
    await prisma.notificationRule.update({ where: { id: rule.id }, data: { isEnabled: true } });
    try {
      const notifications = createNotificationsService({
        prisma,
        queues: fakeQueues(),
        redis: ctx.redis,
        channels: {},
        env: { APP_URL: 'http://localhost:5173' },
        logger: { warn() {}, info() {}, error() {} },
      });
      const application = await prisma.application.findFirstOrThrow({
        where: { candidateId: candidate.id },
      });
      const ev = await prisma.outboxEvent.findFirstOrThrow({
        where: { eventKey: 'application.received', entityId: application.id },
      });
      await notifications.dispatch(ev.id);
      const rows = await prisma.notification.findMany({
        where: { entityId: application.id, eventKey: 'application.received' },
      });
      expect(rows.find((n) => n.channel === 'WHATSAPP')).toMatchObject({
        status: 'SKIPPED',
        lastError: 'no_consent',
      });
      expect(rows.find((n) => n.channel === 'EMAIL')).toMatchObject({
        status: 'PENDING',
        toAddress: email,
      });
    } finally {
      await prisma.notificationRule.update({ where: { id: rule.id }, data: { isEnabled: false } });
    }
  });

  it('the received and resent emails render with the status link and the WhatsApp template is stored but off', async () => {
    const templates = createTemplatesService({ prisma });
    const rows = await prisma.messageTemplate.findMany({
      where: { eventKey: { in: ['application.received', 'application.status_link_resent'] } },
      include: { versions: true },
    });
    expect(rows.map((t) => t.channel).sort()).toEqual(['EMAIL', 'EMAIL', 'WHATSAPP']);
    const email = rows.find((t) => t.key === 'application.received.email');
    expect((await templates.preview(email.versions[0].id)).html).toContain(
      'https://saf.example/status/abc',
    );
    const wa = rows.find((t) => t.channel === 'WHATSAPP');
    expect(wa.versions[0]).toMatchObject({
      waTemplateName: 'saf_application_received',
      waParams: ['candidate.firstName', 'circular.title', 'status.url'],
    });
    expect((await templates.preview(wa.versions[0].id)).whatsapp.params).toEqual([
      'Rafi',
      'Backend Engineer',
      'https://saf.example/status/abc',
    ]);
  });

  describe('status page', () => {
    async function applied() {
      const job = await publish();
      const res = await apply(job.slug);
      const token = res.body.data.statusUrl.split('/').pop();
      const application = await prisma.application.findFirstOrThrow({
        where: { circularId: job.id },
      });
      return { job, token, application };
    }

    it('shows the current step only, with no internal data; an unknown token is 410', async () => {
      const { token, job } = await applied();
      const res = await get(`/public/status/${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        circularTitle: job.title,
        step: 'APPLIED',
        stepLabel: 'Applied',
        canEdit: true,
      });
      expect(Object.keys(res.body.data).sort()).toEqual([
        'appliedAt',
        'canEdit',
        'circularTitle',
        'company',
        'message',
        'step',
        'stepLabel',
      ]);
      expect((await get(`/public/status/${'x'.repeat(43)}`)).status).toBe(410);
    });

    it('maps later statuses to steps', async () => {
      const { token, application } = await applied();
      const stepFor = async (status) => {
        await prisma.application.update({
          where: { id: application.id },
          data: { status, holdReason: status === 'ON_HOLD' ? 'waiting for the batch' : null },
        });
        return (await get(`/public/status/${token}`)).body.data.step;
      };
      expect(await stepFor('SHORTLIST_PENDING')).toBe('REVIEW');
      expect(await stepFor('INTERVIEW_BOOKED')).toBe('INTERVIEW');
      expect(await stepFor('FINAL_INVITED')).toBe('FINAL_INTERVIEW');
      expect(await stepFor('CEO_DECISION_PENDING')).toBe('DECISION');
      expect(await stepFor('ON_HOLD')).toBe('REVIEW');
    });

    it('AP-10/11: a rejection shows as "under review" until the rejection email is SENT, then a polite message with no reason', async () => {
      const { token, application } = await applied();
      await prisma.application.update({
        where: { id: application.id },
        data: {
          status: 'REJECTED',
          rejectionStage: 'NOT_SHORTLISTED',
          rejectedAt: new Date(),
          rejectionReason: 'Salary expectation too high',
        },
      });
      const before = (await get(`/public/status/${token}`)).body.data;
      expect(before).toMatchObject({ step: 'REVIEW', canEdit: false });
      expect(before.rejected).toBeUndefined();
      expect(before.message).toBe('Your application is under review.');
      await prisma.notification.create({
        data: {
          eventKey: 'auth.invited',
          channel: 'EMAIL',
          audience: 'CANDIDATE',
          toAddress: 'a@example.test',
          status: 'SENT',
          dedupeKey: `ap11:${randomUUID()}`,
          entityType: 'Application',
          entityId: application.id,
        },
      });
      expect((await get(`/public/status/${token}`)).body.data.rejected).toBeUndefined(); // an unrelated notification does not count
      await prisma.notification.create({
        data: {
          eventKey: 'rejection.not_shortlisted',
          channel: 'EMAIL',
          audience: 'CANDIDATE',
          toAddress: 'a@example.test',
          status: 'SENT',
          dedupeKey: `ap11b:${randomUUID()}`,
          entityType: 'Application',
          entityId: application.id,
        },
      });
      const after = (await get(`/public/status/${token}`)).body.data;
      expect(after).toMatchObject({ step: 'DECISION', rejected: true });
      expect(after.message).toMatch(/will not be moving forward/);
      expect(JSON.stringify(after)).not.toMatch(/Salary expectation|NOT_SHORTLISTED/);
    });

    it('AP-12: the candidate can edit before sorting starts (revision 2, audited), not after', async () => {
      const { token, application } = await applied();
      const view = (await get(`/public/status/${token}/application`)).body.data;
      expect(view.revision).toBe(1);
      expect(view.answers.nid).toBeUndefined();
      expect(JSON.stringify(view)).not.toContain('1990123456789');
      const keep = { ...view.answers, address: 'New address, Dhaka' }; // NID left out on purpose: it is kept
      const put = (body) =>
        request(app).put(`/api/v1/public/status/${token}/application`).set(CSRF).send(body);
      const ok = await put({ answers: keep, revision: 1 });
      expect(ok.status).toBe(200);
      expect(ok.body.data.revision).toBe(2);
      const stored = await prisma.formSubmission.findUniqueOrThrow({
        where: { id: application.submissionId },
      });
      expect(stored.revision).toBe(2);
      expect(stored.answers.address).toBe('New address, Dhaka');
      expect(ctx.crypto.decryptJson(Buffer.from(stored.answersEnc).toString())).toEqual({
        nid: '1990123456789',
      });
      expect(
        (await prisma.candidate.findUniqueOrThrow({ where: { id: application.candidateId } }))
          .address,
      ).toBe('New address, Dhaka');
      expect(
        await prisma.auditLog.count({
          where: { action: 'application.candidate_edit', entityId: application.id },
        }),
      ).toBe(1);
      expect((await put({ answers: keep, revision: 1 })).status).toBe(409); // stale window
      await prisma.application.update({
        where: { id: application.id },
        data: { editableUntil: new Date() },
      }); // first sorting mark
      expect((await put({ answers: keep, revision: 2 })).status).toBe(409);
      expect((await get(`/public/status/${token}/application`)).status).toBe(409);
      expect((await get(`/public/status/${token}`)).body.data.canEdit).toBe(false);
    });

    it('an edit may replace the CV with a file from the new upload session, and keep the old one', async () => {
      const { token, application } = await applied();
      const view = (await get(`/public/status/${token}/application`)).body.data;
      const put = (body, upload) => {
        const r = request(app).put(`/api/v1/public/status/${token}/application`).set(CSRF);
        return (upload ? r.set('X-Upload-Token', upload) : r).send(body);
      };
      expect((await put({ answers: view.answers, revision: 1 })).status).toBe(200); // existing CV id is still allowed
      const up = await request(app)
        .post('/api/v1/public/files')
        .set(CSRF)
        .set('X-Upload-Token', view.uploadToken)
        .attach('file', PDF, 'new-cv.pdf');
      const res = await put(
        { answers: { ...view.answers, cv: [up.body.data.fileId] }, revision: 2 },
        view.uploadToken,
      );
      expect(res.status).toBe(200);
      expect(
        (await prisma.application.findUniqueOrThrow({ where: { id: application.id } })).cvFileId,
      ).toBe(up.body.data.fileId);
    });
  });
});
