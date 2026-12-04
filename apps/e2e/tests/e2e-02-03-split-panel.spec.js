import { test, expect } from '@playwright/test';
import {
  applicationsOf,
  applyViaApi,
  at,
  bookFromEmail,
  ctl,
  day,
  giveFeedback,
  inQuiet,
  linkIn,
  mailTo,
  pathOf,
  publishCircular,
  setup,
  shortlistAndApprove,
  travel,
} from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-02/03 split panel: the CEO takes one candidate to the final and rejects another', async ({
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
      title: `Digital Marketing Executive ${RUN}`,
      sorters: [users.nusrat.id],
      interviewers: [users.riad.id, users.shahed.id],
    },
  );
  const location = (await riad.get('/office-locations')).data[0];
  for (const t of ['10:00', '12:00'])
    await riad.post('/slots', {
      date: day(2),
      startTime: t,
      durationMin: 60,
      round: 'FIRST',
      mode: 'ON_SITE',
      officeLocationId: location.id,
    });
  await ceo.post('/slots', {
    date: day(4),
    startTime: '11:00',
    durationMin: 60,
    round: 'FINAL',
    mode: 'ONLINE',
    meetingUrl: 'https://meet.example.test/ceo',
  });

  const taken = { name: 'Farzana Taken', email: `farzana.${RUN}@example.test` };
  const turned = { name: 'Imran Turned', email: `imran.${RUN}@example.test` };
  for (const p of [taken, turned]) await applyViaApi(circular.slug, p);
  const apps = await applicationsOf(hr, circular.id);
  await shortlistAndApprove({ nusrat, approver: ceo }, circular.id, {
    shortlist: [apps[taken.email], apps[turned.email]],
  });
  await bookFromEmail(taken.email, `Please book your interview: ${circular.title}`);
  await bookFromEmail(turned.email, `Please book your interview: ${circular.title}`);

  // HR adds Shahed to both panels, then the interviews are over and the panel splits.
  const interviews = (await hr.get('/interviews?tab=upcoming')).data.filter(
    (i) => i.circular.id === circular.id,
  );
  expect(interviews).toHaveLength(2);
  for (const i of interviews)
    expect((await hr.post(`/interviews/${i.id}/panel`, { userId: users.shahed.id })).status).toBe(
      201,
    );
  await travel(at(2, '14:00'));
  [hr, ceo, riad, shahed] = await Promise.all(['hr', 'ceo', 'riad', 'shahed'].map(as));
  for (const i of interviews) {
    await giveFeedback(riad, i.id, 'like');
    await giveFeedback(shahed, i.id, 'dislike');
  }
  const after = await applicationsOf(hr, circular.id);
  expect(after[taken.email].status).toBe('CEO_CHOICE_PENDING');
  expect(after[turned.email].status).toBe('CEO_CHOICE_PENDING');

  // The CEO sees both choices in My tasks, and decides on the screens.
  const home = await ceo.page(browser);
  await home.page.goto('/app');
  const choices = home.page.getByRole('region', { name: 'Choose: take the final interview?' });
  await expect(choices).toContainText(taken.name);
  await expect(choices).toContainText(turned.name);

  await home.page.goto(`/app/decisions/${after[taken.email].id}`);
  await expect(home.page.getByText('1 of 2 reviewers liked')).toBeVisible();
  await home.page.getByRole('button', { name: 'Take the final interview' }).click();
  await home.page
    .getByRole('dialog')
    .getByRole('button', { name: 'Take the final interview' })
    .click();
  await expect(home.page.getByText(/Final interview chosen by the CEO/)).toBeVisible();
  await mailTo(taken.email, `Please book your final interview: ${circular.title}`);

  await home.page.goto(`/app/decisions/${after[turned.email].id}`);
  await home.page.getByRole('button', { name: 'Reject', exact: true }).click();
  await home.page
    .getByRole('dialog')
    .getByRole('textbox')
    .fill('Not the right profile for this team');
  await home.page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect(home.page.getByText(/Rejected by the CEO/)).toBeVisible();

  // Rejection: scheduled 20–48 h ahead, outside 21:00–09:00; nothing is said until then.
  const now = await ctl.now();
  const info = (await hr.get(`/applications/${after[turned.email].id}/rejection`)).data;
  expect(info).toMatchObject({ stage: 'CEO_DECLINED_INTERVIEW', email: { state: 'SCHEDULED' } });
  const runAt = new Date(info.email.runAt);
  expect((runAt - now) / 3600_000).toBeGreaterThanOrEqual(19.9);
  expect((runAt - now) / 3600_000).toBeLessThanOrEqual(48.1);
  expect(inQuiet(runAt)).toBe(false);
  await ctl.drain();
  expect((await ctl.mail(turned.email, `Your application for ${circular.title}`)).length).toBe(0);
  const statusPage = await browser.newPage({ baseURL: 'http://127.0.0.1:4010' });
  const before = await (async () => {
    const m = await mailTo(turned.email, `We received your application for ${circular.title}`);
    await statusPage.goto(pathOf(linkIn(m, '/status/')));
    await statusPage.waitForLoadState('networkidle');
    return statusPage.locator('main').innerText();
  })();
  expect(before).not.toMatch(/will not be moving forward/);

  // Time passes: the email goes out, and only now does the status page say it.
  await travel(new Date(runAt.getTime() + 60_000).toISOString());
  const sent = await mailTo(turned.email, `Your application for ${circular.title}`);
  expect(`${sent.html}${sent.text}`).not.toMatch(/Not the right profile/); // the internal note never leaves
  await statusPage.reload();
  await expect(statusPage.getByText(/will not be moving forward/)).toBeVisible();
  await statusPage.close();
  await home.context.close();
});
