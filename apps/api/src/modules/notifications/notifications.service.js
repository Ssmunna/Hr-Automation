import { AppError, PermanentError } from '../../lib/errors.js';
import { emit } from '../../lib/outbox.js';
import { getSetting } from '../../lib/settings.js';
import { applyQuietHours, clock, pickRunAt } from '../../lib/time.js';
import { createAudienceResolver } from './audiences.js';
import { RetryableError } from './channels/errors.js';
import { CHANNEL_RATE } from './channels/index.js';
import { getEvent } from './events.registry.js';
import { globalVariables } from '../templates/template.engine.js';
import { pickTemplateVersion, renderVersion } from '../templates/templates.service.js';

const QUEUE = 'notifications';
const ALERT_WINDOW_SEC = 3600;
const WITH_DELAY = new Set(['EMAIL', 'WHATSAPP', 'TELEGRAM']); // in-app messages are never held back

const setPath = (obj, path, value) => {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o?.[k];
  if (o && keys.at(-1) in o) o[keys.at(-1)] = value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createNotificationsService(deps) {
  const { prisma, queues, redis, channels, logger } = deps;
  const resolveAudience = createAudienceResolver(deps);

  const addressFor = (channel, r) =>
    ({ EMAIL: r.email, WHATSAPP: r.phone, TELEGRAM: r.telegramChatId, IN_APP: r.userId })[channel];

  /** The person blocked the bot or left the chat: stop sending there and tell them in the app. */
  async function disableTelegramLink(n, err) {
    if (!/blocked|chat not found|deactivated|kicked/i.test(err.message) || !n.toAddress) return;
    const link = await prisma.userChannelLink.findFirst({
      where: { channel: 'TELEGRAM', externalId: n.toAddress, isEnabled: true },
    });
    if (!link) return;
    await prisma.$transaction(async (tx) => {
      await tx.userChannelLink.update({ where: { id: link.id }, data: { isEnabled: false } });
      await emit(
        tx,
        'channel.telegram_disabled',
        { entityType: 'User', entityId: link.userId },
        { userId: link.userId },
      );
    });
  }

  async function integrationEnabled(channel) {
    if (channel === 'EMAIL' || channel === 'IN_APP') return true;
    const row = await prisma.integrationCredential.findUnique({
      where: { key: channel.toLowerCase() },
    });
    return Boolean(row?.isEnabled);
  }

  /** Why a message is not sent, or null. Order matters: the first reason is the one shown in the log. */
  async function skipReason(rule, channel, r, integrationOk) {
    if (!rule.isEnabled) return 'rule_disabled';
    if (!integrationOk) return 'integration_disabled';
    if (!addressFor(channel, r)) return 'no_address';
    if (channel === 'WHATSAPP' && r.isCandidate && !r.whatsappConsent) return 'no_consent';
    return null;
  }

  async function sendTime(event, channel, eventTime) {
    if (!WITH_DELAY.has(channel)) return eventTime;
    const quiet = await getSetting(prisma, 'notifications.quiet_hours');
    const min = event.delayMinMinutes ?? 0;
    const max = event.delayMaxMinutes ?? min;
    if (max > min)
      return event.respectQuietHours
        ? pickRunAt(eventTime, min, max, quiet)
        : new Date(eventTime.getTime() + Math.floor((min + max) / 2) * 60000);
    const at = new Date(eventTime.getTime() + min * 60000);
    return event.respectQuietHours ? applyQuietHours(at, quiet) : at;
  }

  async function alertOnce(cause, payload) {
    const first = await redis.set(`alert:${cause}`, '1', 'EX', ALERT_WINDOW_SEC, 'NX');
    if (first !== 'OK' && first !== true) return;
    await prisma.$transaction((tx) =>
      emit(
        tx,
        'integration.failed',
        { entityType: 'Integration', entityId: payload.integration },
        { cause, ...payload },
      ),
    );
  }

  async function wipeSecrets(id, reg, variables) {
    if (!reg?.secret?.length) return;
    const clean = structuredClone(variables);
    for (const path of reg.secret) setPath(clean, path, null);
    await prisma.notification.update({
      where: { id },
      data: { variables: clean, body: '[removed: contained a secret link]' },
    });
  }

  async function gate(channel) {
    const perSecond = CHANNEL_RATE[channel];
    if (!perSecond) return;
    for (;;) {
      const key = `rate:${channel}:${Math.floor(Date.now() / 1000)}`;
      const n = await redis.incr(key);
      if (n === 1) await redis.expire(key, 2);
      if (n <= perSecond) return;
      await sleep(1000 - (Date.now() % 1000) + 5);
    }
  }

  async function deliver(n, rendered, attachments = []) {
    if (n.channel === 'IN_APP') return { providerMessageId: null };
    const adapter = channels[n.channel];
    if (!adapter) throw new PermanentError(`No adapter for ${n.channel}`);
    if (n.channel === 'EMAIL')
      return adapter.send({
        to: n.toAddress,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        attachments,
      });
    if (n.channel === 'TELEGRAM') return adapter.send({ chatId: n.toAddress, text: rendered.text });
    return adapter.send({ to: n.toAddress, ...rendered.whatsapp });
  }

  return {
    /** Fans an outbox event out to notifications: one row per recipient × channel, with a dedupe key. */
    async dispatch(outboxId) {
      const row = await prisma.outboxEvent.findUnique({ where: { id: BigInt(outboxId) } });
      if (!row) return 'missing';
      const reg = getEvent(row.eventKey);
      const event = await prisma.notificationEvent.findUnique({
        where: { key: row.eventKey },
        include: { rules: true },
      });
      if (!reg || !event) {
        logger?.warn({ eventKey: row.eventKey }, 'event not registered, nothing dispatched');
        return 'unregistered';
      }
      if (!event.isEnabled) return 'event_disabled';

      const companyName = await getSetting(prisma, 'company.name');
      const variables = await reg.variables(row.payload, deps, row);
      const scope = {
        departmentId: row.payload.departmentId ?? null,
        designationKey: row.payload.designationKey ?? null,
      };
      const integrations = new Map();
      const created = [];

      for (const audience of new Set(event.rules.map((r) => r.audience))) {
        const recipients = await resolveAudience(audience, row.payload);
        for (const rule of event.rules.filter((r) => r.audience === audience)) {
          if (!integrations.has(rule.channel))
            integrations.set(rule.channel, await integrationEnabled(rule.channel));
          for (const r of recipients) {
            const dedupeKey = [
              row.eventKey,
              row.entityId,
              audience,
              r.key,
              rule.channel,
              row.payload.discriminator,
            ]
              .filter(Boolean)
              .join(':');
            const reason = await skipReason(rule, rule.channel, r, integrations.get(rule.channel));
            const scheduledFor = reason
              ? clock.now()
              : await sendTime(event, rule.channel, row.createdAt);
            try {
              const n = await prisma.notification.create({
                data: {
                  eventKey: row.eventKey,
                  channel: rule.channel,
                  audience,
                  recipientUserId: r.userId ?? null,
                  recipientCandidateId: r.candidateId ?? null,
                  toAddress:
                    // A skipped row keeps whatever identifies the person (email) so the log and the CHECK stay meaningful.
                    rule.channel === 'IN_APP'
                      ? null
                      : (addressFor(rule.channel, r) ?? r.email ?? null),
                  variables: {
                    ...globalVariables({
                      companyName,
                      appUrl: deps.env.APP_URL,
                      recipientName: r.name,
                    }),
                    ...variables,
                    _scope: scope,
                  },
                  status: reason ? 'SKIPPED' : 'PENDING',
                  lastError: reason,
                  scheduledFor,
                  dedupeKey,
                  entityType: row.entityType,
                  entityId: row.entityId,
                },
              });
              if (!reason) created.push(n);
            } catch (err) {
              if (err.code !== 'P2002') throw err; // already dispatched: the dedupe key did its job
            }
          }
        }
      }

      // Secrets travel in the outbox payload only until the notifications hold them.
      if (reg.secret.length)
        await prisma.outboxEvent.update({
          where: { id: row.id },
          data: { payload: { ...row.payload, token: null } },
        });

      for (const n of created)
        await queues.add(
          QUEUE,
          'send',
          { id: n.id },
          {
            jobId: `notif-${n.id}`,
            delay: Math.max(0, n.scheduledFor.getTime() - clock.now().getTime()),
          },
        );
      return { created: created.length };
    },

    /** Sends one notification. Idempotent: only a PENDING row is claimed. */
    async send(id, { attemptsMade = 0, attempts = 5 } = {}) {
      const claim = await prisma.notification.updateMany({
        where: {
          id,
          status: 'PENDING',
          scheduledFor: { lte: new Date(clock.now().getTime() + 1000) },
        },
        data: { status: 'SENDING' },
      });
      if (claim.count === 0) return 'skipped';
      const n = await prisma.notification.findUniqueOrThrow({ where: { id } });
      const reg = getEvent(n.eventKey);
      const attemptNo = n.attemptCount + 1;
      const started = Date.now();
      const fail = async (err, permanent) => {
        await prisma.$transaction([
          prisma.notificationAttempt.create({
            data: {
              notificationId: id,
              attemptNo,
              durationMs: Date.now() - started,
              success: false,
              error: String(err.message).slice(0, 1000),
            },
          }),
          prisma.notification.update({
            where: { id },
            data: {
              attemptCount: attemptNo,
              lastError: String(err.message).slice(0, 1000),
              ...(permanent ? { status: 'FAILED', failedAt: clock.now() } : { status: 'PENDING' }),
            },
          }),
        ]);
      };

      let rendered;
      let version;
      try {
        const found = await pickTemplateVersion(prisma, {
          eventKey: n.eventKey,
          channel: n.channel,
          ...(n.variables._scope ?? {}),
        });
        if (!found)
          throw new PermanentError(`No published ${n.channel} template for ${n.eventKey}`);
        version = found.version;
        rendered = await renderVersion(prisma, version, n.channel, n.variables);
      } catch (err) {
        await fail(err, true); // a render error is a code or template bug: do not retry
        return 'failed';
      }

      try {
        await gate(n.channel);
        const attachments =
          n.channel === 'EMAIL' ? ((await reg?.attachments?.(n.variables, n)) ?? []) : [];
        const result = await deliver(n, rendered, attachments);
        await prisma.$transaction([
          prisma.notificationAttempt.create({
            data: {
              notificationId: id,
              attemptNo,
              durationMs: Date.now() - started,
              success: true,
              response: { providerMessageId: result.providerMessageId ?? null },
            },
          }),
          prisma.notification.update({
            where: { id },
            data: {
              status: 'SENT',
              sentAt: clock.now(),
              attemptCount: attemptNo,
              providerMessageId: result.providerMessageId ?? null,
              templateVersionId: version.id,
              subject: rendered.subject?.slice(0, 300) ?? null,
              body: rendered.html ?? rendered.text ?? null,
              lastError: null,
            },
          }),
        ]);
        await wipeSecrets(id, reg, n.variables);
        return 'sent';
      } catch (err) {
        const permanent =
          err instanceof PermanentError ||
          !(err instanceof RetryableError) ||
          attemptsMade + 1 >= attempts;
        await fail(err, permanent);
        if (permanent && n.channel === 'TELEGRAM') await disableTelegramLink(n, err);
        if (permanent) {
          const integration =
            n.channel.toLowerCase() === 'email' ? 'gmail' : n.channel.toLowerCase();
          await alertOnce(`${integration}:${err.message.slice(0, 60)}`, {
            integration,
            error: String(err.message).slice(0, 500),
          });
          return 'failed';
        }
        throw err; // BullMQ retries with backoff
      }
    },

    /** Re-queues PENDING rows whose job went missing (Redis loss, crash between commit and enqueue). */
    async reconcile() {
      const rows = await prisma.notification.findMany({
        where: {
          status: 'PENDING',
          scheduledFor: { lte: clock.now() },
          createdAt: { lt: new Date(clock.now().getTime() - 60_000) },
        },
        take: 200,
        orderBy: { scheduledFor: 'asc' },
      });
      for (const n of rows)
        await queues.add(QUEUE, 'send', { id: n.id }, { jobId: `notif-${n.id}` });
      return rows.length;
    },

    async resend(ctx, id) {
      const old = await prisma.notification.findUnique({ where: { id } });
      if (!old) throw new AppError('NOT_FOUND', 'Notification not found');
      if (getEvent(old.eventKey)?.secret.length)
        throw new AppError(
          'INVALID_STATE',
          'This message contained a secret link; issue a new one instead',
        );
      if (!['FAILED', 'SENT', 'SKIPPED'].includes(old.status))
        throw new AppError('INVALID_STATE', 'Only a finished notification can be resent');
      const n =
        (await prisma.notification.count({
          where: { dedupeKey: { startsWith: `${old.dedupeKey.split(':resend:')[0]}:resend:` } },
        })) + 1;
      const {
        id: _id,
        createdAt: _c,
        status: _s,
        sentAt: _a,
        failedAt: _f,
        attemptCount: _t,
        lastError: _e,
        providerMessageId: _p,
        deliveredAt: _d,
        readAt: _r,
        dedupeKey,
        ...copy
      } = old;
      const fresh = await prisma.notification.create({
        data: {
          ...copy,
          variables: copy.variables ?? {},
          dedupeKey: `${dedupeKey.split(':resend:')[0]}:resend:${n}`,
          status: 'PENDING',
          scheduledFor: clock.now(),
        },
      });
      await queues.add(QUEUE, 'send', { id: fresh.id }, { jobId: `notif-${fresh.id}` });
      return fresh;
    },

    // ---- In-app inbox and the bell -----------------------------------------------------------------

    async listMine(userId, { page = 1, pageSize = 25, unreadOnly = false } = {}) {
      const where = {
        recipientUserId: userId,
        channel: 'IN_APP',
        status: { in: ['SENT', 'READ'] },
        ...(unreadOnly ? { readAt: null } : {}),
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
            subject: true,
            body: true,
            readAt: true,
            createdAt: true,
            entityType: true,
            entityId: true,
          },
        }),
        prisma.notification.count({ where }),
      ]);
      return { data: rows, meta: { page, pageSize, total } };
    },
    unreadCount: (userId) =>
      prisma.notification.count({
        where: {
          recipientUserId: userId,
          channel: 'IN_APP',
          status: { in: ['SENT', 'READ'] },
          readAt: null,
        },
      }),
    async markRead(userId, id) {
      const { count } = await prisma.notification.updateMany({
        where: { id, recipientUserId: userId, channel: 'IN_APP', readAt: null },
        data: { readAt: clock.now(), status: 'READ' },
      });
      if (
        count === 0 &&
        !(await prisma.notification.findFirst({ where: { id, recipientUserId: userId } }))
      )
        throw new AppError('NOT_FOUND', 'Notification not found');
    },
    async markAllRead(userId) {
      const { count } = await prisma.notification.updateMany({
        where: { recipientUserId: userId, channel: 'IN_APP', readAt: null, status: 'SENT' },
        data: { readAt: clock.now(), status: 'READ' },
      });
      return count;
    },
  };
}
