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
    subject: channel === 'EMAIL' ? e.name : null,
    bodyHtml:
      channel === 'EMAIL'
        ? `<p>Dear {{recipient.name}},</p><p>${e.name}.</p><p>{{company.name}}</p>`
        : null,
    bodyText: `${e.name}.`,
  }));
});
