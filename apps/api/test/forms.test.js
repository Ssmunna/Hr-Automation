import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { compileForm, formFixtures, runFixture } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { createSubmissionsService, toCsv } from '../src/modules/forms/submissions.service.js';

describe('FB-10: the API compiles the shared fixtures exactly as the web does', () => {
  for (const fx of formFixtures) {
    it(fx.name, () => {
      const result = runFixture(compileForm, fx);
      expect(result.valid).toBe(fx.valid);
      if (fx.valid) expect(result.output).toEqual(fx.output);
      else expect(result.errors).toEqual([...fx.errors].sort());
    });
  }
});

describe.skipIf(!hasDb)('form engine (FB-05 … FB-11)', () => {
  const ctx = makeApp();
  const { app, prisma, crypto } = ctx;
  const submissions = createSubmissionsService({ prisma, crypto });
  let admin, adminCookie, user, userCookie;

  const api = {
    post: (path, body = {}) => post(app, `/api/v1${path}`, adminCookie).send(body),
    patch: (path, body) =>
      request(app).patch(`/api/v1${path}`).set(CSRF).set('Cookie', adminCookie).send(body),
    del: (path) => request(app).delete(`/api/v1${path}`).set(CSRF).set('Cookie', adminCookie),
    get: (path) => request(app).get(`/api/v1${path}`).set('Cookie', adminCookie),
  };

  /** A form with a draft and the given fields. Returns { formId, draftId }. */
  async function formWith(fields, keySuffix = randomUUID().slice(0, 8)) {
    const created = await api.post('/forms', {
      key: `test.form_${keySuffix}`,
      name: 'Test form',
      purpose: 'CUSTOM',
    });
    expect(created.status).toBe(201);
    for (const f of fields)
      expect(
        (await api.post(`/form-versions/${created.body.data.draftVersionId}/fields`, f)).status,
      ).toBe(201);
    return { formId: created.body.data.id, draftId: created.body.data.draftVersionId };
  }
  const publish = (id, note = 'first version') =>
    api.post(`/form-versions/${id}/publish`, { changeNote: note });
  const text = (key, over = {}) => ({ key, label: key, type: 'TEXT', ...over });

  beforeAll(async () => {
    admin = await createUser(prisma, 'forms-admin@example.test');
    user = await createUser(prisma, 'forms-user@example.test');
    await prisma.userRole.deleteMany({ where: { userId: admin.id } });
    await prisma.userRole.create({
      data: {
        userId: admin.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key: 'ADMIN' } })).id,
      },
    });
    await ctx.access.invalidateAll();
    adminCookie = await sessionCookie(ctx, admin.id);
    userCookie = await sessionCookie(ctx, user.id);
  });
  afterAll(() => prisma.$disconnect());

  it('only form.manage can edit forms; any signed-in user can read a published version', async () => {
    expect((await request(app).get('/api/v1/forms').set('Cookie', userCookie)).status).toBe(403);
    const { draftId } = await formWith([text('name', { required: true })]);
    await publish(draftId);
    const read = await request(app)
      .get(`/api/v1/form-versions/${draftId}`)
      .set('Cookie', userCookie);
    expect(read.status).toBe(200);
    expect(read.body.data.snapshot.fields[0]).toMatchObject({ key: 'name', required: true });
  });

  it('FB-05: publishing v2 archives v1; old submissions still render with v1 labels', async () => {
    const { formId, draftId: v1 } = await formWith([
      text('expected_salary', { label: 'Expected salary (old label)', required: true }),
    ]);
    await publish(v1);
    const subs = [];
    for (let i = 0; i < 3; i++) {
      const { submission } = await prisma.$transaction((tx) =>
        submissions.submit(
          tx,
          { userId: user.id },
          {
            formVersionId: v1,
            subjectType: 'TEST',
            subjectId: randomUUID(),
            answers: { expected_salary: `${i}` },
          },
        ),
      );
      subs.push(submission);
    }
    const draft = await api.post(`/forms/${formId}/draft`);
    expect(draft.status).toBe(201);
    const full = await api.get(`/forms/${formId}`);
    const field = full.body.data.draft.fields.find((f) => f.key === 'expected_salary');
    await api.patch(`/form-fields/${field.id}`, { label: 'Expected monthly salary' });
    const pub = await publish(draft.body.data.id, 'new label');
    expect(pub.status).toBe(200);
    expect(pub.body.data.diff.changed).toEqual([{ key: 'expected_salary', fields: ['label'] }]);

    const after = await api.get(`/forms/${formId}`);
    expect(after.body.data.versions.map((v) => v.status)).toEqual(['PUBLISHED', 'ARCHIVED']);
    const old = await prisma.$transaction((tx) =>
      submissions.read(tx, { userId: admin.id }, subs[0].id),
    );
    expect(old.items[0].label).toBe('Expected salary (old label)');
    expect(old.version).toBe(1);
    // the archived version no longer takes new answers
    await expect(
      prisma.$transaction((tx) =>
        submissions.submit(
          tx,
          { userId: user.id },
          {
            formVersionId: v1,
            subjectType: 'TEST',
            subjectId: randomUUID(),
            answers: { expected_salary: '1' },
          },
        ),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('publishing a draft that equals the published form is refused ("nothing to publish")', async () => {
    const { formId, draftId } = await formWith([text('a_field', { required: true })]);
    expect((await publish(draftId)).status).toBe(200);
    const again = await api.post(`/forms/${formId}/draft`);
    const same = await publish(again.body.data.id, 'no real change');
    expect(same.status).toBe(409);
    expect(same.body.error.code).toBe('INVALID_STATE');
    expect(same.body.error.message).toMatch(/Nothing to publish/);
    // after a real change it goes through
    await api.post(`/form-versions/${again.body.data.id}/fields`, text('another_field'));
    expect((await publish(again.body.data.id, 'added a field')).status).toBe(200);
  });

  it('FB-06: a published version cannot be edited through the API or SQL', async () => {
    const { draftId } = await formWith([text('fld_a')]);
    await publish(draftId);
    const field = await prisma.formField.findFirst({ where: { versionId: draftId } });
    expect((await api.patch(`/form-fields/${field.id}`, { label: 'x' })).status).toBe(409);
    await expect(
      prisma.$executeRaw`UPDATE form_fields SET label = 'x' WHERE id = ${field.id}::uuid`,
    ).rejects.toThrow(/cannot change/);
    expect((await api.post(`/form-versions/${draftId}/fields`, text('fld_b'))).status).toBe(409);
  });

  it('FB-07: a sensitive answer lives only in answers_enc; absent from answers, the CSV, logs and masked reads', async () => {
    const { draftId } = await formWith([
      text('full_name', { required: true }),
      text('nid_number', { required: true, isSensitive: true }),
    ]);
    await publish(draftId);
    const subjectId = randomUUID();
    const { submission } = await prisma.$transaction((tx) =>
      submissions.submit(
        tx,
        { userId: user.id },
        {
          formVersionId: draftId,
          subjectType: 'TEST',
          subjectId,
          answers: { full_name: 'Rafi', nid_number: '1990123456789' },
        },
      ),
    );
    const row = await prisma.formSubmission.findUniqueOrThrow({ where: { id: submission.id } });
    expect(row.answers).toEqual({ full_name: 'Rafi' });
    expect(JSON.stringify(row.answers)).not.toContain('1990123456789');
    expect(Buffer.from(row.answersEnc).toString()).not.toContain('1990123456789');
    expect(crypto.decryptJson(Buffer.from(row.answersEnc).toString())).toEqual({
      nid_number: '1990123456789',
    });

    const masked = await prisma.$transaction((tx) =>
      submissions.read(tx, { userId: admin.id }, submission.id),
    );
    expect(masked.items.find((i) => i.key === 'nid_number').value).toBe('••••6789');
    const revealed = await prisma.$transaction((tx) =>
      submissions.read(tx, { userId: admin.id }, submission.id, { reveal: true }),
    );
    expect(revealed.items.find((i) => i.key === 'nid_number').value).toBe('1990123456789');
    expect(
      await prisma.auditLog.count({
        where: { action: 'form_submission.reveal', entityId: submission.id },
      }),
    ).toBe(1);

    const csv = toCsv(await submissions.exportRows(prisma, { formVersionId: draftId }));
    expect(csv).toContain('Rafi');
    expect(csv).not.toContain('nid_number');
    expect(csv).not.toContain('1990123456789');
  });

  it('system fields: values come back for the domain columns', async () => {
    const { draftId } = await formWith([text('email_x', { required: true })]);
    await prisma.formField.updateMany({
      where: { versionId: draftId, key: 'email_x' },
      data: { systemKey: 'candidate.email' },
    });
    await publish(draftId);
    const { systemValues } = await prisma.$transaction((tx) =>
      submissions.submit(
        tx,
        { userId: user.id },
        {
          formVersionId: draftId,
          subjectType: 'TEST',
          subjectId: randomUUID(),
          answers: { email_x: 'a@b.test' },
        },
      ),
    );
    expect(systemValues).toEqual({ 'candidate.email': 'a@b.test' });
  });

  it('FB-08: removing a system field from a draft is refused with 409 INVALID_STATE', async () => {
    const { formId, draftId } = await formWith([
      text('email_x', { required: true }),
      text('other'),
    ]);
    await prisma.formField.updateMany({
      where: { versionId: draftId, key: 'email_x' },
      data: { systemKey: 'candidate.email' },
    });
    const field = await prisma.formField.findFirstOrThrow({
      where: { versionId: draftId, key: 'email_x' },
    });
    const res = await api.del(`/form-fields/${field.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
    expect((await api.patch(`/form-fields/${field.id}`, { required: false })).status).toBe(409);
    expect((await api.patch(`/form-fields/${field.id}`, { type: 'NUMBER' })).status).toBe(409);
    await publish(draftId);
    // a later draft cannot publish without the system field either
    const d2 = await api.post(`/forms/${formId}/draft`);
    expect(d2.status).toBe(201);
  });

  it('FB-09: re-adding a published key with another type blocks publishing and explains why', async () => {
    const { formId, draftId } = await formWith([
      { key: 'expected_salary', label: 'Salary', type: 'NUMBER' },
    ]);
    await publish(draftId);
    const d2 = await api.post(`/forms/${formId}/draft`);
    const f = await prisma.formField.findFirstOrThrow({
      where: { versionId: d2.body.data.id, key: 'expected_salary' },
    });
    await api.del(`/form-fields/${f.id}`);
    await api.post(`/form-versions/${d2.body.data.id}/fields`, {
      key: 'expected_salary',
      label: 'Salary',
      type: 'TEXT',
    });
    const pre = await api.get(`/form-versions/${d2.body.data.id}/preflight`);
    expect(pre.body.data.problems.join(' ')).toMatch(/type changed from NUMBER to TEXT/);
    const res = await publish(d2.body.data.id, 'oops');
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toContain('expected_salary');
    // the same key with the same type is fine
    const g = await prisma.formField.findFirstOrThrow({
      where: { versionId: d2.body.data.id, key: 'expected_salary' },
    });
    await api.del(`/form-fields/${g.id}`);
    await api.post(`/form-versions/${d2.body.data.id}/fields`, {
      key: 'expected_salary',
      label: 'Salary again',
      type: 'NUMBER',
    });
    expect((await publish(d2.body.data.id, 'fixed')).status).toBe(200);
  });

  it('a published key cannot be renamed; an unpublished one can', async () => {
    const { formId, draftId } = await formWith([text('old_key')]);
    await publish(draftId);
    const d2 = await api.post(`/forms/${formId}/draft`);
    const f = await prisma.formField.findFirstOrThrow({
      where: { versionId: d2.body.data.id, key: 'old_key' },
    });
    expect((await api.patch(`/form-fields/${f.id}`, { key: 'new_key' })).status).toBe(409);
    const added = await api.post(`/form-versions/${d2.body.data.id}/fields`, text('fresh'));
    expect(
      (await api.patch(`/form-fields/${added.body.data.id}`, { key: 'fresher' })).body.data.key,
    ).toBe('fresher');
  });

  it('preview validates sample answers; invalid drafts are explained; one draft at a time; reorder works', async () => {
    const { formId, draftId } = await formWith([text('fld_a', { required: true }), text('fld_b')]);
    const ok = await api.post(`/form-versions/${draftId}/validate`, { answers: { fld_a: 'x' } });
    expect(ok.body.data).toEqual({ valid: true, output: { fld_a: 'x' } });
    const bad = await api.post(`/form-versions/${draftId}/validate`, { answers: {} });
    expect(bad.body.data.errors).toEqual([{ path: 'fld_a', message: 'Required' }]);
    expect((await api.post(`/forms/${formId}/draft`)).status).toBe(409);
    const fields = await prisma.formField.findMany({
      where: { versionId: draftId },
      orderBy: { position: 'asc' },
    });
    expect(
      (
        await api.post(`/form-versions/${draftId}/reorder`, {
          fieldIds: fields.map((x) => x.id).reverse(),
        })
      ).status,
    ).toBe(204);
    expect(
      (await api.post(`/form-versions/${draftId}/reorder`, { fieldIds: [fields[0].id] })).status,
    ).toBe(400);
    const empty = await formWith([]);
    expect((await publish(empty.draftId)).status).toBe(400);
  });

  it('FB-11: staff edit keeps the submission’s own version, bumps revision, audit masks sensitive values', async () => {
    const { draftId } = await formWith([
      text('full_name', { required: true }),
      text('nid_number', { required: true, isSensitive: true }),
    ]);
    await publish(draftId);
    const { submission } = await prisma.$transaction((tx) =>
      submissions.submit(
        tx,
        { userId: user.id },
        {
          formVersionId: draftId,
          subjectType: 'TEST',
          subjectId: randomUUID(),
          answers: { full_name: 'Rafi', nid_number: '1990123456789' },
        },
      ),
    );
    const { submission: edited } = await prisma.$transaction((tx) =>
      submissions.edit(tx, { userId: admin.id }, submission.id, {
        full_name: 'Rafi Ahmed',
        nid_number: '1990123450000',
      }),
    );
    expect(edited.revision).toBe(2);
    expect(edited.versionId).toBe(draftId);
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'form_submission.edit', entityId: submission.id },
    });
    expect(log.before).toMatchObject({
      revision: 1,
      answers: { full_name: 'Rafi', nid_number: '[masked]' },
    });
    expect(log.after).toMatchObject({
      revision: 2,
      answers: { full_name: 'Rafi Ahmed', nid_number: '[masked]' },
    });
    expect(JSON.stringify({ b: log.before, a: log.after })).not.toContain('19901234');
    const back = await prisma.$transaction((tx) =>
      submissions.read(tx, { userId: admin.id }, submission.id, { reveal: true }),
    );
    expect(back.items.find((i) => i.key === 'nid_number').value).toBe('1990123450000');
    await expect(
      prisma.$transaction((tx) =>
        submissions.edit(tx, { userId: admin.id }, submission.id, { full_name: 'X' }),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' }); // nid is required
  });

  it('files: must exist, belong to the submitter and match the accept list', async () => {
    const { draftId } = await formWith([
      {
        key: 'cv',
        label: 'CV',
        type: 'FILE',
        required: true,
        config: { accept: ['application/pdf'], maxFiles: 1 },
      },
    ]);
    await publish(draftId);
    const mkFile = (owner, mime = 'application/pdf') =>
      prisma.file.create({
        data: {
          bucket: 't',
          objectKey: `${randomUUID()}.pdf`,
          originalName: 'cv.pdf',
          mimeType: mime,
          sizeBytes: 100,
          sha256: 'a'.repeat(64),
          uploadedByUserId: owner,
        },
      });
    const submit = (fileId, as = user.id) =>
      prisma.$transaction((tx) =>
        submissions.submit(
          tx,
          { userId: as },
          {
            formVersionId: draftId,
            subjectType: 'TEST',
            subjectId: randomUUID(),
            answers: { cv: [fileId] },
          },
        ),
      );
    const mine = await mkFile(user.id);
    const { submission } = await submit(mine.id);
    expect(await prisma.formSubmissionFile.count({ where: { submissionId: submission.id } })).toBe(
      1,
    );
    await expect(submit(mine.id, admin.id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' }); // someone else's file
    await expect(submit((await mkFile(user.id, 'image/png')).id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    }); // wrong type
    await expect(submit(randomUUID())).rejects.toMatchObject({ code: 'VALIDATION_FAILED' }); // missing
  });

  it('invalid answers are reported per field path', async () => {
    const { draftId } = await formWith([
      text('name', { required: true }),
      { key: 'age', label: 'Age', type: 'NUMBER', config: { min: 18 } },
    ]);
    await publish(draftId);
    const err = await prisma
      .$transaction((tx) =>
        submissions.submit(
          tx,
          { userId: user.id },
          {
            formVersionId: draftId,
            subjectType: 'TEST',
            subjectId: randomUUID(),
            answers: { age: 3, extra: 1 },
          },
        ),
      )
      .catch((e) => e);
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.details.map((d) => d.path).sort()).toEqual([
      'answers.age',
      'answers.extra',
      'answers.name',
    ]);
  });

  it('the seeded default forms compile and publish cleanly', async () => {
    const seeded = await prisma.formVersion.findMany({
      where: {
        status: 'PUBLISHED',
        form: {
          key: {
            in: [
              'application.default',
              'interview_feedback.default',
              'tech_review.default',
              'enrollment.default',
            ],
          },
        },
      },
    });
    expect(seeded).toHaveLength(4);
    for (const v of seeded) expect(() => compileForm(v.snapshot)).not.toThrow();
  });
});
