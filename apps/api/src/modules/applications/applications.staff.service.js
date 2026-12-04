import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AppError } from '../../lib/errors.js';
import { emit } from '../../lib/outbox.js';
import { createFileToken } from '../../lib/signedLink.js';
import { audit } from '../audit/audit.service.js';
import { check } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';
import { createSubmissionsService } from '../forms/submissions.service.js';
import { resolveApplicationFormVersion } from './application-form.js';
import { transition } from './transitions.js';

const FILTERABLE = new Set([
  'SELECT',
  'RADIO',
  'CHECKBOX',
  'NUMBER',
  'CURRENCY',
  'DATE',
  'MULTISELECT',
]);
const RANGEABLE = new Set(['NUMBER', 'CURRENCY', 'DATE']);
const HOLDABLE = ['APPLIED', 'SHORTLIST_PENDING'];
const WITHDRAWABLE = [
  'APPLIED',
  'ON_HOLD',
  'INTERVIEW_INVITED',
  'INTERVIEW_BOOKED',
  'FINAL_INVITED',
  'FINAL_BOOKED',
];
const SORTS = {
  '-appliedAt': { appliedAt: 'desc' },
  appliedAt: { appliedAt: 'asc' },
  '-expectedSalary': { expectedSalary: { sort: 'desc', nulls: 'last' } },
  expectedSalary: { expectedSalary: { sort: 'asc', nulls: 'last' } },
  name: { candidate: { fullName: 'asc' } },
};
const EXPORT_CAP = 5000;

const bad = (path, message) => new AppError('VALIDATION_FAILED', message, [{ path, message }]);

export function createApplicationsStaffService(deps) {
  const { prisma, crypto, env, queues } = deps;
  const submissions = createSubmissionsService({ crypto });
  const can = (ctx, key, scope) => check(ctx.access, key, scope).allowed;

  /** Rows a person may see: HR/CEO all; a supervisor their departments; a CV sorter the circulars they are assigned to. */
  async function visibleWhere(ctx) {
    if (can(ctx, 'application.view')) return {};
    const or = [];
    const depts = ctx.access.byDept['application.view'] ?? [];
    if (depts.length) or.push({ circular: { departmentId: { in: depts } } });
    const assigned = await prisma.circularAssignment.findMany({
      where: { userId: ctx.userId, role: 'CV_SORTER', removedAt: null },
      select: { circularId: true },
    });
    if (assigned.length) or.push({ circularId: { in: assigned.map((a) => a.circularId) } });
    // Interviewers and tech reviewers see an application from the interview stage on (added with the interviews, H-10).
    return or.length ? { OR: or } : { id: { in: [] } };
  }

  async function filterableFields(circularId) {
    const circular = await prisma.circular.findUnique({ where: { id: circularId } });
    if (!circular) throw new AppError('NOT_FOUND', 'Circular not found');
    const version = await resolveApplicationFormVersion(prisma, circular);
    return version.snapshot.fields.filter((f) => FILTERABLE.has(f.type) && !f.isSensitive);
  }

  /** `a.<key>` filters, checked against the circular's form so no arbitrary JSON path ever reaches SQL. */
  async function dynamicIds(circularId, entries) {
    if (!entries.length) return null;
    if (!circularId) throw bad('circularId', 'Choose a circular to filter by its form answers');
    const fields = new Map((await filterableFields(circularId)).map((f) => [f.key, f]));
    const conds = [];
    for (const [rawKey, raw] of entries) {
      const m = /^a\.([a-z][a-z0-9_]{1,59})(?:\.(gte|lte))?$/.exec(rawKey);
      const field = m && fields.get(m[1]);
      if (!field) throw bad(rawKey, `"${rawKey.replace(/^a\./, '')}" cannot be used as a filter`);
      const [, key, op] = m;
      if (op) {
        if (!RANGEABLE.has(field.type)) throw bad(rawKey, `"${key}" has no range`);
        if (field.type === 'DATE')
          conds.push(
            Prisma.sql`(s.answers->>${key}) ${Prisma.raw(op === 'gte' ? '>=' : '<=')} ${raw}`,
          );
        else {
          if (Number.isNaN(Number(raw))) throw bad(rawKey, 'Enter a number');
          conds.push(
            Prisma.sql`(s.answers->>${key})::numeric ${Prisma.raw(op === 'gte' ? '>=' : '<=')} ${Number(raw)}`,
          );
        }
      } else {
        const value =
          field.type === 'CHECKBOX'
            ? raw === 'true'
            : field.type === 'NUMBER' || field.type === 'CURRENCY'
              ? raw
              : raw;
        const doc =
          field.type === 'MULTISELECT'
            ? { [key]: [value] }
            : { [key]: field.type === 'NUMBER' ? Number(value) : value };
        conds.push(Prisma.sql`s.answers @> ${JSON.stringify(doc)}::jsonb`);
      }
    }
    const rows =
      await prisma.$queryRaw`SELECT a.id FROM applications a JOIN form_submissions s ON s.id = a.submission_id WHERE a.circular_id = ${circularId}::uuid AND ${Prisma.join(conds, ' AND ')} LIMIT 5000`;
    return rows.map((r) => r.id);
  }

  /** Name, email or phone: substring, or close in spelling ("tanvr" finds "Tanvir"), served by the trigram indexes. */
  async function searchCandidateIds(q) {
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    const rows =
      await prisma.$queryRaw`SELECT id FROM candidates WHERE full_name ILIKE ${like} OR email::text ILIKE ${like} OR phone ILIKE ${like} OR word_similarity(${q}, full_name) > 0.4 LIMIT 2000`;
    return rows.map((r) => r.id);
  }

  async function buildWhere(ctx, query, { withStatus = true } = {}) {
    const and = [await visibleWhere(ctx)];
    if (query.circularId) and.push({ circularId: query.circularId });
    if (withStatus && query.status?.length) and.push({ status: { in: query.status } });
    if (query.source) and.push({ source: query.source });
    if (query.sorterId) and.push({ shortlistItems: { some: { decidedById: query.sorterId } } });
    if (query.q) and.push({ candidateId: { in: await searchCandidateIds(query.q) } });
    const dyn = Object.entries(query).filter(([k]) => k.startsWith('a.'));
    const ids = await dynamicIds(query.circularId, dyn);
    if (ids) and.push({ id: { in: ids } });
    return { AND: and };
  }

  async function loadVisible(tx, ctx, id, include) {
    const app = await tx.application.findFirst({
      where: { id, AND: [await visibleWhere(ctx)] },
      include,
    });
    if (!app) throw new AppError('NOT_FOUND', 'Application not found');
    return app;
  }

  function allowedActions(ctx, app) {
    const out = [];
    const deptScope = { departmentId: app.circular?.departmentId };
    if (HOLDABLE.includes(app.status) && can(ctx, 'application.hold', deptScope)) out.push('hold');
    if (app.status === 'ON_HOLD' && can(ctx, 'application.hold', deptScope))
      out.push('release_hold');
    if (WITHDRAWABLE.includes(app.status) && can(ctx, 'application.reject')) out.push('withdraw');
    if (can(ctx, 'application.reveal_nid') && app.candidate?.nidLast4) out.push('reveal_nid');
    return out;
  }

  /** After a no-show or with an expired booking link HR can invite again or reject (H-11b, H-17). */
  async function followUpActions(ctx, app) {
    const noShow =
      app.status === 'ON_HOLD' &&
      (await prisma.interview.count({ where: { applicationId: app.id, status: 'NO_SHOW' } })) > 0;
    const expired =
      ['INTERVIEW_INVITED', 'FINAL_INVITED'].includes(app.status) &&
      (await prisma.interviewInvitation.count({
        where: { applicationId: app.id, status: 'EXPIRED' },
      })) > 0;
    if (!noShow && !expired) return [];
    return [
      ...(can(ctx, 'slot.manage_any') ? ['reinvite'] : []),
      ...(can(ctx, 'application.reject') && (noShow || app.status === 'INTERVIEW_INVITED')
        ? ['reject_after_interview']
        : []),
    ];
  }

  /**
   * Candidates for the global search: the people behind applications this person may open, never more than the
   * lists show. Anonymised people are not found. One entry per candidate, pointing at their newest application.
   */
  async function searchCandidates(ctx, q) {
    const visible = await visibleWhere(ctx);
    const apps = await prisma.application.findMany({
      where: {
        AND: [
          visible,
          {
            candidate: {
              anonymizedAt: null,
              OR: [
                { fullName: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q } },
              ],
            },
          },
        ],
      },
      orderBy: { appliedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        status: true,
        candidate: { select: { id: true, fullName: true } },
        circular: { select: { title: true } },
      },
    });
    const seen = new Set();
    const out = [];
    for (const a of apps) {
      if (seen.has(a.candidate.id)) continue;
      seen.add(a.candidate.id);
      out.push({
        id: a.id,
        title: a.candidate.fullName,
        subtitle: a.circular.title,
        status: a.status,
        url: `/app/applications/${a.id}`,
      });
      if (out.length === 5) break;
    }
    return out;
  }

  const row = (a, actions) => ({
    id: a.id,
    candidate: {
      id: a.candidate.id,
      name: a.candidate.fullName,
      email: a.candidate.email,
      phone: a.candidate.phone,
    },
    circular: { id: a.circular.id, title: a.circular.title, code: a.circular.code },
    source: a.source,
    appliedAt: a.appliedAt,
    expectedSalary: a.expectedSalary?.toString() ?? null,
    status: a.status,
    statusChangedAt: a.statusChangedAt,
    subline: actions[a.id] ?? null,
  });

  async function sublines(apps) {
    const out = {};
    const rejected = apps.filter((a) => a.status === 'REJECTED' && a.rejectionActionId);
    if (rejected.length) {
      const acts = await prisma.scheduledAction.findMany({
        where: { id: { in: rejected.map((a) => a.rejectionActionId) } },
      });
      for (const a of rejected) {
        const act = acts.find((x) => x.id === a.rejectionActionId);
        out[a.id] =
          act && ['PENDING', 'ENQUEUED', 'ON_HOLD'].includes(act.status)
            ? act.status === 'ON_HOLD'
              ? 'email on hold'
              : 'email scheduled'
            : 'email sent';
      }
    }
    for (const a of apps.filter((x) => x.status === 'ON_HOLD' && x.holdReason))
      out[a.id] = a.holdReason;
    return out;
  }

  return {
    searchCandidates,
    async tree(ctx) {
      const where = await visibleWhere(ctx);
      const groups = await prisma.application.groupBy({ by: ['circularId'], where, _count: true });
      const counts = new Map(groups.map((g) => [g.circularId, g._count]));
      const circularWhere = can(ctx, 'application.view')
        ? { status: { in: ['PUBLISHED', 'CLOSED'] } }
        : { id: { in: [...counts.keys()] } };
      const circulars = await prisma.circular.findMany({
        where: { OR: [circularWhere, { id: { in: [...counts.keys()] } }] },
        include: { department: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      });
      const byDept = new Map();
      for (const c of circulars) {
        const d = byDept.get(c.departmentId) ?? {
          id: c.department.id,
          name: c.department.name,
          count: 0,
          circulars: [],
        };
        const n = counts.get(c.id) ?? 0;
        d.count += n;
        d.circulars.push({ id: c.id, title: c.title, code: c.code, count: n });
        byDept.set(c.departmentId, d);
      }
      return {
        total: [...counts.values()].reduce((a, b) => a + b, 0),
        departments: [...byDept.values()].sort((a, b) => a.name.localeCompare(b.name)),
      };
    },

    async filters(circularId) {
      const fields = await filterableFields(circularId);
      return fields.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        options: f.config.options ?? null,
        range: RANGEABLE.has(f.type),
      }));
    },

    async list(ctx, query) {
      const where = await buildWhere(ctx, query);
      const base = await buildWhere(ctx, query, { withStatus: false });
      const [rows, total, groups] = await Promise.all([
        prisma.application.findMany({
          where,
          orderBy: SORTS[query.sort],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: { candidate: true, circular: { select: { id: true, title: true, code: true } } },
        }),
        prisma.application.count({ where }),
        prisma.application.groupBy({ by: ['status'], where: base, _count: true }),
      ]);
      const sub = await sublines(rows);
      return {
        data: rows.map((a) => row(a, sub)),
        meta: { page: query.page, pageSize: query.pageSize, total },
        counts: Object.fromEntries(groups.map((g) => [g.status, g._count])),
      };
    },

    async get(ctx, id) {
      const app = await loadVisible(prisma, ctx, id, {
        candidate: true,
        circular: { include: { department: { select: { id: true, name: true } } } },
        cvFile: true,
        submission: { include: { version: { include: { form: true } } } },
      });
      const read = await submissions.read(prisma, ctx, app.submissionId);
      const sameNid = app.candidate.nidHash
        ? await prisma.candidate.findMany({
            where: { nidHash: app.candidate.nidHash, id: { not: app.candidateId } },
            select: {
              id: true,
              fullName: true,
              applications: {
                select: { id: true, circular: { select: { title: true } } },
                take: 3,
              },
            },
          })
        : [];
      return {
        id: app.id,
        status: app.status,
        source: app.source,
        appliedAt: app.appliedAt,
        statusChangedAt: app.statusChangedAt,
        holdReason: app.holdReason,
        version: app.version,
        expectedSalary: app.expectedSalary?.toString() ?? null,
        candidate: {
          id: app.candidate.id,
          name: app.candidate.fullName,
          email: app.candidate.email,
          phone: app.candidate.phone,
          fatherName: app.candidate.fatherName,
          address: app.candidate.address,
          nid: app.candidate.nidLast4 ? `•••• ${app.candidate.nidLast4}` : null,
          whatsappConsent: app.candidate.whatsappConsent,
        },
        circular: {
          id: app.circular.id,
          title: app.circular.title,
          code: app.circular.code,
          department: app.circular.department,
        },
        form: {
          name: app.submission.version.form.name,
          version: app.submission.version.version,
          revision: app.submission.revision,
        },
        answers: read.items,
        cv: app.cvFile
          ? {
              name: app.cvFile.originalName,
              mimeType: app.cvFile.mimeType,
              sizeBytes: app.cvFile.sizeBytes,
              url: `/api/v1/files/download?t=${createFileToken(env.SESSION_SECRET, { fileId: app.cvFile.id, userId: ctx.userId }).token}`,
            }
          : null,
        flags: sameNid.map((c) => ({
          type: 'SAME_NID',
          candidateName: c.fullName,
          applications: c.applications.map((x) => x.circular.title),
        })),
        allowedActions: [...allowedActions(ctx, app), ...(await followUpActions(ctx, app))],
      };
    },

    /** Status changes and audit entries together, newest first. */
    async history(ctx, id) {
      await loadVisible(prisma, ctx, id);
      const [status, logs] = await Promise.all([
        prisma.applicationStatusHistory.findMany({
          where: { applicationId: id },
          include: { actorUser: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.auditLog.findMany({
          where: { entityType: 'Application', entityId: id, action: { not: 'application.status' } },
          orderBy: { occurredAt: 'desc' },
          take: 100,
        }),
      ]);
      const users = new Map(
        (
          await prisma.user.findMany({
            where: { id: { in: logs.map((l) => l.actorUserId).filter(Boolean) } },
            select: { id: true, name: true },
          })
        ).map((u) => [u.id, u.name]),
      );
      return [
        ...status.map((h) => ({
          at: h.createdAt,
          kind: 'STATUS',
          actor: h.actorUser?.name ?? (h.actorType === 'CANDIDATE' ? 'Candidate' : 'System'),
          from: h.fromStatus,
          to: h.toStatus,
          reason: h.reason,
        })),
        ...logs.map((l) => ({
          at: l.occurredAt,
          kind: 'AUDIT',
          actor: users.get(l.actorUserId) ?? (l.actorType === 'CANDIDATE' ? 'Candidate' : 'System'),
          action: l.action,
          reason: l.reason,
        })),
      ].sort((a, b) => b.at - a.at);
    },

    async messages(ctx, id) {
      if (!can(ctx, 'application.view'))
        throw new AppError(
          'FORBIDDEN',
          'Only HR and the CEO can read the messages sent to a candidate',
        );
      await loadVisible(prisma, ctx, id);
      return prisma.notification.findMany({
        where: { entityType: 'Application', entityId: id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          eventKey: true,
          channel: true,
          status: true,
          lastError: true,
          scheduledFor: true,
          sentAt: true,
          createdAt: true,
          subject: true,
        },
      });
    },

    async message(ctx, id, notificationId) {
      if (!can(ctx, 'application.view'))
        throw new AppError(
          'FORBIDDEN',
          'Only HR and the CEO can read the messages sent to a candidate',
        );
      await loadVisible(prisma, ctx, id);
      const n = await prisma.notification.findFirst({
        where: { id: notificationId, entityType: 'Application', entityId: id },
        select: {
          id: true,
          eventKey: true,
          channel: true,
          status: true,
          toAddress: true,
          subject: true,
          body: true,
          sentAt: true,
          scheduledFor: true,
        },
      });
      if (!n) throw new AppError('NOT_FOUND', 'Message not found');
      return n;
    },

    /** Full national ID, for HR only, with a reason in the audit log. */
    revealNid: (ctx, id, reason) =>
      prisma.$transaction(async (tx) => {
        if (!can(ctx, 'application.reveal_nid'))
          throw new AppError('FORBIDDEN', 'Only HR can reveal a national ID');
        const app = await loadVisible(tx, ctx, id, { candidate: true });
        if (!app.candidate.nidEnc) throw new AppError('NOT_FOUND', 'No national ID on file');
        await audit(tx, ctx, {
          action: 'candidate.nid_reveal',
          entityType: 'Application',
          entityId: id,
          reason,
        });
        return { nid: crypto.decrypt(Buffer.from(app.candidate.nidEnc).toString()) };
      }),

    /** Bulk hold: each row is checked on its own, so one booked interview does not stop the others. */
    async hold(ctx, ids, reason) {
      const updated = [];
      const skipped = [];
      for (const id of ids) {
        try {
          await prisma.$transaction(async (tx) => {
            const app = await loadVisible(tx, ctx, id, {
              circular: { select: { departmentId: true } },
            });
            if (!can(ctx, 'application.hold', { departmentId: app.circular.departmentId }))
              throw new AppError('FORBIDDEN', 'You cannot hold applications of this department');
            if (!HOLDABLE.includes(app.status))
              throw new AppError(
                'INVALID_STATE',
                `It is ${app.status.toLowerCase().replace(/_/g, ' ')}`,
              );
            await transition(tx, ctx, id, 'ON_HOLD', {
              from: HOLDABLE,
              reason,
              data: { holdReason: reason },
            });
          });
          updated.push(id);
        } catch (e) {
          skipped.push({ id, reason: e instanceof AppError ? e.message : 'Could not update' });
        }
      }
      return { updated, skipped };
    },

    /** Release returns the application to the sorting queue, only when the hold started there. */
    releaseHold: (ctx, id, reason) =>
      prisma.$transaction(async (tx) => {
        const app = await loadVisible(tx, ctx, id, {
          circular: { select: { departmentId: true } },
        });
        if (!can(ctx, 'application.hold', { departmentId: app.circular.departmentId }))
          throw new AppError('FORBIDDEN', 'You cannot release holds of this department');
        if (app.status !== 'ON_HOLD')
          throw new AppError('INVALID_STATE', 'The application is not on hold');
        const cameFrom = await tx.applicationStatusHistory.findFirst({
          where: { applicationId: id, toStatus: 'ON_HOLD' },
          orderBy: { createdAt: 'desc' },
        });
        // A reopened rejection went REJECTED → ON_HOLD: what matters is where it stood before it was rejected.
        let origin = cameFrom?.fromStatus;
        if (origin === 'REJECTED') {
          const rejected = await tx.applicationStatusHistory.findFirst({
            where: { applicationId: id, toStatus: 'REJECTED' },
            orderBy: { createdAt: 'desc' },
          });
          origin = rejected?.fromStatus;
        }
        if (!HOLDABLE.includes(origin))
          throw new AppError(
            'INVALID_STATE',
            'This hold came from a later stage. Re-invite the candidate instead.',
          );
        await transition(tx, ctx, id, 'APPLIED', {
          from: ['ON_HOLD'],
          reason,
          data: { holdReason: null },
        });
        // A hold the sorter marked in the batch they are editing is gone with the hold.
        await tx.shortlistItem.deleteMany({
          where: {
            applicationId: id,
            decision: 'HOLD',
            shortlist: { status: { in: ['DRAFT', 'RETURNED'] } },
          },
        });
        return { id, status: 'APPLIED' };
      }),

    withdraw: (ctx, id, reason) =>
      prisma.$transaction(async (tx) => {
        if (!can(ctx, 'application.reject'))
          throw new AppError('FORBIDDEN', 'Only HR can withdraw an application');
        const app = await loadVisible(tx, ctx, id);
        if (!WITHDRAWABLE.includes(app.status))
          throw new AppError(
            'INVALID_STATE',
            `A ${app.status.toLowerCase().replace(/_/g, ' ')} application cannot be withdrawn`,
          );
        await transition(tx, ctx, id, 'WITHDRAWN', { reason, data: { withdrawnReason: reason } });
        await reminders.close(tx, { entityType: 'Application', entityId: id }); // open tasks about this person are no longer needed
        return { id, status: 'WITHDRAWN' };
      }),

    /** Queues a CSV build for HR and the CEO. The file arrives as an inbox message. */
    async requestExport(ctx, query) {
      if (!can(ctx, 'application.view'))
        throw new AppError('FORBIDDEN', 'Only HR and the CEO can export applications');
      await buildWhere(ctx, query); // validates the filters before queueing
      const exportId = randomUUID();
      await prisma.$transaction((tx) =>
        audit(tx, ctx, {
          action: 'application.export',
          entityType: 'Export',
          entityId: exportId,
          after: { filters: query },
        }),
      );
      await queues.add(
        'documents',
        'export.csv',
        { exportId, userId: ctx.userId, query },
        { jobId: `export-${exportId}` },
      );
      return { exportId };
    },

    /** Processor: builds the CSV (no sensitive columns), stores it as a confidential file, tells the requester. */
    async runExport({ exportId, userId, query }, access) {
      const ctx = { userId, access };
      const where = await buildWhere(ctx, { ...query, sort: query.sort ?? '-appliedAt' });
      const apps = await prisma.application.findMany({
        where,
        orderBy: { appliedAt: 'desc' },
        take: EXPORT_CAP,
        include: {
          candidate: true,
          circular: { select: { title: true, code: true } },
          submission: { include: { version: true } },
        },
      });
      const labels = new Map();
      for (const a of apps)
        for (const f of a.submission.version.snapshot.fields)
          if (f.type !== 'SECTION' && !f.isSensitive && !labels.has(f.key))
            labels.set(f.key, f.label);
      const columns = [
        { key: 'circularCode', label: 'Circular code' },
        { key: 'circular', label: 'Circular' },
        { key: 'name', label: 'Name' },
        { key: 'email', label: 'Email' },
        { key: 'phone', label: 'Phone' },
        { key: 'status', label: 'Status' },
        { key: 'applied', label: 'Applied' },
        { key: 'salary', label: 'Expected salary' },
        { key: 'source', label: 'Source' },
        ...[...labels].map(([key, label]) => ({ key: `a.${key}`, label })),
      ];
      const rows = apps.map((a) => ({
        circularCode: a.circular.code,
        circular: a.circular.title,
        name: a.candidate.fullName,
        email: a.candidate.email,
        phone: a.candidate.phone ?? '',
        status: a.status,
        applied: a.appliedAt.toISOString().slice(0, 10),
        salary: a.expectedSalary?.toString() ?? '',
        source: a.source,
        ...Object.fromEntries(
          [...labels.keys()].map((k) => [`a.${k}`, a.submission.answers[k] ?? '']),
        ),
      }));
      // A byte-order mark makes Excel open the file as UTF-8 (Bangla names stay readable).
      const csv = `${String.fromCharCode(0xfeff)}${toCsvWithKeys(columns, rows)}`;
      const buffer = Buffer.from(csv, 'utf8');
      const key = `exports/${exportId}-${userId}.csv`;
      // A retried job finds its file and does not build or announce it twice.
      const done = await prisma.file.findUnique({ where: { objectKey: key } });
      if (done) return { fileId: done.id, rows: null, repeated: true };
      await deps.storage.put(key, buffer, 'text/csv');
      const file = await prisma.file.create({
        data: {
          bucket: deps.storage.bucket,
          objectKey: key,
          originalName: `applications-${new Date().toISOString().slice(0, 10)}.csv`,
          mimeType: 'text/csv',
          sizeBytes: buffer.length,
          sha256: (await import('node:crypto')).createHash('sha256').update(buffer).digest('hex'),
          sensitivity: 'CONFIDENTIAL',
          uploadedByUserId: userId,
        },
      });
      await prisma.$transaction((tx) =>
        emit(
          tx,
          'export.ready',
          { entityType: 'File', entityId: file.id },
          {
            userId,
            name: file.originalName,
            rows: rows.length,
            actionUrl: `/app/downloads/${file.id}`,
          },
        ),
      );
      return { fileId: file.id, rows: rows.length };
    },
  };
}

function toCsvWithKeys(columns, rows) {
  const esc = (v) => {
    const s = Array.isArray(v) ? v.join('; ') : String(v ?? '');
    return /[",\n\r]/.test(s)
      ? `"${s.replace(/"/g, '""')}"`
      : /^(=|@|[+-][^\d])/.test(s)
        ? `'${s}`
        : s; // a leading = or @ (or +/- before a non-digit) would run as a formula in Excel
  };
  return [
    columns.map((c) => esc(c.label)).join(','),
    ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(',')),
  ].join('\r\n');
}
