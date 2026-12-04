import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const snapshot = {
  fields: [
    {
      key: 'title',
      label: 'Position title',
      type: 'TEXT',
      required: true,
      config: {},
      isSensitive: false,
      systemKey: 'circular.title',
    },
  ],
};
const detail = {
  id: 'c1',
  code: 'CIR-2026-014',
  slug: 'x',
  title: 'Backend Engineer (Node.js)',
  departmentId: 1,
  department: { id: 1, name: 'Engineering', code: 'ENG' },
  officeLocationId: null,
  applicationFormId: null,
  isTechRole: true,
  workMode: 'ON_SITE',
  employmentType: 'FULL_TIME',
  vacancies: 2,
  salaryMin: null,
  salaryMax: null,
  showSalary: false,
  deadline: '2026-12-30',
  status: 'PUBLISHED',
  returnComment: null,
  createdById: 'u1',
  version: 3,
  publishedAt: null,
  answers: { title: 'Backend Engineer (Node.js)' },
  formVersionId: 'v1',
  snapshot,
  counts: {},
  allowedActions: ['edit', 'assign', 'share'],
};
const person = (id: string, name: string) => ({ id, name, email: `${name}@example.test` });
const view = (over = {}) => ({
  circular: { id: 'c1', title: 'Backend Engineer (Node.js)', isTechRole: true },
  canAssign: true,
  assignments: [
    {
      id: 'as1',
      role: 'CV_SORTER',
      user: person('u1', 'Nusrat Jahan'),
      createdAt: '2026-12-05T04:00:00.000Z',
    },
    {
      id: 'as2',
      role: 'INTERVIEWER',
      user: person('u2', 'Riad Hossain'),
      createdAt: '2026-12-05T04:00:00.000Z',
    },
  ],
  eligible: {
    CV_SORTER: [person('u3', 'Farhan Kabir')],
    INTERVIEWER: [person('u4', 'Shahed Karim')],
    TECH_REVIEWER: [person('u5', 'Imtiaz Ahmed')],
  },
  ...over,
});
const base = {
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['circular.view', 'circular.assign'] }) },
  'GET /circulars/c1': { body: { data: detail } },
};

describe('assignments tab', () => {
  it('shows three cards with who is assigned and only eligible people in the pickers', async () => {
    mockApi({ ...base, 'GET /circulars/c1/assignments': { body: { data: view() } } });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('tab', { name: 'Assignments' }));
    const sorters = await screen.findByRole('region', { name: 'CV sorters' });
    expect(within(sorters).getByText('Nusrat Jahan')).toBeInTheDocument();
    expect(within(sorters).getByRole('option', { name: 'Farhan Kabir' })).toBeInTheDocument();
    expect(within(sorters).queryByRole('option', { name: 'Shahed Karim' })).not.toBeInTheDocument();
    expect(
      within(sorters).getByText('Only people with the CV sorter role can be picked.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Interviewers' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Tech reviewers' })).toBeInTheDocument();
  });

  it('the tech reviewers card only appears on tech circulars', async () => {
    mockApi({
      ...base,
      'GET /circulars/c1/assignments': {
        body: { data: view({ circular: { id: 'c1', title: 'x', isTechRole: false } }) },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('tab', { name: 'Assignments' }));
    await screen.findByRole('region', { name: 'CV sorters' });
    expect(screen.queryByRole('region', { name: 'Tech reviewers' })).not.toBeInTheDocument();
  });

  it('choosing a person adds them; Remove deletes the assignment', async () => {
    const calls = mockApi({
      ...base,
      'GET /circulars/c1/assignments': { body: { data: view() } },
      'POST /circulars/c1/assignments': { status: 201, body: { data: {} } },
      'DELETE /circulars/c1/assignments/as1': { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('tab', { name: 'Assignments' }));
    await user.selectOptions(await screen.findByLabelText('Add a CV sorter'), 'u3');
    await vi.waitFor(() =>
      expect(
        calls.find((c) => c.method === 'POST' && c.path === '/circulars/c1/assignments')?.body,
      ).toEqual({ userId: 'u3', role: 'CV_SORTER' }),
    );
    await user.click(screen.getByRole('button', { name: 'Remove Nusrat Jahan' }));
    await vi.waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.path === '/circulars/c1/assignments/as1'),
      ).toBe(true),
    );
  });

  it('someone who may not assign sees the lists without Remove or pickers', async () => {
    mockApi({
      ...base,
      'GET /circulars/c1/assignments': { body: { data: view({ canAssign: false }) } },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('tab', { name: 'Assignments' }));
    await screen.findByText('Nusrat Jahan');
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Add a CV sorter')).not.toBeInTheDocument();
  });
});
