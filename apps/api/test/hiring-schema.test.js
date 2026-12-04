import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { hasDb } from './helpers/app.js';

describe.skipIf(!hasDb)('hiring schema (H-01)', () => {
  const prisma = new PrismaClient();
  const run = randomUUID().slice(0, 8);
  let user, dept, version;

  const circular = (over = {}) =>
    prisma.circular.create({
      data: {
        code: `CIR-2026-${Math.floor(Math.random() * 900000 + 100000)}`,
        slug: `job-${randomUUID().slice(0, 8)}`,
        title: 'Backend Engineer',
        departmentId: dept.id,
        deadline: new Date('2026-12-30'),
        createdById: user.id,
        ...over,
      },
    });
  const candidate = (email = `c-${randomUUID().slice(0, 8)}@example.test`, over = {}) =>
    prisma.candidate.create({ data: { fullName: 'Rafi Ahmed', email, ...over } });
  const submission = () =>
    prisma.formSubmission.create({
      data: {
        versionId: version.id,
        subjectType: 'APPLICATION',
        subjectId: randomUUID(),
        answers: {},
      },
    });
  const application = async (circularId, candidateId) =>
    prisma.application.create({
      data: { circularId, candidateId, submissionId: (await submission()).id },
    });

  beforeAll(async () => {
    user = await prisma.user.upsert({
      where: { email: `hiring-${run}@example.test` },
      update: {},
      create: { email: `hiring-${run}@example.test`, name: 'Hiring Tester' },
    });
    dept = await prisma.department.upsert({
      where: { code: 'HSCH' },
      update: {},
      create: { code: 'HSCH', name: 'Hiring schema test' },
    });
    version = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
  });
  afterAll(() => prisma.$disconnect());

  it('the hiring tables exist with their indexes', async () => {
    const tables =
      await prisma.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    for (const t of [
      'circulars',
      'circular_assignments',
      'candidates',
      'candidate_consents',
      'applications',
      'application_status_history',
      'shortlists',
      'shortlist_items',
      'leads',
      'lead_attachments',
      'saved_views',
    ]) {
      expect(tables.map((r) => r.table_name)).toContain(t);
    }
  });

  it('one application per candidate per circular (unique), but the same person can apply to another circular', async () => {
    const [c1, c2] = [await circular(), await circular()];
    const person = await candidate();
    await application(c1.id, person.id);
    await expect(application(c1.id, person.id)).rejects.toMatchObject({ code: 'P2002' });
    await expect(application(c2.id, person.id)).resolves.toBeDefined();
  });

  it('candidate emails are unique ignoring case', async () => {
    const email = `Case-${run}@Example.test`;
    await candidate(email);
    await expect(candidate(email.toLowerCase())).rejects.toMatchObject({ code: 'P2002' });
  });

  it('trigram indexes serve name, phone and circular title search', async () => {
    const explain = async (sql) => {
      const rows = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
        return tx.$queryRawUnsafe(`EXPLAIN ${sql}`);
      });
      return rows.map((r) => r['QUERY PLAN']).join('\n');
    };
    expect(await explain("SELECT id FROM candidates WHERE full_name ILIKE '%rafi%'")).toContain(
      'ix_candidates_name_trgm',
    );
    expect(await explain("SELECT id FROM candidates WHERE phone ILIKE '%1700%'")).toContain(
      'ix_candidates_phone_trgm',
    );
    expect(await explain("SELECT id FROM circulars WHERE title ILIKE '%engineer%'")).toContain(
      'ix_circulars_title_trgm',
    );
  });

  it('a user holds one active assignment per role per circular; a removed one can be assigned again', async () => {
    const c = await circular();
    const data = { circularId: c.id, userId: user.id, role: 'CV_SORTER', assignedById: user.id };
    const first = await prisma.circularAssignment.create({ data });
    await expect(prisma.circularAssignment.create({ data })).rejects.toMatchObject({
      code: 'P2002',
    });
    await prisma.circularAssignment.create({ data: { ...data, role: 'INTERVIEWER' } });
    await prisma.circularAssignment.update({
      where: { id: first.id },
      data: { removedAt: new Date(), removedById: user.id },
    });
    await expect(prisma.circularAssignment.create({ data })).resolves.toBeDefined();
  });

  it('circular rules: published needs an approver, returned needs a comment, salary range and vacancies are sane', async () => {
    await expect(circular({ status: 'PUBLISHED' })).rejects.toThrow(/ck_circular_published/);
    await expect(circular({ status: 'RETURNED' })).rejects.toThrow(/ck_circular_returned/);
    await expect(circular({ salaryMin: 50000, salaryMax: 40000 })).rejects.toThrow(
      /ck_circular_salary/,
    );
    await expect(circular({ vacancies: 0 })).rejects.toThrow(/ck_circular_vacancies/);
    await expect(circular({ code: 'BAD-CODE' })).rejects.toThrow(/ck_circular_code/);
    await expect(circular({ slug: 'Not A Slug' })).rejects.toThrow(/ck_circular_slug/);
    await expect(
      circular({ status: 'PUBLISHED', approvedById: user.id, publishedAt: new Date() }),
    ).resolves.toBeDefined();
  });

  it('application rules: hold needs a reason, rejected needs stage and time, bad phone numbers are refused', async () => {
    const c = await circular();
    const person = await candidate();
    const app = await application(c.id, person.id);
    await expect(
      prisma.application.update({ where: { id: app.id }, data: { status: 'ON_HOLD' } }),
    ).rejects.toThrow(/ck_application_hold/);
    await expect(
      prisma.application.update({ where: { id: app.id }, data: { status: 'REJECTED' } }),
    ).rejects.toThrow(/ck_application_rejected/);
    await expect(
      prisma.application.update({
        where: { id: app.id },
        data: { status: 'ON_HOLD', holdReason: 'Waiting for the other shortlist' },
      }),
    ).resolves.toBeDefined();
    await expect(candidate(undefined, { phone: '01700000000' })).rejects.toThrow(
      /ck_candidate_phone/,
    );
    await expect(candidate(undefined, { phone: '+8801700000000' })).resolves.toBeDefined();
  });

  it('only one editable shortlist batch per circular; a submitted one lets the next draft start', async () => {
    const c = await circular();
    const base = { circularId: c.id, createdById: user.id };
    const first = await prisma.shortlist.create({ data: { ...base, batchNo: 1 } });
    await expect(prisma.shortlist.create({ data: { ...base, batchNo: 2 } })).rejects.toMatchObject({
      code: 'P2002',
    });
    await prisma.shortlist.update({
      where: { id: first.id },
      data: { status: 'SUBMITTED', submittedById: user.id, submittedAt: new Date() },
    });
    await expect(prisma.shortlist.create({ data: { ...base, batchNo: 2 } })).resolves.toBeDefined();
    await expect(
      prisma.shortlist.update({ where: { id: first.id }, data: { status: 'APPROVED' } }),
    ).rejects.toThrow(/ck_shortlist_decided/);
  });

  it('a not-shortlisted decision needs a note of at least 5 characters', async () => {
    const c = await circular();
    const app = await application(c.id, (await candidate()).id);
    const list = await prisma.shortlist.create({
      data: { circularId: c.id, createdById: user.id, batchNo: 1 },
    });
    const item = { shortlistId: list.id, applicationId: app.id, decidedById: user.id };
    await expect(
      prisma.shortlistItem.create({ data: { ...item, decision: 'NOT_SHORTLIST', note: 'no' } }),
    ).rejects.toThrow(/ck_shortlist_item_note/);
    await expect(
      prisma.shortlistItem.create({
        data: { ...item, decision: 'NOT_SHORTLIST', note: 'Experience too low' },
      }),
    ).resolves.toBeDefined();
  });

  it('notifications can now point at a candidate (foreign key), and not at a missing one', async () => {
    const person = await candidate();
    const data = {
      eventKey: 'auth.invited',
      channel: 'EMAIL',
      audience: 'CANDIDATE',
      toAddress: person.email,
      status: 'SKIPPED',
      lastError: 'test',
      dedupeKey: `h01:${randomUUID()}`,
    };
    await expect(
      prisma.notification.create({ data: { ...data, recipientCandidateId: person.id } }),
    ).resolves.toBeDefined();
    await expect(
      prisma.notification.create({
        data: { ...data, dedupeKey: `h01:${randomUUID()}`, recipientCandidateId: randomUUID() },
      }),
    ).rejects.toThrow();
  });

  it('saved views: one default per user and page; filters must be an object', async () => {
    const base = {
      userId: user.id,
      pageKey: `applications-${run}`,
      name: 'My queue',
      filters: { status: 'APPLIED' },
    };
    await prisma.savedView.create({ data: { ...base, isDefault: true } });
    await expect(
      prisma.savedView.create({ data: { ...base, name: 'Other', isDefault: true } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.savedView.create({ data: { ...base, name: 'Third', isDefault: false } }),
    ).resolves.toBeDefined();
    await expect(
      prisma.$executeRaw`UPDATE saved_views SET filters = '[]'::jsonb WHERE page_key = ${base.pageKey} AND name = 'Third'`,
    ).rejects.toThrow(/ck_saved_view_filters/);
  });
});
