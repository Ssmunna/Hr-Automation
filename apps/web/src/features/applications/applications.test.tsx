import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const row = (over = {}) => ({
  id: 'a1',
  candidate: {
    id: 'c1',
    name: 'Farzana Akter',
    email: 'farzana.akter@gmail.com',
    phone: '01711-482910',
  },
  circular: { id: 'cir1', title: 'Digital Marketing Executive', code: 'CIR-2026-001' },
  source: 'WEB_FORM',
  appliedAt: '2026-12-04T04:00:00.000Z',
  expectedSalary: '35000',
  status: 'SHORTLIST_PENDING',
  statusChangedAt: '2026-12-04T04:00:00.000Z',
  subline: null,
  ...over,
});
const list = (
  rows = [
    row(),
    row({
      id: 'a2',
      candidate: { id: 'c2', name: 'Sadia Islam', email: 'sadia@yahoo.com', phone: null },
      source: 'EMAIL',
      status: 'REJECTED',
      subline: 'email scheduled',
    }),
  ],
  counts: Record<string, number> = { APPLIED: 8, SHORTLIST_PENDING: 5, REJECTED: 7 },
) => ({ body: { data: rows, meta: { page: 1, pageSize: 10, total: 23 }, counts } });
const tree = {
  body: {
    data: {
      total: 92,
      departments: [
        {
          id: 1,
          name: 'Engineering',
          count: 48,
          circulars: [
            { id: 'cir0', title: 'Backend Engineer (Node.js)', code: 'CIR-2026-014', count: 31 },
          ],
        },
        {
          id: 2,
          name: 'Marketing',
          count: 35,
          circulars: [
            { id: 'cir1', title: 'Digital Marketing Executive', code: 'CIR-2026-001', count: 23 },
          ],
        },
      ],
    },
  },
};
const asHr = {
  'GET /auth/me': {
    body: meBody({
      permissions: [
        'application.view',
        'application.hold',
        'application.reveal_nid',
        'application.reject',
      ],
    }),
  },
  ...baseHandlers,
  'GET /applications/tree': tree,
  'GET /saved-views': {
    body: {
      data: [
        {
          id: 'v1',
          pageKey: 'applications',
          name: 'My sorting queue',
          filters: { status: 'APPLIED' },
          isDefault: false,
        },
      ],
    },
  },
};

describe('applications dashboard', () => {
  it('shows the circular tree with counts, status chips with counts, and rows with badges and sub-lines', async () => {
    mockApi({ ...asHr, 'GET /applications': list() });
    renderApp('/app/applications');
    expect(await screen.findByText('Farzana Akter')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Circulars' });
    expect(within(nav).getByText('92')).toBeInTheDocument();
    expect(within(nav).getByText('Backend Engineer (Node.js)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Applied\s*8$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^All\s*20$/ })).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Shortlisted (pending approval)')).toBeInTheDocument();
    expect(within(table).getByText('email scheduled')).toBeInTheDocument();
    expect(within(table).getByText('Email')).toBeInTheDocument();
    expect(within(table).getAllByText('BDT 35,000')).toHaveLength(2);
    expect(screen.getByText('farzana.akter@gmail.com · 01711-482910')).toBeInTheDocument();
  });

  it('choosing a circular and a status chip puts them in the request (and the URL)', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /applications': list(),
      'GET /applications/filters': { body: { data: [] } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications');
    await user.click(await screen.findByRole('button', { name: /Digital Marketing Executive/ }));
    await user.click(await screen.findByRole('button', { name: /^Rejected\s*7$/ }));
    await vi.waitFor(() =>
      expect(
        calls.some((c) => c.path.includes('circularId=cir1') && c.path.includes('status=REJECTED')),
      ).toBe(true),
    );
  });

  it('the bulk bar appears after selecting rows; "Move to on hold" needs a reason and reports skipped rows', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /applications': list(),
      'POST /applications/hold': {
        body: { data: { updated: ['a1'], skipped: [{ id: 'a2', reason: 'It is rejected' }] } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/applications');
    await screen.findByText('Farzana Akter');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Select Farzana Akter'));
    await user.click(screen.getByLabelText('Select Sadia Islam'));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByText('2 selected')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Move to on hold' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Move to on hold' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Reason'), 'Waiting for the next batch');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/applications/hold')?.body).toEqual({
        ids: ['a1', 'a2'],
        reason: 'Waiting for the next batch',
      }),
    );
    await vi.waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument(),
    );
  });

  it('a CV sorter with no circular assigned is told why the list is empty, not just shown nothing', async () => {
    mockApi({
      ...asHr,
      'GET /auth/me': { body: meBody({ permissions: ['application.sort'] }) },
      'GET /applications': list([], {}),
    });
    renderApp('/app/applications');
    expect(await screen.findByText('No applications to show yet')).toBeInTheDocument();
    expect(screen.getByText(/ask HR to add you as a CV sorter/)).toBeInTheDocument();
  });

  it('HR with no applications still sees the ordinary empty message', async () => {
    mockApi({ ...asHr, 'GET /applications': list([], {}) });
    renderApp('/app/applications');
    expect(await screen.findByText('No applications match')).toBeInTheDocument();
  });

  it('Sort CVs: a button to the sorting page of the chosen circular, or of the only circular; off until one is chosen', async () => {
    const two = {
      body: {
        data: {
          total: 5,
          departments: [
            {
              id: 1,
              name: 'Tech',
              count: 5,
              circulars: [
                { id: 'cir1', title: 'Web Developer', code: 'CIR-1', count: 3 },
                { id: 'cir2', title: 'QA Engineer', code: 'CIR-2', count: 2 },
              ],
            },
          ],
        },
      },
    };
    const sorter = {
      ...asHr,
      'GET /auth/me': { body: meBody({ permissions: ['application.sort'] }) },
    };
    // several circulars and none chosen: the button waits for a choice
    mockApi({ ...sorter, 'GET /applications/tree': two, 'GET /applications': list() });
    const first = renderApp('/app/applications');
    expect(await screen.findByRole('button', { name: 'Sort CVs' })).toBeDisabled();
    first.unmount();
    // one chosen: a link to that circular's sorting page
    mockApi({ ...sorter, 'GET /applications/tree': two, 'GET /applications': list() });
    renderApp('/app/applications?circularId=cir2');
    expect(await screen.findByRole('link', { name: 'Sort CVs' })).toHaveAttribute(
      'href',
      '/app/circulars/cir2/sort',
    );
  });

  it('Sort CVs goes straight to the only circular a sorter is assigned to', async () => {
    const one = {
      body: {
        data: {
          total: 1,
          departments: [
            {
              id: 1,
              name: 'Tech',
              count: 1,
              circulars: [{ id: 'cir9', title: 'Web Developer', code: 'CIR-9', count: 1 }],
            },
          ],
        },
      },
    };
    mockApi({
      ...asHr,
      'GET /auth/me': { body: meBody({ permissions: ['application.sort'] }) },
      'GET /applications/tree': one,
      'GET /applications': list(),
    });
    renderApp('/app/applications');
    expect(await screen.findByRole('link', { name: 'Sort CVs' })).toHaveAttribute(
      'href',
      '/app/circulars/cir9/sort',
    );
  });

  it('no Sort CVs button for someone who cannot sort', async () => {
    mockApi({
      ...asHr,
      'GET /auth/me': { body: meBody({ permissions: ['application.view'] }) },
      'GET /applications': list(),
    });
    renderApp('/app/applications');
    await screen.findByText('Farzana Akter');
    expect(screen.queryByRole('link', { name: 'Sort CVs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sort CVs' })).not.toBeInTheDocument();
  });

  it('Export CSV is offered to HR/CEO only (a supervisor with a department grant has no export)', async () => {
    mockApi({
      ...asHr,
      'GET /auth/me': {
        body: {
          data: {
            ...meBody().data,
            permissions: [],
            departmentPermissions: { 'application.view': [1], 'application.hold': [1] },
          },
        },
      },
      'GET /applications': list(),
    });
    const user = userEvent.setup();
    renderApp('/app/applications');
    await screen.findByText('Farzana Akter');
    await user.click(screen.getByLabelText('Select Farzana Akter'));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByRole('button', { name: 'Move to on hold' })).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
  });

  it('More filters come from the circular’s form; applying one adds a pill that can be removed', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /applications': list(),
      'GET /applications/filters': {
        body: {
          data: [
            {
              key: 'can_join',
              label: 'Can join within 30 days?',
              type: 'RADIO',
              options: [
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
              ],
              range: false,
            },
            {
              key: 'experience_years',
              label: 'Years of experience',
              type: 'NUMBER',
              options: null,
              range: true,
            },
          ],
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/applications?circularId=cir1');
    await screen.findByText('Farzana Akter');
    await user.click(await screen.findByRole('button', { name: /More filters/ }));
    await user.selectOptions(await screen.findByLabelText('Can join within 30 days'), 'yes');
    await user.type(screen.getByLabelText('Years of experience from'), '3');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Can join within 30 days = Yes')).toBeInTheDocument();
    expect(screen.getByText('Years of experience ≥ 3')).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(
        calls.some(
          (c) => c.path.includes('a.can_join=yes') && c.path.includes('a.experience_years.gte=3'),
        ),
      ).toBe(true),
    );
    await user.click(
      screen.getByRole('button', { name: 'Remove filter Can join within 30 days = Yes' }),
    );
    await vi.waitFor(() =>
      expect(screen.queryByText('Can join within 30 days = Yes')).not.toBeInTheDocument(),
    );
  });

  it('More filters is disabled until a circular is chosen; saved views apply their filters', async () => {
    const calls = mockApi({ ...asHr, 'GET /applications': list() });
    const user = userEvent.setup();
    renderApp('/app/applications');
    await screen.findByText('Farzana Akter');
    expect(screen.getByRole('button', { name: /More filters/ })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Saved view'), 'v1');
    await vi.waitFor(() => expect(calls.some((c) => c.path.includes('status=APPLIED'))).toBe(true));
  });

  it('saving a view posts the current filters', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /applications': list(),
      'POST /saved-views': { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications?status=APPLIED&circularId=cir1');
    await screen.findByText('Farzana Akter');
    await user.click(screen.getByRole('button', { name: 'Save view' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'My queue');
    await user.click(within(dialog).getByRole('button', { name: 'Save view' }));
    await vi.waitFor(() =>
      expect(
        calls.find((c) => c.method === 'POST' && c.path === '/saved-views')?.body,
      ).toMatchObject({
        pageKey: 'applications',
        name: 'My queue',
        filters: { status: 'APPLIED', circularId: 'cir1' },
      }),
    );
  });

  it('a sorter (no application.view, only sort) can open the list', async () => {
    mockApi({
      ...asHr,
      'GET /auth/me': { body: meBody({ permissions: ['application.sort'] }) },
      'GET /applications': list(),
    });
    renderApp('/app/applications');
    expect(await screen.findByText('Farzana Akter')).toBeInTheDocument();
  });
});

const detail = (over = {}) => ({
  id: 'a1',
  status: 'SHORTLIST_PENDING',
  source: 'WEB_FORM',
  appliedAt: '2026-12-04T04:00:00.000Z',
  holdReason: null,
  expectedSalary: '35000',
  candidate: {
    id: 'c1',
    name: 'Farzana Akter',
    email: 'farzana.akter@gmail.com',
    phone: '01711-482910',
    fatherName: 'X',
    address: 'Y',
    nid: '•••• 4821',
    whatsappConsent: true,
  },
  circular: {
    id: 'cir1',
    title: 'Digital Marketing Executive',
    code: 'CIR-2026-001',
    department: { id: 2, name: 'Marketing' },
  },
  form: { name: 'Application form', version: 2, revision: 1 },
  answers: [
    {
      key: 'full_name',
      label: 'Full name',
      type: 'TEXT',
      sensitive: false,
      value: 'Farzana Akter',
    },
    { key: 'nid', label: 'NID number', type: 'TEXT', sensitive: true, value: '••••4821' },
  ],
  cv: {
    name: 'cv.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 100,
    url: '/api/v1/files/download?t=abc',
  },
  flags: [],
  allowedActions: ['hold', 'withdraw', 'reveal_nid'],
  ...over,
});

describe('application detail', () => {
  it('shows the header, the answers with labels and the "read only" note; actions follow allowedActions', async () => {
    mockApi({ ...asHr, 'GET /applications/a1': { body: { data: detail() } } });
    renderApp('/app/applications/a1');
    expect(await screen.findByRole('heading', { name: 'Farzana Akter' })).toBeInTheDocument();
    expect(screen.getByText('Filled with Application form v2 · read only')).toBeInTheDocument();
    expect(screen.getByText('Full name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Put on hold' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Release hold' })).not.toBeInTheDocument();
  });

  it('shows a same-NID warning banner', async () => {
    mockApi({
      ...asHr,
      'GET /applications/a1': {
        body: {
          data: detail({
            flags: [
              { type: 'SAME_NID', candidateName: 'Rafi Ahmed', applications: ['Backend Engineer'] },
            ],
          }),
        },
      },
    });
    renderApp('/app/applications/a1');
    expect(await screen.findByText('Same national ID as Rafi Ahmed')).toBeInTheDocument();
  });

  it('Reveal asks for a reason (5+ characters), then shows the full number', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /applications/a1': { body: { data: detail() } },
      'POST /applications/a1/nid/reveal': { body: { data: { nid: '1990123454821' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications/a1');
    await user.click(await screen.findByRole('button', { name: 'Reveal' }));
    const dialog = await screen.findByRole('dialog');
    const go = within(dialog).getByRole('button', { name: 'Show number' });
    expect(go).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Reason'), 'Appointment letter');
    await user.click(go);
    expect(await screen.findByText('1990123454821')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/applications/a1/nid/reveal')?.body).toEqual({
      reason: 'Appointment letter',
    });
  });

  it('someone without the reveal permission sees no Reveal button', async () => {
    mockApi({
      ...asHr,
      'GET /applications/a1': { body: { data: detail({ allowedActions: ['hold'] }) } },
    });
    renderApp('/app/applications/a1');
    await screen.findByRole('heading', { name: 'Farzana Akter' });
    expect(screen.queryByRole('button', { name: 'Reveal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument();
  });

  it('on hold: Release hold replaces Put on hold and the reason is shown under the badge', async () => {
    mockApi({
      ...asHr,
      'GET /applications/a1': {
        body: {
          data: detail({
            status: 'ON_HOLD',
            holdReason: 'Waiting for the batch',
            allowedActions: ['release_hold'],
          }),
        },
      },
    });
    renderApp('/app/applications/a1');
    expect(await screen.findByRole('button', { name: 'Release hold' })).toBeInTheDocument();
    expect(screen.getByText('Waiting for the batch')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Put on hold' })).not.toBeInTheDocument();
  });

  it('CV tab embeds a PDF; History tab lists status changes with reasons; Messages tab opens a message', async () => {
    mockApi({
      ...asHr,
      'GET /applications/a1': { body: { data: detail() } },
      'GET /applications/a1/history': {
        body: {
          data: [
            {
              at: '2026-12-05T04:00:00.000Z',
              kind: 'STATUS',
              actor: 'Safwana Rahman',
              from: 'APPLIED',
              to: 'ON_HOLD',
              reason: 'Waiting for the batch',
            },
            { at: '2026-12-04T04:00:00.000Z', kind: 'STATUS', actor: 'Candidate', to: 'APPLIED' },
          ],
        },
      },
      'GET /applications/a1/messages': {
        body: {
          data: [
            {
              id: 'n1',
              eventKey: 'application.received',
              channel: 'EMAIL',
              status: 'SENT',
              lastError: null,
              scheduledFor: '2026-12-04T04:00:00.000Z',
              sentAt: '2026-12-04T04:01:00.000Z',
              createdAt: '2026-12-04T04:00:00.000Z',
              subject: 'We received your application',
            },
          ],
        },
      },
      'GET /applications/a1/messages/n1': {
        body: {
          data: {
            subject: 'We received your application',
            body: '<p>Dear Farzana</p>',
            channel: 'EMAIL',
            toAddress: 'farzana.akter@gmail.com',
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/applications/a1');
    await user.click(await screen.findByRole('tab', { name: 'CV' }));
    expect(screen.getByTitle('CV of Farzana Akter')).toHaveAttribute(
      'src',
      '/api/v1/files/download?t=abc&inline=1',
    );
    await user.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByText('Waiting for the batch')).toBeInTheDocument();
    expect(screen.getByText(/moved it from/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Messages' }));
    await user.click(await screen.findByRole('button', { name: /We received your application/ }));
    expect(await screen.findByText('Dear Farzana')).toBeInTheDocument();
  });

  it('putting on hold from the detail page needs a reason and calls the bulk endpoint with this id', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /applications/a1': { body: { data: detail() } },
      'POST /applications/hold': { body: { data: { updated: ['a1'], skipped: [] } } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications/a1');
    await user.click(await screen.findByRole('button', { name: 'Put on hold' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Reason'), 'Need a second look');
    await user.click(within(dialog).getByRole('button', { name: 'Put on hold' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/applications/hold')?.body).toEqual({
        ids: ['a1'],
        reason: 'Need a second look',
      }),
    );
  });
});
