import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

const maskPhone = (v) => (/^\+?\d{6,}$/.test(v) ? `${v.slice(0, 4)}••••${v.slice(-2)}` : v);

/** Rules matrix, event settings and the delivery log (admin screens). */
export function createNotificationsAdmin({ prisma }) {
  return {
    async matrix() {
      const [events, rules] = await Promise.all([
        prisma.notificationEvent.findMany({ orderBy: [{ category: 'asc' }, { key: 'asc' }] }),
        prisma.notificationRule.findMany({
          orderBy: [{ eventKey: 'asc' }, { audience: 'asc' }, { channel: 'asc' }],
        }),
      ]);
      const creds = await prisma.integrationCredential.findMany({
        select: { key: true, isEnabled: true },
      });
      const on = (k) => creds.some((c) => c.key === k && c.isEnabled);
      return {
        events,
        rules,
        channels: { EMAIL: true, IN_APP: true, WHATSAPP: on('whatsapp'), TELEGRAM: on('telegram') },
      };
    },

    setRule: (ctx, id, isEnabled) =>
      prisma.$transaction(async (tx) => {
        const before = await tx.notificationRule.findUnique({ where: { id } });
        if (!before) throw new AppError('NOT_FOUND', 'Rule not found');
        const after = await tx.notificationRule.update({ where: { id }, data: { isEnabled } });
        await audit(tx, ctx, {
          action: 'notification_rule.update',
          entityType: 'NotificationRule',
          entityId: id,
          before: { isEnabled: before.isEnabled },
          after: { isEnabled },
        });
        return after;
      }),

    setEvent: (ctx, key, input) =>
      prisma.$transaction(async (tx) => {
        const before = await tx.notificationEvent.findUnique({ where: { key } });
        if (!before) throw new AppError('NOT_FOUND', 'Event not found');
        const min =
          input.delayMinMinutes === undefined ? before.delayMinMinutes : input.delayMinMinutes;
        const max =
          input.delayMaxMinutes === undefined ? before.delayMaxMinutes : input.delayMaxMinutes;
        if ((min == null) !== (max == null) || (min != null && max < min))
          throw new AppError(
            'VALIDATION_FAILED',
            'Delay needs both values, and the maximum cannot be below the minimum',
          );
        const after = await tx.notificationEvent.update({ where: { key }, data: input });
        await audit(tx, ctx, {
          action: 'notification_event.update',
          entityType: 'NotificationEvent',
          entityId: key,
          before,
          after,
        });
        return after;
      }),

    async log({ eventKey, channel, status, recipientUserId, from, to, page = 1, pageSize = 25 }) {
      const where = {
        ...(eventKey ? { eventKey } : {}),
        ...(channel ? { channel } : {}),
        ...(status ? { status } : {}),
        ...(recipientUserId ? { recipientUserId } : {}),
        ...(from || to
          ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
          : {}),
      };
      const [rows, total] = await Promise.all([
        prisma.notification.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            eventKey: true,
            channel: true,
            audience: true,
            toAddress: true,
            status: true,
            lastError: true,
            attemptCount: true,
            scheduledFor: true,
            sentAt: true,
            createdAt: true,
            recipientUserId: true,
            recipientUser: { select: { name: true } },
            recipientCandidate: { select: { fullName: true } },
          },
        }),
        prisma.notification.count({ where }),
      ]);
      return {
        data: rows.map(({ recipientUser, recipientCandidate, toAddress, ...r }) => ({
          ...r,
          toAddress: toAddress ? maskPhone(toAddress) : null,
          recipientName: recipientUser?.name ?? recipientCandidate?.fullName ?? null,
        })),
        meta: { page, pageSize, total },
      };
    },

    /** One message as it was sent: the words, the template version and every attempt. */
    async detail(id) {
      const n = await prisma.notification.findUnique({
        where: { id },
        include: {
          attempts: { orderBy: { attemptNo: 'asc' } },
          templateVersion: { select: { version: true, template: { select: { key: true } } } },
          recipientUser: { select: { name: true } },
          recipientCandidate: { select: { fullName: true } },
        },
      });
      if (!n) throw new AppError('NOT_FOUND', 'Message not found');
      return {
        id: n.id,
        eventKey: n.eventKey,
        channel: n.channel,
        audience: n.audience,
        status: n.status,
        toAddress: n.toAddress ? maskPhone(n.toAddress) : null,
        recipientName: n.recipientUser?.name ?? n.recipientCandidate?.fullName ?? null,
        subject: n.subject,
        body: n.body,
        template: n.templateVersion
          ? { key: n.templateVersion.template.key, version: n.templateVersion.version }
          : null,
        scheduledFor: n.scheduledFor,
        sentAt: n.sentAt,
        lastError: n.lastError,
        attempts: n.attempts.map((a) => ({
          attemptNo: a.attemptNo,
          success: a.success,
          error: a.error,
          durationMs: a.durationMs,
          response: a.response,
          createdAt: a.startedAt,
        })),
      };
    },
  };
}
