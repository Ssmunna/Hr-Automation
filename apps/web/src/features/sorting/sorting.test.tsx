import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const row = (
  id: string,
  name: string,
  mark: null | { decision: string; note: string | null } = null,
) => ({
  id,
  candidateName: name,
  appliedAt: '2026-12-04T04:00:00.000Z',
  expectedSalary: '35000',
  experienceYears: 3,
  mark: mark && { ...mark, decidedBy: 'Nusrat Jahan' },
});
const overview = (over = {}) => ({
  circular: { id: 'c1', title: 'Digital Marketing Executive', code: 'CIR-2026-001' },
  batch: { id: 'b1', batchNo: 1, status: 'DRAFT', returnComment: null },
  counts: { toSort: 2, shortlisted: 1, notShortlisted: 0, onHold: 0 },
  queue: [row('a2', 'Farzana Akter'), row('a3', 'Jannat Ferdous')],
  marked: [row('a1', 'Rakibul Hasan', { decision: 'SHORTLIST', note: null })],
  page: 1,
  pages: 1,
  ...over,
});
const detail = (id: string) => ({
  ...row(id, id === 'a2' ? 'Farzana Akter' : 'Jannat Ferdous'),
  status: 'APPLIED',
  answers: [
    { key: 'experience_years', label: 'Years of experience', type: 'NUMBER', value: 3 },
    { key: 'can_join', label: 'Can join within 30 days?', type: 'RADIO', value: 'yes' },
    {
      key: 'portfolio_url',
      label: 'Portfolio or LinkedIn',
      type: 'URL',
      value: 'https://www.example.com/me',
    },
    { key: 'education_degree', label: 'Highest degree', type: 'TEXT', value: 'BBA in Marketing' },
    { key: 'education_institute', label: 'Institute', type: 'TEXT', value: 'Dhaka University' },
    { key: 'education_year', label: 'Passing year', type: 'NUMBER', value: 2022 },
  ],
  cv: { name: 'cv.pdf', mimeType: 'application/pdf', url: '/api/v1/files/download?t=abc' },
});
const asSorter = {
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['application.sort'] }) },
};
const handlers = (over: Record<string, unknown> = {}) => ({
  ...asSorter,
  'GET /circulars/c1/sorting': { body: { data: overview() } },
  'GET /circulars/c1/sorting/a2': { body: { data: detail('a2') } },
  'GET /circulars/c1/sorting/a3': { body: { data: detail('a3') } },
  'GET /circulars/c1/sorting/a1': {
    body: { data: { ...detail('a1'), candidateName: 'Rakibul Hasan' } },
  },
  ...over,
});

describe('sorting page', () => {
  it('lists marked and unsorted CVs with their state, progress, the CV and the key answers', async () => {
    mockApi(handlers());
    renderApp('/app/circulars/c1/sort');
    const list = await screen.findByRole('region', { name: 'Applications' });
    expect(within(list).getByText('1 of 3 sorted')).toBeInTheDocument();
    expect(within(list).getByText('Shortlisted')).toBeInTheDocument();
    expect(within(list).getByText('Reviewing')).toBeInTheDocument(); // the first unsorted one is selected
    expect(within(list).getByText('Not sorted')).toBeInTheDocument();
    expect(await screen.findByTitle('CV of Farzana Akter')).toHaveAttribute(
      'src',
      '/api/v1/files/download?t=abc&inline=1',
    );
    expect(await screen.findByText('BDT 35,000')).toBeInTheDocument();
    expect(screen.getByText('BBA in Marketing · Dhaka University · 2022')).toBeInTheDocument();
    expect(screen.getByText('Can join within 30 days')).toBeInTheDocument();
    // the portfolio address can be opened in a new tab without leaving the CV
    const open = screen.getByRole('link', {
      name: /Open https:\/\/www.example.com\/me in a new tab/,
    });
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
    expect(
      screen.getByRole('button', {
        name: /Submit shortlist \(1 shortlisted, 0 not shortlisted, 0 on hold\)/,
      }),
    ).toBeEnabled();
  });

  it('S shortlists at once and moves to the next CV', async () => {
    const calls = mockApi(handlers({ 'PUT /circulars/c1/sorting/a2': { body: { data: {} } } }));
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/sort');
    await screen.findByTitle('CV of Farzana Akter');
    await user.keyboard('s');
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.path).toBe('/circulars/c1/sorting/a2'),
    );
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ decision: 'SHORTLIST' });
  });

  it('N and H need a note of 5+ characters first; typing one then pressing the button saves it with the note', async () => {
    const calls = mockApi(handlers({ 'PUT /circulars/c1/sorting/a2': { body: { data: {} } } }));
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/sort');
    await screen.findByTitle('CV of Farzana Akter');
    await user.keyboard('n');
    expect(await screen.findByRole('alert')).toHaveTextContent('Say why it is not shortlisted');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(screen.getByLabelText('Your notes')).toHaveFocus();
    await user.type(screen.getByLabelText('Your notes'), 'no');
    await user.click(screen.getByRole('button', { name: /Not shortlisted/ }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    await user.type(screen.getByLabelText('Your notes'), 'ne Experience is too low');
    await user.click(screen.getByRole('button', { name: /Not shortlisted/ }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        decision: 'NOT_SHORTLIST',
        note: 'none Experience is too low',
      }),
    );
  });

  it('hold works the same way; keys typed in the note box do not trigger decisions', async () => {
    const calls = mockApi(handlers({ 'PUT /circulars/c1/sorting/a2': { body: { data: {} } } }));
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/sort');
    await screen.findByTitle('CV of Farzana Akter');
    await user.click(screen.getByLabelText('Your notes'));
    await user.keyboard('She said she shortlists herself');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false); // s, n, h typed as text
    await user.click(screen.getByRole('button', { name: /Hold/ }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        decision: 'HOLD',
        note: 'She said she shortlists herself',
      }),
    );
  });

  it('J and K move between CVs, and clicking a name selects it', async () => {
    mockApi(handlers());
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/sort');
    await screen.findByTitle('CV of Farzana Akter');
    await user.keyboard('j');
    expect(await screen.findByTitle('CV of Jannat Ferdous')).toBeInTheDocument();
    await user.keyboard('k');
    expect(await screen.findByTitle('CV of Farzana Akter')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Jannat Ferdous/ }));
    expect(await screen.findByTitle('CV of Jannat Ferdous')).toBeInTheDocument();
  });

  it('an already marked CV shows its note for editing', async () => {
    mockApi(
      handlers({
        'GET /circulars/c1/sorting': {
          body: {
            data: overview({
              marked: [
                row('a1', 'Rakibul Hasan', {
                  decision: 'NOT_SHORTLIST',
                  note: 'Experience is too low',
                }),
              ],
              counts: { toSort: 2, shortlisted: 0, notShortlisted: 1, onHold: 0 },
            }),
          },
        },
      }),
    );
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/sort');
    await user.click(await screen.findByRole('button', { name: /Rakibul Hasan/ }));
    expect(await screen.findByDisplayValue('Experience is too low')).toBeInTheDocument();
  });

  it('Submit asks for confirmation with the counts, then posts; it is disabled until something is shortlisted or rejected', async () => {
    const calls = mockApi(
      handlers({ 'POST /circulars/c1/shortlists/submit': { body: { data: {} } } }),
    );
    const user = userEvent.setup();
    renderApp('/app/circulars/c1/sort');
    await user.click(await screen.findByRole('button', { name: /Submit shortlist/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/1 shortlisted, 0 not shortlisted/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/2 CVs are still not sorted and will go into the next batch/),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Submit shortlist' }));
    await vi.waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.path === '/circulars/c1/shortlists/submit'),
      ).toBe(true),
    );
  });

  it('with only holds marked, Submit is disabled', async () => {
    mockApi(
      handlers({
        'GET /circulars/c1/sorting': {
          body: {
            data: overview({
              marked: [row('a1', 'Rakibul Hasan', { decision: 'HOLD', note: 'Waiting' })],
              counts: { toSort: 2, shortlisted: 0, notShortlisted: 0, onHold: 1 },
            }),
          },
        },
      }),
    );
    renderApp('/app/circulars/c1/sort');
    expect(await screen.findByRole('button', { name: /Submit shortlist/ })).toBeDisabled();
  });

  it('shows HR’s return comment, and an empty state when nothing is left', async () => {
    mockApi(
      handlers({
        'GET /circulars/c1/sorting': {
          body: {
            data: overview({
              queue: [],
              marked: [],
              batch: {
                id: 'b1',
                batchNo: 1,
                status: 'RETURNED',
                returnComment: 'Please recheck the last three',
              },
              counts: { toSort: 0, shortlisted: 0, notShortlisted: 0, onHold: 0 },
            }),
          },
        },
      }),
    );
    renderApp('/app/circulars/c1/sort');
    expect(await screen.findByText('Please recheck the last three')).toBeInTheDocument();
    expect(screen.getByText('Nothing to sort right now')).toBeInTheDocument();
  });

  it('someone not assigned (404) sees an error instead of the queue', async () => {
    mockApi({
      ...asSorter,
      'GET /circulars/c1/sorting': {
        status: 404,
        body: { error: { code: 'NOT_FOUND', message: 'Circular not found' } },
      },
    });
    renderApp('/app/circulars/c1/sort');
    expect(await screen.findByText(/only for the CV sorters of this circular/)).toBeInTheDocument();
  });
});
