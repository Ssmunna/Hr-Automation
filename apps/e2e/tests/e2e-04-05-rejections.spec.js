import { test, expect } from '@playwright/test';
import {
  applicationsOf,
  applyViaApi,
  at,
  bookFromEmail,
  ctl,
  day,
  giveFeedback,
  mailTo,
  publishCircular,
  setup,
  shortlistAndApprove,
  travel,
} from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-04/05 nobody likes → HR holds the email; not shortlisted → HR reopens before it is sent', async ({
  browser,
}) => {
  const { users, departments, as } = await setup();
  let [hr, ceo, karim, nusrat, riad, shahed] = await Promise.all(
    ['hr', 'ceo', 'karim', 'nusrat', 'riad', 'shahed'].map(as),
  );
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Content Writer ${RUN}`,
      sorters: [users.nusrat.id],
      interviewers: [users.riad.id, users.shahed.id],
    },
  );
  const location = (await riad.get('/office-locations')).data[0];
  await riad.post('/slots', {
    date: day(2),
    startTime: '10:00',
    durationMin: 60,
    round: 'FIRST',
    mode: 'ON_SITE',
    officeLocationId: location.id,
  });

  const noneLike = { name: 'Lutfa Dislike', email: `lutfa.${RUN}@example.test` };
  const notShort = { name: 'Kamrul Notshort', email: `kamrul.${RUN}@example.test` };
  for (const p of [noneLike, notShort]) await applyViaApi(circular.slug, p);
  const apps = await applicationsOf(hr, circular.id);
  await shortlistAndApprove({ nusrat, approver: ceo }, circular.id, {
    shortlist: [apps[noneLike.email]],
    reject: [apps[notShort.email]],
  });

  // ---- E2E-05: the not-shortlisted candidate is rejected with a scheduled email; HR reopens it in time.
  let info = (await hr.get(`/applications/${apps[notShort.email].id}/rejection`)).data;
  expect(info).toMatchObject({ stage: 'NOT_SHORTLISTED', email: { state: 'SCHEDULED' } });
  const page = await hr.page(browser);
  await page.page.goto(`/app/applications/${apps[notShort.email].id}`);
  await expect(page.page.getByText(/Rejected · email scheduled/)).toBeVisible();
  await page.page.getByRole('button', { name: 'Reopen' }).click();
  await page.page
    .getByRole('dialog')
    .getByRole('textbox')
    .fill('Sorter was too strict, second look');
  await page.page.getByRole('dialog').getByRole('button', { name: 'Reopen' }).click();
  await expect
    .poll(async () => (await hr.get(`/applications/${apps[notShort.email].id}`)).data.status)
    .toBe('ON_HOLD');
  expect((await hr.get(`/applications/${apps[notShort.email].id}/rejection`)).data).toBeNull();
  expect((await hr.post(`/applications/${apps[notShort.email].id}/release-hold`, {})).status).toBe(
    200,
  );
  expect((await hr.get(`/applications/${apps[notShort.email].id}`)).data.status).toBe('APPLIED');

  // ---- E2E-04: both panel members dislike → rejected automatically after the interview.
  await bookFromEmail(noneLike.email, `Please book your interview: ${circular.title}`);
  const interview = (await hr.get('/interviews?tab=upcoming')).data.find(
    (i) => i.circular.id === circular.id,
  );
  expect(
    (await hr.post(`/interviews/${interview.id}/panel`, { userId: users.shahed.id })).status,
  ).toBe(201);
  await travel(at(2, '12:00'));
  [hr, riad, shahed] = await Promise.all(['hr', 'riad', 'shahed'].map(as));
  await giveFeedback(riad, interview.id, 'dislike');
  const last = await giveFeedback(shahed, interview.id, 'dislike');
  expect(last.routing).toBe('NONE_LIKE');
  const lutfa = apps[noneLike.email];
  info = (await hr.get(`/applications/${lutfa.id}/rejection`)).data;
  expect(info).toMatchObject({ stage: 'AFTER_INTERVIEW', email: { state: 'SCHEDULED' } });

  // HR holds the email from the application screen.
  const hrPage = await hr.page(browser);
  await hrPage.page.goto(`/app/applications/${lutfa.id}`);
  await hrPage.page.getByRole('button', { name: 'Hold email' }).click();
  await hrPage.page
    .getByRole('dialog')
    .getByRole('textbox')
    .fill('HR wants to call the candidate first');
  await hrPage.page.getByRole('dialog').getByRole('button', { name: 'Hold email' }).click();
  await expect(hrPage.page.getByText(/email on hold/)).toBeVisible();

  // 49 hours pass: nothing is sent while it is held.
  await ctl.advance(49);
  await ctl.drain();
  expect((await ctl.mail(noneLike.email, `Your application for ${circular.title}`)).length).toBe(0);

  // HR resumes: the run time has passed, so it goes at the next allowed minute and then arrives.
  // (Two days passed, so the old session has expired: sign in again.)
  await hrPage.context.close();
  hr = await as('hr');
  const resumePage = await hr.page(browser);
  await resumePage.page.goto(`/app/applications/${lutfa.id}`);
  await resumePage.page.getByRole('button', { name: 'Resume email' }).click();
  await expect(resumePage.page.getByText(/email scheduled/)).toBeVisible();
  const resumed = (await hr.get(`/applications/${lutfa.id}/rejection`)).data;
  await travel(new Date(new Date(resumed.email.runAt).getTime() + 60_000).toISOString());
  await mailTo(noneLike.email, `Your application for ${circular.title}`);
  expect((await hr.get(`/applications/${lutfa.id}/rejection`)).data.email.state).toBe('SENT');
  await Promise.all([page, resumePage].map((x) => x.context.close()));
});
