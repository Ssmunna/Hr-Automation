import { registerEvent } from '../notifications/events.registry.js';

const abs = (deps, path) => `${deps.env.APP_URL}${path}`;

registerEvent('shortlist.approved', {
  variables: (p, deps) => ({
    circular: { title: p.title },
    approvedBy: { name: p.decidedByName },
    invitedCount: p.invitedCount,
    rejectedCount: p.rejectedCount,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer' },
    approvedBy: { name: 'Safwana Rahman' },
    invitedCount: 5,
    rejectedCount: 3,
    actionUrl: 'https://saf.example/app/circulars/x/shortlist',
  },
});
registerEvent('shortlist.returned', {
  variables: (p, deps) => ({
    circular: { title: p.title },
    returnedBy: { name: p.decidedByName },
    comment: p.comment,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer' },
    returnedBy: { name: 'Safwana Rahman' },
    comment: 'Please re-check the two on hold.',
    actionUrl: 'https://saf.example/app/circulars/x/sort',
  },
});
