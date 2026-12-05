import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays } from '../src/lib/time.js';
import { createRetention } from '../src/modules/applications/applications.retention.js';

describe.skipIf(!hasDb)('Global search and anonymisation (TS-04, TS-05, TS-07, TS-08)', () => {
  const ctx = makeApp();
  const { app, prisma, storage } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, formVersion, applicationVersion;
  const retention = createRetention({ prisma, storage });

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
        title: `Retention Test ${run}`,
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

  const search = (cookie, q) =>
    request(app)
      .get(`/api/v1/search?q=${encodeURIComponent(q)}`)
      .set('Cookie', cookie);
  const monthsAgo = (m) => {
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() - m);
    return d;
  };
  /** an application that ended `months` ago, with a CV file, a lead, a message and a NID */
  async function ended(job, name, months, status = 'REJECTED') {
    const a = await application(job, name);
    const person = await prisma.candidate.findUniqueOrThrow({ where: { id: a.candidateId } });
    const key = `cv/${run}/${randomUUID()}.pdf`;
    await storage.put(key, Buffer.from('%PDF-1.4 cv'), 'application/pdf');
    const file = await prisma.file.create({
      data: {
        bucket: storage.bucket,
        objectKey: key,
        originalName: 'cv.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 11,
        sha256: 'a'.repeat(64),
      },
    });
    await prisma.formSubmissionFile.create({
      data: { submissionId: a.submissionId, fieldKey: 'cv', fileId: file.id },
    });
    await prisma.application.update({
      where: { id: a.id },
      data: {
        status,
        statusChangedAt: monthsAgo(months),
        cvFileId: file.id,
        ...(status === 'REJECTED'
          ? {
              rejectionStage: 'NOT_SHORTLISTED',
              rejectedAt: monthsAgo(months),
              rejectionReason: 'Not a fit',
            }
          : { withdrawnReason: 'Found another job' }),
      },
    });
    await prisma.candidate.update({
      where: { id: person.id },
      data: {
        fatherName: 'Father',
        address: 'House 1, Dhaka',
        nidEnc: Buffer.from('encrypted'),
        nidLast4: '4821',
        nidHash: 'b'.repeat(64),
      },
    });
    await prisma.lead.create({
      data: {
        gmailMessageId: `g-${randomUUID()}`,
        fromEmail: person.email,
        fromName: name,
        subject: 'Application',
        bodySnippet: 'Please find my CV',
        receivedAt: new Date(),
        candidateId: person.id,
      },
    });
    await prisma.notification.create({
      data: {
        eventKey: 'application.received',
        channel: 'EMAIL',
        audience: 'CANDIDATE',
        recipientCandidateId: person.id,
        toAddress: person.email,
        status: 'SENT',
        sentAt: new Date(),
        subject: 'We received your application',
        body: `Dear ${name}`,
        variables: { candidate: { firstName: name } },
        dedupeKey: `t:${run}:${randomUUID()}`,
      },
    });
    return { a, person, file, key };
  }

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'RSENG' },
      update: {},
      create: { code: 'RSENG', name: 'Engineering (search test)' },
    });
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'sorter', 'sorter2', 'outsider'])
      u[k] = await createUser(prisma, `rs-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    for (const k of ['sorter', 'sorter2', 'outsider']) await only(u[k], 'CV_SORTER', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => prisma.$disconnect());

  it('TS-04: a sorter finds only candidates of circulars they are assigned to; HR finds everyone', async () => {
    const mine = await circular();
    const theirs = await circular();
    // sorter is assigned to `mine` through circular(); move sorter2 away from it and onto `theirs`
    await prisma.circularAssignment.updateMany({
      where: { circularId: mine.id, userId: u.sorter2.id },
      data: { removedAt: new Date() },
    });
    await prisma.circularAssignment.updateMany({
      where: { circularId: theirs.id, userId: u.sorter.id },
      data: { removedAt: new Date() },
    });
    const a = await application(mine, `Farzana ${run}`);
    const b = await application(theirs, `Farzana Other ${run}`);
    const res = await search(c.sorter, `farz`);
    expect(res.status).toBe(200);
    const names = res.body.data.candidates.map((x) => x.title);
    expect(names).toContain(`Farzana ${run}`);
    expect(names).not.toContain(`Farzana Other ${run}`);
    expect(res.body.data.candidates.find((x) => x.title === `Farzana ${run}`)).toMatchObject({
      url: `/app/applications/${a.id}`,
      subtitle: mine.title,
    });
    const hr = (await search(c.hr, `Farzana`)).body.data.candidates.map((x) => x.title);
    expect(hr).toEqual(expect.arrayContaining([`Farzana ${run}`, `Farzana Other ${run}`]));
    expect(b.id).toBeTruthy();
    // a stranger with the sorter role but no assignment finds nobody; circulars follow the same visibility
    expect((await search(c.outsider, `Farzana ${run}`)).body.data.candidates).toEqual([]);
    const circ = (await search(c.hr, 'Retention Test')).body.data.circulars;
    expect(circ.length).toBeGreaterThan(0);
    expect(circ.length).toBeLessThanOrEqual(5);
    expect(circ[0]).toMatchObject({ url: expect.stringContaining('/app/circulars/') });
  });

  it('search needs 2 to 100 characters and a session; the same person appears once', async () => {
    expect((await search(c.hr, 'f')).status).toBe(400);
    expect((await search(c.hr, 'x'.repeat(101))).status).toBe(400);
    expect((await request(app).get('/api/v1/search?q=abc')).status).toBe(401);
    const job = await circular();
    const first = await application(job, `Twice ${run}`);
    const second = await application(await circular(), 'Placeholder Person');
    await prisma.application.update({
      where: { id: second.id },
      data: { candidateId: first.candidateId },
    });
    const found = (await search(c.hr, `Twice ${run}`)).body.data.candidates.filter(
      (x) => x.title === `Twice ${run}`,
    );
    expect(found).toHaveLength(1);
  });

  it('TS-07: someone whose applications all ended 13 months ago is anonymised; a 6-month-old one is untouched', async () => {
    const j = await circular();
    const old = await ended(j, `Old Person ${run}`, 13);
    const fresh = await ended(j, `Fresh Person ${run}`, 6);
    const withdrawn = await ended(j, `Withdrawn Person ${run}`, 14, 'WITHDRAWN');
    const result = await retention.anonymize();
    expect(result.anonymised).toBeGreaterThanOrEqual(2);

    const gone = await prisma.candidate.findUniqueOrThrow({ where: { id: old.person.id } });
    expect(gone).toMatchObject({
      fullName: 'Anonymised',
      email: `anon+${old.person.id}@invalid`,
      phone: null,
      fatherName: null,
      address: null,
      nidEnc: null,
      nidHash: null,
      nidLast4: null,
      whatsappConsent: false,
    });
    expect(gone.anonymizedAt).toBeTruthy();
    const app = await prisma.application.findUniqueOrThrow({
      where: { id: old.a.id },
      include: { submission: true },
    });
    expect(app).toMatchObject({ status: 'REJECTED', rejectionStage: 'NOT_SHORTLISTED' }); // counts and statuses stay
    expect(app.submission.answers).toEqual({});
    expect(app.submission.answersEnc).toBeNull();
    const file = await prisma.file.findUniqueOrThrow({ where: { id: old.file.id } });
    expect(file.deletedAt).toBeTruthy();
    expect(storage.objects.has(old.key)).toBe(false);
    const lead = await prisma.lead.findFirstOrThrow({ where: { candidateId: old.person.id } });
    expect(lead).toMatchObject({ fromName: null, subject: null, bodySnippet: null });
    const note = await prisma.notification.findFirstOrThrow({
      where: { recipientCandidateId: old.person.id },
    });
    expect(note).toMatchObject({
      status: 'SENT',
      body: null,
      subject: null,
      toAddress: null,
      variables: {},
    });
    expect(note.sentAt).toBeTruthy();
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'candidate.anonymize', entityId: old.person.id },
    });
    expect(log.actorType).toBe('SYSTEM');
    expect(
      (await prisma.candidate.findUniqueOrThrow({ where: { id: withdrawn.person.id } }))
        .anonymizedAt,
    ).toBeTruthy();

    const kept = await prisma.candidate.findUniqueOrThrow({ where: { id: fresh.person.id } });
    expect(kept.anonymizedAt).toBeNull();
    expect(kept.fullName).toBe(`Fresh Person ${run}`);
    expect(storage.objects.has(fresh.key)).toBe(true);
  });

  it('a person with any live or recent application is never anonymised', async () => {
    const j = await circular();
    const oldOne = await ended(j, `Mixed Person ${run}`, 20);
    const other = await application(await circular(), `Placeholder ${run}`);
    await prisma.application.update({
      where: { id: other.id },
      data: { candidateId: oldOne.person.id },
    }); // still APPLIED
    await retention.anonymize();
    expect(
      (await prisma.candidate.findUniqueOrThrow({ where: { id: oldOne.person.id } })).anonymizedAt,
    ).toBeNull();
  });

  it('TS-05: an anonymised candidate is not found by search; running again changes nothing', async () => {
    const j = await circular();
    const old = await ended(j, `Vanishing Person ${run}`, 18);
    expect((await search(c.hr, `Vanishing Person ${run}`)).body.data.candidates).toHaveLength(1);
    await retention.anonymize();
    expect((await search(c.hr, `Vanishing Person ${run}`)).body.data.candidates).toEqual([]);
    expect(
      (await search(c.hr, 'Anonymised')).body.data.candidates.every(
        (x) => x.title !== 'Anonymised',
      ),
    ).toBe(true);
    const before = await prisma.auditLog.count({
      where: { action: 'candidate.anonymize', entityId: old.person.id },
    });
    await retention.anonymize();
    expect(
      await prisma.auditLog.count({
        where: { action: 'candidate.anonymize', entityId: old.person.id },
      }),
    ).toBe(before);
    expect(addDays(dhakaToday(), 0)).toBeTruthy();
  });

  it('TS-08: people are processed one by one, so a failure for one leaves the others done', async () => {
    const j = await circular();
    const good1 = await ended(j, `Batch One ${run}`, 15);
    const bad = await ended(j, `Batch Bad ${run}`, 15);
    const good2 = await ended(j, `Batch Two ${run}`, 15);
    // make the middle one fail inside its transaction: an object key that cannot be removed does not matter,
    // but a lead update that violates a rule does
    const failing = {
      ...prisma,
      $transaction: (fn) =>
        prisma.$transaction(async (tx) => {
          const r = await fn(tx);
          if (r && tx && bad.person.id) {
            const c2 = await tx.candidate.findFirst({
              where: { id: bad.person.id, anonymizedAt: { not: null } },
            });
            if (c2) throw new Error('boom after the bad one was written');
          }
          return r;
        }),
    };
    const flaky = createRetention({ prisma: failing, storage });
    await flaky.anonymize();
    const state = async (id) =>
      (await prisma.candidate.findUniqueOrThrow({ where: { id } })).anonymizedAt;
    expect(await state(bad.person.id)).toBeNull(); // rolled back as a whole
    expect(await state(good1.person.id)).toBeTruthy();
    expect(await state(good2.person.id)).toBeTruthy();
    expect(storage.objects.has(bad.key)).toBe(true);
    await retention.anonymize(); // the next run finishes the one that failed
    expect(await state(bad.person.id)).toBeTruthy();
  });
});
