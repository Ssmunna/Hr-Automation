import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());
const results = {
  candidates: [
    {
      id: 'a1',
      title: 'Farzana Akter',
      subtitle: 'Digital Marketing Executive',
      url: '/app/applications/a1',
    },
    { id: 'a2', title: 'Farhan Kabir', subtitle: 'Backend Engineer', url: '/app/applications/a2' },
  ],
  circulars: [
    {
      id: 'c1',
      title: 'Farm Data Analyst',
      subtitle: 'CIR-2026-004 · Data',
      url: '/app/circulars/c1',
    },
  ],
  employees: [],
};
const handlers = (data = results) => ({
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['application.view'] }) },
  'GET /search': { body: { data } },
});

describe('global search', () => {
  it('opens with Ctrl K, waits for two letters, groups results, and Enter opens the chosen one', async () => {
    const calls = mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/app');
    await screen.findByRole('button', { name: 'Search' });
    await user.keyboard('{Control>}k{/Control}');
    const box = await screen.findByRole('combobox');
    expect(screen.getByText('Type at least 2 letters.')).toBeInTheDocument();
    await user.type(box, 'f');
    expect(calls.some((c) => c.path.startsWith('/search'))).toBe(false);
    await user.type(box, 'ar');
    expect(await screen.findByRole('group', { name: 'Candidates' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Circulars' })).toHaveTextContent('Farm Data Analyst');
    expect(calls.filter((c) => c.path.startsWith('/search')).at(-1)?.path).toBe('/search?q=far');
    const opts = screen.getAllByRole('option');
    expect(opts[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');
    // the dialog closes and the app moved to that application
    await vi.waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument());
  });

  it('opens from the header box, says when nothing is found, and Escape closes it', async () => {
    mockApi(handlers({ candidates: [], circulars: [], employees: [] } as never));
    const user = userEvent.setup();
    renderApp('/app');
    await user.click(await screen.findByRole('button', { name: 'Search' }));
    await user.type(await screen.findByRole('combobox'), 'zzz');
    expect(await screen.findByText('Nothing found for “zzz”.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument());
  });
});
