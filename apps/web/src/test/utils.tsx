import { SessionWatcher } from '@/app/SessionWatcher';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { createTestRouter } from '@/app/router';

type Handler = (req: {
  method: string;
  path: string;
  body: unknown;
}) => { status?: number; body?: unknown } | undefined;

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** Replaces fetch with route handlers keyed by "METHOD /path". Unlisted routes return 404 JSON. Returns the call log. */
export function mockApi(handlers: Record<string, Handler | { status?: number; body?: unknown }>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = String(url).replace('/api/v1', '');
      const method = (init.method ?? 'GET').toUpperCase();
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      const key = Object.keys(handlers).find(
        (k) => k === `${method} ${path}` || k === `${method} ${path.split('?')[0]}`,
      );
      const h = key ? handlers[key] : undefined;
      const out = typeof h === 'function' ? h({ method, path, body }) : h;
      const status = out?.status ?? (key ? 200 : 404);
      const json =
        out?.body ??
        (key ? { data: null } : { error: { code: 'NOT_FOUND', message: 'not mocked' } });
      return { ok: status < 400, status, json: async () => json } as Response;
    }),
  );
  return calls;
}

export const meBody = (
  over: Partial<{
    name: string;
    permissions: string[];
    roles: { key: string; departmentId: number | null }[];
  }> = {},
) => ({
  data: {
    user: { id: 'u1', email: 'admin@example.test', name: over.name ?? 'Admin Person' },
    roles: over.roles ?? [{ key: 'ADMIN', departmentId: null }],
    permissions: over.permissions ?? [],
    departmentPermissions: {},
    delegations: [],
  },
});

export const baseHandlers = {
  'GET /notifications/unread-count': { body: { data: { count: 0 } } },
  'GET /notifications/mine': { body: { data: [], meta: { page: 1, pageSize: 6, total: 0 } } },
  'GET /tasks/mine': { body: { data: [] } },
  'GET /tasks/mine/count': { body: { data: { count: 0 } } },
};

export function renderApp(initial: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
  const router = createTestRouter(initial);
  const utils = render(
    <QueryClientProvider client={client}>
      <SessionWatcher />
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, router, client };
}
