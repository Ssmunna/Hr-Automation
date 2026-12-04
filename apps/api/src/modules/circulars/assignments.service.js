import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import { check, departmentFilter } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';

const ROLE_KEY = {
  CV_SORTER: 'CV_SORTER',
  INTERVIEWER: 'INTERVIEWER',
  TECH_REVIEWER: 'TECH_REVIEWER',
};

/**
 * Other modules can stop a removal (the interviews module blocks removing someone who owns a booked future interview).
 * A blocker returns a message, or null when removing is fine.
 */
const blockers = [];
export const registerAssignmentBlocker = (fn) => blockers.push(fn);

export function createAssignmentsService({ prisma }) {
  async function loadCircular(tx, ctx, id) {
    const c = await tx.circular.findFirst({
      where: { id, ...departmentFilter(ctx.access, 'circular.view') },
    });
    if (!c) throw new AppError('NOT_FOUND', 'Circular not found');
    return c;
  }
  const mayAssign = (ctx, c) =>
    check(ctx.access, 'circular.assign', { departmentId: c.departmentId }).allowed;

  /** Users holding the role globally, or for this circular's department; tech reviewers only on tech circulars. */
  async function eligible(tx, c) {
    const out = {};
    for (const role of Object.keys(ROLE_KEY)) {
      if (role === 'TECH_REVIEWER' && !c.isTechRole) {
        out[role] = [];
        continue;
      }
      const taken = (
        await tx.circularAssignment.findMany({
          where: { circularId: c.id, role, removedAt: null },
          select: { userId: true },
        })
      ).map((a) => a.userId);
      const deptFilter =
        role === 'TECH_REVIEWER'
          ? { departmentId: null }
          : { OR: [{ departmentId: null }, { departmentId: c.departmentId }] };
      const users = await tx.user.findMany({
        where: {
          status: 'ACTIVE',
          id: { notIn: taken },
          roles: { some: { role: { key: ROLE_KEY[role] }, ...deptFilter } },
        },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
      });
      out[role] = users;
    }
    return out;
  }

  return {
    async list(ctx, circularId) {
      const c = await loadCircular(prisma, ctx, circularId);
      const rows = await prisma.circularAssignment.findMany({
        where: { circularId, removedAt: null },
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return {
        circular: { id: c.id, title: c.title, isTechRole: c.isTechRole },
        canAssign: mayAssign(ctx, c),
        assignments: rows.map((a) => ({
          id: a.id,
          role: a.role,
          user: a.user,
          createdAt: a.createdAt,
        })),
        eligible: await eligible(prisma, c),
      };
    },

    assign: (ctx, circularId, { userId, role }) =>
      prisma.$transaction(async (tx) => {
        const c = await loadCircular(tx, ctx, circularId);
        if (!mayAssign(ctx, c))
          throw new AppError('FORBIDDEN', 'You cannot assign people on this circular');
        if (role === 'TECH_REVIEWER' && !c.isTechRole)
          throw new AppError(
            'VALIDATION_FAILED',
            'Tech reviewers can only be assigned on a tech role',
            [{ path: 'role', message: 'This circular is not a tech role' }],
          );
        const user = (await eligible(tx, c))[role]?.find((u) => u.id === userId);
        if (!user) {
          const already = await tx.circularAssignment.findFirst({
            where: { circularId, userId, role, removedAt: null },
          });
          if (already) throw new AppError('CONFLICT', 'This person is already assigned');
          throw new AppError(
            'VALIDATION_FAILED',
            `This person cannot be a ${role.toLowerCase().replace('_', ' ')}: they do not hold that role for this department`,
            [{ path: 'userId', message: 'Not eligible' }],
          );
        }
        let a;
        try {
          a = await tx.circularAssignment.create({
            data: { circularId, userId, role, assignedById: ctx.userId },
          });
        } catch (e) {
          if (e.code === 'P2002') throw new AppError('CONFLICT', 'This person is already assigned');
          throw e;
        }
        if (role === 'CV_SORTER') {
          const unsorted = await tx.application.count({ where: { circularId, status: 'APPLIED' } });
          if (unsorted > 0)
            await reminders.open(tx, {
              kind: 'applications.sort',
              entityType: 'Circular',
              entityId: circularId,
              recipientUserId: userId,
              title: `Sort ${unsorted} application${unsorted === 1 ? '' : 's'}: ${c.title}`,
              actionUrl: `/app/circulars/${circularId}/sort`,
            });
        }
        await audit(tx, ctx, {
          action: 'circular.assign',
          entityType: 'Circular',
          entityId: circularId,
          after: { userId, role },
        });
        return { id: a.id, role, user };
      }),

    remove: (ctx, circularId, assignmentId) =>
      prisma.$transaction(async (tx) => {
        const c = await loadCircular(tx, ctx, circularId);
        if (!mayAssign(ctx, c))
          throw new AppError('FORBIDDEN', 'You cannot change assignments on this circular');
        const a = await tx.circularAssignment.findFirst({
          where: { id: assignmentId, circularId, removedAt: null },
        });
        if (!a) throw new AppError('NOT_FOUND', 'Assignment not found');
        for (const blocked of blockers) {
          const message = await blocked(tx, a);
          if (message) throw new AppError('INVALID_STATE', message);
        }
        await tx.circularAssignment.update({
          where: { id: a.id },
          data: { removedAt: new Date(), removedById: ctx.userId },
        });
        if (a.role === 'CV_SORTER')
          await reminders.close(tx, {
            kind: 'applications.sort',
            entityType: 'Circular',
            entityId: circularId,
            recipientUserId: a.userId,
          });
        await audit(tx, ctx, {
          action: 'circular.unassign',
          entityType: 'Circular',
          entityId: circularId,
          before: { userId: a.userId, role: a.role },
        });
      }),
  };
}
