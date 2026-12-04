import { AppError } from '../../lib/errors.js';

/**
 * Code-side catalogue of notification events (08-notifications-templates.md §1). The row in notification_events
 * holds what admins edit (enabled, delay); the registry holds what only code can know:
 *   variables(payload, deps) → the template variables (without the globals)
 *   sample                   → example variables; the allowed `{{paths}}` are exactly the paths found in it
 *   secret                   → variable paths holding a secret link, wiped once the message is sent
 *   attachments(variables, notification) → email attachments [{ filename, content, contentType }] (optional)
 * Each phase registers its own events next to the code that emits them.
 */
const registry = new Map();

export const registerEvent = (key, def) => registry.set(key, { key, secret: [], ...def });
export const getEvent = (key) => registry.get(key);
export const eventKeys = () => [...registry.keys()];
export const requireEvent = (key) => {
  const e = registry.get(key);
  if (!e) throw new AppError('NOT_FOUND', `Event ${key} is not registered`);
  return e;
};

const abs = (deps, path) => `${deps.env.APP_URL}${path}`;

registerEvent('auth.invited', {
  variables: (p, deps) => ({
    invite: { url: abs(deps, `/set-password/${p.token}`), expiresInHours: 24 },
  }),
  sample: { invite: { url: 'https://saf.example/set-password/abc', expiresInHours: 24 } },
  secret: ['invite.url'],
});
registerEvent('auth.password_reset_requested', {
  variables: (p, deps) => ({
    reset: { url: abs(deps, `/reset-password/${p.token}`), expiresInMinutes: 60 },
  }),
  sample: { reset: { url: 'https://saf.example/reset-password/abc', expiresInMinutes: 60 } },
  secret: ['reset.url'],
});
registerEvent('reminder.digest', {
  variables: (p, deps) => ({
    date: p.date,
    count: p.items.length,
    items: p.items.map((i) => ({
      title: i.title,
      url: abs(deps, i.actionUrl),
      remindCount: i.remindCount,
    })),
  }),
  sample: {
    date: '2026-12-07',
    count: 2,
    items: [
      {
        title: 'Approve shortlist: Backend Engineer',
        url: 'https://saf.example/app/x',
        remindCount: 1,
      },
    ],
  },
});
registerEvent('reminder.escalated', {
  variables: async (p, deps) => {
    const owner = await deps.prisma.user.findUnique({
      where: { id: p.recipientUserId },
      select: { name: true },
    });
    return {
      item: {
        title: p.title,
        kind: p.kind,
        url: abs(deps, p.actionUrl),
        daysIgnored: p.daysIgnored,
      },
      owner: { name: owner?.name ?? 'Unknown' },
    };
  },
  sample: {
    item: {
      title: 'Approve shortlist',
      kind: 'shortlist.approve',
      url: 'https://saf.example/app/x',
      daysIgnored: 3,
    },
    owner: { name: 'Nasrin' },
  },
});
registerEvent('scheduled_action.failed', {
  variables: (p) => ({ action: { type: p.type, error: p.error } }),
  sample: { action: { type: 'offer.send', error: 'Mailbox unavailable' } },
});
registerEvent('integration.failed', {
  variables: (p) => ({ integration: { key: p.integration, cause: p.cause, error: p.error } }),
  sample: { integration: { key: 'gmail', cause: 'auth', error: 'invalid_grant' } },
});
registerEvent('delegation.created', {
  variables: async (p, deps, outbox) => {
    const d = await deps.prisma.approvalDelegation.findUnique({
      where: { id: outbox.entityId },
      include: { delegator: { select: { name: true } } },
    });
    return {
      delegation: {
        from: d?.delegator.name ?? 'The CEO',
        startsAt: d?.startsAt.toISOString(),
        endsAt: d?.endsAt.toISOString(),
        permissions: d?.permissionKeys.join(', '),
        reason: d?.reason,
      },
    };
  },
  sample: {
    delegation: {
      from: 'The CEO',
      startsAt: '2026-12-10T04:00:00.000Z',
      endsAt: '2026-12-13T04:00:00.000Z',
      permissions: 'payroll.approve',
      reason: 'Travelling',
    },
  },
});

registerEvent('channel.telegram_disabled', {
  variables: () => ({}),
  sample: {},
});
