export const qk = {
  me: ['me'] as const,
  departments: ['departments'] as const,
  locations: ['locations'] as const,
  users: {
    list: (params: unknown) => ['users', 'list', params] as const,
    one: (id: string) => ['users', id] as const,
  },
  roles: ['roles'] as const,
  delegations: ['delegations'] as const,
  settings: ['settings'] as const,
  holidays: ['holidays'] as const,
  notifications: {
    mine: (p?: unknown) => ['notifications', 'mine', p] as const,
    unread: ['notifications', 'unread'] as const,
  },
  tasks: { mine: ['tasks', 'mine'] as const },
};
