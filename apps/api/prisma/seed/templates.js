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
  'interview.invited': {
    subject: 'Please book your interview: {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for applying for <b>{{circular.title}}</b> ({{department.name}}). We would like to meet you. Please choose a time that suits you:</p><p><a href="{{book.url}}">Book my interview</a></p><p>The link works until {{formatDate expiresAt}}.</p>',
    text: 'Dear {{candidate.firstName}}, we would like to interview you for {{circular.title}}. Book a time: {{book.url}} (valid until {{formatDate expiresAt}}).',
  },
  'shortlist.approved': {
    subject: 'Shortlist approved: {{circular.title}}',
    html: '<p>{{approvedBy.name}} approved your shortlist for <b>{{circular.title}}</b>: {{invitedCount}} invited to interview, {{rejectedCount}} not taken forward.</p>',
    text: '{{approvedBy.name}} approved the shortlist for "{{circular.title}}": {{invitedCount}} invited, {{rejectedCount}} not taken forward.',
  },
  'shortlist.returned': {
    subject: 'Shortlist returned: {{circular.title}}',
    html: '<p>{{returnedBy.name}} sent the shortlist for <b>{{circular.title}}</b> back:</p><blockquote>{{comment}}</blockquote><p><a href="{{actionUrl}}">Fix and submit again</a></p>',
    text: '{{returnedBy.name}} returned the shortlist for "{{circular.title}}": {{comment}} {{actionUrl}}',
  },
  'slots.needed': {
    subject: 'More interview slots needed: {{circular.title}}',
    html: '<p>{{shortlistedCount}} candidates were shortlisted for <b>{{circular.title}}</b>, but only {{openSlots}} open interview slot(s) are available.</p><p><a href="{{actionUrl}}">Add slots</a></p>',
    text: '{{shortlistedCount}} shortlisted for "{{circular.title}}", only {{openSlots}} open slot(s). Add slots: {{actionUrl}}',
  },
  'rejection.not_shortlisted': {
    subject: 'Your application for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for your interest in the {{circular.title}} position. After careful review we have decided to move forward with other candidates.</p><p>We wish you every success.</p><p>{{company.name}}</p>',
    text: 'Dear {{candidate.firstName}}, Thank you for your interest in the {{circular.title}} position. After careful review we have decided to move forward with other candidates. We wish you every success. {{company.name}}',
  },
  'rejection.after_interview': {
    subject: 'Your application for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for taking the time to interview with us for {{circular.title}}. After careful consideration we will not be moving forward with your application.</p><p>We wish you every success.</p><p>{{company.name}}</p>',
    text: 'Dear {{candidate.firstName}}, Thank you for taking the time to interview with us for {{circular.title}}. After careful consideration we will not be moving forward with your application. We wish you every success. {{company.name}}',
  },
  'rejection.ceo_declined_interview': {
    subject: 'Your application for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for your interest in {{circular.title}}. We will not be moving forward with your application at this time.</p><p>We wish you every success.</p><p>{{company.name}}</p>',
    text: 'Dear {{candidate.firstName}}, Thank you for your interest in {{circular.title}}. We will not be moving forward with your application at this time. We wish you every success. {{company.name}}',
  },
  'rejection.after_ceo': {
    subject: 'Your application for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for meeting our team for {{circular.title}}. After careful consideration we have decided not to move forward.</p><p>We wish you every success.</p><p>{{company.name}}</p>',
    text: 'Dear {{candidate.firstName}}, Thank you for meeting our team for {{circular.title}}. After careful consideration we have decided not to move forward. We wish you every success. {{company.name}}',
  },
  'interview.booked': {
    subject: 'Interview confirmed: {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Your interview for <b>{{circular.title}}</b> is confirmed for <b>{{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time)</b>, {{#if location.name}}at {{location.name}}, {{location.address}}{{else}}online: {{interview.meetingUrl}}{{/if}}.</p><p>A calendar file is attached. Need to change it? <a href="{{manage.url}}">Reschedule or cancel</a> up to 12 hours before.</p>',
    text: 'Dear {{candidate.firstName}}, your interview for {{circular.title}} is confirmed: {{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time). Change it here: {{manage.url}}',
  },
  'interview.rescheduled': {
    subject: 'Interview rescheduled: {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Your interview for <b>{{circular.title}}</b> moved from {{formatDateTime previous.startsAt}} to <b>{{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time)</b>, {{#if location.name}}at {{location.name}}, {{location.address}}{{else}}online: {{interview.meetingUrl}}{{/if}}.</p><p>A new calendar file is attached. <a href="{{manage.url}}">Manage my booking</a></p>',
    text: 'Dear {{candidate.firstName}}, your interview for {{circular.title}} moved to {{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time). Manage: {{manage.url}}',
  },
  'interview.cancelled': {
    subject: 'Interview cancelled: {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Your interview for <b>{{circular.title}}</b> on {{formatDateTime interview.startsAt}} has been cancelled by our HR team. We will contact you about a new time.</p>',
    text: 'Dear {{candidate.firstName}}, your interview for {{circular.title}} on {{formatDateTime interview.startsAt}} was cancelled by HR. We will contact you.',
  },
  'interview.panel_booked': {
    subject: 'Interview booked: {{candidate.fullName}} ({{circular.title}})',
    html: '<p><b>{{candidate.fullName}}</b> booked an interview for <b>{{circular.title}}</b>: {{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time), {{#if location.name}}at {{location.name}}, {{location.address}}{{else}}online: {{interview.meetingUrl}}{{/if}}.</p><p><a href="{{actionUrl}}">Open the interview</a></p>',
    text: '{{candidate.fullName}} booked {{circular.title}}: {{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time). {{actionUrl}}',
  },
  'interview.panel_rescheduled': {
    subject: 'Interview moved: {{candidate.fullName}} ({{circular.title}})',
    html: '<p><b>{{candidate.fullName}}</b> moved the interview from {{formatDateTime previous.startsAt}} to <b>{{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time)</b>, {{#if location.name}}at {{location.name}}, {{location.address}}{{else}}online: {{interview.meetingUrl}}{{/if}}.</p><p><a href="{{actionUrl}}">Open the interview</a></p>',
    text: '{{candidate.fullName}} moved the interview to {{formatDateTime interview.startsAt}} to {{formatDateTime interview.endsAt}} (Dhaka time). {{actionUrl}}',
  },
  'interview.panel_cancelled': {
    subject: 'Interview cancelled: {{candidate.fullName}} ({{circular.title}})',
    html: '<p>The interview with <b>{{candidate.fullName}}</b> on {{formatDateTime interview.startsAt}} was cancelled ({{cancelledBy}}). Reason: {{reason}}.</p>',
    text: 'Interview with {{candidate.fullName}} on {{formatDateTime interview.startsAt}} was cancelled ({{cancelledBy}}): {{reason}}.',
  },
  'interview.feedback_requested': {
    subject: 'Please give feedback: {{candidate.fullName}}',
    html: '<p>Your interview with <b>{{candidate.fullName}}</b> for {{circular.title}} is over. Please give your feedback.</p><p><a href="{{actionUrl}}">Give feedback</a></p>',
    text: 'Please give feedback on {{candidate.fullName}} ({{circular.title}}): {{actionUrl}}',
  },
  'ceo.interview_choice_requested': {
    subject: 'Your choice needed: {{candidate.fullName}} ({{circular.title}})',
    html: '<p>{{likes}} of {{reviewers}} reviewers liked <b>{{candidate.fullName}}</b> for <b>{{circular.title}}</b>. Should they meet you for the final interview?</p><p><a href="{{actionUrl}}">Open the application</a></p>',
    text: '{{likes}} of {{reviewers}} reviewers liked {{candidate.fullName}} ({{circular.title}}). Your choice: {{actionUrl}}',
  },
  'routing.result': {
    subject: 'Feedback decided: {{candidate.fullName}} ({{circular.title}})',
    html: '<p>{{result}}</p><p><b>{{candidate.fullName}}</b> · {{circular.title}}</p><p><a href="{{actionUrl}}">Open the interview</a></p>',
    text: '{{candidate.fullName}} ({{circular.title}}): {{result}} {{actionUrl}}',
  },
  'final_interview.invited': {
    subject: 'Please book your final interview: {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>Thank you for meeting our team for <b>{{circular.title}}</b>. We would like to invite you to a final interview with our CEO. Please choose a time:</p><p><a href="{{book.url}}">Book my final interview</a></p><p>The link works until {{formatDate expiresAt}}.</p>',
    text: 'Dear {{candidate.firstName}}, we would like to invite you to a final interview for {{circular.title}}. Book a time: {{book.url}} (valid until {{formatDate expiresAt}}).',
  },
  'interview.booking_reminder': {
    subject: 'Reminder: please book your interview for {{circular.title}}',
    html: '<p>Dear {{candidate.firstName}},</p><p>We have not heard from you yet about your interview for <b>{{circular.title}}</b>. Please choose a time:</p><p><a href="{{book.url}}">Book my interview</a></p><p>The link works until {{formatDate expiresAt}}.</p>',
    text: 'Dear {{candidate.firstName}}, please book your interview for {{circular.title}}: {{book.url}} (valid until {{formatDate expiresAt}}).',
  },
  'interview.upcoming': {
    subject: 'Interview tomorrow: {{circular.title}}',
    html: '<p>A reminder: the interview for <b>{{circular.title}}</b> is tomorrow, {{formatDateTime interview.startsAt}} (Dhaka time), {{#if location.name}}at {{location.name}}, {{location.address}}{{else}}online: {{interview.meetingUrl}}{{/if}}.</p>',
    text: 'Reminder: the interview for {{circular.title}} is tomorrow, {{formatDateTime interview.startsAt}}, {{#if location.name}}at {{location.name}}, {{location.address}}{{else}}online: {{interview.meetingUrl}}{{/if}}.',
  },
  'ceo.decision_requested': {
    subject: 'Final decision needed: {{candidate.fullName}} ({{circular.title}})',
    html: '<p>The final interview with <b>{{candidate.fullName}}</b> for <b>{{circular.title}}</b> is over. Please select or reject.</p><p><a href="{{actionUrl}}">Open the decision</a></p>',
    text: 'Final decision needed: {{candidate.fullName}} ({{circular.title}}): {{actionUrl}}',
  },
  'selection.selected': {
    subject: 'Selected: {{candidate.fullName}} ({{circular.title}})',
    html: '<p><b>{{candidate.fullName}}</b> was selected for <b>{{circular.title}}</b> by {{decidedBy.name}}{{#if onBehalfOf.name}}, acting for {{onBehalfOf.name}}{{/if}}. The candidate has not been told yet.</p><p><a href="{{actionUrl}}">Open the application</a></p>',
    text: '{{candidate.fullName}} was selected for {{circular.title}} by {{decidedBy.name}}. The candidate has not been told yet. {{actionUrl}}',
  },
  'channel.telegram_disabled': {
    subject: 'Telegram was disconnected',
    html: '<p>SAF could not reach your Telegram any more (the bot was blocked or the chat was removed), so it stopped sending there. Reconnect it from your profile menu.</p>',
    text: 'SAF could not reach your Telegram any more, so it stopped sending there. Reconnect it from your profile menu (Connect Telegram).',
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
