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
  applications: {
    list: (p: unknown) => ['applications', 'list', p] as const,
    tree: ['applications', 'tree'] as const,
    one: (id: string) => ['applications', id] as const,
    filters: (id: string) => ['applications', 'filters', id] as const,
    savedViews: ['saved-views', 'applications'] as const,
  },
  circulars: {
    list: (p: unknown) => ['circulars', 'list', p] as const,
    one: (id: string) => ['circulars', id] as const,
    form: ['circulars', 'form'] as const,
  },
  holidays: ['holidays'] as const,
  notifications: {
    mine: (p?: unknown) => ['notifications', 'mine', p] as const,
    unread: ['notifications', 'unread'] as const,
  },
  tasks: {
    mine: ['tasks', 'mine'] as const,
    count: ['tasks', 'count'] as const,
    escalated: ['tasks', 'escalated'] as const,
  },
};
