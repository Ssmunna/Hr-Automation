import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());
const as = (perms: string[]) => ({
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: perms }) },
});

describe('notification rules', () => {
  const matrix = {
    events: [
      {
        key: 'application.received',
        name: 'Application received',
        category: 'RECRUITMENT',
        isEnabled: true,
        delayMinMinutes: null,
        delayMaxMinutes: null,
        respectQuietHours: true,
      },
      {
        key: 'rejection.not_shortlisted',
        name: 'Rejection: not shortlisted',
        category: 'REJECTION',
        isEnabled: true,
        delayMinMinutes: 1200,
        delayMaxMinutes: 2880,
        respectQuietHours: true,
      },
    ],
    rules: [
      {
        id: 1,
        eventKey: 'application.received',
        audience: 'CANDIDATE',
        channel: 'EMAIL',
        isEnabled: true,
      },
      {
        id: 2,
        eventKey: 'application.received',
        audience: 'CANDIDATE',
        channel: 'WHATSAPP',
        isEnabled: false,
      },
      {
        id: 3,
        eventKey: 'rejection.not_shortlisted',
        audience: 'CANDIDATE',
        channel: 'EMAIL',
        isEnabled: true,
      },
    ],
    channels: { EMAIL: true, IN_APP: true, WHATSAPP: false, TELEGRAM: false },
  };

  it('shows events by category, the WhatsApp warning, and saves a toggle at once', async () => {
    const calls = mockApi({
      ...as(['notification_rule.manage']),
      'GET /notification-rules': { body: { data: matrix } },
      'PATCH /notification-rules/2': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/notifications');
    const rec = await screen.findByRole('region', { name: 'Recruitment' });
    expect(within(rec).getAllByText('Off until Meta approves').length).toBeGreaterThan(0);
    const wa = within(rec).getByRole('checkbox', {
      name: 'Application received: Candidate by WHATSAPP',
    });
    expect(wa).not.toBeChecked();
    await user.click(wa);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/notification-rules/2')?.body).toEqual({
        isEnabled: true,
      }),
    );
    // a combination with no rule is shown as a dash, not a toggle
    expect(
      within(rec).queryByRole('checkbox', { name: /Candidate by TELEGRAM/ }),
    ).not.toBeInTheDocument();
  });

  it('delayed events show their window and save a changed delay', async () => {
    const calls = mockApi({
      ...as(['notification_rule.manage']),
      'GET /notification-rules': { body: { data: matrix } },
      'PATCH /notification-events/rejection.not_shortlisted': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/notifications');
    const min = await screen.findByLabelText('Rejection: not shortlisted delay minimum');
    expect(min).toHaveValue(1200);
    await user.clear(min);
    await user.type(min, '600');
    await user.click(screen.getByRole('button', { name: 'Save delay' }));
    await vi.waitFor(() =>
      expect(
        calls.find((c) => c.path === '/notification-events/rejection.not_shortlisted')?.body,
      ).toEqual({ delayMinMinutes: 600, delayMaxMinutes: 2880 }),
    );
  });
});

describe('scheduled actions', () => {
  const row = (id: string, over = {}) => ({
    id,
    type: 'rejection.send',
    entityType: 'Application',
    entityId: 'a1',
    runAt: '2026-12-10T03:00:00.000Z',
    status: 'ENQUEUED',
    attemptCount: 0,
    lastError: null,
    holdReason: null,
    ...over,
  });
  const list = (rows: unknown[]) => ({
    body: { data: rows, meta: { page: 1, pageSize: 25, total: rows.length } },
  });

  it('lists actions with a link to the record and per-row actions that follow the status', async () => {
    mockApi({
      ...as(['job.monitor']),
      'GET /scheduled-actions': list([
        row('s1'),
        row('s2', { status: 'ON_HOLD', holdReason: 'Waiting for HR call' }),
      ]),
    });
    renderApp('/app/admin/scheduled');
    expect((await screen.findAllByRole('link', { name: 'Application' }))[0]).toHaveAttribute(
      'href',
      '/app/applications/a1',
    );
    expect(screen.getAllByText('Send rejection', { selector: 'td' }).length).toBe(2);
    expect(screen.getByRole('button', { name: 'Hold s1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume s1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume s2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hold s2' })).not.toBeInTheDocument();
    expect(screen.getByText('Waiting for HR call')).toBeInTheDocument();
  });

  it('hold needs a reason; resume and run now go straight through', async () => {
    const calls = mockApi({
      ...as(['job.monitor']),
      'GET /scheduled-actions': list([row('s1')]),
      'POST /scheduled-actions/s1/hold': { body: { data: {} } },
      'POST /scheduled-actions/s1/run-now': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/scheduled');
    await user.click(await screen.findByRole('button', { name: 'Hold s1' }));
    const confirm = (await screen.findAllByRole('button', { name: 'Hold' })).at(-1)!;
    expect(confirm).toBeDisabled();
    await user.type(screen.getByRole('textbox'), 'HR is reviewing');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/scheduled-actions/s1/hold')?.body).toEqual({
        reason: 'HR is reviewing',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Run now s1' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/scheduled-actions/s1/run-now')).toBe(true),
    );
  });

  it('bulk hold works on the chosen type and is disabled until one is chosen', async () => {
    const calls = mockApi({
      ...as(['job.monitor']),
      'GET /scheduled-actions': list([row('s1')]),
      'POST /scheduled-actions/bulk': { body: { data: { affected: 3, skipped: 0 } } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/scheduled');
    await screen.findByText('Send rejection', { selector: 'td' });
    expect(screen.getByRole('button', { name: 'Hold all shown type' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Type'), 'rejection.send');
    await user.click(screen.getByRole('button', { name: 'Hold all shown type' }));
    await user.type(await screen.findByRole('textbox'), 'Holiday week');
    await user.click((await screen.findAllByRole('button', { name: 'Hold' })).at(-1)!);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/scheduled-actions/bulk')?.body).toEqual({
        op: 'hold',
        filter: { type: 'rejection.send' },
        reason: 'Holiday week',
      }),
    );
  });
});

describe('delivery log', () => {
  const rows = [
    {
      id: 'n1',
      eventKey: 'application.received',
      channel: 'EMAIL',
      audience: 'CANDIDATE',
      toAddress: 'rafi@example.test',
      recipientName: 'Rafi Ahmed',
      status: 'SENT',
      lastError: null,
      attemptCount: 1,
      sentAt: '2026-12-05T04:00:00.000Z',
      createdAt: '2026-12-05T04:00:00.000Z',
    },
    {
      id: 'n2',
      eventKey: 'application.received',
      channel: 'WHATSAPP',
      audience: 'CANDIDATE',
      toAddress: '+880••••10',
      recipientName: 'Nusrat Jahan',
      status: 'FAILED',
      lastError: 'param count mismatch',
      attemptCount: 3,
      sentAt: null,
      createdAt: '2026-12-05T04:00:00.000Z',
    },
  ];
  it('lists messages with masked recipients and opens one in a drawer with its attempts, then resends', async () => {
    const calls = mockApi({
      ...as(['job.monitor']),
      'GET /notification-rules': {
        body: { data: { events: [{ key: 'application.received', name: 'Application received' }] } },
      },
      'GET /notifications': { body: { data: rows, meta: { page: 1, pageSize: 25, total: 2 } } },
      'GET /notifications/n2': {
        body: {
          data: {
            ...rows[1],
            subject: null,
            body: 'Dear Nusrat',
            template: { key: 'application.received.whatsapp', version: 1 },
            attempts: [
              {
                attemptNo: 1,
                success: false,
                error: 'param count mismatch',
                durationMs: 120,
                response: { code: 132000 },
              },
            ],
          },
        },
      },
      'POST /notifications/n2/resend': { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/deliveries');
    expect(await screen.findByText('+880••••10')).toBeInTheDocument();
    expect(screen.getByText('param count mismatch')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'application.received' })[1]!);
    expect(
      await screen.findByText('Template application.received.whatsapp v1'),
    ).toBeInTheDocument();
    expect(screen.getByText(/#1 · Failed · 120 ms/)).toBeInTheDocument();
    expect(screen.getByText('{"code":132000}')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resend' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/notifications/n2/resend' && c.method === 'POST')).toBe(
        true,
      ),
    );
  });

  it('filters send the channel and status to the API', async () => {
    const calls = mockApi({
      ...as(['job.monitor']),
      'GET /notification-rules': { body: { data: { events: [] } } },
      'GET /notifications': { body: { data: [], meta: { page: 1, pageSize: 25, total: 0 } } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/deliveries');
    await user.selectOptions(await screen.findByLabelText('Channel'), 'WHATSAPP');
    await user.selectOptions(screen.getByLabelText('Status'), 'FAILED');
    await vi.waitFor(() =>
      expect(
        calls.some((c) => c.path.includes('channel=WHATSAPP') && c.path.includes('status=FAILED')),
      ).toBe(true),
    );
  });
});
