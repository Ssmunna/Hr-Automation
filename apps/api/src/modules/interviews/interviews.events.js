import { registerEvent } from '../notifications/events.registry.js';
import { buildIcs } from '../../lib/ics.js';

const abs = (deps, path) => `${deps.env.APP_URL}${path}`;

const invited = {
  variables: (p, deps) => ({
    candidate: { firstName: p.candidate.name.split(' ')[0] },
    circular: { title: p.circularTitle },
    department: { name: p.departmentName },
    book: { url: abs(deps, `/book/${p.token}`) },
    expiresAt: p.expiresAt,
  }),
  sample: {
    candidate: { firstName: 'Rafi' },
    circular: { title: 'Backend Engineer' },
    department: { name: 'Engineering' },
    book: { url: 'https://saf.example/book/abc' },
    expiresAt: '2026-12-14T04:00:00.000Z',
  },
  secret: ['book.url'],
};
registerEvent('interview.invited', invited);
registerEvent('final_interview.invited', invited);

registerEvent('slots.needed', {
  variables: (p, deps) => ({
    circular: { title: p.title },
    shortlistedCount: p.shortlistedCount,
    openSlots: p.openSlots,
    actionUrl: abs(deps, '/app/availability'),
  }),
  sample: {
    circular: { title: 'Backend Engineer' },
    shortlistedCount: 6,
    openSlots: 2,
    actionUrl: 'https://saf.example/app/availability',
  },
});

// ---- booking confirmations -------------------------------------------------------------------------------------
// The candidate's events carry the private manage link, so the panel gets its own events without it.

const sampleInterview = {
  candidate: { firstName: 'Rafi', fullName: 'Rafi Ahmed' },
  circular: { title: 'Backend Engineer' },
  interview: {
    startsAt: '2026-12-10T05:00:00.000Z',
    endsAt: '2026-12-10T06:00:00.000Z',
    mode: 'ON_SITE',
    meetingUrl: '',
    round: 'FIRST',
  },
  location: {
    name: 'Dhanmondi office',
    address: 'House 12, Road 5, Dhanmondi, Dhaka 1205',
    mapUrl: 'https://maps.example/x',
  },
  previous: { startsAt: '2026-12-09T05:00:00.000Z' },
  cancelledBy: 'HR',
  reason: 'The panel is not available',
  ics: { uid: 'invitation-1', method: 'REQUEST', sequence: 0 },
};

const vars = (p, method) => ({
  candidate: { firstName: p.candidate.name.split(' ')[0], fullName: p.candidate.name },
  circular: { title: p.circularTitle },
  interview: {
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    mode: p.mode,
    meetingUrl: p.meetingUrl ?? '',
    round: p.round,
  },
  location: {
    name: p.locationName ?? '',
    address: p.locationAddress ?? '',
    mapUrl: p.locationMapUrl ?? '',
  },
  previous: { startsAt: p.previousStartsAt ?? p.startsAt },
  cancelledBy: p.cancelledBy ?? '',
  reason: p.reason ?? '',
  ics: { uid: p.invitationId, method, sequence: p.sequence ?? 0 },
});

const attachments = (v) => [
  {
    filename: 'invite.ics',
    contentType: `text/calendar; method=${v.ics.method}; charset=utf-8`,
    content: buildIcs({
      uid: v.ics.uid,
      method: v.ics.method,
      sequence: v.ics.sequence,
      startsAt: v.interview.startsAt,
      endsAt: v.interview.endsAt,
      summary: `Interview: ${v.circular.title}`,
      description: `${v.candidate.fullName} · ${v.circular.title}`,
      location:
        v.interview.mode === 'ONLINE'
          ? v.interview.meetingUrl
          : [v.location.name, v.location.address].filter(Boolean).join(', '),
      url: v.interview.mode === 'ONLINE' ? v.interview.meetingUrl : v.location.mapUrl,
    }),
  },
];

for (const [key, method, withLink] of [
  ['interview.booked', 'REQUEST', true],
  ['interview.rescheduled', 'REQUEST', true],
  ['interview.panel_booked', 'REQUEST', false],
  ['interview.panel_rescheduled', 'REQUEST', false],
  ['interview.panel_cancelled', 'CANCEL', false],
]) {
  registerEvent(key, {
    variables: (p, deps) => ({
      ...vars(p, method),
      ...(withLink ? { manage: { url: abs(deps, `/book/${p.token}/manage`) } } : {}),
      ...(key.startsWith('interview.panel') ? { actionUrl: abs(deps, p.actionUrl) } : {}),
    }),
    sample: {
      ...sampleInterview,
      ics: { ...sampleInterview.ics, method },
      ...(withLink ? { manage: { url: 'https://saf.example/book/abc/manage' } } : {}),
      ...(key.startsWith('interview.panel')
        ? { actionUrl: 'https://saf.example/app/interviews/x' }
        : {}),
    },
    secret: withLink ? ['manage.url'] : [],
    // The calendar file is rebuilt from the stored variables when the email is sent.
    attachments: (v) => attachments(v),
  });
}
// Candidate cancellation emails (HR cancelled) also carry a CANCEL calendar file.
registerEvent('interview.cancelled', {
  variables: (p) => vars(p, 'CANCEL'),
  sample: { ...sampleInterview, ics: { ...sampleInterview.ics, method: 'CANCEL' } },
  attachments: (v) => attachments(v),
});

registerEvent('interview.feedback_requested', {
  variables: (p, deps) => ({
    candidate: { fullName: p.candidate.name },
    circular: { title: p.circularTitle },
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    candidate: { fullName: 'Rafi Ahmed' },
    circular: { title: 'Backend Engineer' },
    actionUrl: 'https://saf.example/app/interviews/x/feedback',
  },
});

registerEvent('ceo.interview_choice_requested', {
  variables: (p, deps) => ({
    candidate: { fullName: p.candidate.name },
    circular: { title: p.circularTitle },
    likes: p.likes,
    reviewers: p.reviewers,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    candidate: { fullName: 'Rafi Ahmed' },
    circular: { title: 'Backend Engineer' },
    likes: 1,
    reviewers: 2,
    actionUrl: 'https://saf.example/app/applications/x',
  },
});

const OUTCOME_TEXT = {
  ALL_LIKE: 'All reviewers liked the candidate: invited to the final interview.',
  SOME_LIKE: 'The reviewers were split: waiting for the CEO to choose.',
  NONE_LIKE: 'No reviewer liked the candidate: a rejection email is scheduled.',
};
registerEvent('routing.result', {
  variables: (p, deps) => ({
    candidate: { fullName: p.candidate.name },
    circular: { title: p.circularTitle },
    result: OUTCOME_TEXT[p.outcome],
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    candidate: { fullName: 'Rafi Ahmed' },
    circular: { title: 'Backend Engineer' },
    result: OUTCOME_TEXT.ALL_LIKE,
    actionUrl: 'https://saf.example/app/interviews/x',
  },
});

registerEvent('interview.booking_reminder', {
  variables: (p, deps) => ({
    candidate: { firstName: p.candidate.name.split(' ')[0] },
    circular: { title: p.circularTitle },
    book: { url: abs(deps, `/book/${p.token}`) },
    expiresAt: p.expiresAt,
  }),
  sample: {
    candidate: { firstName: 'Rafi' },
    circular: { title: 'Backend Engineer' },
    book: { url: 'https://saf.example/book/abc' },
    expiresAt: '2026-12-14T04:00:00.000Z',
  },
  secret: ['book.url'],
});

registerEvent('interview.upcoming', {
  variables: (p, deps) => ({
    candidate: { firstName: p.candidate.name.split(' ')[0], fullName: p.candidate.name },
    circular: { title: p.circularTitle },
    interview: {
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      mode: p.mode,
      meetingUrl: p.meetingUrl ?? '',
    },
    location: { name: p.locationName ?? '', address: p.locationAddress ?? '' },
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    candidate: { firstName: 'Rafi', fullName: 'Rafi Ahmed' },
    circular: { title: 'Backend Engineer' },
    interview: {
      startsAt: '2026-12-10T05:00:00.000Z',
      endsAt: '2026-12-10T06:00:00.000Z',
      mode: 'ON_SITE',
      meetingUrl: '',
    },
    location: { name: 'Dhanmondi office', address: 'House 12, Road 5, Dhanmondi, Dhaka 1205' },
    actionUrl: 'https://saf.example/app/interviews/x',
  },
});

registerEvent('ceo.decision_requested', {
  variables: (p, deps) => ({
    candidate: { fullName: p.candidate.name },
    circular: { title: p.circularTitle },
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    candidate: { fullName: 'Tanvir Ahmed' },
    circular: { title: 'Backend Engineer' },
    actionUrl: 'https://saf.example/app/decisions/x',
  },
});
registerEvent('selection.selected', {
  variables: (p, deps) => ({
    candidate: { fullName: p.candidate.name },
    circular: { title: p.circularTitle },
    decidedBy: { name: p.decidedByName },
    onBehalfOf: { name: p.onBehalfOfName ?? '' },
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    candidate: { fullName: 'Tanvir Ahmed' },
    circular: { title: 'Backend Engineer' },
    decidedBy: { name: 'CEO' },
    onBehalfOf: { name: '' },
    actionUrl: 'https://saf.example/app/applications/x',
  },
});
