import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const row = (over = {}) => ({
  id: 'c1',
  code: 'CIR-2026-014',
  slug: 'backend-engineer-cir-2026-014',
  title: 'Backend Engineer',
  department: { id: 1, name: 'Engineering' },
  isTechRole: true,
  workMode: 'ON_SITE',
  employmentType: 'FULL_TIME',
  vacancies: 2,
  deadline: '2026-12-30',
  status: 'PENDING_APPROVAL',
  applicationsCount: 0,
  ...over,
});
const list = (rows = [row()], counts = { PENDING_APPROVAL: 1, DRAFT: 2 }) => ({
  body: { data: rows, meta: { page: 1, pageSize: 10, total: rows.length }, counts },
});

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
    {
      key: 'vacancies',
      label: 'Vacancies',
      type: 'NUMBER',
      required: true,
      config: { min: 1, max: 500, integer: true },
      isSensitive: false,
      systemKey: 'circular.vacancies',
    },
    {
      key: 'qualifications',
      label: 'Required qualifications',
      type: 'TEXTAREA',
      required: true,
      config: {},
      isSensitive: false,
      systemKey: null,
    },
  ],
};
const detail = (over = {}) => ({
  ...row(),
  departmentId: 1,
  department: { id: 1, name: 'Engineering', code: 'ENG' },
  officeLocationId: null,
  applicationFormId: null,
  salaryMin: null,
  salaryMax: null,
  showSalary: false,
  returnComment: null,
  createdById: 'u1',
  version: 3,
  publishedAt: null,
  formVersionId: 'v1',
  snapshot,
  answers: {
    title: 'Backend Engineer',
    vacancies: 2,
    qualifications: 'BSc in CSE\n3 years of Node.js',
  },
  counts: {},
  allowedActions: ['edit', 'approve', 'return'],
  ...over,
});
const asHr = {
  'GET /auth/me': {
    body: meBody({ permissions: ['circular.view', 'circular.approve', 'circular.create'] }),
  },
  ...baseHandlers,
};

describe('circulars list', () => {
  it('shows status tabs with counts, rows with status badges, and New circular only for people who can create', async () => {
    mockApi({ ...asHr, 'GET /circulars': list() });
    renderApp('/app/circulars');
    expect(await screen.findByText('Backend Engineer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Draft\s*2$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^All\s*3$/ })).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Pending HR approval')).toBeInTheDocument();
    expect(screen.getByText('CIR-2026-014 · Tech role')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New circular' })).toBeInTheDocument();
  });

  it('a sorter with only view rights has no New circular button', async () => {
    mockApi({
      ...baseHandlers,
      'GET /auth/me': { body: meBody({ permissions: ['circular.view'] }) },
      'GET /circulars': list(),
    });
    renderApp('/app/circulars');
    await screen.findByText('Backend Engineer');
    expect(screen.queryByRole('link', { name: 'New circular' })).not.toBeInTheDocument();
  });

  it('filters by tab with the status in the request', async () => {
    const calls = mockApi({ ...asHr, 'GET /circulars': list() });
    const user = userEvent.setup();
    renderApp('/app/circulars');
    await user.click(await screen.findByRole('button', { name: /^Draft/ }));
    await vi.waitFor(() => expect(calls.some((c) => c.path.includes('status=DRAFT'))).toBe(true));
  });

  it('a department supervisor (department grant only) can open the list', async () => {
    mockApi({
      ...baseHandlers,
      'GET /auth/me': {
        body: {
          data: {
            ...meBody().data,
            permissions: [],
            departmentPermissions: { 'circular.view': [1] },
          },
        },
      },
      'GET /circulars': list(),
    });
    renderApp('/app/circulars');
    expect(await screen.findByText('Backend Engineer')).toBeInTheDocument();
  });
});

describe('circular detail', () => {
  it('HR sees the approval banner and only the actions the API allows', async () => {
    mockApi({ ...asHr, 'GET /circulars/c1': { body: { data: detail() } } });
    renderApp('/app/circulars/c1');
    expect(
      await screen.findByText('This circular is waiting for your approval'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve and publish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit for approval' })).not.toBeInTheDocument();
    expect(screen.getByText('BSc in CSE')).toBeInTheDocument();
  });

  it('the creator sees Submit and no approval buttons; a returned circular shows HR’s comment', async () => {
    mockApi({
      ...asHr,
      'GET /circulars/c1': {
        body: {
          data: detail({
            status: 'RETURNED',
            returnComment: 'Please add the salary range.',
            allowedActions: ['edit', 'submit'],
          }),
        },
      },
    });
    renderApp('/app/circulars/c1');
    expect(await screen.findByText('Please add the salary range.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve and publish' })).not.toBeInTheDocument();
  });

  it('returning needs a reason of 5+ characters, then calls the API with the comment', async () => {
    const calls = mockApi({
      ...asHr,
      'GET /circulars/c1': { body: { data: detail() } },
      'POST /circulars/c1/return': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('button', { name: 'Return with comment' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Return' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Reason'), 'Add the salary');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/circulars/c1/return')?.body).toEqual({
        comment: 'Add the salary',
      }),
    );
  });

  it('approving sends the version and an Idempotency-Key', async () => {
    const seen: Record<string, string>[] = [];
    mockApi({
      ...asHr,
      'GET /circulars/c1': { body: { data: detail() } },
      'POST /circulars/c1/approve': { body: { data: {} } },
    });
    const original = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (String(url).endsWith('/approve')) seen.push(init.headers as Record<string, string>);
        return (original as typeof fetch)(url, init);
      }),
    );
    const user = userEvent.setup();
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('button', { name: 'Approve and publish' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Approve and publish',
      }),
    );
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]!['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('approving warns when nobody is assigned, and the page points to Assignments', async () => {
    const none = {
      circular: { id: 'c1', title: 'T', isTechRole: false },
      canAssign: true,
      assignments: [],
      eligible: {},
    };
    const user = userEvent.setup();
    mockApi({
      ...asHr,
      'GET /circulars/c1': {
        body: { data: { ...detail(), allowedActions: ['edit', 'approve', 'return', 'assign'] } },
      },
      'GET /circulars/c1/assignments': { body: { data: none } },
    });
    renderApp('/app/circulars/c1');
    expect(await screen.findByText('Assign people to this circular')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Nobody is assigned yet')).toBeInTheDocument();
    expect(within(dialog).getByText(/No CV sorter/)).toBeInTheDocument();
    expect(within(dialog).getByText(/No interviewer/)).toBeInTheDocument();
  });

  it('no warning when a CV sorter and an interviewer are assigned', async () => {
    const person = (role: string, id: string) => ({
      id,
      role,
      user: { id, name: id, email: `${id}@x.test` },
      createdAt: '2026-12-05T04:00:00.000Z',
    });
    const user = userEvent.setup();
    mockApi({
      ...asHr,
      'GET /circulars/c1': { body: { data: detail() } },
      'GET /circulars/c1/assignments': {
        body: {
          data: {
            circular: { id: 'c1', title: 'T', isTechRole: false },
            canAssign: true,
            assignments: [person('CV_SORTER', 's1'), person('INTERVIEWER', 'i1')],
            eligible: {},
          },
        },
      },
    });
    renderApp('/app/circulars/c1');
    await user.click(await screen.findByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Nobody is assigned yet')).not.toBeInTheDocument();
    expect(screen.queryByText('Assign people to this circular')).not.toBeInTheDocument();
  });
});

describe('new circular', () => {
  it('a supervisor chooses a department and saves a draft; the API gets the form version, department and answers', async () => {
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': {
        body: {
          data: {
            ...meBody().data,
            permissions: [],
            departmentPermissions: { 'circular.create': [1], 'circular.view': [1] },
          },
        },
      },
      'GET /circulars/form': { body: { data: { versionId: 'v1', snapshot } } },
      'GET /departments': {
        body: {
          data: [
            { id: 1, code: 'ENG', name: 'Engineering', isActive: true },
            { id: 2, code: 'MKT', name: 'Marketing', isActive: true },
          ],
        },
      },
      'GET /office-locations': { body: { data: [] } },
      'POST /circulars': { status: 201, body: { data: { id: 'new1' } } },
      'GET /circulars/new1': {
        body: {
          data: detail({
            id: 'new1',
            status: 'DRAFT',
            allowedActions: ['edit', 'submit', 'delete'],
          }),
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/circulars/new');
    const dept = await screen.findByLabelText('Department');
    expect(within(dept).queryByRole('option', { name: 'Marketing' })).not.toBeInTheDocument(); // only departments they may create for
    await user.type(screen.getByLabelText('Position title'), 'Backend Engineer');
    await user.type(screen.getByLabelText('Vacancies'), '2');
    await user.type(screen.getByLabelText('Required qualifications'), 'BSc in CSE');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Choose a department')).toBeInTheDocument();
    await user.selectOptions(dept, '1');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'POST' && c.path === '/circulars')?.body).toEqual({
        versionId: 'v1',
        answers: { title: 'Backend Engineer', vacancies: 2, qualifications: 'BSc in CSE' },
        departmentId: 1,
        officeLocationId: null,
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Backend Engineer' })).toBeInTheDocument();
  });
});
