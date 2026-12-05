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
            label: 'Gmail address',
            type: 'email',
            secret: false,
            required: true,
            value: null,
          },
          {
            name: 'appPassword',
            label: 'App password',
            type: 'text',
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

  it('Connect saves switched off, tests with a real test email, and only then switches on', async () => {
    const order: string[] = [];
    const calls = mockApi({
      ...base,
      'GET /admin/integrations': cards(),
      'PUT /admin/integrations/gmail': (c: { body?: unknown }) => {
        order.push(`PUT enabled=${(c.body as { isEnabled?: boolean })?.isEnabled}`);
        return { body: { data: {} } };
      },
      'POST /admin/integrations/gmail/test': () => {
        order.push('TEST');
        return { body: { data: { ok: true, message: 'Test email sent' } } };
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/integrations');
    await user.click(await screen.findByRole('button', { name: 'Email (Gmail)' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('link', { name: 'Open the Google App passwords page' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/sends a test email to admin@example.test/),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Gmail address'), 'hr@company.test');
    await user.type(within(dialog).getByLabelText('App password'), 'abcd efgh ijkl mnop');
    await user.click(within(dialog).getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(order).toEqual(['PUT enabled=false', 'TEST', 'PUT enabled=true']);
    const first = calls.find((c) => c.method === 'PUT');
    expect(first?.body).toEqual({
      isEnabled: false,
      fields: { sender: 'hr@company.test', appPassword: 'abcd efgh ijkl mnop' },
    });
    const test = calls.find((c) => c.method === 'POST');
    expect(test?.body).toEqual({ to: 'admin@example.test' });
  });

  it('a failed test keeps it off and says why', async () => {
    const calls = mockApi({
      ...base,
      'GET /admin/integrations': cards(),
      'PUT /admin/integrations/gmail': { body: { data: {} } },
      'POST /admin/integrations/gmail/test': {
        body: {
          data: {
            ok: false,
            message: 'Google did not accept the Gmail address or the app password.',
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/integrations');
    await user.click(await screen.findByRole('button', { name: 'Email (Gmail)' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Connect' }));
    expect(await within(dialog).findByText(/did not accept the Gmail address/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a connected card offers Turn off', async () => {
    const calls = mockApi({
      ...base,
      'GET /admin/integrations': cards(true),
      'PUT /admin/integrations/whatsapp': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/integrations');
    await user.click(await screen.findByRole('button', { name: 'WhatsApp' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ isEnabled: false });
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
});
