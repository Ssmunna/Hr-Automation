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
  'shortlist.submitted': {
    subject: 'Shortlist waiting for approval: {{circular.title}}',
    html: '<p>A shortlist for <b>{{circular.title}}</b> is ready: {{shortlistedCount}} shortlisted, {{notShortlistedCount}} not shortlisted.</p><p><a href="{{actionUrl}}">Review and approve</a></p>',
    text: 'Shortlist for "{{circular.title}}": {{shortlistedCount}} shortlisted, {{notShortlistedCount}} not. Review: {{actionUrl}}',
  },
  'export.ready': {
    subject: 'Your export is ready',
    html: '<p>{{export.name}} ({{export.rows}} rows) is ready.</p>',
    text: 'Your export {{export.name}} ({{export.rows}} rows) is ready. Download it from your inbox link.',
  },
  'application.received': {
    subject: 'We received your application for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for applying for <b>{{circular.title}}</b> ({{department.name}}) at {{company.name}}. We received your application on {{formatDate appliedAt}}.</p><p>You can follow its progress, or fix a mistake until we start reviewing, on your status page:</p><p><a href="{{status.url}}">Open my status page</a></p><p>Please keep this email. The link is personal.</p>',
    text: 'Dear {{candidate.firstName}}, we received your application for {{circular.title}} ({{department.name}}). Follow it here: {{status.url}}',
  },
  'application.status_link_resent': {
    subject: 'Your application status link for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>You already applied for <b>{{circular.title}}</b>, so we did not create a second application. Here is your status page again:</p><p><a href="{{status.url}}">Open my status page</a></p>',
    text: 'Dear {{candidate.firstName}}, you already applied for {{circular.title}}. Your status page: {{status.url}}',
  },
  'circular.submitted': {
    subject: 'Circular waiting for approval: {{circular.title}}',
    html: '<p>{{submittedBy.name}} submitted <b>{{circular.title}}</b> ({{circular.code}}, {{department.name}}) for approval.</p><p><a href="{{actionUrl}}">Review the circular</a></p>',
    text: '{{submittedBy.name}} submitted "{{circular.title}}" ({{circular.code}}, {{department.name}}) for approval: {{actionUrl}}',
  },
  'circular.returned': {
    subject: 'Circular returned: {{circular.title}}',
    html: '<p>HR returned <b>{{circular.title}}</b> with this comment:</p><blockquote>{{returnComment}}</blockquote><p><a href="{{actionUrl}}">Edit and resubmit</a></p>',
    text: 'HR returned "{{circular.title}}": {{returnComment}} {{actionUrl}}',
  },
  'circular.published': {
    subject: 'Circular published: {{circular.title}}',
    html: '<p><b>{{circular.title}}</b> is live. Candidates can apply until {{formatDate deadline}}.</p><p><a href="{{jobUrl}}">Open the job page</a></p>',
    text: '"{{circular.title}}" is live until {{formatDate deadline}}: {{jobUrl}}',
  },
  'circular.closed': {
    subject: 'Circular closed: {{circular.title}}',
    html: '<p><b>{{circular.title}}</b> is closed with {{applicationsCount}} application(s), {{unsortedCount}} not sorted yet.</p>',
    text: '"{{circular.title}}" is closed: {{applicationsCount}} application(s), {{unsortedCount}} not sorted.',
  },
  'sorting.requested': {
    subject: 'CV sorting waiting: {{circular.title}}',
    html: '<p>{{unsortedCount}} application(s) of <b>{{circular.title}}</b> are waiting for you to sort.</p><p><a href="{{actionUrl}}">Start sorting</a></p>',
    text: '{{unsortedCount}} application(s) of "{{circular.title}}" need sorting: {{actionUrl}}',
  },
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

// Text posted on Facebook, LinkedIn and Bdjobs (the circular page "Copy for …" buttons). HR edits them in the template editor.
export const SHARE_TEMPLATES = [
  [
    'share.facebook',
    'Share text: Facebook',
    '{{circular.title}} at {{company.name}}\n\n{{department.name}} · {{workMode}} · {{employmentType}}\nApply by {{formatDate deadline}}\n\nApply here: {{jobUrl}}',
  ],
  [
    'share.linkedin',
    'Share text: LinkedIn',
    "We're hiring: {{circular.title}} ({{department.name}}) at {{company.name}}.\n\n{{workMode}} · {{employmentType}} · {{vacancies}} opening(s)\nApplications close {{formatDate deadline}}.\n\n{{jobUrl}}",
  ],
  [
    'share.bdjobs',
    'Share text: Bdjobs',
    '{{circular.title}}\n{{company.name}} · {{department.name}}\n{{workMode}} · {{employmentType}} · {{vacancies}} vacancy(ies)\nDeadline: {{formatDate deadline}}\nApply online: {{jobUrl}}',
  ],
].map(([key, name, text]) => ({
  key,
  name,
  category: 'RECRUITMENT',
  eventKey: null,
  channel: 'IN_APP',
  subject: null,
  bodyHtml: null,
  bodyText: text,
}));

// WhatsApp text lives at Meta; SAF stores the approved template name and the order of the variables (stays off until approval).
export const WHATSAPP_TEMPLATES = [
  {
    key: 'application.received.whatsapp',
    name: 'Application received (WHATSAPP)',
    category: 'RECRUITMENT',
    eventKey: 'application.received',
    channel: 'WHATSAPP',
    subject: null,
    bodyHtml: null,
    bodyText:
      'Hi {{candidate.firstName}}, we received your application for {{circular.title}}. Status: {{status.url}}',
    waTemplateName: 'saf_application_received',
    waLanguage: 'en',
    waParams: ['candidate.firstName', 'circular.title', 'status.url'],
  },
];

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
