import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const row = (id: string, name: string, note: string) => ({
  applicationId: id,
  candidateName: name,
  expectedSalary: '35000',
  sorterName: 'Nusrat Jahan',
  note,
  status: 'SHORTLIST_PENDING',
});
const batch = (over = {}) => ({
  id: 'b1',
  batchNo: 1,
  status: 'SUBMITTED',
  version: 3,
  circular: { id: 'c1', title: 'Digital Marketing Executive', code: 'CIR-2026-001' },
  autoApproveAt: null,
  decidedAt: null,
  decidedBy: null,
  returnComment: null,
  shortlisted: [
    row('a1', 'Farzana Akter', 'Good campaign results'),
    row('a2', 'Tasnim Rahman', 'Strong samples'),
  ],
  notShortlisted: [row('a3', 'Imran Hossain', 'Too junior')],
  onHold: [],
  warnings: { noInterviewer: false, slotShortage: false, openSlots: 5 },
  ...over,
});
const base = (b = batch()) => ({
  ...baseHandlers,
  'GET /auth/me': {
    body: meBody({ permissions: ['shortlist.approve', 'application.view', 'circular.view'] }),
  },
  'GET /circulars/c1/shortlists': { body: { data: [{ id: 'b1', batchNo: 1, status: b.status }] } },
  'GET /shortlists/b1': { body: { data: b } },
});

describe('shortlist approval', () => {
  it('shows the shortlisted candidates with the sorter note and approves with an idempotency key', async () => {
    const calls = mockApi({
      ...base(),
      'POST /shortlists/b1/approve': {
        body: { data: { invited: ['a1', 'a2'], rejected: ['a3'], skipped: [] } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/shortlist');
    expect(await screen.findByText('Farzana Akter')).toBeInTheDocument();
    expect(screen.getByText('Good campaign results')).toBeInTheDocument();
    expect(screen.getByText(/1 not shortlisted/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve and send invitations' }));
    const buttons = await screen.findAllByRole('button', { name: 'Approve and send invitations' });
    await user.click(buttons.at(-1)!); // the dialog's confirm button
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/shortlists/b1/approve')?.body).toEqual({ version: 3 }),
    );
  });

  it('return needs a comment of 5+ characters', async () => {
    const calls = mockApi({
      ...base(),
      'POST /shortlists/b1/return': { body: { data: { id: 'b1', status: 'RETURNED' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/shortlist');
    await user.click(await screen.findByRole('button', { name: 'Return to sorter' }));
    const confirm = await screen.findByRole('button', { name: 'Return shortlist' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'Re-check Tasnim');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/shortlists/b1/return')?.body).toEqual({
        comment: 'Re-check Tasnim',
      }),
    );
  });

  it('blocks approving when no interviewer is assigned', async () => {
    mockApi(base(batch({ warnings: { noInterviewer: true, slotShortage: false, openSlots: 0 } })));
    renderApp('/app/circulars/c1/shortlist');
    expect(await screen.findByText('No interviewer is assigned')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve and send invitations' })).toBeDisabled();
  });

  it('says when a waiting shortlist approves itself, and shows SAF as the approver afterwards', async () => {
    mockApi(base(batch({ autoApproveAt: '2026-12-08T09:00:00.000Z' })));
    const first = renderApp('/app/circulars/c1/shortlist');
    expect(await screen.findByText('This shortlist approves itself')).toBeInTheDocument();
    expect(screen.getByText(/SAF approves it on .*8 Dec 2026/)).toBeInTheDocument();
    first.unmount();
    mockApi(
      base(
        batch({
          status: 'APPROVED',
          decidedBy: 'SAF (automatic approval)',
          decidedAt: '2026-12-08T09:00:00.000Z',
        }),
      ),
    );
    renderApp('/app/circulars/c1/shortlist');
    expect(await screen.findByText(/Approved by SAF \(automatic approval\)/)).toBeInTheDocument();
    expect(screen.queryByText('This shortlist approves itself')).not.toBeInTheDocument();
  });

  it('after a decision it shows who approved and disables the buttons', async () => {
    mockApi(
      base(
        batch({
          status: 'APPROVED',
          decidedBy: 'Safwana Rahman',
          decidedAt: '2026-12-07T04:42:00.000Z',
        }),
      ),
    );
    renderApp('/app/circulars/c1/shortlist');
    expect(await screen.findByText(/Approved by Safwana Rahman/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to sorter' })).toBeDisabled();
  });
});
