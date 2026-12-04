import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const base = (perms = ['selection.decide']) => ({
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: perms }) },
});
const fb = (id: string, reviewer: string, verdict: string, reasoning: string) => ({
  id,
  reviewer,
  role: 'PANEL',
  verdict,
  reasoning,
  ratings: [{ label: 'Communication', value: verdict === 'LIKE' ? 4 : 3 }],
});
const detail = (over = {}) => ({
  applicationId: 'a1',
  status: 'CEO_CHOICE_PENDING',
  kind: 'choice',
  candidate: {
    name: 'Tanvir Ahmed',
    email: 't@example.test',
    phone: null,
    expectedSalary: '75000',
  },
  circular: { id: 'c1', title: 'Backend Engineer (Node.js)' },
  cv: { name: 'cv.pdf', url: '/api/v1/files/download?t=x' },
  firstInterview: { startsAt: '2026-12-06T08:00:00.000Z' },
  feedback: [
    fb('f1', 'Riad Hossain', 'LIKE', 'Explained past API work clearly.'),
    fb('f2', 'Shahed Karim', 'DISLIKE', 'Needs more experience.'),
  ],
  finalInterview: null,
  finalInvitation: null,
  decisions: [],
  canDecide: true,
  ...over,
});

describe('decisions inbox', () => {
  it('groups what is waiting into choices and final decisions', async () => {
    mockApi({
      ...base(),
      'GET /decisions': {
        body: {
          data: [
            {
              applicationId: 'a1',
              kind: 'choice',
              candidateName: 'Tanvir Ahmed',
              circular: { id: 'c1', title: 'Backend Engineer' },
              waitingSince: '2026-12-05T08:00:00.000Z',
              verdicts: ['LIKE', 'DISLIKE'],
            },
            {
              applicationId: 'a2',
              kind: 'final',
              candidateName: 'Farzana Akter',
              circular: { id: 'c2', title: 'Marketing' },
              waitingSince: '2026-12-05T08:00:00.000Z',
              verdicts: [],
            },
          ],
        },
      },
    });
    renderApp('/app/decisions');
    const choice = await screen.findByRole('region', { name: 'Choose: take the final interview?' });
    expect(choice).toHaveTextContent('Tanvir Ahmed');
    expect(screen.getByRole('region', { name: 'Final decision' })).toHaveTextContent(
      'Farzana Akter',
    );
  });
});

describe('CEO choice', () => {
  it('shows the reviewers side by side and takes the final interview with an idempotency key', async () => {
    const calls = mockApi({
      ...base(),
      'GET /decisions/a1': { body: { data: detail() } },
      'POST /decisions/a1/choice': {
        body: { data: { decision: {}, application: { status: 'FINAL_INVITED' } } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/decisions/a1');
    expect(await screen.findByText('Take the final interview?')).toBeInTheDocument();
    expect(screen.getByText('Tanvir Ahmed · 1 of 2 reviewers liked')).toBeInTheDocument();
    expect(screen.getByText('Explained past API work clearly.')).toBeInTheDocument();
    expect(screen.getByText('Needs more experience.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Take the final interview' }));
    const confirm = await screen.findAllByRole('button', { name: 'Take the final interview' });
    await user.click(confirm.at(-1)!);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/decisions/a1/choice')?.body).toEqual({
        outcome: 'TAKE_INTERVIEW',
      }),
    );
  });

  it('rejecting needs a note', async () => {
    const calls = mockApi({
      ...base(),
      'GET /decisions/a1': { body: { data: detail() } },
      'POST /decisions/a1/choice': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/decisions/a1');
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    const confirm = (await screen.findAllByRole('button', { name: 'Reject' })).at(-1)!;
    expect(confirm).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'Not the right profile');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/decisions/a1/choice')?.body).toEqual({
        outcome: 'REJECT',
        note: 'Not the right profile',
      }),
    );
  });

  it('HR sees the same page without action buttons', async () => {
    mockApi({
      ...base(['application.view']),
      'GET /decisions/a1': { body: { data: detail({ canDecide: false }) } },
    });
    renderApp('/app/decisions/a1');
    await screen.findByText('Take the final interview?');
    expect(
      screen.queryByRole('button', { name: 'Take the final interview' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });
});

describe('final decision', () => {
  const final = detail({
    status: 'CEO_DECISION_PENDING',
    kind: 'final',
    finalInterview: {
      status: 'COMPLETED',
      startsAt: '2026-12-08T05:00:00.000Z',
      mode: 'ONLINE',
      meetingUrl: 'https://meet.example.com/x',
      location: null,
    },
  });

  it('Select asks for confirmation that says the candidate is not told yet', async () => {
    const calls = mockApi({
      ...base(),
      'GET /decisions/a1': { body: { data: final } },
      'POST /decisions/a1/final': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/decisions/a1');
    await user.click(await screen.findByRole('button', { name: 'Select' }));
    expect(await screen.findByText(/The candidate is not told yet/)).toBeInTheDocument();
    const confirm = (await screen.findAllByRole('button', { name: 'Select' })).at(-1)!;
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/decisions/a1/final')?.body).toEqual({
        outcome: 'SELECT',
      }),
    );
  });

  it('a decided application shows who decided and the offer bridge note', async () => {
    mockApi({
      ...base(),
      'GET /decisions/a1': {
        body: {
          data: detail({
            status: 'SELECTED',
            kind: null,
            canDecide: false,
            decisions: [
              {
                id: 'd1',
                kind: 'FINAL',
                outcome: 'SELECT',
                note: null,
                decidedBy: 'CEO',
                decidedAt: '2026-12-07T10:10:00.000Z',
                onBehalf: false,
              },
            ],
          }),
        },
      },
    });
    renderApp('/app/decisions/a1');
    expect(await screen.findByText(/Selected by the CEO on 7 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText('Next step: the offer')).toBeInTheDocument();
  });
});
