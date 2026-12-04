import { test, expect } from '@playwright/test';
import {
  applicationsOf,
  applyViaApi,
  at,
  BASE,
  ctl,
  publishCircular,
  setup,
  travel,
} from './helpers.js';

const RUN = Date.now().toString(36);
const WEBHOOK = {
  'content-type': 'application/json',
  'X-Telegram-Bot-Api-Secret-Token': 'e2e-telegram-secret-1234',
};

const digestsTo = async (email) => {
  await ctl.drain(); // let everything the job started finish first
  return (await ctl.mail(email, 'pending task')).length;
};

test('E2E-09 an ignored approval: one digest per working day, Telegram too, escalation on day 3, nothing on the weekend', async () => {
  const { users, departments, as } = await setup();
  const [hr, , karim, nusrat] = await Promise.all(['hr', 'ceo', 'karim', 'nusrat'].map(as));
  const circular = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Frontend Developer ${RUN}`,
      sorters: [users.nusrat.id],
    },
  );
  const person = { name: 'Reminder Candidate', email: `remind.${RUN}@example.test` };
  await applyViaApi(circular.slug, person);
  const application = (await applicationsOf(hr, circular.id))[person.email];
  expect(
    (
      await nusrat.put(`/circulars/${circular.id}/sorting/${application.id}`, {
        decision: 'SHORTLIST',
      })
    ).status,
  ).toBe(200);
  expect((await nusrat.post(`/circulars/${circular.id}/shortlists/submit`, {})).status).toBe(200); // Monday: HR and CEO now have an approval to do

  // HR connects Telegram.
  const { deepLink } = (await hr.post('/me/channels/telegram/link', {})).data;
  const res = await fetch(`${BASE}/webhooks/telegram`, {
    method: 'POST',
    headers: WEBHOOK,
    body: JSON.stringify({
      message: {
        chat: { id: 770001, type: 'private' },
        text: `/start ${deepLink.split('start=')[1]}`,
      },
    }),
  });
  expect(res.status).toBe(200);
  expect((await ctl.telegram()).some((m) => m.text.includes('Connected to SAF as'))).toBe(true);

  // Monday itself: new tasks start tomorrow, so no digest yet.
  await ctl.runJob('reminders', 'digest');
  expect(await digestsTo(users.hr.email)).toBe(0);

  // Tuesday 10:00: one digest, and running the job again changes nothing.
  await travel(at(1, '10:00'));
  await ctl.runJob('reminders', 'digest');
  await ctl.runJob('reminders', 'digest');
  expect(await digestsTo(users.hr.email)).toBe(1);
  expect(await digestsTo(users.ceo.email)).toBe(1);
  const telegram = (await ctl.telegram()).filter(
    (m) => m.chatId === '770001' && m.text.includes('Approve shortlist'),
  );
  expect(telegram).toHaveLength(1); // one message on Telegram for the linked person

  // Wednesday and Thursday: a digest each day; on Thursday (third working day) HR hears about the ignored task.
  await travel(at(2, '10:00'));
  await ctl.runJob('reminders', 'digest');
  expect(await digestsTo(users.hr.email)).toBe(2);
  expect((await ctl.mail(users.hr.email, 'Still waiting')).length).toBe(0);
  await travel(at(3, '10:00'));
  await ctl.runJob('reminders', 'digest');
  expect(await digestsTo(users.hr.email)).toBe(3);
  const escalations = await ctl.mail(users.hr.email, 'Still waiting');
  expect(escalations.length).toBeGreaterThan(0);
  const mine = (await (await as('hr')).get('/tasks/mine')).data.flatMap((g) => g.items);
  expect(mine.some((t) => t.escalated)).toBe(true);

  // Friday and Saturday are the weekend: no digest at all.
  for (const n of [4, 5]) {
    await travel(at(n, '10:00'));
    await ctl.runJob('reminders', 'digest');
  }
  expect(await digestsTo(users.hr.email)).toBe(3);
  expect(await digestsTo(users.ceo.email)).toBe(3);

  // Sunday is a working day again.
  await travel(at(6, '10:00'));
  await ctl.runJob('reminders', 'digest');
  expect(await digestsTo(users.hr.email)).toBe(4);
});
