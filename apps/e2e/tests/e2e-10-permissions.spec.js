import { test, expect } from '@playwright/test';
import { applicationsOf, applyViaApi, publishCircular, setup } from './helpers.js';

const RUN = Date.now().toString(36);

test('E2E-10 people see only what their role and assignments allow', async ({ browser }) => {
  const { users, departments, as } = await setup();
  const [hr, karim, nusrat, mktsup, shahed] = await Promise.all(
    ['hr', 'karim', 'nusrat', 'mktsup', 'shahed'].map(as),
  );
  const a = await publishCircular(
    { karim, hr },
    {
      departmentId: departments.ENG,
      title: `Engineering A ${RUN}`,
      sorters: [users.nusrat.id],
      interviewers: [users.shahed.id],
    },
  );
  const b = await publishCircular(
    { karim, hr },
    { departmentId: departments.ENG, title: `Engineering B ${RUN}` },
  );
  const inA = { name: `Visible Person ${RUN}`, email: `visible.${RUN}@example.test` };
  const inB = { name: `Hidden Person ${RUN}`, email: `hidden.${RUN}@example.test` };
  await applyViaApi(a.slug, inA);
  await applyViaApi(b.slug, inB);
  const appA = (await applicationsOf(hr, a.id))[inA.email];
  const appB = (await applicationsOf(hr, b.id))[inB.email];

  // The Marketing supervisor cannot open an Engineering application, by API or by address.
  expect((await mktsup.get(`/applications/${appA.id}`)).status).toBe(404);
  const mkt = await mktsup.page(browser);
  await mkt.page.goto(`/app/applications/${appA.id}`);
  await expect(mkt.page.getByText(inA.name)).toHaveCount(0);
  await mkt.context.close();

  // An interviewer who has no interview with the candidate yet cannot open the application.
  expect([403, 404]).toContain((await shahed.get(`/applications/${appA.id}`)).status);

  // A CV sorter assigned to circular A finds A's candidate and cannot find B's.
  expect(
    (
      await nusrat.get(`/search?q=${encodeURIComponent(`Visible Person ${RUN}`)}`)
    ).data.candidates.map((c) => c.title),
  ).toContain(inA.name);
  expect(
    (await nusrat.get(`/search?q=${encodeURIComponent(`Hidden Person ${RUN}`)}`)).data.candidates,
  ).toEqual([]);
  expect((await nusrat.get(`/applications/${appB.id}`)).status).toBe(404);
  expect((await nusrat.get(`/circulars/${b.id}/sorting`)).status).toBe(404);

  // HR sees everything, and the audit log is for HR/CEO/Admin only.
  expect((await hr.get(`/applications/${appB.id}`)).status).toBe(200);
  expect((await hr.get('/audit')).status).toBe(200);
  expect((await nusrat.get('/audit')).status).toBe(403);
  expect((await karim.get('/audit')).status).toBe(403);
});
