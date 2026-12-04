import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const field = (key: string, label: string, type: string, extra = {}) => ({
  key,
  label,
  type,
  required: true,
  systemKey: null,
  config: {},
  ...extra,
});
const form = {
  versionId: 'v1',
  role: 'OWNER',
  candidate: { name: 'Rakibul Hasan' },
  circular: { id: 'c1', title: 'Digital Marketing Executive' },
  snapshot: {
    fields: [
      field('verdict', 'Verdict', 'RADIO', { systemKey: 'feedback.verdict' }),
      field('technical_depth', 'Technical depth', 'RATING', { config: { scale: 5 } }),
      field('communication', 'Communication', 'RATING', { config: { scale: 5 } }),
      field('comments', 'Why?', 'TEXTAREA', {
        systemKey: 'feedback.reasoning',
        config: { minLength: 10 },
      }),
    ],
  },
};
const base = {
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['interview.feedback', 'interview.view'] }) },
};

describe('feedback form', () => {
  it('checks every rating, the verdict and the reason before sending', async () => {
    const calls = mockApi({
      ...base,
      'GET /interviews/i1/feedback/form': { body: { data: form } },
      'POST /interviews/i1/feedback': { status: 201, body: { data: { routing: null } } },
      'GET /interviews/i1': { status: 404, body: { error: { code: 'NOT_FOUND', message: 'x' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/interviews/i1/feedback');
    expect(await screen.findByText('Rate each one from 1 to 5')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit feedback' }));
    expect(await screen.findByText('Choose Like or Don’t like')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Technical depth 4' }));
    await user.click(screen.getByRole('button', { name: 'Communication 5' }));
    await user.click(screen.getByRole('button', { name: 'Like' }));
    await user.type(screen.getByLabelText(/Why\?/), 'short');
    await user.click(screen.getByRole('button', { name: 'Submit feedback' }));
    expect(await screen.findByText('Write at least 10 characters')).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Why\?/));
    await user.type(screen.getByLabelText(/Why\?/), 'Clear, structured answers.');
    await user.click(screen.getByRole('button', { name: 'Submit feedback' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        versionId: 'v1',
        answers: {
          technical_depth: 4,
          communication: 5,
          verdict: 'like',
          comments: 'Clear, structured answers.',
        },
      }),
    );
  });

  it('explains when feedback is not open yet', async () => {
    mockApi({
      ...base,
      'GET /interviews/i1/feedback/form': {
        status: 409,
        body: {
          error: {
            code: 'INVALID_STATE',
            message: 'Feedback opens once the interview has started',
          },
        },
      },
    });
    renderApp('/app/interviews/i1/feedback');
    expect(
      await screen.findByText('Feedback opens once the interview has started'),
    ).toBeInTheDocument();
  });
});

const detail = (over = {}, actions = {}) => ({
  id: 'i1',
  round: 'FIRST',
  status: 'COMPLETED',
  startsAt: '2026-12-03T08:00:00.000Z',
  endsAt: '2026-12-03T09:00:00.000Z',
  mode: 'ON_SITE',
  meetingUrl: null,
  location: null,
  cancelReason: null,
  application: {
    id: 'a1',
    status: 'INTERVIEWED',
    candidateName: 'Rakibul Hasan',
    email: 'r@example.test',
    phone: null,
    circular: { id: 'c1', title: 'Digital Marketing Executive' },
  },
  panel: [
    { userId: 'u1', name: 'Riad Hossain', role: 'OWNER', excused: false, feedbackSubmitted: true },
    { userId: 'u2', name: 'Shahed Karim', role: 'PANEL', excused: false, feedbackSubmitted: false },
  ],
  feedback: { submitted: 1, expected: 2 },
  routing: null,
  canGiveFeedback: false,
  actions: {
    reschedule: false,
    cancel: false,
    noShow: false,
    addPanel: false,
    manageFeedback: true,
    ...actions,
  },
  ...over,
});
const feedbackItems = [
  {
    id: 'f1',
    reviewer: { id: 'u1', name: 'Riad Hossain' },
    role: 'OWNER',
    verdict: 'LIKE',
    reasoning: 'Strong on campaign planning.',
    submittedAt: '2026-12-03T09:30:00.000Z',
    answers: [{ label: 'Communication', type: 'RATING', value: 5 }],
  },
];

describe('interview detail: feedback and routing', () => {
  it('shows the feedback cards and the routing banner', async () => {
    mockApi({
      ...base,
      'GET /interviews/i1': {
        body: {
          data: detail({
            routing: {
              outcome: 'SOME_LIKE',
              routedAt: '2026-12-03T10:00:00.000Z',
              rejectionEmailAt: null,
            },
          }),
        },
      },
      'GET /interviews/i1/feedback': { body: { data: { items: feedbackItems } } },
    });
    renderApp('/app/interviews/i1');
    const section = await screen.findByRole('region', { name: 'Feedback' });
    expect(within(section).getByText('Strong on campaign planning.')).toBeInTheDocument();
    expect(within(section).getByText('5/5')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 liked → waiting for the CEO to choose')).toBeInTheDocument();
  });

  it('shows the scheduled rejection time when nobody liked', async () => {
    mockApi({
      ...base,
      'GET /interviews/i1': {
        body: {
          data: detail({
            routing: {
              outcome: 'NONE_LIKE',
              routedAt: '2026-12-03T10:00:00.000Z',
              rejectionEmailAt: '2026-12-11T08:15:00.000Z',
            },
          }),
        },
      },
      'GET /interviews/i1/feedback': {
        status: 403,
        body: { error: { code: 'FORBIDDEN', message: 'no' } },
      },
    });
    renderApp('/app/interviews/i1');
    expect(
      await screen.findByText(/No reviewer liked → rejection email scheduled 11 Dec 2026/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Feedback' })).not.toBeInTheDocument();
  });

  it('HR can excuse a waiting reviewer and reopen a submitted one, each with a reason', async () => {
    const calls = mockApi({
      ...base,
      'GET /interviews/i1': { body: { data: detail() } },
      'GET /interviews/i1/feedback': { body: { data: { items: feedbackItems } } },
      'POST /interviews/i1/panel/u2/excuse': { body: { data: { routing: null } } },
      'POST /interviews/i1/feedback/u1/reopen': { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/app/interviews/i1');
    await user.click(await screen.findByRole('button', { name: 'Excuse' }));
    const confirm = await screen
      .findByRole('button', { name: 'Excuse', hidden: false })
      .catch(() => null);
    void confirm;
    await user.type(screen.getByRole('textbox'), 'On leave this week');
    const buttons = screen.getAllByRole('button', { name: 'Excuse' });
    await user.click(buttons.at(-1)!);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/interviews/i1/panel/u2/excuse')?.body).toEqual({
        reason: 'On leave this week',
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Reopen' }));
    await user.type(screen.getByRole('textbox'), 'Pressed the wrong button');
    const reopen = screen.getAllByRole('button', { name: 'Reopen feedback' });
    await user.click(reopen.at(-1)!);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/interviews/i1/feedback/u1/reopen')?.body).toEqual({
        reason: 'Pressed the wrong button',
      }),
    );
  });
});
