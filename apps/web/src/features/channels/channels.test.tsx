import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());
const base = { ...baseHandlers, 'GET /auth/me': { body: meBody({ permissions: [] }) } };
const channels = (telegram: object) => ({
  body: { data: { telegram: { available: true, connected: false, disabled: false, ...telegram } } },
});

describe('notification channels', () => {
  it('connects Telegram: shows the button and the QR code, and flips to Connected by itself', async () => {
    let connected = false;
    const calls = mockApi({
      ...base,
      'GET /me/channels': () => channels({ connected }),
      'POST /me/channels/telegram/link': {
        status: 201,
        body: {
          data: {
            deepLink: 'https://t.me/saf_bot?start=abc',
            expiresAt: '2026-12-07T04:15:00.000Z',
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/me/channels');
    expect(await screen.findByText('Not connected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Connect Telegram' }));
    const open = await screen.findByRole('link', { name: 'Open Telegram and press Start' });
    expect(open).toHaveAttribute('href', 'https://t.me/saf_bot?start=abc');
    expect(
      await screen.findByRole('img', { name: 'QR code for the Telegram link' }),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/me/channels/telegram/link')).toBe(
      true,
    );
    connected = true; // the bot confirmed
    expect(await screen.findByText('Connected', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Open Telegram and press Start' }),
    ).not.toBeInTheDocument();
  });

  it('a connected person can disconnect after confirming', async () => {
    const calls = mockApi({
      ...base,
      'GET /me/channels': channels({ connected: true }),
      'DELETE /me/channels/telegram': { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/app/me/channels');
    await user.click(await screen.findByRole('button', { name: 'Disconnect' }));
    const confirm = (await screen.findAllByRole('button', { name: 'Disconnect' })).at(-1)!;
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.path === '/me/channels/telegram')).toBe(
        true,
      ),
    );
  });

  it('explains when the bot was blocked, and when Telegram is not set up', async () => {
    mockApi({ ...base, 'GET /me/channels': channels({ disabled: true }) });
    renderApp('/app/me/channels');
    expect(await screen.findByText('SAF could not reach your Telegram')).toBeInTheDocument();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
  });

  it('without a bot configured it says so and offers no button', async () => {
    mockApi({ ...base, 'GET /me/channels': channels({ available: false }) });
    renderApp('/app/me/channels');
    expect(await screen.findByText('Telegram is not set up yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).not.toBeInTheDocument();
  });
});
