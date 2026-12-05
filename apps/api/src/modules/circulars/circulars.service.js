import { randomUUID } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { clock, dhakaDate, addDays } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { audit } from '../audit/audit.service.js';
import { check, departmentFilter } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';
import { createSubmissionsService } from '../forms/submissions.service.js';
import { globalVariables } from '../templates/template.engine.js';
import { renderVersion } from '../templates/templates.service.js';
import { getSetting } from '../../lib/settings.js';

const LABELS = {
  workMode: { ON_SITE: 'On-site', REMOTE: 'Remote', HYBRID: 'Hybrid' },
  employmentType: {
    FULL_TIME: 'Full-time',
    PART_TIME: 'Part-time',
    CONTRACTUAL: 'Contractual',
    INTERNSHIP: 'Internship',
  },
};

export const slugify = (title, code) => {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/, '');
  return `${base || 'job'}-${code.toLowerCase()}`;
};

/** System fields and the optional promoted keys of the circular form → real columns. */
const columnsFrom = (system, answers) => ({
  title: system['circular.title'],
  workMode: system['circular.work_mode'],
  employmentType: system['circular.employment_type'],
  vacancies: system['circular.vacancies'],
  deadline: new Date(system['circular.deadline']),
  designationKey: answers.designation ?? null,
  isTechRole: answers.is_tech_role === true,
  salaryMin: answers.salary_min ?? null,
  salaryMax: answers.salary_max ?? null,
  showSalary: answers.show_salary === true,
});

const LOCKED_AFTER_FIRST_APPLICATION = ['departmentId', 'applicationFormId', 'isTechRole'];

export function createCircularsService(deps) {
  const { prisma, crypto, env } = deps;
  const submissions = createSubmissionsService({ crypto });
  const can = (ctx, key, scope) => check(ctx.access, key, scope).allowed;
  const isApprover = (ctx) =>
    ctx.access.global.includes('circular.approve') || check(ctx.access, 'circular.approve').allowed;

  const visibleWhere = (ctx) => departmentFilter(ctx.access, 'circular.view');
  async function load(tx, ctx, id) {
    const c = await tx.circular.findFirst({
      where: { id, ...visibleWhere(ctx) },
      include: { department: { select: { id: true, name: true, code: true } } },
    });
    if (!c) throw new AppError('NOT_FOUND', 'Circular not found');
    return c;
  }

  /** What the signed-in user may do now. The UI shows exactly these buttons. */
  function allowedActions(ctx, c) {
    const out = [];
    const creator = c.createdById === ctx.userId;
    const approver = isApprover(ctx);
    if (['DRAFT', 'RETURNED'].includes(c.status) && (creator || approver))
      out.push('edit', 'submit');
    if (c.status === 'DRAFT' && !c.submittedAt && (creator || approver)) out.push('delete');
    if (c.status === 'PENDING_APPROVAL' && approver) out.push('edit', 'approve', 'return');
    if (c.status === 'PUBLISHED' && approver) out.push('edit');
    if (c.status === 'PUBLISHED' && can(ctx, 'circular.close', { departmentId: c.departmentId }))
      out.push('close');
    if (c.status === 'CLOSED' && approver) out.push('reopen');
    if (c.status === 'PUBLISHED') out.push('share');
    if (can(ctx, 'circular.assign', { departmentId: c.departmentId })) out.push('assign');
    return [...new Set(out)];
  }

  async function validateRefs(tx, { departmentId, officeLocationId, applicationFormId }) {
    if (
      departmentId != null &&
      !(await tx.department.findFirst({
        where: { id: departmentId, deletedAt: null, isActive: true },
      }))
    )
      throw new AppError('VALIDATION_FAILED', 'Department not found', [
        { path: 'departmentId', message: 'Choose a department' },
      ]);
    if (
      officeLocationId &&
      !(await tx.officeLocation.findFirst({ where: { id: officeLocationId, deletedAt: null } }))
    )
      throw new AppError('VALIDATION_FAILED', 'Office location not found', [
        { path: 'officeLocationId', message: 'Choose a location' },
      ]);
    if (
      applicationFormId &&
      !(await tx.formDefinition.findFirst({
        where: { id: applicationFormId, purpose: 'APPLICATION', deletedAt: null },
      }))
    )
      throw new AppError('VALIDATION_FAILED', 'Application form not found', [
        { path: 'applicationFormId', message: 'Choose an application form' },
      ]);
  }

  const hrUsers = (tx) =>
    tx.user.findMany({
      where: { status: 'ACTIVE', roles: { some: { role: { key: 'HR' }, departmentId: null } } },
      select: { id: true },
    });

  async function nextCode(tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('circular-code'))`;
    const year = dhakaDate(clock.now()).slice(0, 4);
    // Numeric max: as text, CIR-2026-1000 sorts before CIR-2026-999 and the next code would repeat.
    const [{ last }] = await tx.$queryRaw`
      SELECT COALESCE(MAX(split_part(code, '-', 3)::int), 0)::int AS last
      FROM circulars WHERE code LIKE ${`CIR-${year}-%`}`;
    const n = last + 1;
    return `CIR-${year}-${String(n).padStart(3, '0')}`;
  }

  const eventPayload = (c, extra = {}) => ({
    title: c.title,
    code: c.code,
    departmentName: c.department?.name,
    departmentId: c.departmentId,
    actionUrl: `/app/circulars/${c.id}`,
    ...extra,
  });
  const touch = async (tx, id, version, data) => {
    const { count } = await tx.circular.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    if (count !== 1)
      throw new AppError('CONFLICT', 'Someone else changed this circular. Reload and try again.');
    return tx.circular.findUniqueOrThrow({
      where: { id },
      include: { department: { select: { id: true, name: true, code: true } } },
    });
  };

  async function transitionClose(tx, ctx, c, reason) {
    if (c.status !== 'PUBLISHED')
      throw new AppError('INVALID_STATE', 'Only a published circular can be closed');
    const after = await touch(tx, c.id, c.version, {
      status: 'CLOSED',
      closedAt: clock.now(),
      closedById: ctx?.userId ?? null,
    });
    const [applicationsCount, unsortedCount, sorters] = await Promise.all([
      tx.application.count({ where: { circularId: c.id } }),
      tx.application.count({ where: { circularId: c.id, status: 'APPLIED' } }),
      tx.circularAssignment.findMany({
        where: { circularId: c.id, role: 'CV_SORTER', removedAt: null },
        select: { userId: true },
      }),
    ]);
    await audit(tx, ctx, {
      action: 'circular.close',
      entityType: 'Circular',
      entityId: c.id,
      before: { status: c.status },
      after: { status: 'CLOSED' },
      reason,
    });
    await emit(
      tx,
      'circular.closed',
      { entityType: 'Circular', entityId: c.id },
      eventPayload(c, { userId: c.createdById, applicationsCount, unsortedCount }),
    );
    if (unsortedCount > 0 && sorters.length > 0) {
      await emit(
        tx,
        'sorting.requested',
        { entityType: 'Circular', entityId: c.id },
        {
          title: c.title,
          code: c.code,
          unsortedCount,
          sorterIds: sorters.map((s) => s.userId),
          actionUrl: `/app/circulars/${c.id}/sort`,
        },
      );
    }
    return after;
  }

  return {
    allowedActions,

    /** The published circular form, for the "New circular" screen (supervisors cannot list forms). */
    async formForCreate() {
      const v = await prisma.formVersion.findFirst({
        where: { status: 'PUBLISHED', form: { purpose: 'CIRCULAR', deletedAt: null } },
        orderBy: { version: 'desc' },
      });
      if (!v) throw new AppError('NOT_FOUND', 'The circular form has not been published yet');
      return { versionId: v.id, snapshot: v.snapshot };
    },

    async create(ctx, input) {
      if (!can(ctx, 'circular.create', { departmentId: input.departmentId }))
        throw new AppError('FORBIDDEN', 'You cannot create circulars for this department');
      return prisma.$transaction(async (tx) => {
        const version = await tx.formVersion.findUnique({
          where: { id: input.versionId },
          include: { form: true },
        });
        if (!version || version.form.purpose !== 'CIRCULAR')
          throw new AppError('VALIDATION_FAILED', 'Use the circular form', [
            { path: 'versionId', message: 'Not a circular form version' },
          ]);
        await validateRefs(tx, input);
        const code = await nextCode(tx);
        const id = randomUUID(); // the form submission needs the circular's id before the row exists
        const { submission, systemValues } = await submissions.submit(tx, ctx, {
          formVersionId: input.versionId,
          subjectType: 'CIRCULAR',
          subjectId: id,
          answers: input.answers,
        });
        const cols = columnsFrom(systemValues, submission.answers);
        if (
          cols.salaryMin != null &&
          cols.salaryMax != null &&
          Number(cols.salaryMax) < Number(cols.salaryMin)
        )
          throw new AppError('VALIDATION_FAILED', 'The maximum salary is below the minimum', [
            { path: 'answers.salary_max', message: 'Must not be below the minimum' },
          ]);
        const c = await tx.circular.create({
          data: {
            ...cols,
            id,
            code,
            slug: slugify(cols.title, code),
            departmentId: input.departmentId,
            officeLocationId: input.officeLocationId ?? null,
            applicationFormId: input.applicationFormId ?? null,
            circularSubmissionId: submission.id,
            createdById: ctx.userId,
          },
          include: { department: { select: { id: true, name: true, code: true } } },
        });
        await audit(tx, ctx, {
          action: 'circular.create',
          entityType: 'Circular',
          entityId: c.id,
          after: { code, title: c.title, departmentId: c.departmentId },
        });
        return { ...c, allowedActions: allowedActions(ctx, c) };
      });
    },

    /** A few circulars for the global search: by title or code, only the ones this person may see. */
    async search(ctx, q) {
      const rows = await prisma.circular.findMany({
        where: {
          ...visibleWhere(ctx),
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          code: true,
          title: true,
          status: true,
          department: { select: { name: true } },
        },
      });
      return rows.map((c) => ({
        id: c.id,
        title: c.title,
        subtitle: `${c.code} · ${c.department.name}`,
        status: c.status,
        url: `/app/circulars/${c.id}`,
      }));
    },

    async list(ctx, { status, departmentId, q, page, pageSize }) {
      const base = {
        ...visibleWhere(ctx),
        ...(departmentId ? { departmentId } : {}),
        ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}),
      };
      const [rows, total, groups] = await Promise.all([
        prisma.circular.findMany({
          where: { ...base, ...(status ? { status } : {}) },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: {
            department: { select: { id: true, name: true } },
            _count: { select: { applications: true } },
          },
        }),
        prisma.circular.count({ where: { ...base, ...(status ? { status } : {}) } }),
        prisma.circular.groupBy({ by: ['status'], where: base, _count: true }),
      ]);
      return {
        data: rows.map((c) => ({
          id: c.id,
          code: c.code,
          slug: c.slug,
          title: c.title,
          department: c.department,
          isTechRole: c.isTechRole,
          workMode: c.workMode,
          employmentType: c.employmentType,
          vacancies: c.vacancies,
          deadline: c.deadline.toISOString().slice(0, 10),
          status: c.status,
          applicationsCount: c._count.applications,
          createdAt: c.createdAt,
        })),
        meta: { page, pageSize, total },
        counts: Object.fromEntries(groups.map((g) => [g.status, g._count])),
      };
    },

    async get(ctx, id) {
      const c = await load(prisma, ctx, id);
      const [submission, pipeline] = await Promise.all([
        c.circularSubmissionId
          ? prisma.formSubmission.findUnique({
              where: { id: c.circularSubmissionId },
              include: { version: true },
            })
          : null,
        prisma.application.groupBy({ by: ['status'], where: { circularId: id }, _count: true }),
      ]);
      const actions = allowedActions(ctx, c);
      if (['PUBLISHED', 'CLOSED'].includes(c.status) && !actions.includes('sort')) {
        const assigned = await prisma.circularAssignment.findFirst({
          where: { circularId: id, userId: ctx.userId, role: 'CV_SORTER', removedAt: null },
        });
        if (assigned || can(ctx, 'application.sort')) actions.push('sort');
      }
      return {
        ...c,
        deadline: c.deadline.toISOString().slice(0, 10),
        salaryMin: c.salaryMin?.toString() ?? null,
        salaryMax: c.salaryMax?.toString() ?? null,
        answers: submission?.answers ?? {},
        formVersionId: submission?.versionId ?? null,
        snapshot: submission?.version.snapshot ?? null,
        counts: Object.fromEntries(pipeline.map((g) => [g.status, g._count])),
        allowedActions: actions,
      };
    },

    /**
     * Turns on "approve the shortlist yourself if nobody acts within N hours" for this circular (null turns it off).
     * Only people who may approve shortlists decide that. Shortlists already waiting keep the time they were given.
     */
    async setShortlistAutoApprove(ctx, id, hours) {
      if (!can(ctx, 'shortlist.approve'))
        throw new AppError('FORBIDDEN', 'Only HR or the CEO can change automatic approval');
      return prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        await tx.circular.update({ where: { id }, data: { shortlistAutoApproveHours: hours } });
        await audit(tx, ctx, {
          action: 'circular.shortlist_auto_approve',
          entityType: 'Circular',
          entityId: id,
          before: { hours: c.shortlistAutoApproveHours },
          after: { hours },
        });
        return { shortlistAutoApproveHours: hours };
      });
    },

    async update(ctx, id, input) {
      return prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        const creator = c.createdById === ctx.userId;
        const approver = isApprover(ctx);
        const canEdit =
          (['DRAFT', 'RETURNED'].includes(c.status) && (creator || approver)) ||
          (approver && ['PENDING_APPROVAL', 'PUBLISHED'].includes(c.status));
        if (!canEdit)
          throw new AppError(
            c.status === 'CLOSED' ? 'INVALID_STATE' : 'FORBIDDEN',
            c.status === 'CLOSED'
              ? 'A closed circular cannot be edited. Reopen it first.'
              : 'You cannot edit this circular now',
          );
        if (input.version !== c.version)
          throw new AppError(
            'CONFLICT',
            'Someone else changed this circular. Reload and try again.',
          );
        await validateRefs(tx, input);

        const refs = {
          departmentId: input.departmentId,
          applicationFormId: input.applicationFormId,
        };
        const hasApplications = (await tx.application.count({ where: { circularId: id } })) > 0;
        const { submission, systemValues } = await submissions.edit(
          tx,
          ctx,
          c.circularSubmissionId,
          input.answers,
        );
        const cols = columnsFrom(systemValues, submission.answers);
        const next = {
          ...cols,
          ...(input.departmentId != null ? { departmentId: input.departmentId } : {}),
          ...(input.officeLocationId !== undefined
            ? { officeLocationId: input.officeLocationId }
            : {}),
          ...(input.applicationFormId !== undefined
            ? { applicationFormId: input.applicationFormId }
            : {}),
        };
        if (hasApplications) {
          const locked = LOCKED_AFTER_FIRST_APPLICATION.filter(
            (k) =>
              next[k] !== undefined &&
              next[k] !== c[k] &&
              !(refs[k] === undefined && k !== 'isTechRole'),
          );
          if (locked.length)
            throw new AppError(
              'INVALID_STATE',
              `${locked.join(', ')} cannot change once candidates have applied`,
              locked.map((f) => ({
                path: f,
                message: 'Locked after the first application',
                reason: 'FIELD_LOCKED',
              })),
            );
        }
        if (
          next.salaryMin != null &&
          next.salaryMax != null &&
          Number(next.salaryMax) < Number(next.salaryMin)
        )
          throw new AppError('VALIDATION_FAILED', 'The maximum salary is below the minimum', [
            { path: 'answers.salary_max', message: 'Must not be below the minimum' },
          ]);
        // The slug stays fixed once published, so shared links keep working.
        const after = await touch(tx, id, c.version, next);
        await audit(tx, ctx, {
          action: 'circular.update',
          entityType: 'Circular',
          entityId: id,
          before: {
            title: c.title,
            deadline: c.deadline.toISOString().slice(0, 10),
            status: c.status,
          },
          after: {
            title: after.title,
            deadline: after.deadline.toISOString().slice(0, 10),
            status: after.status,
          },
        });
        return { ...after, allowedActions: allowedActions(ctx, after) };
      });
    },

    remove: (ctx, id) =>
      prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        if (!allowedActions(ctx, c).includes('delete'))
          throw new AppError(
            c.status === 'DRAFT' && !c.submittedAt ? 'FORBIDDEN' : 'INVALID_STATE',
            'Only a draft that was never submitted can be deleted',
          );
        await tx.circular.delete({ where: { id } });
        if (c.circularSubmissionId)
          await tx.formSubmission.delete({ where: { id: c.circularSubmissionId } });
        await audit(tx, ctx, {
          action: 'circular.delete',
          entityType: 'Circular',
          entityId: id,
          before: { code: c.code, title: c.title },
        });
      }),

    submit: (ctx, id) =>
      prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        if (!['DRAFT', 'RETURNED'].includes(c.status))
          throw new AppError('INVALID_STATE', 'Only a draft or returned circular can be submitted');
        if (c.createdById !== ctx.userId && !isApprover(ctx))
          throw new AppError('FORBIDDEN', 'Only the creator or HR can submit this circular');
        const after = await touch(tx, id, c.version, {
          status: 'PENDING_APPROVAL',
          submittedAt: clock.now(),
          returnComment: null,
          returnedAt: null,
        });
        const me = await tx.user.findUniqueOrThrow({
          where: { id: ctx.userId },
          select: { name: true },
        });
        for (const u of await hrUsers(tx))
          await reminders.open(tx, {
            kind: 'circular.approve',
            entityType: 'Circular',
            entityId: id,
            recipientUserId: u.id,
            title: `Approve circular: ${c.title}`,
            actionUrl: `/app/circulars/${id}`,
          });
        await audit(tx, ctx, {
          action: 'circular.submit',
          entityType: 'Circular',
          entityId: id,
          before: { status: c.status },
          after: { status: after.status },
        });
        await emit(
          tx,
          'circular.submitted',
          { entityType: 'Circular', entityId: id },
          eventPayload(c, { submittedByName: me.name }),
        );
        return { ...after, allowedActions: allowedActions(ctx, after) };
      }),

    approve: (ctx, id, version) =>
      prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        if (!can(ctx, 'circular.approve'))
          throw new AppError('FORBIDDEN', 'You cannot approve circulars');
        if (c.status !== 'PENDING_APPROVAL')
          throw new AppError(
            'INVALID_STATE',
            'Only a circular waiting for approval can be approved',
          );
        const after = await touch(tx, id, version ?? c.version, {
          status: 'PUBLISHED',
          publishedAt: clock.now(),
          approvedById: ctx.userId,
        });
        await reminders.close(tx, {
          kind: 'circular.approve',
          entityType: 'Circular',
          entityId: id,
        });
        await audit(tx, ctx, {
          action: 'circular.approve',
          entityType: 'Circular',
          entityId: id,
          before: { status: c.status },
          after: { status: 'PUBLISHED', slug: after.slug },
        });
        await emit(
          tx,
          'circular.published',
          { entityType: 'Circular', entityId: id },
          eventPayload(c, {
            userId: c.createdById,
            jobPath: `/jobs/${c.slug}`,
            deadline: c.deadline.toISOString().slice(0, 10),
          }),
        );
        return { ...after, allowedActions: allowedActions(ctx, after) };
      }),

    return: (ctx, id, comment) =>
      prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        if (!can(ctx, 'circular.approve'))
          throw new AppError('FORBIDDEN', 'You cannot return circulars');
        if (c.status !== 'PENDING_APPROVAL')
          throw new AppError(
            'INVALID_STATE',
            'Only a circular waiting for approval can be returned',
          );
        const after = await touch(tx, id, c.version, {
          status: 'RETURNED',
          returnComment: comment,
          returnedAt: clock.now(),
        });
        await reminders.close(tx, {
          kind: 'circular.approve',
          entityType: 'Circular',
          entityId: id,
        });
        await audit(tx, ctx, {
          action: 'circular.return',
          entityType: 'Circular',
          entityId: id,
          before: { status: c.status },
          after: { status: 'RETURNED' },
          reason: comment,
        });
        await emit(
          tx,
          'circular.returned',
          { entityType: 'Circular', entityId: id },
          eventPayload(c, { userId: c.createdById, returnComment: comment }),
        );
        return { ...after, allowedActions: allowedActions(ctx, after) };
      }),

    close: (ctx, id, reason) =>
      prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        if (!can(ctx, 'circular.close', { departmentId: c.departmentId }))
          throw new AppError('FORBIDDEN', 'You cannot close this circular');
        const after = await transitionClose(tx, ctx, c, reason);
        return { ...after, allowedActions: allowedActions(ctx, after) };
      }),

    reopen: (ctx, id, { deadline, reason }) =>
      prisma.$transaction(async (tx) => {
        const c = await load(tx, ctx, id);
        if (!isApprover(ctx)) throw new AppError('FORBIDDEN', 'Only HR can reopen a circular');
        if (c.status !== 'CLOSED')
          throw new AppError('INVALID_STATE', 'Only a closed circular can be reopened');
        if (deadline < addDays(dhakaDate(clock.now()), 1))
          throw new AppError('VALIDATION_FAILED', 'The new deadline must be tomorrow or later', [
            { path: 'deadline', message: 'Choose a date after today' },
          ]);
        const after = await touch(tx, id, c.version, {
          status: 'PUBLISHED',
          deadline: new Date(deadline),
          closedAt: null,
          closedById: null,
        });
        await audit(tx, ctx, {
          action: 'circular.reopen',
          entityType: 'Circular',
          entityId: id,
          before: { deadline: c.deadline.toISOString().slice(0, 10), status: c.status },
          after: { deadline, status: 'PUBLISHED' },
          reason,
        });
        return { ...after, allowedActions: allowedActions(ctx, after) };
      }),

    /** Daily 00:05 Dhaka: close every published circular whose deadline was yesterday or earlier. One at a time so side effects run. */
    async closeExpired() {
      const today = new Date(dhakaDate(clock.now()));
      const due = await prisma.circular.findMany({
        where: { status: 'PUBLISHED', deadline: { lt: today } },
        select: { id: true },
      });
      let closed = 0;
      for (const { id } of due) {
        await prisma.$transaction(async (tx) => {
          const c = await tx.circular.findUnique({
            where: { id },
            include: { department: { select: { id: true, name: true } } },
          });
          if (c?.status !== 'PUBLISHED') return; // closed by hand in the meantime
          await transitionClose(tx, null, c, 'Deadline passed');
          closed += 1;
        });
      }
      return { closed };
    },

    async shareText(ctx, id, channel) {
      const c = await load(prisma, ctx, id);
      if (c.status !== 'PUBLISHED')
        throw new AppError(
          'INVALID_STATE',
          'Share text is available once the circular is published',
        );
      const template = await prisma.messageTemplate.findUnique({
        where: { key: `share.${channel}` },
        include: {
          versions: { where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' }, take: 1 },
        },
      });
      if (!template?.versions[0])
        throw new AppError('NOT_FOUND', 'No share template for this channel');
      const url = `${env.APP_URL}/jobs/${c.slug}`;
      const companyName = await getSetting(prisma, 'company.name');
      const variables = {
        ...globalVariables({ companyName, appUrl: env.APP_URL, recipientName: '' }),
        circular: { title: c.title, code: c.code },
        department: { name: c.department.name },
        workMode: LABELS.workMode[c.workMode],
        employmentType: LABELS.employmentType[c.employmentType],
        vacancies: c.vacancies,
        deadline: c.deadline.toISOString(),
        jobUrl: url,
      };
      const rendered = await renderVersion(prisma, template.versions[0], 'IN_APP', variables);
      return { text: rendered.text, url };
    },

    async pipeline(ctx, id) {
      const c = await load(prisma, ctx, id);
      if (!can(ctx, 'application.view', { departmentId: c.departmentId }))
        throw new AppError('FORBIDDEN', 'You cannot see applications of this circular');
      const groups = await prisma.application.groupBy({
        by: ['status'],
        where: { circularId: id },
        _count: true,
      });
      return groups.map((g) => ({ status: g.status, count: g._count }));
    },
  };
}
