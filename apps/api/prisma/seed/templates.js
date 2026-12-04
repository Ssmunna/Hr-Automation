import { EVENTS } from './events.js';

// One English template per event and channel, published as version 1.
// Placeholder wording that uses only the global variables (company.name, recipient.name);
// each phase card replaces it with its own text and event variables.
const CHANNELS_WITH_TEMPLATES = ['EMAIL', 'IN_APP', 'TELEGRAM'];

export const LAYOUT_EMAIL = {
  key: 'layout.email',
  name: 'Email layout',
  category: 'SYSTEM',
  channel: 'EMAIL',
  subject: null,
  bodyHtml:
    '<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto">{{{body}}}<hr><p style="color:#666;font-size:12px">{{company.name}}</p></div>',
};

// Real wording for the events that already exist in code. Every {{path}} is checked against the event's variables on publish.
const CONTENT = {
  'auth.invited': {
    subject: 'You have been invited to SAF',
    html: '<p>Hello {{recipient.name}},</p><p>{{company.name}} has set up a SAF account for you. Choose your password here (the link works once, for {{invite.expiresInHours}} hours):</p><p><a href="{{invite.url}}">Set my password</a></p>',
    text: 'Hello {{recipient.name}}, your SAF account is ready. Set your password: {{invite.url}} (valid {{invite.expiresInHours}} hours, single use).',
  },
  'auth.password_reset_requested': {
    subject: 'Reset your SAF password',
    html: '<p>Hello {{recipient.name}},</p><p>Use this link to choose a new password. It works once and expires in {{reset.expiresInMinutes}} minutes.</p><p><a href="{{reset.url}}">Reset my password</a></p><p>If you did not ask for this, ignore this email.</p>',
    text: 'Hello {{recipient.name}}, reset your SAF password: {{reset.url}} (single use, {{reset.expiresInMinutes}} minutes). If you did not ask, ignore this.',
  },
  'reminder.digest': {
    subject: 'You have {{count}} pending task(s) in SAF',
    html: '<p>Hello {{recipient.name}}, these are waiting for you:</p><ul>{{#each items}}<li><a href="{{url}}">{{title}}</a></li>{{/each}}</ul>',
    text: 'Pending in SAF ({{count}}):\n{{#each items}}- {{title}} {{url}}\n{{/each}}',
  },
  'reminder.escalated': {
    subject: 'Still waiting: {{item.title}}',
    html: '<p>{{owner.name}} has not acted on <a href="{{item.url}}">{{item.title}}</a> for {{item.daysIgnored}} working days.</p>',
    text: '{{owner.name}} has not acted on "{{item.title}}" for {{item.daysIgnored}} working days: {{item.url}}',
  },
  'scheduled_action.failed': {
    subject: 'Scheduled action failed: {{action.type}}',
    html: '<p>A scheduled action of type <b>{{action.type}}</b> failed permanently.</p><p>{{action.error}}</p>',
    text: 'Scheduled action {{action.type}} failed: {{action.error}}',
  },
  'integration.failed': {
    subject: 'Integration problem: {{integration.key}}',
    html: '<p>Sending through <b>{{integration.key}}</b> failed ({{integration.cause}}).</p><p>{{integration.error}}</p>',
    text: '{{integration.key}} failed ({{integration.cause}}): {{integration.error}}',
  },
  'delegation.created': {
    subject: '{{delegation.from}} delegated approvals to you',
    html: '<p>{{delegation.from}} gave you these permissions until {{formatDateTime delegation.endsAt}}: {{delegation.permissions}}.</p><p>Reason: {{delegation.reason}}</p>',
    text: '{{delegation.from}} delegated to you until {{formatDateTime delegation.endsAt}}: {{delegation.permissions}}. Reason: {{delegation.reason}}',
  },
};

export const TEMPLATES = EVENTS.flatMap((e) => {
  const channels = new Set(
    e.rules.map((r) => r.channel).filter((c) => CHANNELS_WITH_TEMPLATES.includes(c)),
  );
  return [...channels].map((channel) => ({
    key: `${e.key}.${channel.toLowerCase()}`,
    name: `${e.name} (${channel})`,
    category: e.category,
    eventKey: e.key,
    channel,
    subject: channel === 'EMAIL' || CONTENT[e.key] ? (CONTENT[e.key]?.subject ?? e.name) : null,
    bodyHtml:
      channel === 'EMAIL'
        ? (CONTENT[e.key]?.html ??
          `<p>Dear {{recipient.name}},</p><p>${e.name}.</p><p>{{company.name}}</p>`)
        : null,
    bodyText: CONTENT[e.key]?.text ?? `${e.name}.`,
  }));
});
