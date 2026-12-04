import { registerEvent } from '../notifications/events.registry.js';

const def = {
  variables: (p) => ({
    candidate: { firstName: p.candidate.name.split(' ')[0] },
    circular: { title: p.circularTitle },
    department: { name: p.departmentName },
  }),
  sample: {
    candidate: { firstName: 'Rafi' },
    circular: { title: 'Backend Engineer' },
    department: { name: 'Engineering' },
  },
};
for (const key of [
  'rejection.not_shortlisted',
  'rejection.after_interview',
  'rejection.ceo_declined_interview',
  'rejection.after_ceo',
])
  registerEvent(key, def);
