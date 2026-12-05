import { test, expect } from '@playwright/test';
import {
  applicationsOf,
  applyViaApi,
  at,
  bookFromEmail,
  ctl,
  day,
  mailTo,
  publishCircular,
  setup,
  travel,
} from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-13 nobody approves the shortlist: after the time limit it approves itself and the invitation goes out', async () => {
  const { users, departments, as } = await setup();
  let [hr, karim, nusrat, riad] = await Promise.all(['hr', 'karim', 'nusrat', 'riad'].map(as));
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Support Lead ${RUN}`,
      sorters: [users.nusrat.id],
      interviewers: [users.riad.id, users.shahed.id],
    },
  );
  const location = (await riad.get('/office-locations')).data[0];
  await riad.post('/slots', {
    date: day(3),
    startTime: '10:00',
    durationMin: 60,
    round: 'FIRST',
    mode: 'ON_SITE',
    officeLocationId: location.id,
  });

  // HR lets SAF approve a shortlist that nobody has decided within 24 hours.
  expect(
    (await hr.put(`/circulars/${circular.id}/shortlist-auto-approve`, { hours: 24 })).status,
  ).toBe(200);

  const invited = { name: 'Auto Invited', email: `auto.invited.${RUN}@example.test` };
  const declined = { name: 'Auto Declined', email: `auto.declined.${RUN}@example.test` };
  for (const p of [invited, declined]) await applyViaApi(circular.slug, p);
  const apps = await applicationsOf(hr, circular.id);
  expect(
    (
      await nusrat.put(`/circulars/${circular.id}/sorting/${apps[invited.email].id}`, {
        decision: 'SHORTLIST',
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await nusrat.put(`/circulars/${circular.id}/sorting/${apps[declined.email].id}`, {
        decision: 'NOT_SHORTLIST',
        note: 'Not a fit for this role',
      })
    ).status,
  ).toBe(200);
  expect((await nusrat.post(`/circulars/${circular.id}/shortlists/submit`, {})).status).toBe(200);

  // Waiting: HR sees when it will approve itself.
  const batch = (await hr.get(`/circulars/${circular.id}/shortlists`)).data.find(
    (b) => b.status === 'SUBMITTED',
  );
  const waiting = (await hr.get(`/shortlists/${batch.id}`)).data;
  expect(new Date(waiting.autoApproveAt).getTime() - new Date(waiting.submittedAt).getTime()).toBe(
    24 * 3600_000,
  );

  // 23 hours later nothing has happened.
  await travel(at(1, '09:00'));
  hr = await as('hr'); // a day passed, so the session did too
  expect((await hr.get(`/shortlists/${batch.id}`)).data.status).toBe('SUBMITTED');
  expect(await ctl.mail(invited.email, 'Please book your interview')).toHaveLength(0);

  // Past the limit it approves itself: the candidate gets the booking link, the other is scheduled for rejection.
  await travel(at(1, '12:00'));
  hr = await as('hr');
  const done = (await hr.get(`/shortlists/${batch.id}`)).data;
  expect(done).toMatchObject({
    status: 'APPROVED',
    decidedBy: 'SAF (automatic approval)',
    autoApproveAt: null,
  });
  await mailTo(invited.email, `Please book your interview: ${circular.title}`);
  expect((await hr.get(`/applications/${apps[invited.email].id}`)).data.status).toBe(
    'INTERVIEW_INVITED',
  );
  expect((await hr.get(`/applications/${apps[declined.email].id}/rejection`)).data).toMatchObject({
    stage: 'NOT_SHORTLISTED',
    email: { state: 'SCHEDULED' },
  });
  // and the invitation really works
  await bookFromEmail(invited.email, `Please book your interview: ${circular.title}`);
});
