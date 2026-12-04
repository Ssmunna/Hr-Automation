import { registerEvent } from '../notifications/events.registry.js';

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
