import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const row = (over = {}) => ({
  id: 'i1',
  candidateName: 'Rakibul Hasan',
  circular: { id: 'c1', title: 'Digital Marketing Executive' },
  round: 'FIRST',
  startsAt: '2026-12-03T08:00:00.000Z',
  endsAt: '2026-12-03T09:00:00.000Z',
  mode: 'ON_SITE',
  status: 'BOOKED',
  panel: [
    { userId: 'u1', name: 'Riad Hossain', role: 'OWNER' },
    { userId: 'u2', name: 'Shahed Karim', role: 'PANEL' },
  ],
  feedback: { submitted: 1, expected: 2 },
  ...over,
});
const detail = (actions = {}, over = {}) => ({
  id: 'i1',
  round: 'FIRST',
  status: 'BOOKED',
  startsAt: '2026-12-03T08:00:00.000Z',
  endsAt: '2026-12-03T09:00:00.000Z',
  mode: 'ON_SITE',
  meetingUrl: null,
  location: { name: 'Dhanmondi office', address: 'House 12, Dhanmondi', mapUrl: null },
  cancelReason: null,
  application: {
    id: 'a1',
    status: 'INTERVIEW_BOOKED',
    candidateName: 'Rakibul Hasan',
    email: 'rakibul@example.test',
    phone: null,
    circular: { id: 'c1', title: 'Digital Marketing Executive' },
  },
  panel: [
    { userId: 'u1', name: 'Riad Hossain', role: 'OWNER', excused: false, feedbackSubmitted: true },
    { userId: 'u2', name: 'Shahed Karim', role: 'PANEL', excused: false, feedbackSubmitted: false },
  ],
  feedback: { submitted: 1, expected: 2 },
  canGiveFeedback: false,
  actions: { reschedule: true, cancel: true, noShow: true, addPanel: true, ...actions },
  ...over,
});
const base = {
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['interview.view', 'circular.view'] }) },
};

describe('interviews list', () => {
  it('lists interviews with panel initials and feedback progress; tabs change the query', async () => {
    const calls = mockApi({
      ...base,
      'GET /interviews': {
        body: {
          data: [
            row(),
            row({
              id: 'i2',
              candidateName: 'Lutfa Begum',
              status: 'NO_SHOW',
              feedback: { submitted: 0, expected: 0 },
            }),
          ],
          meta: { page: 1, pageSize: 20, total: 2 },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/interviews');
    expect(await screen.findByText('Rakibul Hasan')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 submitted')).toBeInTheDocument();
    expect(screen.getByText('None needed')).toBeInTheDocument();
    expect(screen.getByText('No-show')).toBeInTheDocument();
    expect(screen.getAllByText('RH').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('tab', { name: 'Needs feedback' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path.includes('tab=needs-feedback'))).toBe(true),
    );
  });

  it('shows an empty state', async () => {
    mockApi({
      ...base,
      'GET /interviews': { body: { data: [], meta: { page: 1, pageSize: 20, total: 0 } } },
    });
    renderApp('/app/interviews');
    expect(await screen.findByText('Nothing here')).toBeInTheDocument();
  });
});

describe('interview detail', () => {
  it('shows the panel with feedback status and the actions HR may take', async () => {
    mockApi({ ...base, 'GET /interviews/i1': { body: { data: detail() } } });
    renderApp('/app/interviews/i1');
    expect(await screen.findByText('Panel · feedback')).toBeInTheDocument();
    expect(screen.getByText('Submitted')).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    for (const name of ['Reschedule', 'Mark no-show', 'Cancel', 'Add panel member'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('hides the actions a person may not take', async () => {
    mockApi({
      ...base,
      'GET /interviews/i1': {
        body: {
          data: detail({ reschedule: false, cancel: false, noShow: false, addPanel: false }),
        },
      },
    });
    renderApp('/app/interviews/i1');
    await screen.findByText('Panel · feedback');
    for (const name of ['Reschedule', 'Mark no-show', 'Cancel', 'Add panel member'])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });

  it('cancelling needs a reason of 5+ characters', async () => {
    const calls = mockApi({
      ...base,
      'GET /interviews/i1': { body: { data: detail() } },
      'POST /interviews/i1/cancel': { body: { data: { id: 'i1', status: 'CANCELLED' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/interviews/i1');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    const confirm = await screen.findByRole('button', { name: 'Cancel interview' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'Panel unavailable');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/interviews/i1/cancel')?.body).toEqual({
        reason: 'Panel unavailable',
      }),
    );
  });

  it('reschedules by choosing a slot and giving a reason', async () => {
    const calls = mockApi({
      ...base,
      'GET /interviews/i1': { body: { data: detail() } },
      'GET /interviews/i1/slots': {
        body: {
          data: [
            {
              id: 's9',
              startsAt: '2026-12-10T05:00:00.000Z',
              endsAt: '2026-12-10T06:00:00.000Z',
              mode: 'ONLINE',
              ownerName: 'Riad Hossain',
              locationName: null,
            },
          ],
        },
      },
      'POST /interviews/i1/reschedule': { body: { data: { id: 'i9' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/interviews/i1');
    await user.click(await screen.findByRole('button', { name: 'Reschedule' }));
    await user.selectOptions(await screen.findByLabelText('New time'), 's9');
    await user.type(screen.getByLabelText('Reason'), 'Candidate asked');
    const buttons = screen.getAllByRole('button', { name: 'Reschedule' });
    await user.click(buttons.at(-1)!);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/interviews/i1/reschedule')?.body).toEqual({
        slotId: 's9',
        reason: 'Candidate asked',
      }),
    );
  });

  it('marks a no-show after confirmation', async () => {
    const calls = mockApi({
      ...base,
      'GET /interviews/i1': { body: { data: detail() } },
      'POST /interviews/i1/no-show': { body: { data: { id: 'i1', status: 'NO_SHOW' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/interviews/i1');
    await user.click(await screen.findByRole('button', { name: 'Mark no-show' }));
    const buttons = await screen.findAllByRole('button', { name: 'Mark no-show' });
    await user.click(buttons.at(-1)!);
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/interviews/i1/no-show')).toBe(true),
    );
  });
});
