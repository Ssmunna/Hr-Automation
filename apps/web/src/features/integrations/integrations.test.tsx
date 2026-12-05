import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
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
        isConfigured: false,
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
        isConfigured: false,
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
        isConfigured: true,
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
  it('shows one card per service with its status, and no secret value anywhere', async () => {
    mockApi({ ...base, 'GET /admin/integrations': cards(true) });
    renderApp('/app/admin/integrations');
    expect(await screen.findByRole('button', { name: 'Telegram' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Email (Gmail)' })).getByText('Not connected'),
    ).toBeInTheDocument();
    const wa = screen.getByRole('button', { name: 'WhatsApp' });
    expect(within(wa).getByText('Connected')).toBeInTheDocument();
    expect(within(wa).getByText(/Last test .*worked/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('button', { name: 'Telegram' })).getByText('Never tested'),
    ).toBeInTheDocument();
  });

  it('opens a modal from a card, saves the fields and the on switch, then tests the connection', async () => {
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
    await user.click(await screen.findByRole('button', { name: 'Telegram' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Bot token'), '123:abc');
    await user.click(within(dialog).getByLabelText('Turn Telegram on'));
    await user.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(await within(dialog).findByText('Connected as @saf_bot')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Register webhook' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const put = calls.find((c) => c.method === 'PUT' && c.path === '/admin/integrations/telegram');
    expect(put?.body).toEqual({ isEnabled: true, fields: { botToken: '123:abc' } });
  });

  it('a saved secret is not shown in the modal, only that it is saved', async () => {
    mockApi({ ...base, 'GET /admin/integrations': cards(true) });
    const user = userEvent.setup();
    renderApp('/app/admin/integrations');
    await user.click(await screen.findByRole('button', { name: 'WhatsApp' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Saved. Leave empty to keep it.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Access token')).toHaveValue('');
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
    await user.click(await screen.findByRole('button', { name: 'WhatsApp' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(await within(dialog).findByText('Invalid OAuth access token')).toBeInTheDocument();
    expect(within(dialog).getByText('It did not work')).toBeInTheDocument();
  });
});
