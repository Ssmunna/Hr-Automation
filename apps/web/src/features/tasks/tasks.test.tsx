import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());
const as = (perms: string[]) => ({
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: perms }) },
});
const item = (id: string, title: string, over = {}) => ({
  id,
  title,
  actionUrl: `/app/circulars/${id}`,
  waitingSince: '2026-12-04T04:00:00.000Z',
  escalated: false,
  ...over,
});

describe('My tasks', () => {
  it('shows groups in the order the API gives them, with counts, waiting time and an action button', async () => {
    mockApi({
      ...as([]),
      'GET /tasks/mine': {
        body: {
          data: [
            {
              kind: 'shortlist.approve',
              label: 'Approve shortlist',
              items: [item('s1', 'Approve shortlist: Marketing')],
            },
            {
              kind: 'applications.sort',
              label: 'Sort applications',
              items: [
                item('c1', 'Sort 3 applications'),
                item('c2', 'Sort 5 applications', { escalated: true }),
              ],
            },
          ],
        },
      },
    });
    renderApp('/app');
    const first = await screen.findByRole('region', { name: 'Approve shortlist' });
    expect(within(first).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Approve shortlist · 1',
    );
    expect(within(first).getByRole('link', { name: 'Review' })).toHaveAttribute(
      'href',
      '/app/circulars/s1',
    );
    const sort = screen.getByRole('region', { name: 'Sort applications' });
    expect(within(sort).getAllByText(/Waiting/).length).toBe(2);
    expect(within(sort).getAllByText('Escalated to HR')).toHaveLength(1);
    const labels = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(labels[0]).toMatch(/Approve shortlist/);
  });

  it('an empty list says "You\'re all caught up"', async () => {
    mockApi({ ...as([]), 'GET /tasks/mine': { body: { data: [] } } });
    renderApp('/app');
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });

  it('HR also sees what other people ignored, under Escalated', async () => {
    mockApi({
      ...as(['job.monitor']),
      'GET /tasks/mine': { body: { data: [] } },
      'GET /tasks/escalated': {
        body: {
          data: [
            {
              kind: 'applications.sort',
              label: 'Sort applications',
              items: [
                item('c9', 'Sort 4 applications', { owner: 'Nusrat Jahan', escalated: true }),
              ],
            },
          ],
        },
      },
    });
    renderApp('/app');
    const esc = await screen.findByRole('region', { name: 'Escalated' });
    expect(within(esc).getByText(/Nusrat Jahan/)).toBeInTheDocument();
    expect(within(esc).getByRole('link', { name: 'Open' })).toBeInTheDocument();
  });

  it('the header chip shows the count from the count endpoint', async () => {
    mockApi({
      ...as([]),
      'GET /tasks/mine': { body: { data: [] } },
      'GET /tasks/mine/count': { body: { data: { count: 4 } } },
    });
    renderApp('/app');
    const chip = await screen.findByRole('link', { name: /My tasks/ });
    await vi.waitFor(() => expect(chip).toHaveTextContent('My tasks 4'));
  });
});

describe('audit log', () => {
  const rows = [
    {
      id: '12',
      occurredAt: '2026-12-05T04:00:00.000Z',
      actor: 'Safwana Rahman',
      onBehalfOf: 'CEO',
      action: 'ceo.decision',
      entityType: 'Application',
      entityId: 'a1',
      reason: 'CEO away',
    },
    {
      id: '11',
      occurredAt: '2026-12-05T03:00:00.000Z',
      actor: 'System',
      onBehalfOf: null,
      action: 'interview.complete',
      entityType: 'Interview',
      entityId: 'i1',
      reason: null,
    },
  ];

  it('lists entries with who, links to the record and a drawer showing a masked diff', async () => {
    mockApi({
      ...as(['audit.view']),
      'GET /audit': { body: { data: rows, meta: { next: null } } },
      'GET /audit/12': {
        body: {
          data: {
            ...rows[0],
            requestId: 'r1',
            diff: [
              { field: 'expected_salary', before: 30000, after: 35000 },
              { field: 'nid', before: '••••', after: '••••' },
            ],
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/audit');
    expect(await screen.findByText('on behalf of CEO')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Application' })).toHaveAttribute(
      'href',
      '/app/applications/a1',
    );
    expect(screen.getByText('System')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ceo.decision' }));
    expect(await screen.findByText('expected_salary')).toBeInTheDocument();
    expect(screen.getByText('35000')).toBeInTheDocument();
    expect(screen.getAllByText('••••').length).toBe(2);
    expect(screen.getByText(/Reason:/)).toBeInTheDocument();
  });

  it('filters go to the API and Load more continues after the last row', async () => {
    const calls = mockApi({
      ...as(['audit.view']),
      'GET /audit': (c: { path: string }) =>
        c.path.includes('after=')
          ? { body: { data: [rows[1]], meta: { next: null } } }
          : { body: { data: [rows[0]], meta: { next: '12' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/audit');
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('interview.complete')).toBeInTheDocument();
    expect(calls.some((c) => c.path.includes('after=12'))).toBe(true);
    await user.type(screen.getByLabelText('Action'), 'publish');
    await vi.waitFor(() => expect(calls.some((c) => c.path.includes('action=publish'))).toBe(true));
  });

  it('is not shown to people without audit.view', async () => {
    mockApi({ ...as([]) });
    renderApp('/app/audit');
    expect(await screen.findByText('You don’t have access to this page')).toBeInTheDocument();
  });
});
