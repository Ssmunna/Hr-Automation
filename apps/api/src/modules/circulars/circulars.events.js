import { registerEvent } from '../notifications/events.registry.js';

const abs = (deps, path) => `${deps.env.APP_URL}${path}`;
const circularVars = (p) => ({
  circular: { title: p.title, code: p.code },
  department: { name: p.departmentName },
});

registerEvent('circular.submitted', {
  variables: (p, deps) => ({
    ...circularVars(p),
    submittedBy: { name: p.submittedByName },
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer', code: 'CIR-2026-014' },
    department: { name: 'Engineering' },
    submittedBy: { name: 'Karim Uddin' },
    actionUrl: 'https://saf.example/app/circulars/x',
  },
});
registerEvent('circular.returned', {
  variables: (p, deps) => ({
    ...circularVars(p),
    returnComment: p.returnComment,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer', code: 'CIR-2026-014' },
    department: { name: 'Engineering' },
    returnComment: 'Please add the salary range.',
    actionUrl: 'https://saf.example/app/circulars/x',
  },
});
registerEvent('circular.published', {
  variables: (p, deps) => ({
    ...circularVars(p),
    jobUrl: abs(deps, p.jobPath),
    deadline: p.deadline,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer', code: 'CIR-2026-014' },
    department: { name: 'Engineering' },
    jobUrl: 'https://saf.example/jobs/backend-engineer-cir-2026-014',
    deadline: '2026-12-30',
    actionUrl: 'https://saf.example/app/circulars/x',
  },
});
registerEvent('circular.closed', {
  variables: (p, deps) => ({
    ...circularVars(p),
    applicationsCount: p.applicationsCount,
    unsortedCount: p.unsortedCount,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer', code: 'CIR-2026-014' },
    department: { name: 'Engineering' },
    applicationsCount: 42,
    unsortedCount: 40,
    actionUrl: 'https://saf.example/app/circulars/x',
  },
});
registerEvent('sorting.requested', {
  variables: (p, deps) => ({
    circular: { title: p.title, code: p.code },
    unsortedCount: p.unsortedCount,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer', code: 'CIR-2026-014' },
    unsortedCount: 40,
    actionUrl: 'https://saf.example/app/circulars/x/sort',
  },
});

registerEvent('shortlist.submitted', {
  variables: (p, deps) => ({
    circular: { title: p.title, code: p.code },
    shortlistedCount: p.shortlistedCount,
    notShortlistedCount: p.notShortlistedCount,
    actionUrl: abs(deps, p.actionUrl),
  }),
  sample: {
    circular: { title: 'Backend Engineer', code: 'CIR-2026-014' },
    shortlistedCount: 5,
    notShortlistedCount: 3,
    actionUrl: 'https://saf.example/app/circulars/x/shortlist',
  },
});
