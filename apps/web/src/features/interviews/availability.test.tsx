import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { dhakaToday } from '@saf/schemas';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const base = {
  ...baseHandlers,
  'GET /auth/me': {
    body: meBody({
      permissions: ['slot.manage_own'],
      roles: [{ key: 'INTERVIEWER', departmentId: null }],
    }),
  },
  'GET /office-locations': {
    body: {
      data: [{ id: 1, name: 'Dhanmondi office', address: 'x', mapUrl: null, isDefault: true }],
    },
  },
};
const todayAt = (hhmm: string) => `${dhakaToday()}T${hhmm}:00+06:00`;
const slot = (over = {}) => ({
  id: 's1',
  round: 'FIRST',
  startsAt: todayAt('10:00'),
  endsAt: todayAt('10:30'),
  mode: 'ON_SITE',
  locationName: 'Dhanmondi office',
  meetingUrl: null,
  seriesId: null,
  status: 'OPEN',
  booking: null,
  ...over,
});

describe('availability calendar', () => {
  it('shows open and booked slots on the right day', async () => {
    mockApi({
      ...base,
      'GET /slots': {
        body: {
          data: [
            slot(),
            slot({
              id: 's2',
              status: 'BOOKED',
              startsAt: todayAt('14:00'),
              endsAt: todayAt('14:30'),
              booking: { candidateName: 'Imran Hossain' },
            }),
          ],
        },
      },
    });
    renderApp('/app/availability');
    expect(await screen.findByText('Open, not booked')).toBeInTheDocument();
    expect(screen.getByText('Imran Hossain')).toBeInTheDocument();
  });

  it('creates a slot and shows the overlap message without closing the drawer', async () => {
    let attempt = 0;
    const calls = mockApi({
      ...base,
      'GET /slots': { body: { data: [] } },
      'POST /slots': () => {
        attempt += 1;
        return attempt === 1
          ? {
              status: 409,
              body: {
                error: {
                  code: 'CONFLICT',
                  message: 'This overlaps the 10:00–10:30 slot',
                  details: { reason: 'SLOT_OVERLAP' },
                },
              },
            }
          : { status: 201, body: { data: [slot()] } };
      },
    });
    const user = userEvent.setup();
    renderApp('/app/availability');
    await user.click(await screen.findByRole('button', { name: /New slot/ }));
    await user.click(await screen.findByRole('button', { name: 'Create slot' }));
    expect(await screen.findByText(/This overlaps the 10:00–10:30 slot/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      startTime: '10:00',
      durationMin: 30,
      mode: 'ON_SITE',
      officeLocationId: 1,
      repeatWeeks: 0,
    });
    await user.click(screen.getByRole('button', { name: 'Create slot' }));
    await vi.waitFor(() =>
      expect(screen.queryByText('Candidates pick from your open slots')).toBeNull(),
    );
  });

  it('cancels an open slot', async () => {
    const calls = mockApi({
      ...base,
      'GET /slots': { body: { data: [slot()] } },
      'POST /slots/s1/cancel': { body: { data: { cancelled: ['s1'], skipped: [] } } },
    });
    const user = userEvent.setup();
    renderApp('/app/availability');
    await user.click(await screen.findByText('Open, not booked'));
    await user.click(await screen.findByRole('button', { name: 'Cancel slot' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/slots/s1/cancel' && c.method === 'POST')).toBe(true),
    );
  });

  it('is hidden from people without slot.manage_own', async () => {
    mockApi({ ...base, 'GET /auth/me': { body: meBody({ permissions: ['circular.view'] }) } });
    renderApp('/app/availability');
    expect(screen.queryByRole('button', { name: /New slot/ })).not.toBeInTheDocument();
    await vi.waitFor(() => expect(screen.queryByText('My availability')).not.toBeInTheDocument());
  });
});
