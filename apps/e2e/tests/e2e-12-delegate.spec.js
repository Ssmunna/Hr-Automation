import { test, expect } from '@playwright/test';
import { applicationsOf, applyViaApi, at, ctl, publishCircular, setup, travel } from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-12 a delegate approves for the CEO during the delegation, and cannot after it ends', async ({
  browser,
}) => {
  const { users, departments, as } = await setup();
  let [hr, ceo, karim, nusrat, delegate] = await Promise.all(
    ['hr', 'ceo', 'karim', 'nusrat', 'delegate'].map(as),
  );
  const circulars = [];
  for (const n of [1, 2])
    circulars.push(
      await publishCircular(
        { karim, hr },
        {
          departmentId: departments.ENG,
          title: `Role ${n} ${RUN}`,
          sorters: [users.nusrat.id],
          interviewers: [users.riad.id],
        },
      ),
    );
  const submitted = [];
  for (const [i, c] of circulars.entries()) {
    const person = {
      name: `Delegation Candidate ${i} ${RUN}`,
      email: `deleg${i}.${RUN}@example.test`,
    };
    await applyViaApi(c.slug, person);
    const app = (await applicationsOf(hr, c.id))[person.email];
    await nusrat.put(`/circulars/${c.id}/sorting/${app.id}`, { decision: 'SHORTLIST' });
    await nusrat.post(`/circulars/${c.id}/shortlists/submit`, {});
    submitted.push((await hr.get(`/circulars/${c.id}/shortlists`)).data[0].id);
  }

  // Without a delegation the deputy cannot approve.
  expect((await delegate.post(`/shortlists/${submitted[0]}/approve`, {})).status).toBe(403);

  // The CEO delegates for the 7th to the 11th.
  const made = await ceo.post('/delegations', {
    delegateId: users.delegate.id,
    permissionKeys: ['shortlist.approve', 'selection.decide'],
    startsAt: at(0, '00:00'),
    endsAt: at(4, '00:00'),
    reason: 'CEO is travelling',
  });
  expect(made.status).toBe(201);
  delegate = await as('delegate');

  // The deputy approves one shortlist in the browser, with the banner telling them whose authority they use.
  const screen = await delegate.page(browser);
  await screen.page.clock.setFixedTime(await ctl.now()); // the browser follows the same fake time as the server
  await screen.page.goto(`/app/circulars/${circulars[0].id}/shortlist`);
  await expect(screen.page.getByText('Acting on behalf of the CEO').first()).toBeVisible();
  await screen.page.getByRole('button', { name: 'Approve and send invitations' }).click();
  await screen.page
    .getByRole('dialog')
    .getByRole('button', { name: 'Approve and send invitations' })
    .click();
  await expect(screen.page.getByText(/Approved by/)).toBeVisible();

  // The record says who really did it and for whom.
  const audit = (await hr.get(`/audit?action=shortlist.approve&entityId=${submitted[0]}`)).body
    .data[0];
  expect(audit).toMatchObject({ actor: users.delegate.name, onBehalfOf: users.ceo.name });
  const batch = (await hr.get(`/shortlists/${submitted[0]}`)).data;
  expect(batch.status).toBe('APPROVED');
  const decider = (await hr.get(`/circulars/${circulars[0].id}/shortlists`)).data[0];
  expect(decider.decidedBy).toBe(users.delegate.name);

  // After the end date the same person is refused.
  await travel(at(5, '10:00'));
  delegate = await as('delegate');
  const refused = await delegate.post(`/shortlists/${submitted[1]}/approve`, {});
  expect(refused.status).toBe(403);
  expect((await (await as('hr')).get(`/shortlists/${submitted[1]}`)).data.status).toBe('SUBMITTED');
  await screen.context.close();
});
