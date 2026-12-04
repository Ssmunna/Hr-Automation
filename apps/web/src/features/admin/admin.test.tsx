import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';
import { can } from '@/lib/permissions';
import { formatDateTime, initials, maskTail, relativeTime } from '@/lib/format';

afterEach(() => vi.unstubAllGlobals());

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
