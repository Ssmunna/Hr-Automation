import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { fakeQueues } from './helpers/queues.js';
import { addDays } from '../src/lib/time.js';
import { EDGES, transition } from '../src/modules/applications/transitions.js';
import { createApplicationsStaffService } from '../src/modules/applications/applications.staff.service.js';
import { reminders } from '../src/modules/reminders/reminders.service.js';

describe.skipIf(!hasDb)('applications dashboard and detail (AD-01 … AD-11)', () => {
  const queues = fakeQueues();
  const ctx = makeApp({ queues });
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, mkt, circularFormVersion, applicationVersion, A, B;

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
  const publish = async (dept, title) => {
    const made = await post(app, '/api/v1/circulars', c.hr).send({
      versionId: circularFormVersion.id,
      departmentId: dept.id,
      answers: {
        title,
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
    return made.body.data;
  };
  /** An application straight in the database (the public flow is covered in applications.test.js). */
  async function makeApplication(
    circular,
    {
      name = 'Rafi Ahmed',
      answers = {},
      status = 'APPLIED',
      nid,
      email = `p-${randomUUID().slice(0, 8)}@example.test`,
      phone = '+8801700000000',
    } = {},
  ) {
    const nidDigits = nid ?? null;
    const person = await prisma.candidate.create({
      data: {
        fullName: name,
        email,
        phone,
        ...(nidDigits
          ? {
              nidEnc: Buffer.from(ctx.crypto.encrypt(nidDigits)),
              nidHash: ctx.crypto.blindIndex(nidDigits),
              nidLast4: nidDigits.slice(-4),
            }
          : {}),
      },
    });
    const submission = await prisma.formSubmission.create({
      data: {
        versionId: applicationVersion.id,
        subjectType: 'APPLICATION',
        subjectId: randomUUID(),
        answers: { full_name: name, can_join_immediately: 'yes', experience_years: 2, ...answers },
      },
    });
    return prisma.application.create({
      data: {
        circularId: circular.id,
        candidateId: person.id,
        submissionId: submission.id,
        status,
        expectedSalary: '60000',
        ...(status === 'ON_HOLD' ? { holdReason: 'Waiting for the batch' } : {}),
      },
    });
  }
  const list = (cookie, qs = '') =>
    request(app).get(`/api/v1/applications${qs}`).set('Cookie', cookie);
  const ids = (res) => res.body.data.map((r) => r.id);

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'ADENG' },
      update: {},
      create: { code: 'ADENG', name: 'Engineering (dashboard test)' },
    });
    mkt = await prisma.department.upsert({
      where: { code: 'ADMKT' },
      update: {},
      create: { code: 'ADMKT', name: 'Marketing (dashboard test)' },
    });
    circularFormVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'ceo', 'supEng', 'supMkt', 'sorter', 'interviewer'])
      u[k] = await createUser(prisma, `ad-${k}-${run}@example.test`);
    await role(u.hr, 'HR');
    await role(u.ceo, 'CEO');
    await role(u.supEng, 'SUPERVISOR', eng.id);
    await role(u.supMkt, 'SUPERVISOR', mkt.id);
    await role(u.sorter, 'CV_SORTER', eng.id);
    await role(u.interviewer, 'INTERVIEWER', eng.id);
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
    A = await publish(eng, `Dashboard Eng ${run}`);
    B = await publish(mkt, `Dashboard Mkt ${run}`);
    await prisma.circularAssignment.create({
      data: { circularId: A.id, userId: u.sorter.id, role: 'CV_SORTER', assignedById: u.hr.id },
    });
  });
  afterAll(() => prisma.$disconnect());

  it('AD-01: a supervisor sees only their department; the tree counts match what they can list', async () => {
    const [a1, a2] = [
      await makeApplication(A, { name: 'Alpha One' }),
      await makeApplication(A, { name: 'Alpha Two' }),
    ];
    const b1 = await makeApplication(B, { name: 'Beta One' });
    const mine = await list(c.supEng, `?circularId=${A.id}`);
    expect(ids(mine).sort()).toEqual([a1.id, a2.id].sort());
    expect(ids(await list(c.supEng, `?circularId=${B.id}`))).toEqual([]);
    const all = await list(c.hr, `?circularId=${B.id}`);
    expect(ids(all)).toEqual([b1.id]);
    const tree = (await request(app).get('/api/v1/applications/tree').set('Cookie', c.supEng)).body
      .data;
    expect(tree.departments.map((d) => d.name)).toEqual([eng.name]);
    expect(tree.departments[0].circulars.find((x) => x.id === A.id).count).toBe(2);
    const hrTree = (await request(app).get('/api/v1/applications/tree').set('Cookie', c.hr)).body
      .data;
    expect(hrTree.departments.map((d) => d.name)).toEqual(
      expect.arrayContaining([eng.name, mkt.name]),
    );
    expect(hrTree.total).toBeGreaterThanOrEqual(3);
    expect(
      (await request(app).get(`/api/v1/applications/${b1.id}`).set('Cookie', c.supEng)).status,
    ).toBe(404);
  });

  it('AD-02: a sorter sees only the circulars they are assigned to', async () => {
    const [a, b] = [
      await makeApplication(A, { name: 'Sorter Visible' }),
      await makeApplication(B, { name: 'Sorter Hidden' }),
    ];
    const res = await list(c.sorter);
    expect(ids(res)).toContain(a.id);
    expect(ids(res)).not.toContain(b.id);
    expect(res.body.data.every((r) => r.circular.id === A.id)).toBe(true);
    expect(
      (await request(app).get(`/api/v1/applications/${a.id}`).set('Cookie', c.sorter)).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/applications/${b.id}`).set('Cookie', c.sorter)).status,
    ).toBe(404);
    await prisma.circularAssignment.updateMany({
      where: { circularId: A.id, userId: u.sorter.id },
      data: { removedAt: new Date() },
    });
    expect(ids(await list(c.sorter))).toEqual([]); // unassigned: nothing
    await prisma.circularAssignment.create({
      data: { circularId: A.id, userId: u.sorter.id, role: 'CV_SORTER', assignedById: u.hr.id },
    });
  });

  it('AD-03: an interviewer without interviews sees nothing and gets 404 on a detail page', async () => {
    const a = await makeApplication(A);
    expect(ids(await list(c.interviewer))).toEqual([]);
    expect(
      (await request(app).get(`/api/v1/applications/${a.id}`).set('Cookie', c.interviewer)).status,
    ).toBe(404);
    expect((await request(app).get('/api/v1/applications').set('Cookie', '')).status).toBe(401);
  });

  it('AD-04: filters on form answers work with equality and ranges; unknown or sensitive keys are refused', async () => {
    const yes3 = await makeApplication(A, {
      name: 'Filter Match',
      answers: { can_join_immediately: 'yes', experience_years: 5 },
    });
    await makeApplication(A, {
      name: 'Filter NoJoin',
      answers: { can_join_immediately: 'no', experience_years: 5 },
    });
    await makeApplication(A, {
      name: 'Filter Junior',
      answers: { can_join_immediately: 'yes', experience_years: 1 },
    });
    const res = await list(
      c.hr,
      `?circularId=${A.id}&a.can_join_immediately=yes&a.experience_years.gte=3&q=Filter`,
    );
    expect(ids(res)).toEqual([yes3.id]);
    expect(
      ids(await list(c.hr, `?circularId=${A.id}&a.experience_years.lte=1&q=Filter`)).length,
    ).toBe(1);
    expect((await list(c.hr, `?circularId=${A.id}&a.nid=1990123456789`)).status).toBe(400); // sensitive
    expect((await list(c.hr, `?circularId=${A.id}&a.made_up=1`)).status).toBe(400);
    expect((await list(c.hr, `?circularId=${A.id}&a.email=x`)).status).toBe(400); // EMAIL is not a filterable type
    expect((await list(c.hr, '?a.can_join_immediately=yes')).status).toBe(400); // no circular to read the form from
    const fields = (
      await request(app).get(`/api/v1/applications/filters?circularId=${A.id}`).set('Cookie', c.hr)
    ).body.data;
    expect(fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['can_join_immediately', 'experience_years']),
    );
    expect(fields.map((f) => f.key)).not.toContain('nid');
    expect(fields.find((f) => f.key === 'experience_years').range).toBe(true);
  });

  it('AD-05: search finds names despite a typo, and by email or phone; status chips come with counts', async () => {
    const t = await makeApplication(A, {
      name: 'Tanvir Ahmed',
      email: `tanvir-${run}@example.test`,
      phone: '+8801715228840',
    });
    expect(ids(await list(c.hr, `?q=tanvr&circularId=${A.id}`))).toContain(t.id);
    expect(ids(await list(c.hr, `?q=${run}&circularId=${A.id}`))).toContain(t.id);
    expect(ids(await list(c.hr, '?q=1715228840'))).toContain(t.id);
    expect((await list(c.hr, '?q=a')).status).toBe(400); // at least 2 characters
    await makeApplication(A, { name: 'Held Person', status: 'ON_HOLD' });
    const res = await list(c.hr, `?circularId=${A.id}&status=ON_HOLD`);
    expect(res.body.data.every((r) => r.status === 'ON_HOLD')).toBe(true);
    expect(res.body.counts.APPLIED).toBeGreaterThan(0); // counts ignore the status filter
    expect(res.body.data[0].subline).toBe('Waiting for the batch');
    expect(
      ids(await list(c.hr, `?circularId=${A.id}&status=ON_HOLD,APPLIED&pageSize=50`)).length,
    ).toBeGreaterThan(res.body.data.length);
    expect((await list(c.hr, '?pageSize=7')).status).toBe(400);
  });

  it('sorts and pages', async () => {
    const res = await list(c.hr, `?circularId=${A.id}&sort=name&pageSize=10`);
    const names = res.body.data.map((r) => r.candidate.name);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y)));
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 10 });
    const second = await list(c.hr, `?circularId=${A.id}&sort=name&pageSize=10&page=2`);
    expect(ids(second)).not.toEqual(expect.arrayContaining(ids(res)));
  });

  it('AD-06/AD-07: bulk hold updates what it can and says why it skipped the rest; a reason is required', async () => {
    const [x, y] = [
      await makeApplication(A),
      await makeApplication(A, { status: 'SHORTLIST_PENDING' }),
    ];
    const booked = await makeApplication(A, { status: 'INTERVIEW_BOOKED' });
    expect((await post(app, '/api/v1/applications/hold', c.hr).send({ ids: [x.id] })).status).toBe(
      400,
    );
    expect(
      (await post(app, '/api/v1/applications/hold', c.hr).send({ ids: [x.id], reason: 'no' }))
        .status,
    ).toBe(400);
    const res = await post(app, '/api/v1/applications/hold', c.hr).send({
      ids: [x.id, y.id, booked.id],
      reason: 'Waiting for the next batch',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.updated.sort()).toEqual([x.id, y.id].sort());
    expect(res.body.data.skipped).toEqual([
      { id: booked.id, reason: expect.stringContaining('interview booked') },
    ]);
    const row = await prisma.application.findUniqueOrThrow({ where: { id: x.id } });
    expect(row).toMatchObject({ status: 'ON_HOLD', holdReason: 'Waiting for the next batch' });
    expect(
      await prisma.applicationStatusHistory.count({
        where: { applicationId: x.id, toStatus: 'ON_HOLD' },
      }),
    ).toBe(1);
    // the department supervisor may hold their own; another department's row is skipped as not found
    const other = await makeApplication(B);
    const mixed = await post(app, '/api/v1/applications/hold', c.supEng).send({
      ids: [(await makeApplication(A)).id, other.id],
      reason: 'Hold for review',
    });
    expect(mixed.body.data.updated).toHaveLength(1);
    expect(mixed.body.data.skipped[0].id).toBe(other.id);
    expect(
      (
        await post(app, '/api/v1/applications/hold', c.sorter).send({
          ids: [(await makeApplication(A)).id],
          reason: 'Hold for review',
        })
      ).body.data.updated,
    ).toEqual([]);
  });

  it('release hold returns to the queue only when the hold started there', async () => {
    const x = await makeApplication(A);
    await post(app, '/api/v1/applications/hold', c.hr).send({
      ids: [x.id],
      reason: 'Waiting for the batch',
    });
    const rel = await post(app, `/api/v1/applications/${x.id}/release-hold`, c.hr).send({});
    expect(rel.body.data.status).toBe('APPLIED');
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: x.id } })).holdReason,
    ).toBeNull();
    expect(
      (await post(app, `/api/v1/applications/${x.id}/release-hold`, c.hr).send({})).status,
    ).toBe(409); // not on hold any more
    const later = await makeApplication(A, { status: 'INTERVIEW_BOOKED' });
    await transition(prisma, { userId: u.hr.id }, later.id, 'ON_HOLD', {
      reason: 'No-show',
      data: { holdReason: 'No-show' },
    });
    expect(
      (await post(app, `/api/v1/applications/${later.id}/release-hold`, c.hr).send({})).status,
    ).toBe(409); // a no-show hold is re-invited, not released
  });

  it('withdraw: HR only, needs a reason, closes open reminders about the application', async () => {
    const x = await makeApplication(A);
    await prisma.$transaction((tx) =>
      reminders.open(tx, {
        kind: 'applications.sort',
        entityType: 'Application',
        entityId: x.id,
        recipientUserId: u.sorter.id,
        title: 'Sort',
        actionUrl: '/x',
      }),
    );
    expect(
      (
        await post(app, `/api/v1/applications/${x.id}/withdraw`, c.supEng).send({
          reason: 'Candidate asked',
        })
      ).status,
    ).toBe(403);
    expect(
      (await post(app, `/api/v1/applications/${x.id}/withdraw`, c.hr).send({ reason: 'no' }))
        .status,
    ).toBe(400);
    const res = await post(app, `/api/v1/applications/${x.id}/withdraw`, c.hr).send({
      reason: 'Candidate asked to withdraw',
    });
    expect(res.body.data.status).toBe('WITHDRAWN');
    expect(await prisma.reminder.count({ where: { entityId: x.id, status: 'ACTIVE' } })).toBe(0);
    expect(
      (await prisma.application.findUniqueOrThrow({ where: { id: x.id } })).withdrawnReason,
    ).toBe('Candidate asked to withdraw');
    expect(
      (
        await post(app, `/api/v1/applications/${x.id}/withdraw`, c.hr).send({
          reason: 'Again please',
        })
      ).status,
    ).toBe(409);
  });

  it('detail: masked NID, answers with labels, CV link that works, same-NID flag, actions per role', async () => {
    const nid = `19${Date.now().toString().slice(-11)}`;
    const first = await makeApplication(A, { name: 'First Holder', nid });
    const second = await makeApplication(A, { name: 'Second Holder', nid });
    const file = await prisma.file.create({
      data: {
        bucket: 'test',
        objectKey: `${randomUUID()}.pdf`,
        originalName: 'cv.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 8,
        sha256: 'a'.repeat(64),
        uploadedByUserId: u.hr.id,
      },
    });
    await ctx.storage.put(file.objectKey, Buffer.from('%PDF-1.4'));
    await prisma.application.update({ where: { id: second.id }, data: { cvFileId: file.id } });
    const res = await request(app).get(`/api/v1/applications/${second.id}`).set('Cookie', c.hr);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.candidate).toMatchObject({ name: 'Second Holder', nid: `•••• ${nid.slice(-4)}` });
    expect(JSON.stringify(d)).not.toContain(nid);
    expect(d.form).toMatchObject({
      name: 'Application form',
      version: applicationVersion.version,
      revision: 1,
    });
    expect(d.answers.find((a) => a.key === 'full_name')).toMatchObject({
      label: 'Full name',
      value: 'Second Holder',
    });
    expect(d.flags).toEqual([
      expect.objectContaining({ type: 'SAME_NID', candidateName: 'First Holder' }),
    ]);
    expect(d.allowedActions).toEqual(expect.arrayContaining(['hold', 'withdraw', 'reveal_nid']));
    const supView = (
      await request(app).get(`/api/v1/applications/${second.id}`).set('Cookie', c.supEng)
    ).body.data;
    expect(supView.allowedActions).toEqual(['hold']);
    const dl = await request(app).get(`${d.cv.url}&inline=1`).set('Cookie', c.hr);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toMatch(/^inline/);
    expect((await request(app).get(d.cv.url).set('Cookie', c.supEng)).status).toBe(404); // the link belongs to the person it was made for
    void first;
  });

  it('AD-09: HR reveals the full NID with a reason and an audit row; a supervisor cannot', async () => {
    const nid = `19${Date.now().toString().slice(-11)}`;
    const a = await makeApplication(A, { nid });
    expect(
      (
        await post(app, `/api/v1/applications/${a.id}/nid/reveal`, c.supEng).send({
          reason: 'Need to check',
        })
      ).status,
    ).toBe(403);
    expect((await post(app, `/api/v1/applications/${a.id}/nid/reveal`, c.hr).send({})).status).toBe(
      400,
    );
    const ok = await post(app, `/api/v1/applications/${a.id}/nid/reveal`, c.hr).send({
      reason: 'Checking the appointment letter',
    });
    expect(ok.body.data.nid).toBe(nid);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'candidate.nid_reveal', entityId: a.id },
    });
    expect(log.reason).toBe('Checking the appointment letter');
    expect(log.actorUserId).toBe(u.hr.id);
  });

  it('history shows status changes and audit entries; messages are for HR and the CEO', async () => {
    const x = await makeApplication(A);
    await post(app, '/api/v1/applications/hold', c.hr).send({
      ids: [x.id],
      reason: 'Waiting for the batch',
    });
    await post(app, `/api/v1/applications/${x.id}/release-hold`, c.hr).send({
      reason: 'Batch is open',
    });
    const hist = (
      await request(app).get(`/api/v1/applications/${x.id}/history`).set('Cookie', c.hr)
    ).body.data;
    const changes = hist.filter((h) => h.kind === 'STATUS');
    expect(changes.map((h) => `${h.from}>${h.to}`)).toEqual(['ON_HOLD>APPLIED', 'APPLIED>ON_HOLD']);
    expect(changes[1].reason).toBe('Waiting for the batch');
    expect(changes[0].actor).toBe(u.hr.name);
    const n = await prisma.notification.create({
      data: {
        eventKey: 'application.received',
        channel: 'EMAIL',
        audience: 'CANDIDATE',
        toAddress: 'a@example.test',
        status: 'SENT',
        subject: 'We received your application',
        body: '<p>Hello</p>',
        dedupeKey: `ad:${randomUUID()}`,
        entityType: 'Application',
        entityId: x.id,
      },
    });
    const msgs = await request(app)
      .get(`/api/v1/applications/${x.id}/messages`)
      .set('Cookie', c.hr);
    expect(msgs.body.data.map((m) => m.id)).toEqual([n.id]);
    expect(
      (await request(app).get(`/api/v1/applications/${x.id}/messages/${n.id}`).set('Cookie', c.ceo))
        .body.data.body,
    ).toBe('<p>Hello</p>');
    expect(
      (await request(app).get(`/api/v1/applications/${x.id}/messages`).set('Cookie', c.supEng))
        .status,
    ).toBe(403);
  });

  it('AD-08: export is for HR/CEO, audited with its filters, has no sensitive columns, and arrives as an inbox message', async () => {
    const nid = `19${Date.now().toString().slice(-11)}`;
    await makeApplication(A, {
      name: '=cmd|calc Evil',
      nid,
      email: `export-${run}@example.test`,
      answers: { experience: 'Worked at "Pixel, Soft"' },
    });
    expect(
      (await post(app, '/api/v1/applications/export', c.supEng).send({ circularId: A.id })).status,
    ).toBe(403);
    const res = await post(app, '/api/v1/applications/export', c.hr).send({
      circularId: A.id,
      q: 'Evil',
    });
    expect(res.status).toBe(202);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'application.export', entityId: res.body.data.exportId },
    });
    expect(audit.after.filters).toMatchObject({ circularId: A.id, q: 'Evil' });
    const job = queues.jobs.get(`documents:export-${res.body.data.exportId}`);
    expect(job.name).toBe('export.csv');
    const service = createApplicationsStaffService({
      prisma,
      crypto: ctx.crypto,
      env: { SESSION_SECRET: 'x'.repeat(40) },
      queues,
      storage: ctx.storage,
    });
    const done = await service.runExport(job.data, await ctx.access.load(u.hr.id));
    expect(done.rows).toBe(1);
    const file = await prisma.file.findUniqueOrThrow({ where: { id: done.fileId } });
    expect(file).toMatchObject({
      sensitivity: 'CONFIDENTIAL',
      uploadedByUserId: u.hr.id,
      mimeType: 'text/csv',
    });
    const csv = ctx.storage.objects.get(file.objectKey).toString('utf8');
    expect(csv).toContain(
      'Circular code,Circular,Name,Email,Phone,Status,Applied,Expected salary,Source',
    );
    expect(csv).toContain(`'=cmd|calc Evil`); // formula-looking text is defused
    expect(csv).toContain('"Worked at ""Pixel, Soft"""');
    expect(csv).not.toContain(nid);
    expect(csv).not.toMatch(/National ID/i);
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'export.ready', entityId: file.id },
    });
    expect(ev.payload).toMatchObject({
      userId: u.hr.id,
      rows: 1,
      actionUrl: `/app/downloads/${file.id}`,
    });
    // a user who lost access sees nothing in a queued export
    const none = await service.runExport(
      { ...job.data, userId: u.interviewer.id },
      await ctx.access.load(u.interviewer.id),
    );
    expect(none.rows).toBe(0);
    expect(
      (
        await post(app, '/api/v1/applications/export', c.hr).send({
          circularId: A.id,
          'a.made_up': '1',
        })
      ).status,
    ).toBe(400);
  });

  it('AD-10: saved views drop unknown keys, keep one default per page, reject duplicate names, belong to their owner', async () => {
    const make = (cookie, body) =>
      post(app, '/api/v1/saved-views', cookie).send({ pageKey: 'applications', ...body });
    const one = await make(c.hr, {
      name: `My queue ${run}`,
      filters: {
        status: 'APPLIED',
        circularId: A.id,
        'a.can_join_immediately': 'yes',
        evil: 'x',
        'a.bad key': '1',
        q: '',
      },
      isDefault: true,
    });
    expect(one.status).toBe(201);
    expect(one.body.data.filters).toEqual({
      status: 'APPLIED',
      circularId: A.id,
      'a.can_join_immediately': 'yes',
    });
    const two = await make(c.hr, {
      name: `Second ${run}`,
      filters: { status: 'ON_HOLD' },
      isDefault: true,
    });
    const listed = (
      await request(app).get('/api/v1/saved-views?page=applications').set('Cookie', c.hr)
    ).body.data;
    expect(listed.filter((v) => v.isDefault).map((v) => v.id)).toEqual([two.body.data.id]);
    expect((await make(c.hr, { name: `Second ${run}`, filters: {} })).status).toBe(409);
    expect((await make(c.hr, { name: 'x', pageKey: 'nope', filters: {} })).status).toBe(400);
    expect(
      (await request(app).get('/api/v1/saved-views?page=applications').set('Cookie', c.ceo)).body
        .data,
    ).toEqual([]);
    const patch = (cookie, id, body) =>
      request(app).patch(`/api/v1/saved-views/${id}`).set(CSRF).set('Cookie', cookie).send(body);
    expect((await patch(c.ceo, one.body.data.id, { name: 'Stolen' })).status).toBe(404);
    expect((await patch(c.hr, one.body.data.id, { isDefault: true })).body.data.isDefault).toBe(
      true,
    );
    expect(
      (
        await request(app).get('/api/v1/saved-views?page=applications').set('Cookie', c.hr)
      ).body.data.filter((v) => v.isDefault),
    ).toHaveLength(1);
    expect((await patch(c.hr, one.body.data.id, { name: `Second ${run}` })).status).toBe(409);
    expect(
      (
        await request(app)
          .delete(`/api/v1/saved-views/${two.body.data.id}`)
          .set(CSRF)
          .set('Cookie', c.ceo)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/api/v1/saved-views/${two.body.data.id}`)
          .set(CSRF)
          .set('Cookie', c.hr)
      ).status,
    ).toBe(204);
  });

  describe('AD-11: transition()', () => {
    const DATA = {
      ON_HOLD: { holdReason: 'Waiting' },
      REJECTED: { rejectionStage: 'NOT_SHORTLISTED', rejectedAt: new Date() },
      WITHDRAWN: { withdrawnReason: 'Asked to leave' },
    };
    const edges = Object.entries(EDGES).flatMap(([from, tos]) => tos.map((to) => [from, to]));

    it.each(edges)('allows %s → %s, writes history and audit', async (from, to) => {
      const a = await makeApplication(A, { status: 'APPLIED' });
      await prisma.application.update({
        where: { id: a.id },
        data: {
          status: from,
          ...(from === 'ON_HOLD' ? { holdReason: 'x' } : {}),
          ...(from === 'REJECTED'
            ? { rejectionStage: 'NOT_SHORTLISTED', rejectedAt: new Date() }
            : {}),
          ...(from === 'WITHDRAWN' ? { withdrawnReason: 'x' } : {}),
        },
      });
      const out = await transition(prisma, { userId: u.hr.id }, a.id, to, {
        reason: 'test',
        data: DATA[to],
      });
      expect(out.status).toBe(to);
      const after = await prisma.application.findUniqueOrThrow({ where: { id: a.id } });
      expect(after.status).toBe(to);
      expect(after.version).toBe(2);
      const h = await prisma.applicationStatusHistory.findFirstOrThrow({
        where: { applicationId: a.id },
        orderBy: { id: 'desc' },
      });
      expect(h).toMatchObject({
        fromStatus: from,
        toStatus: to,
        actorType: 'USER',
        actorUserId: u.hr.id,
        reason: 'test',
      });
      expect(
        await prisma.auditLog.count({ where: { action: 'application.status', entityId: a.id } }),
      ).toBe(1);
    });

    it.each([
      ['APPLIED', 'SELECTED'],
      ['SELECTED', 'APPLIED'],
      ['WITHDRAWN', 'APPLIED'],
      ['INTERVIEWED', 'APPLIED'],
      ['REJECTED', 'INTERVIEW_INVITED'],
      ['APPLIED', 'APPLIED'],
    ])('refuses %s → %s with INVALID_STATE and changes nothing', async (from, to) => {
      const a = await makeApplication(A, { status: 'APPLIED' });
      await prisma.application.update({
        where: { id: a.id },
        data: {
          status: from,
          ...(from === 'REJECTED'
            ? { rejectionStage: 'NOT_SHORTLISTED', rejectedAt: new Date() }
            : {}),
          ...(from === 'WITHDRAWN' ? { withdrawnReason: 'x' } : {}),
        },
      });
      await expect(transition(prisma, { userId: u.hr.id }, a.id, to)).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });
      expect((await prisma.application.findUniqueOrThrow({ where: { id: a.id } })).status).toBe(
        from,
      );
      expect(await prisma.applicationStatusHistory.count({ where: { applicationId: a.id } })).toBe(
        0,
      );
    });

    it('`from` guards the caller’s expectation; a stale version is a CONFLICT; system actors are recorded as SYSTEM', async () => {
      const a = await makeApplication(A, { status: 'INTERVIEW_INVITED' });
      await expect(
        transition(prisma, { userId: u.hr.id }, a.id, 'INTERVIEW_BOOKED', { from: ['APPLIED'] }),
      ).rejects.toMatchObject({ code: 'INVALID_STATE' });
      const stale = await prisma.application.findUniqueOrThrow({ where: { id: a.id } });
      await prisma.application.update({ where: { id: a.id }, data: { version: { increment: 1 } } }); // someone else got there first
      const fakeTx = {
        application: {
          findUnique: async () => stale,
          updateMany: (args) => prisma.application.updateMany(args),
        },
        applicationStatusHistory: prisma.applicationStatusHistory,
        auditLog: prisma.auditLog,
      };
      await expect(
        transition(fakeTx, { userId: u.hr.id }, a.id, 'INTERVIEW_BOOKED'),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      await transition(prisma, { actorType: 'SYSTEM' }, a.id, 'INTERVIEW_BOOKED', {
        meta: { interviewId: 'i1' },
      });
      const h = await prisma.applicationStatusHistory.findFirstOrThrow({
        where: { applicationId: a.id },
      });
      expect(h).toMatchObject({
        actorType: 'SYSTEM',
        actorUserId: null,
        meta: { interviewId: 'i1' },
      });
      await expect(transition(prisma, {}, randomUUID(), 'ON_HOLD')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('the edge table covers every status exactly once and only points at real statuses', () => {
      const statuses = Object.keys(EDGES);
      expect(statuses).toHaveLength(13);
      for (const tos of Object.values(EDGES)) for (const to of tos) expect(statuses).toContain(to);
    });
  });
});
