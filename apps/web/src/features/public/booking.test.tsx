import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const TOKEN = 'a'.repeat(32);
const slot = (id: string, iso: string) => ({
  id,
  startsAt: iso,
  endsAt: new Date(new Date(iso).getTime() + 3600_000).toISOString(),
  mode: 'ON_SITE',
  locationName: 'Dhanmondi office',
  locationAddress: 'House 12, Road 5, Dhanmondi, Dhaka 1205',
  mapUrl: 'https://maps.example/x',
});
const view = (over = {}) => ({
  candidateName: 'Rafi Ahmed',
  circularTitle: 'Backend Engineer (Node.js)',
  round: 'FIRST',
  expiresAt: '2026-12-20T00:00:00.000Z',
  booking: null,
  canChange: false,
  changeCutoffHours: 12,
  contact: { email: 'jobs@secondsource.com.bd' },
  slots: [slot('s1', '2026-12-10T04:00:00.000Z'), slot('s2', '2026-12-10T05:00:00.000Z')],
  ...over,
});
const booking = {
  interviewId: 'i1',
  startsAt: '2026-12-10T05:00:00.000Z',
  endsAt: '2026-12-10T06:00:00.000Z',
  mode: 'ON_SITE',
  locationName: 'Dhanmondi office',
  locationAddress: 'House 12, Road 5, Dhanmondi, Dhaka 1205',
  mapUrl: 'https://maps.example/x',
  meetingUrl: null,
};

describe('candidate booking page', () => {
  it('groups slots by day in Dhaka time and books the chosen one', async () => {
    const calls = mockApi({
      [`GET /public/book/${TOKEN}`]: { body: { data: view() } },
      [`POST /public/book/${TOKEN}`]: { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp(`/book/${TOKEN}`);
    expect(await screen.findByText('Pick a time for your interview')).toBeInTheDocument();
    expect(screen.getByText(/Thu,? 10 Dec/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '11:00 AM' }));
    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ slotId: 's2' }),
    );
  });

  it('shows fresh slots and a notice when the slot was just taken', async () => {
    mockApi({
      [`GET /public/book/${TOKEN}`]: { body: { data: view() } },
      [`POST /public/book/${TOKEN}`]: {
        status: 409,
        body: {
          error: {
            code: 'CONFLICT',
            message: 'That time was just taken',
            details: { reason: 'SLOT_TAKEN', slots: [slot('s1', '2026-12-10T04:00:00.000Z')] },
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp(`/book/${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: '11:00 AM' }));
    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
    expect(await screen.findByText('That time was just taken')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '11:00 AM' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '10:00 AM' })).toBeInTheDocument();
  });

  it('says so when no times are free', async () => {
    mockApi({ [`GET /public/book/${TOKEN}`]: { body: { data: view({ slots: [] }) } } });
    renderApp(`/book/${TOKEN}`);
    expect(await screen.findByText('No times are free right now')).toBeInTheDocument();
  });

  it('shows the confirmation with calendar and change link once booked', async () => {
    mockApi({
      [`GET /public/book/${TOKEN}`]: { body: { data: view({ booking, canChange: true }) } },
    });
    renderApp(`/book/${TOKEN}`);
    expect(await screen.findByText('Your interview is booked')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add to calendar (.ics)' })).toHaveAttribute(
      'href',
      `/api/v1/public/book/${TOKEN}/ics`,
    );
    expect(screen.getByRole('link', { name: 'Reschedule or cancel' })).toBeInTheDocument();
  });

  it('an invalid link shows a friendly page', async () => {
    mockApi({
      [`GET /public/book/${TOKEN}`]: {
        status: 410,
        body: { error: { code: 'TOKEN_INVALID', message: 'This link is not valid any more' } },
      },
    });
    renderApp(`/book/${TOKEN}`);
    expect(await screen.findByText('This link is not valid any more')).toBeInTheDocument();
  });
});

describe('manage booking page', () => {
  it('cancels with a reason', async () => {
    const calls = mockApi({
      [`GET /public/book/${TOKEN}`]: { body: { data: view({ booking, canChange: true }) } },
      [`POST /public/book/${TOKEN}/cancel`]: { body: { data: { cancelled: true } } },
    });
    const user = userEvent.setup();
    renderApp(`/book/${TOKEN}/manage`);
    await user.click(await screen.findByLabelText('Cancel my interview'));
    await user.selectOptions(screen.getByLabelText('Reason'), 'I found another job');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Your interview is cancelled')).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({
      reason: 'I found another job',
    });
  });

  it('reschedules by picking another time', async () => {
    const calls = mockApi({
      [`GET /public/book/${TOKEN}`]: { body: { data: view({ booking, canChange: true }) } },
      [`POST /public/book/${TOKEN}/reschedule`]: { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp(`/book/${TOKEN}/manage`);
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: '10:00 AM' }));
    await user.click(screen.getByRole('button', { name: 'Confirm new time' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/reschedule'))?.body).toEqual({ slotId: 's1' }),
    );
  });

  it('after the cutoff it asks the candidate to contact HR', async () => {
    mockApi({
      [`GET /public/book/${TOKEN}`]: { body: { data: view({ booking, canChange: false }) } },
    });
    renderApp(`/book/${TOKEN}/manage`);
    expect(await screen.findByText('Changes are closed')).toBeInTheDocument();
    expect(screen.getByText(/jobs@secondsource.com.bd/)).toBeInTheDocument();
  });
});
