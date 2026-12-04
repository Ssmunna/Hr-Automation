import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const detail = (over = {}) => ({
  id: 'a1',
  status: 'REJECTED',
  source: 'WEB_FORM',
  appliedAt: '2026-12-04T04:00:00.000Z',
  holdReason: null,
  expectedSalary: '35000',
  candidate: {
    id: 'c1',
    name: 'Farzana Akter',
    email: 'f@example.test',
    phone: null,
    fatherName: null,
    address: null,
    nid: null,
    whatsappConsent: false,
  },
  circular: {
    id: 'cir1',
    title: 'Marketing Executive',
    code: 'CIR-1',
    department: { id: 2, name: 'Marketing' },
  },
  form: { name: 'Application form', version: 1, revision: 1 },
  answers: [],
  cv: null,
  flags: [],
  allowedActions: [],
  ...over,
});
const rejection = (state: string, extra = {}) => ({
  stage: 'AFTER_INTERVIEW',
  reason: 'No reviewer liked',
  rejectedAt: '2026-12-08T04:00:00.000Z',
  email: { state, runAt: '2026-12-10T03:00:00.000Z', sentAt: null, holdReason: null, ...extra },
});
const as = (perms: string[]) => ({
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: perms }) },
  'GET /applications/a1': { body: { data: detail() } },
});
const HR = ['application.view', 'application.reject'];

describe('rejection panel on the application', () => {
  it('shows when the email is scheduled and lets HR hold it with a reason', async () => {
    const calls = mockApi({
      ...as(HR),
      'GET /applications/a1/rejection': { body: { data: rejection('SCHEDULED') } },
      'POST /applications/a1/rejection/hold': { body: { data: rejection('ON_HOLD') } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications/a1');
    expect(await screen.findByText(/Rejected · email scheduled 10 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Internal reason: No reviewer liked/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hold email' }));
    const confirm = (await screen.findAllByRole('button', { name: 'Hold email' })).at(-1)!;
    expect(confirm).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'Waiting for HR call');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/rejection/hold'))?.body).toEqual({
        reason: 'Waiting for HR call',
      }),
    );
  });

  it('a held email can be resumed or cancelled; reopen is offered until it is sent', async () => {
    const calls = mockApi({
      ...as(HR),
      'GET /applications/a1/rejection': {
        body: { data: rejection('ON_HOLD', { holdReason: 'Waiting for HR call' }) },
      },
      'POST /applications/a1/rejection/resume': { body: { data: rejection('SCHEDULED') } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications/a1');
    expect(await screen.findByText(/email on hold \(Waiting for HR call\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel email' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume email' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path.endsWith('/rejection/resume'))).toBe(true),
    );
  });

  it('after the email was sent there are no more tools', async () => {
    mockApi({
      ...as(HR),
      'GET /applications/a1/rejection': {
        body: { data: rejection('SENT', { sentAt: '2026-12-10T03:02:00.000Z' }) },
      },
    });
    renderApp('/app/applications/a1');
    expect(await screen.findByText(/Rejected · email sent 10 Dec 2026/)).toBeInTheDocument();
    for (const name of ['Hold email', 'Cancel email', 'Reopen', 'Resume email'])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });

  it('the CEO can read it but not change it, and "no email" is explained', async () => {
    mockApi({
      ...as(['application.view']),
      'GET /applications/a1/rejection': { body: { data: rejection('OFF') } },
    });
    renderApp('/app/applications/a1');
    expect(await screen.findByText(/no email \(turned off for this stage\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reopen' })).not.toBeInTheDocument();
  });

  it('offers inviting again or rejecting after a no-show, and sends the reason', async () => {
    const calls = mockApi({
      ...as(HR),
      'GET /applications/a1': {
        body: {
          data: detail({
            status: 'ON_HOLD',
            holdReason: 'No-show on 8 Dec 2026',
            allowedActions: ['reinvite', 'reject_after_interview'],
          }),
        },
      },
      'POST /applications/a1/reinvite': { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/applications/a1');
    await user.click(await screen.findByRole('button', { name: 'Invite again' }));
    await user.type(await screen.findByRole('textbox'), 'Candidate was ill');
    const confirm = (await screen.findAllByRole('button', { name: 'Invite again' })).at(-1)!;
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/applications/a1/reinvite')?.body).toEqual({
        round: 'FIRST',
        reason: 'Candidate was ill',
      }),
    );
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
  });
});
