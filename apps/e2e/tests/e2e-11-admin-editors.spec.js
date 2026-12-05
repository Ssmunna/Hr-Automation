import { test, expect } from '@playwright/test';
import {
  applicationsOf,
  applyViaApi,
  ctl,
  mailTo,
  publishCircular,
  setup,
  shortlistAndApprove,
  travel,
} from './helpers.js';

const RUN = Date.now().toString(36);
// Forms are reference data that survive between runs, so each run adds its own field.
const FIELD = `Portfolio website ${RUN}`;
const KEY = `portfolio_website_${RUN}`;

test('E2E-11 HR adds a form field and rewrites the rejection email; old records keep their version, new mail uses the new words', async ({
  browser,
}) => {
  const { users, departments, as } = await setup();
  let [hr, ceo, karim, nusrat] = await Promise.all(['hr', 'ceo', 'karim', 'nusrat'].map(as));
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Support Engineer ${RUN}`,
      interviewers: [users.riad.id],
      sorters: [users.nusrat.id],
    },
  );

  // One candidate applies on the form as it is today.
  const before = { name: 'Old Form Person', email: `oldform.${RUN}@example.test` };
  await applyViaApi(circular.slug, before);
  const oldApp = (await applicationsOf(hr, circular.id))[before.email];

  // HR adds "Portfolio website" to the application form and publishes it.
  const editor = await hr.page(browser);
  const page = editor.page;
  await page.goto('/app/admin/forms');
  await page
    .getByRole('link', { name: /Application form/ })
    .first()
    .click();
  // (a draft left behind by an earlier run is simply continued)
  const start = page.getByRole('button', { name: 'Start editing' });
  await page
    .getByRole('button', { name: /Start editing|Add field/ })
    .first()
    .waitFor();
  if (await start.isVisible()) await start.click();
  await page.getByRole('button', { name: 'Add field' }).click();
  await page.getByRole('button', { name: 'Short text' }).click();
  await page.getByLabel('Label').fill(FIELD);
  await expect(page.getByLabel('Key')).toHaveValue(KEY);
  await page.getByRole('button', { name: 'Save field' }).click();
  await expect(page.getByText(KEY)).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/field(s)? added/)).toBeVisible();
  await page.getByLabel(/What changed/).fill('Added a portfolio link');
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/Published v\d+ ?$|v\d+ Published/).first()).toBeVisible();

  // A new candidate sees the new question and answers it.
  const mobile = await browser.newContext({
    viewport: { width: 360, height: 800 },
    baseURL: 'http://127.0.0.1:4010',
  });
  const apply = await mobile.newPage();
  await apply.goto(`/apply/${circular.slug}`);
  // the form opens one step at a time and the later steps are not shown until the earlier ones are filled in,
  // so the new question is on the page but not on screen yet
  await expect(apply.getByLabel(new RegExp(FIELD))).toBeAttached();
  await mobile.close();
  const after = { name: 'New Form Person', email: `newform.${RUN}@example.test` };
  await applyViaApi(circular.slug, after, {
    [KEY]: 'https://portfolio.example.test/newform',
  });
  const newApp = (await applicationsOf(hr, circular.id))[after.email];

  // The old application still shows exactly the questions it was asked; the new one shows the new answer.
  await page.goto(`/app/applications/${oldApp.id}`);
  await expect(page.getByText('https://portfolio.example.test/newform')).toHaveCount(0);
  await expect(page.getByText(FIELD)).toHaveCount(0);
  await page.goto(`/app/applications/${newApp.id}`);
  await expect(page.getByText(FIELD)).toBeVisible();
  await expect(page.getByText('https://portfolio.example.test/newform')).toBeVisible();

  // HR rewrites the "not shortlisted" email. An unknown variable blocks publishing; fixing it unblocks it.
  const template = (await hr.get('/templates?eventKey=rejection.not_shortlisted&channel=EMAIL'))
    .data[0];
  await page.goto(`/app/admin/templates/${template.id}`);
  const startTemplate = page.getByRole('button', { name: 'Start editing' });
  await page
    .getByRole('button', { name: /Start editing|Publish/ })
    .first()
    .waitFor();
  if (await startTemplate.isVisible()) await startTemplate.click();
  const body = page.locator('.ProseMirror');
  await body.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Dear {{candidate.salary}}, thank you for applying.');
  await expect(page.getByText(/This cannot be published yet/)).toBeVisible();
  await expect(page.getByText(/candidate\.salary/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  await body.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(
    'Dear {{candidate.firstName}}, E2E new wording for {{circular.title}}. We wish you well.',
  );
  await expect(page.getByText(/Checked: every variable exists/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled();
  await expect(page.getByTitle('Email preview')).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await page.getByLabel(/What changed/).fill('Shorter and warmer');
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();
  await editor.context.close();

  // The next rejection uses the new wording.
  const third = { name: 'Rejected Person', email: `rejected.${RUN}@example.test` };
  await applyViaApi(circular.slug, third);
  const thirdApp = (await applicationsOf(hr, circular.id))[third.email];
  await shortlistAndApprove({ nusrat, approver: ceo }, circular.id, { reject: [thirdApp] });
  const info = (await hr.get(`/applications/${thirdApp.id}/rejection`)).data;
  await travel(new Date(new Date(info.email.runAt).getTime() + 60_000).toISOString());
  const sent = await mailTo(third.email, `Your application for ${circular.title}`);
  expect(sent.html).toContain('E2E new wording');
  expect(sent.html).toContain('Dear Rejected');
  // The earlier acknowledgement mail was written with the old words and is unchanged.
  expect((await ctl.mail(before.email, 'We received your application')).length).toBe(1);
});
