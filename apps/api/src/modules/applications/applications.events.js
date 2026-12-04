import { registerEvent } from '../notifications/events.registry.js';

const abs = (deps, path) => `${deps.env.APP_URL}${path}`;
const base = (p, deps) => ({
  candidate: { firstName: p.candidate.name.split(' ')[0] },
  circular: { title: p.circularTitle },
  department: { name: p.departmentName },
  status: { url: abs(deps, `/status/${p.token}`) },
});

registerEvent('application.received', {
  variables: (p, deps) => ({ ...base(p, deps), appliedAt: p.appliedAt }),
  sample: {
    candidate: { firstName: 'Rafi' },
    circular: { title: 'Backend Engineer' },
    department: { name: 'Engineering' },
    status: { url: 'https://saf.example/status/abc' },
    appliedAt: '2026-12-07T04:00:00.000Z',
  },
  secret: ['status.url'],
});
registerEvent('application.status_link_resent', {
  variables: (p, deps) => base(p, deps),
  sample: {
    candidate: { firstName: 'Rafi' },
    circular: { title: 'Backend Engineer' },
    department: { name: 'Engineering' },
    status: { url: 'https://saf.example/status/abc' },
  },
  secret: ['status.url'],
});

registerEvent('export.ready', {
  variables: (p, deps) => ({
    export: { name: p.name, rows: p.rows, url: `${deps.env.APP_URL}${p.actionUrl}` },
  }),
  sample: {
    export: {
      name: 'applications-2026-12-07.csv',
      rows: 42,
      url: 'https://saf.example/app/downloads/x',
    },
  },
});
