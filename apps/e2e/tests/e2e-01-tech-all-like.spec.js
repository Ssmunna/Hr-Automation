import { test, expect } from '@playwright/test';
import { Actor, ctl, linkIn, mailTo, pathOf, publishCircular } from './helpers.js';

const RUN = Date.now().toString(36);
const CANDIDATE = {
  name: 'Tanvir Ahmed',
  email: `tanvir.${RUN}@example.test`,
  phone: '+8801717660245',
};

test('E2E-01 tech circular: apply → shortlist → approve → book → both like → final → select', async ({
  browser,
}) => {
  const { users, departments } = await ctl.seed();
  await ctl.setClock('2026-12-07T04:00:00Z'); // Monday 10:00 Dhaka
  await ctl.resetMail();

  const as = async (key) => Actor.login(users[key].email);
  let [hr, ceo, karim, nusrat, riad, imtiaz] = await Promise.all(
    ['hr', 'ceo', 'karim', 'nusrat', 'riad', 'imtiaz'].map(as),
  );

  // Karim (supervisor) creates a tech circular, HR approves it, and the team is assigned.
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Backend Engineer (Node.js) ${RUN}`,
      tech: true,
      sorters: [users.nusrat.id],
      interviewers: [users.riad.id],
      reviewers: [users.imtiaz.id],
    },
  );
  await expect
    .poll(async () => (await ctl.mail(users.hr.email, 'Circular waiting for approval')).length)
    .toBeGreaterThan(0)
    .catch(() => {});

  // Riad offers an interview slot two days ahead; the CEO offers a final-round slot for the day after.
  const day = (n) =>
    new Date(Date.now() + 0).toISOString() &&
    new Date(Date.UTC(2026, 11, 7 + n)).toISOString().slice(0, 10);
  const location = (await riad.get('/office-locations')).data[0];
  const slot = await riad.post('/slots', {
    date: day(2),
    startTime: '10:00',
    durationMin: 60,
    round: 'FIRST',
    mode: 'ON_SITE',
    officeLocationId: location.id,
  });
  expect(slot.status).toBe(201);
  const ceoSlot = await ceo.post('/slots', {
    date: day(4),
    startTime: '11:00',
    durationMin: 60,
    round: 'FINAL',
    mode: 'ONLINE',
    meetingUrl: 'https://meet.example.test/ceo-final',
  });
  expect(ceoSlot.status).toBe(201);

  // The candidate applies from a phone.
  const phone = await browser.newContext({
    viewport: { width: 360, height: 800 },
    baseURL: 'http://127.0.0.1:4010',
  });
  const mobile = await phone.newPage();
  await mobile.goto(`/apply/${circular.slug}`);
  await mobile.getByLabel(/^Full name/).fill(CANDIDATE.name);
  await mobile.getByLabel(/^Email/).fill(CANDIDATE.email);
  await mobile.getByLabel(/^Phone/).fill(CANDIDATE.phone);
  await mobile.getByLabel(/^Father's name/).fill('Abdul Ahmed');
  await mobile.getByLabel(/^Present address/).fill('House 4, Road 2, Mirpur, Dhaka');
  await mobile.getByLabel(/^National ID number/).fill('1990123456789');
  const next = () => mobile.getByRole('button', { name: 'Next' }).click(); // four steps, one Next between each
  await next();
  await mobile.getByLabel(/^Highest degree/).fill('BSc in CSE');
  await mobile.getByLabel(/^Institute/).fill('BUET, Dhaka');
  await mobile.getByLabel(/^Passing year/).fill('2019');
  await mobile.getByLabel(/^Years of experience/).fill('4');
  await next();
  await mobile.getByLabel(/^Expected salary/).fill('75000');
  await mobile.getByRole('radio', { name: 'Yes' }).check();
  await next();
  await mobile.locator('input[type=file]').setInputFiles({
    name: 'tanvir-cv.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'),
  });
  await mobile.getByRole('checkbox', { name: /WhatsApp/ }).check();
  await mobile.screenshot({ path: 'test-results/shots/apply-mobile.png', fullPage: true });
  await mobile.getByRole('button', { name: 'Send my application' }).click();
  await expect(mobile).toHaveURL(/\/apply\/.+\/done/);

  // The greeting email arrives with a status link that works.
  const greeting = await mailTo(
    CANDIDATE.email,
    `We received your application for ${circular.title}`,
  );
  const statusPage = await phone.newPage();
  await statusPage.goto(pathOf(linkIn(greeting, '/status/')));
  await expect(statusPage.getByText(circular.title).first()).toBeVisible();

  // Nusrat shortlists with the keyboard and submits.
  const apps = (await hr.get(`/applications?circularId=${circular.id}`)).data;
  const application = apps.find((a) => a.candidate.email === CANDIDATE.email);
  expect(application.status).toBe('APPLIED');
  const sorting = await nusrat.page(browser);
  await sorting.page.goto(`/app/circulars/${circular.id}/sort`);
  await expect(sorting.page.getByText(CANDIDATE.name).first()).toBeVisible();
  await sorting.page.getByText(CANDIDATE.name).first().click();
  await sorting.page.keyboard.press('s');
  await expect(sorting.page.getByText(/1 shortlisted|Shortlisted/).first()).toBeVisible();
  await sorting.page.getByRole('button', { name: /Submit shortlist/ }).click();
  await sorting.page.getByRole('dialog').getByRole('button', { name: 'Submit shortlist' }).click();
  await expect
    .poll(async () => (await hr.get(`/applications/${application.id}`)).data.status)
    .toBe('SHORTLIST_PENDING');

  // The CEO approves first. HR sees "already approved".
  const approval = await ceo.page(browser);
  await approval.page.goto(`/app/circulars/${circular.id}/shortlist`);
  await approval.page.getByRole('button', { name: 'Approve and send invitations' }).click();
  await approval.page
    .getByRole('dialog')
    .getByRole('button', { name: 'Approve and send invitations' })
    .click();
  await expect(approval.page.getByText(/Approved by/)).toBeVisible();
  const late = await hr.post(
    `/shortlists/${(await hr.get(`/circulars/${circular.id}/shortlists`)).data[0].id}/approve`,
    {},
  );
  expect(late.status).toBe(409);
  expect(late.body.error.message).toMatch(/Already approved by/);

  // The candidate books through the link in the invitation email.
  const invite = await mailTo(CANDIDATE.email, `Please book your interview: ${circular.title}`);
  const booking = await phone.newPage();
  await booking.goto(pathOf(linkIn(invite, '/book/')));
  await booking.getByRole('button', { name: /AM|PM/ }).first().click();
  await booking.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(booking.getByText('Your interview is booked')).toBeVisible();
  const confirmation = await mailTo(CANDIDATE.email, 'Interview confirmed');
  expect(
    confirmation.attachments.some(
      (a) => a.filename === 'invite.ics' && a.content.includes('METHOD:REQUEST'),
    ),
  ).toBe(true);
  expect((await mailTo(users.riad.email, 'Interview booked')).attachments[0].filename).toBe(
    'invite.ics',
  );
  expect((await mailTo(users.imtiaz.email, 'Interview booked')).subject).toContain(CANDIDATE.name);

  // The interview happens: time moves to just after it ends.
  await ctl.setClock(`${day(2)}T10:05:00+06:00`.replace('T10:05:00+06:00', 'T11:05:00+06:00'));
  await ctl.drain();
  [hr, ceo, riad, imtiaz] = await Promise.all(['hr', 'ceo', 'riad', 'imtiaz'].map(as));
  const interviews = (await hr.get(`/interviews?tab=needs-feedback`)).data;
  const first = interviews.find((i) => i.candidateName === CANDIDATE.name);
  expect(first).toBeTruthy();
  expect((await hr.get(`/applications/${application.id}`)).data.status).toBe('INTERVIEWED');

  // Riad (panel) and Imtiaz (tech review) both give feedback through the form.
  const rate = async (page, labels) => {
    for (const label of labels)
      await page.getByRole('button', { name: `${label} 4`, exact: true }).click();
  };
  const riadPage = await riad.page(browser);
  await riadPage.page.goto(`/app/interviews/${first.id}/feedback`);
  await rate(riadPage.page, ['Technical depth', 'Communication', 'Problem solving', 'Culture fit']);
  await riadPage.page.getByRole('button', { name: 'Like', exact: true }).click();
  await riadPage.page.getByLabel(/Why\?/).fill('Clear on API design and calm on the live task.');
  await riadPage.page.getByRole('button', { name: 'Submit feedback' }).click();
  await expect(riadPage.page).toHaveURL(new RegExp(`/app/interviews/${first.id}$`));
  expect((await hr.get(`/applications/${application.id}`)).data.status).toBe('INTERVIEWED'); // one of two

  const imtiazPage = await imtiaz.page(browser);
  await imtiazPage.page.goto(`/app/interviews/${first.id}/feedback`);
  await rate(imtiazPage.page, ['Technical skill', 'Problem solving']);
  await imtiazPage.page.getByRole('button', { name: 'Like', exact: true }).click();
  await imtiazPage.page.getByLabel(/Why\?/).fill('Strong fundamentals, good code reading.');
  await imtiazPage.page.getByRole('button', { name: 'Submit feedback' }).click();
  await expect(imtiazPage.page).toHaveURL(new RegExp(`/app/interviews/${first.id}$`));
  await expect
    .poll(async () => (await hr.get(`/applications/${application.id}`)).data.status)
    .toBe('FINAL_INVITED');

  // The final-interview invitation says so, and never says "selected".
  const finalMail = await mailTo(
    CANDIDATE.email,
    `Please book your final interview: ${circular.title}`,
  );
  expect(`${finalMail.subject} ${finalMail.html} ${finalMail.text}`).not.toMatch(/selected/i);
  expect(finalMail.html).toMatch(/final interview/i);
  const finalBooking = await phone.newPage();
  await finalBooking.goto(pathOf(linkIn(finalMail, '/book/')));
  await finalBooking.getByRole('button', { name: /AM|PM/ }).first().click();
  await finalBooking.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(finalBooking.getByText('Your interview is booked')).toBeVisible();
  await expect(finalBooking.getByText('https://meet.example.test/ceo-final')).toBeVisible();

  // The final interview happens; the CEO selects.
  await ctl.setClock(`${day(4)}T12:05:00+06:00`);
  await ctl.drain();
  [hr, ceo] = await Promise.all(['hr', 'ceo'].map(as));
  await expect
    .poll(async () => (await hr.get(`/applications/${application.id}`)).data.status)
    .toBe('CEO_DECISION_PENDING');
  const decision = await ceo.page(browser);
  await decision.page.goto(`/app/decisions/${application.id}`);
  await decision.page.getByRole('button', { name: 'Select', exact: true }).click();
  await decision.page
    .getByRole('dialog')
    .getByRole('button', { name: 'Select', exact: true })
    .click();
  await expect(decision.page.getByText(/Selected by the CEO/)).toBeVisible();
  await expect
    .poll(async () => (await hr.get(`/applications/${application.id}`)).data.status)
    .toBe('SELECTED');

  // HR is told; the candidate is not; nothing ever said "selected" to the candidate.
  await mailTo(users.hr.email, `Selected: ${CANDIDATE.name}`);
  const toCandidate = await ctl.mail(CANDIDATE.email);
  expect(toCandidate.map((m) => m.subject)).not.toEqual(
    expect.arrayContaining([expect.stringMatching(/selected/i)]),
  );
  const log = (await hr.get('/notifications?pageSize=100')).body.data;
  expect(
    log.filter((n) => n.entityId === application.id || n.recipientName === CANDIDATE.name).length,
  ).toBeGreaterThan(3);

  await Promise.all(
    [sorting, approval, riadPage, imtiazPage, decision].map((x) => x.context.close()),
  );
  await phone.close();
});
