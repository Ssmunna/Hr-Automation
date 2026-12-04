import { AppError } from '../../lib/errors.js';

const PAGE = 50;
// Anything that looks like an identity number, account, secret or an encrypted blob is hidden from the viewer.
const SENSITIVE =
  /(nid|bank|account|password|passcode|secret|token|hash|enc$|iban|salary_?number)/i;

const mask = (key, value) =>
  value == null || value === '' ? value : SENSITIVE.test(key) ? '••••' : value;

/** { field, before, after } for every top-level field that differs. Objects are compared and shown as JSON text. */
export function fieldDiff(before, after) {
  const b = before && typeof before === 'object' ? before : {};
  const a = after && typeof after === 'object' ? after : {};
  const show = (k, v) =>
    v !== null && typeof v === 'object' ? JSON.stringify(v) : mask(k, v === undefined ? null : v);
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    .sort() // jsonb stores keys in its own order; a stable one reads better
    .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    .map((k) => ({ field: k, before: show(k, b[k]), after: show(k, a[k]) }));
}

/** Read side of the append-only audit log (H-22). */
export function createAuditReader({ prisma }) {
  async function names(rows) {
    const ids = [
      ...new Set(rows.flatMap((r) => [r.actorUserId, r.onBehalfOfUserId]).filter(Boolean)),
    ];
    const users = ids.length
      ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(users.map((u) => [u.id, u.name]));
  }
  const row = (r, who) => ({
    id: String(r.id),
    occurredAt: r.occurredAt,
    actor:
      r.actorType === 'SYSTEM'
        ? 'System'
        : r.actorType === 'CANDIDATE'
          ? 'Candidate'
          : (who.get(r.actorUserId) ?? 'Unknown user'),
    onBehalfOf: r.onBehalfOfUserId ? (who.get(r.onBehalfOfUserId) ?? null) : null,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    reason: r.reason,
  });

  return {
    /** Newest first; `after` is the id of the last row the caller has, so paging never skips or repeats. */
    async list({ entityType, entityId, actorId, action, from, to, after }) {
      const where = {
        ...(entityType ? { entityType } : {}),
        ...(entityId ? { entityId } : {}),
        ...(actorId ? { actorUserId: actorId } : {}),
        ...(action ? { action: { contains: action } } : {}),
        ...(from || to
          ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
          : {}),
        ...(after ? { id: { lt: BigInt(after) } } : {}),
      };
      const rows = await prisma.auditLog.findMany({
        where,
        orderBy: { id: 'desc' },
        take: PAGE + 1,
      });
      const page = rows.slice(0, PAGE);
      const who = await names(page);
      return {
        data: page.map((r) => row(r, who)),
        meta: { next: rows.length > PAGE ? String(page.at(-1).id) : null },
      };
    },

    async detail(id) {
      const r = await prisma.auditLog.findUnique({ where: { id: BigInt(id) } });
      if (!r) throw new AppError('NOT_FOUND', 'Audit entry not found');
      const who = await names([r]);
      return { ...row(r, who), requestId: r.requestId, diff: fieldDiff(r.before, r.after) };
    },
  };
}
