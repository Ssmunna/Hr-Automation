import { test, expect } from '@playwright/test';
import {
  applicationsOf,
  applyViaApi,
  at,
  ctl,
  day,
  mailTo,
  publishCircular,
  setup,
  shortlistAndApprove,
  travel,
  BASE,
} from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-08 the candidate reschedules in time; after a no-show HR invites again and the candidate books again', async ({
  browser,
}) => {
  const { users, departments, as } = await setup();
  let [hr, ceo, karim, nusrat, riad] = await Promise.all(
    ['hr', 'ceo', 'karim', 'nusrat', 'riad'].map(as),
  );
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Accounts Executive ${RUN}`,
      sorters: [users.nusrat.id],
      interviewers: [users.riad.id],
    },
  );
  const location = (await riad.get('/office-locations')).data[0];
  const mk = (n, t) =>
    riad.post('/slots', {
      date: day(n),
      startTime: t,
      durationMin: 60,
      round: 'FIRST',
      mode: 'ON_SITE',
      officeLocationId: location.id,
    });
  await mk(3, '10:00'); // the first booking
  await mk(3, '14:00'); // the new time after rescheduling
  await mk(5, '10:00'); // the time after the no-show

  const person = { name: 'Jannat Ferdous', email: `jannat.${RUN}@example.test` };
  await applyViaApi(circular.slug, person);
  const application = (await applicationsOf(hr, circular.id))[person.email];
  await shortlistAndApprove({ nusrat, approver: ceo }, circular.id, { shortlist: [application] });

  const invite = await mailTo(person.email, `Please book your interview: ${circular.title}`);
  const token = /\/book\/([^/"'\s<?]+)/.exec(invite.html + invite.text)[1];
  const phone = await browser.newContext({ viewport: { width: 360, height: 800 }, baseURL: BASE });
  const page = await phone.newPage();
  await page.goto(`/book/${token}`);
  await page.getByRole('button', { name: '10:00 AM' }).first().click();
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText('Your interview is booked')).toBeVisible();
  const first = (await hr.get('/interviews?tab=upcoming')).data.find(
    (i) => i.circular.id === circular.id,
  );

  // Twenty hours before the start she changes her mind: inside the allowed time.
  await travel(at(2, '14:00'));
  await page.goto(`/book/${token}/manage`);
  await page.getByRole('button', { name: 'Continue' }).click(); // "Pick another time" is the default
  await page.getByRole('button', { name: '2:00 PM' }).first().click();
  await page.getByRole('button', { name: 'Confirm new time' }).click();
  await expect(page.getByText('Your interview is booked')).toBeVisible();
  [hr, riad] = await Promise.all(['hr', 'riad'].map(as));
  const rows = (await hr.get('/interviews?tab=past')).data.filter(
    (i) => i.circular.id === circular.id,
  );
  expect(rows.find((i) => i.id === first.id).status).toBe('RESCHEDULED');
  const moved = (await hr.get('/interviews?tab=upcoming')).data.find(
    (i) => i.circular.id === circular.id,
  );
  expect(moved.id).not.toBe(first.id);
  const rescheduled = await mailTo(person.email, 'Interview rescheduled');
  const ics = rescheduled.attachments.find((a) => a.filename === 'invite.ics');
  expect(ics.content).toContain('METHOD:REQUEST');
  expect(ics.content).toContain('SEQUENCE:1'); // the same calendar event, updated
  await mailTo(users.riad.email, 'Interview moved');

  // She does not come. HR marks the no-show on the interview screen.
  await travel(at(3, '15:05'));
  [hr] = await Promise.all(['hr'].map(as));
  const hrPage = await hr.page(browser);
  await hrPage.page.goto(`/app/interviews/${moved.id}`);
  await hrPage.page.getByRole('button', { name: 'Mark no-show' }).click();
  await hrPage.page.getByRole('dialog').getByRole('button', { name: 'Mark no-show' }).click();
  await expect(hrPage.page.getByText('The candidate did not attend')).toBeVisible();
  expect((await hr.get(`/applications/${application.id}`)).data.status).toBe('ON_HOLD');
  const tasks = (await hr.get('/tasks/mine')).data.flatMap((g) => g.items.map((i) => i.title));
  expect(tasks.some((t) => t.includes('No-show') && t.includes(person.name))).toBe(true);

  // HR invites her again from the application; she gets a new email and books again.
  await hrPage.page.goto(`/app/applications/${application.id}`);
  await hrPage.page.getByRole('button', { name: 'Invite again' }).click();
  await hrPage.page.getByRole('dialog').getByRole('textbox').fill('She was ill and called in');
  await hrPage.page.getByRole('dialog').getByRole('button', { name: 'Invite again' }).click();
  await expect
    .poll(async () => (await hr.get(`/applications/${application.id}`)).data.status)
    .toBe('INTERVIEW_INVITED');
  await ctl.drain();
  const invites = await ctl.mail(person.email, `Please book your interview: ${circular.title}`);
  expect(invites.length).toBe(2); // a second, new email
  const again = /\/book\/([^/"'\s<?]+)/.exec(invites[0].html + invites[0].text)[1];
  expect(again).not.toBe(token);
  expect((await fetch(`${BASE}/api/v1/public/book/${token}`)).status).toBe(410); // the old link is dead
  await page.goto(`/book/${again}`);
  await page.getByRole('button', { name: '10:00 AM' }).first().click();
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByText('Your interview is booked')).toBeVisible();
  expect((await hr.get(`/applications/${application.id}`)).data.status).toBe('INTERVIEW_BOOKED');
  await Promise.all([phone.close(), hrPage.context.close()]);
});
