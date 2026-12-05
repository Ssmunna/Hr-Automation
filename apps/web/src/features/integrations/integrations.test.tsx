import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());
const base = {
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['integration.manage'] }) },
};
const cards = (whatsappSet = false) => ({
  body: {
    data: [
      {
        key: 'gmail',
        label: 'Email (Gmail)',
        isEnabled: false,
        lastCheckAt: null,
        lastCheckOk: null,
        fields: [
          {
            name: 'sender',
            label: 'Sender mailbox',
            type: 'email',
            secret: false,
            required: true,
            value: null,
          },
          {
            name: 'serviceAccountJson',
            label: 'Service account key (JSON)',
            type: 'json',
            secret: true,
            required: false,
            isSet: false,
          },
        ],
      },
      {
        key: 'telegram',
        label: 'Telegram',
        isEnabled: false,
        lastCheckAt: null,
        lastCheckOk: null,
        fields: [
          {
            name: 'botToken',
            label: 'Bot token',
            type: 'text',
            secret: true,
            required: false,
            isSet: false,
          },
        ],
      },
      {
        key: 'whatsapp',
        label: 'WhatsApp',
        isEnabled: true,
        lastCheckAt: '2026-12-05T04:00:00.000Z',
        lastCheckOk: true,
        fields: [
          {
            name: 'token',
            label: 'Access token',
            type: 'text',
            secret: true,
            required: false,
            isSet: whatsappSet,
          },
          {
            name: 'dryRun',
            label: 'Dry run (log messages, send nothing)',
            type: 'boolean',
            secret: false,
            required: false,
            value: true,
          },
        ],
      },
    ],
  },
});

describe('integrations screen', () => {
  it('shows the three cards; a saved secret is never shown, only that it is saved', async () => {
    mockApi({ ...base, 'GET /admin/integrations': cards(true) });
    renderApp('/app/admin/integrations');
    expect(await screen.findByRole('region', { name: 'Telegram' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'WhatsApp' })).toBeInTheDocument();
    expect(screen.getByText('Saved. Leave empty to keep it.')).toBeInTheDocument();
    expect(screen.getByLabelText('Access token')).toHaveValue('');
  });

  it('saves a card with its fields and the on switch, then tests the connection', async () => {
    const calls = mockApi({
      ...base,
      'GET /admin/integrations': cards(),
      'PUT /admin/integrations/telegram': { body: { data: {} } },
      'POST /admin/integrations/telegram/test': {
        body: { data: { ok: true, message: 'Connected as @saf_bot' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/integrations');
    const card = await screen.findByRole('region', { name: 'Telegram' });
    await user.type(within(card).getByLabelText('Bot token'), '123:abc');
    await user.click(within(card).getByLabelText('Turn Telegram on'));
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    await user.click(within(card).getByRole('button', { name: 'Test connection' }));
    expect(await within(card).findByText('Connected as @saf_bot')).toBeInTheDocument();
    const put = calls.find((c) => c.method === 'PUT' && c.path === '/admin/integrations/telegram');
    expect(put?.body).toEqual({ isEnabled: true, fields: { botToken: '123:abc' } });
    expect(within(card).getByRole('button', { name: 'Register webhook' })).toBeInTheDocument();
  });

  it('shows a failed test in red with the reason', async () => {
    mockApi({
      ...base,
      'GET /admin/integrations': cards(),
      'POST /admin/integrations/whatsapp/test': {
        body: { data: { ok: false, message: 'Invalid OAuth access token' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/integrations');
    const card = await screen.findByRole('region', { name: 'WhatsApp' });
    await user.click(within(card).getByRole('button', { name: 'Test connection' }));
    expect(await within(card).findByText('Invalid OAuth access token')).toBeInTheDocument();
    expect(within(card).getByText('It did not work')).toBeInTheDocument();
  });
});
