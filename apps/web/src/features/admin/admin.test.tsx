import { describe, it, expect, afterEach, vi } from 'vitest';

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';
import { can } from '@/lib/permissions';
import { formatDateTime, initials, maskTail, relativeTime } from '@/lib/format';

afterEach(() => {
  vi.unstubAllGlobals();
  toasts.success.mockClear();
  toasts.error.mockClear();
});

const roles = {
  data: {
    roles: [
      {
        id: 1,
        key: 'HR',
        name: 'HR',
        scope: 'GLOBAL',
        isSystem: true,
        description: null,
        permissionKeys: [],
      },
      {
        id: 2,
        key: 'SUPERVISOR',
        name: 'Supervisor',
        scope: 'DEPARTMENT',
        isSystem: true,
        description: null,
        permissionKeys: [],
      },
    ],
    permissions: [],
  },
};
const departments = { data: [{ id: 7, code: 'ENG', name: 'Engineering', isActive: true }] };

describe('sidebar by permission', () => {
  it('shows only the groups a user is allowed to see', async () => {
    mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['user.manage'] }) },
    });
    renderApp('/app');
    await screen.findByRole('heading', { name: 'My tasks' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: /Organisation/ })).toBeInTheDocument();
    await userEvent.click(within(nav).getByRole('button', { name: /Organisation/ }));
    expect(within(nav).getByRole('link', { name: 'Users' })).toBeInTheDocument();
    expect(
      within(nav).queryByRole('link', { name: 'Roles & permissions' }),
    ).not.toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /Configuration/ })).not.toBeInTheDocument();
  });

  it('a user with no permissions sees Home and Inbox only', async () => {
    mockApi({ ...baseHandlers, 'GET /auth/me': { body: meBody({ permissions: [], roles: [] }) } });
    renderApp('/app');
    await screen.findByRole('heading', { name: 'My tasks' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Home', 'Inbox']);
  });

  it('a page without permission shows the no-access state instead of the data', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: [] }) },
    });
    renderApp('/app/admin/users');
    expect(await screen.findByText('You don’t have access to this page')).toBeInTheDocument();
    expect(calls.some((c) => c.path.startsWith('/users'))).toBe(false);
  });
});

describe('users', () => {
  const usersList = {
    body: {
      data: [
        {
          id: 'a1',
          email: 'safwana@example.com',
          name: 'Safwana Rahman',
          phone: null,
          status: 'ACTIVE',
          lastLoginAt: '2026-12-03T03:02:00.000Z',
          roles: [{ id: 'r1', roleId: 1, roleKey: 'HR', departmentId: null }],
        },
        {
          id: 'a2',
          email: 'shahed@example.com',
          name: 'Shahed Karim',
          phone: null,
          status: 'INVITED',
          lastLoginAt: null,
          roles: [],
        },
      ],
      meta: { page: 1, pageSize: 10, total: 2 },
    },
  };

  it('lists users with status badges (dot + word) and "Never" for no login', async () => {
    mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['user.manage'] }) },
      'GET /users': usersList,
    });
    renderApp('/app/admin/users');
    expect(await screen.findByText('Safwana Rahman')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Active')).toBeInTheDocument();
    expect(within(table).getByText('Invited')).toBeInTheDocument();
    expect(screen.getByText('Never')).toBeInTheDocument();
    expect(screen.getByText('3 Dec 2026, 9:02 AM')).toBeInTheDocument();
    expect(screen.getByText('2 people. Roles decide what each person sees.')).toBeInTheDocument();
  });

  it('invites a user: creates the account, then grants each chosen role (department only for department roles)', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['user.manage'] }) },
      'GET /users': usersList,
      'GET /roles': { body: roles },
      'GET /departments': { body: departments },
      'POST /users': { status: 201, body: { data: { id: 'new1' } } },
      'POST /users/new1/roles': { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/users');
    await user.click(await screen.findByRole('button', { name: 'Invite user' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Full name'), 'Mizanur Rahman');
    await user.type(within(dialog).getByLabelText('Email'), 'mizanur@example.com');
    await user.click(await within(dialog).findByRole('button', { name: 'HR' }));
    await user.click(within(dialog).getByRole('button', { name: 'Supervisor' }));
    await user.selectOptions(await within(dialog).findByLabelText('Department scope'), '7');
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }));
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.path === '/users/new1/roles')).toHaveLength(2),
    );
    expect(calls.find((c) => c.method === 'POST' && c.path === '/users')?.body).toMatchObject({
      name: 'Mizanur Rahman',
      email: 'mizanur@example.com',
    });
    const grants = calls.filter((c) => c.path === '/users/new1/roles').map((c) => c.body);
    expect(grants).toEqual([
      { roleId: 1, departmentId: null },
      { roleId: 2, departmentId: 7 },
    ]);
  });

  it('resend invite: the API answers 204 with no body and the screen reports success, not an error', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['user.manage'] }) },
      'GET /users/a2': {
        body: {
          data: {
            id: 'a2',
            email: 'shahed@example.com',
            name: 'Shahed Karim',
            phone: null,
            status: 'INVITED',
            lastLoginAt: null,
            roles: [],
          },
        },
      },
      'GET /roles': { body: roles },
      'GET /departments': { body: departments },
      'POST /users/a2/resend-invite': { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/users/a2');
    await user.click(await screen.findByRole('button', { name: 'Resend invite' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('A new invite is on its way.'));
    expect(toasts.error).not.toHaveBeenCalled();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/users/a2/resend-invite')).toBe(
      true,
    );
  });

  it('delete: the button stays off until "delete" is typed, then the person is removed and the list opens', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['user.manage'] }) },
      'GET /users/a2': {
        body: {
          data: {
            id: 'a2',
            email: 'shahed@example.com',
            name: 'Shahed Karim',
            phone: null,
            status: 'INVITED',
            lastLoginAt: null,
            roles: [],
          },
        },
      },
      'GET /users': usersList,
      'GET /roles': { body: roles },
      'GET /departments': { body: departments },
      'POST /users/a2/delete': { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/users/a2');
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Delete user' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Type delete to confirm/), 'delet');
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Type delete to confirm/), 'e');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('User deleted.'));
    const call = calls.find((c) => c.method === 'POST' && c.path === '/users/a2/delete');
    expect(call?.body).toEqual({ confirm: 'delete' });
    expect(await screen.findByText('Safwana Rahman')).toBeInTheDocument(); // back on the list
  });

  it('validates the invite form before calling the API', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['user.manage'] }) },
      'GET /users': usersList,
      'GET /roles': { body: roles },
      'GET /departments': { body: departments },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/users');
    await user.click(await screen.findByRole('button', { name: 'Invite user' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }));
    expect(
      (await within(dialog).findAllByText(/Too small|Invalid|expected/i)).length,
    ).toBeGreaterThan(0);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('helpers', () => {
  it('can(): global, department and delegated grants', () => {
    const access = {
      permissions: ['a.b'],
      departmentPermissions: { 'c.d': [3] },
      delegations: [
        {
          delegatorId: 'x',
          keys: ['e.f'],
          startsAt: '2026-12-01T00:00:00Z',
          endsAt: '2026-12-05T00:00:00Z',
        },
      ],
    };
    expect(can(access, 'a.b')).toBe(true);
    expect(can(access, 'c.d')).toBe(false);
    expect(can(access, 'c.d', { departmentId: 3 })).toBe(true);
    expect(can(access, 'c.d', { departmentId: 4 })).toBe(false);
    expect(can(access, 'e.f', undefined, new Date('2026-12-03T00:00:00Z'))).toBe(true);
    expect(can(access, 'e.f', undefined, new Date('2026-12-06T00:00:00Z'))).toBe(false);
    expect(can(undefined, 'a.b')).toBe(false);
  });

  it('formats dates in Dhaka time, initials, masks and relative times', () => {
    expect(formatDateTime('2026-12-09T04:30:00Z')).toBe('9 Dec 2026, 10:30 AM');
    expect(initials('Safwana Rahman')).toBe('SR');
    expect(maskTail('1234567890')).toBe('•••• 7890');
    const now = new Date('2026-12-03T10:00:00Z');
    expect(relativeTime('2026-12-04T04:00:00Z', now)).toBe('in 18 h');
    expect(relativeTime('2026-12-03T09:55:00Z', now)).toBe('5 min ago');
  });
});

describe('settings and holidays screens', () => {
  const settingsList = {
    body: {
      data: [
        {
          key: 'reminders.digest_time',
          group: 'Notifications',
          label: 'Daily reminder email at',
          type: 'time',
          hint: 'Sent on working days only',
          value: '10:00',
          default: '10:00',
          isDefault: true,
        },
        {
          key: 'hiring.rejection_delay',
          group: 'Hiring',
          label: 'Rejection email delay (minutes)',
          type: 'range',
          value: { minMinutes: 1200, maxMinutes: 2880 },
          default: { minMinutes: 1200, maxMinutes: 2880 },
          isDefault: true,
        },
        {
          key: 'calendar.weekend_days',
          group: 'General',
          label: 'Weekend days',
          type: 'weekdays',
          value: [5, 6],
          default: [5, 6],
          isDefault: true,
          screen: 'holidays',
        },
      ],
    },
  };

  it('saves one changed setting; Save stays disabled until something changes; weekend lives on the holidays screen', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['setting.manage'] }) },
      'GET /settings': settingsList,
      'PATCH /settings/reminders.digest_time': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/settings');
    const input = await screen.findByLabelText('Daily reminder email at');
    const row = input.closest('div.flex.items-start') as HTMLElement;
    const save = within(row).getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(screen.getByText('(20 h – 48 h)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Weekend days')).not.toBeInTheDocument();
    await user.clear(input);
    await user.type(input, '09:30');
    expect(save).toBeEnabled();
    await user.click(save);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ value: '09:30' }),
    );
  });

  it('holidays: lists the year, adds one, shows the weekend toggles', async () => {
    const year = new Date().getFullYear();
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['holiday.manage', 'setting.manage'] }) },
      'GET /settings': settingsList,
      [`GET /holidays?year=${year}`]: {
        body: { data: [{ date: `${year}-12-16`, name: 'Victory Day' }] },
      },
      'POST /holidays': { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/holidays');
    expect(await screen.findByText('Victory Day')).toBeInTheDocument();
    expect(screen.getByText(`16 Dec ${year}`)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Fri', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mon', pressed: false })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Date'), `${year}-03-26`);
    await user.type(screen.getByLabelText('Name'), 'Independence Day');
    await user.click(screen.getByRole('button', { name: 'Add holiday' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'POST' && c.path === '/holidays')?.body).toEqual({
        date: `${year}-03-26`,
        name: 'Independence Day',
      }),
    );
  });
});
