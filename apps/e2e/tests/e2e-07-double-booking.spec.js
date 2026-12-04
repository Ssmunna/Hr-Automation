import { test, expect } from '@playwright/test';
import {
  linkIn,
  mailTo,
  pathOf,
  publishCircular,
  setup,
  applyViaApi,
  applicationsOf,
  shortlistAndApprove,
  day,
} from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-07 two candidates click Book on the same slot together: one wins, the other sees fresh times', async ({
  browser,
}) => {
  const { users, departments, as } = await setup();
  const [hr, ceo, karim, nusrat, riad] = await Promise.all(
    ['hr', 'ceo', 'karim', 'nusrat', 'riad'].map(as),
  );
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Backend Engineer ${RUN}`,
      sorters: [users.nusrat.id],
      interviewers: [users.riad.id],
    },
  );
  const location = (await riad.get('/office-locations')).data[0];
  const contested = (
    await riad.post('/slots', {
      date: day(2),
      startTime: '10:00',
      durationMin: 60,
      round: 'FIRST',
      mode: 'ON_SITE',
      officeLocationId: location.id,
    })
  ).data[0];
  const spare = (
    await riad.post('/slots', {
      date: day(2),
      startTime: '14:00',
      durationMin: 60,
      round: 'FIRST',
      mode: 'ON_SITE',
      officeLocationId: location.id,
    })
  ).data[0];

  const people = [
    { name: 'Nusrat Candidate', email: `one.${RUN}@example.test` },
    { name: 'Imran Candidate', email: `two.${RUN}@example.test` },
  ];
  for (const p of people) await applyViaApi(circular.slug, p);
  const apps = await applicationsOf(hr, circular.id);
  await shortlistAndApprove({ nusrat, approver: ceo }, circular.id, {
    shortlist: people.map((p) => apps[p.email]),
  });

  // Both open their own booking page and choose the 10:00 time.
  const pages = [];
  for (const p of people) {
    const mail = await mailTo(p.email, `Please book your interview: ${circular.title}`);
    const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4010' });
    const page = await context.newPage();
    await page.goto(pathOf(linkIn(mail, '/book/')));
    await page.getByRole('button', { name: '10:00 AM' }).click();
    pages.push({ context, page });
  }
  await Promise.all(
    pages.map(({ page }) => page.getByRole('button', { name: 'Confirm booking' }).click()),
  );

  const outcomes = await Promise.all(
    pages.map(async ({ page }) => {
      const booked = page.getByText('Your interview is booked');
      const taken = page.getByText('That time was just taken');
      await expect(booked.or(taken)).toBeVisible();
      return (await booked.isVisible()) ? 'booked' : 'taken';
    }),
  );
  expect([...outcomes].sort()).toEqual(['booked', 'taken']);

  // The loser sees the remaining time, not the lost one, and can book it.
  const loser = pages[outcomes.indexOf('taken')].page;
  await expect(loser.getByRole('button', { name: '10:00 AM' })).toHaveCount(0);
  await expect(loser.getByRole('button', { name: '2:00 PM' })).toBeVisible();
  await loser.getByRole('button', { name: '2:00 PM' }).click();
  await loser.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(loser.getByText('Your interview is booked')).toBeVisible();

  const mine = (await riad.get(`/slots?from=${day(2)}&to=${day(2)}`)).data;
  expect(
    mine
      .filter((s) => s.status === 'BOOKED')
      .map((s) => s.id)
      .sort(),
  ).toEqual([contested.id, spare.id].sort());
  for (const { context } of pages) await context.close();
});
