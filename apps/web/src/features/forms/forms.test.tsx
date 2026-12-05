import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const base = {
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['form.manage'] }) },
};
const field = (id: string, key: string, label: string, over = {}) => ({
  id,
  key,
  label,
  type: 'TEXT',
  required: false,
  isSensitive: false,
  systemKey: null,
  position: 1,
  config: {},
  ...over,
});
const published = {
  id: 'v3',
  version: 3,
  status: 'PUBLISHED',
  publishedAt: '2026-12-01T04:00:00.000Z',
  changeNote: 'Initial',
  fields: [
    field('f1', 'full_name', 'Full name', {
      required: true,
      systemKey: 'candidate.name',
      position: 1,
    }),
    field('f2', 'expected_salary', 'Expected salary', { type: 'CURRENCY', position: 2 }),
  ],
};
const detail = (over = {}) => ({
  id: 7,
  key: 'application.default',
  name: 'Application form',
  purpose: 'APPLICATION',
  versions: [
    {
      id: 'v3',
      version: 3,
      status: 'PUBLISHED',
      publishedAt: '2026-12-01T04:00:00.000Z',
      changeNote: 'Initial',
    },
  ],
  published,
  draft: null,
  ...over,
});
const draft = {
  id: 'v4',
  version: 4,
  status: 'DRAFT',
  publishedAt: null,
  changeNote: null,
  fields: published.fields.map((f) => ({ ...f })),
};
const withDraft = detail({
  versions: [
    { id: 'v4', version: 4, status: 'DRAFT', publishedAt: null, changeNote: null },
    {
      id: 'v3',
      version: 3,
      status: 'PUBLISHED',
      publishedAt: '2026-12-01T04:00:00.000Z',
      changeNote: 'Initial',
    },
  ],
  draft,
});

describe('forms list', () => {
  it('groups forms by purpose with the published version and a draft badge', async () => {
    mockApi({
      ...base,
      'GET /forms': {
        body: {
          data: [
            {
              id: 7,
              key: 'application.default',
              name: 'Application form',
              purpose: 'APPLICATION',
              department: null,
              published: { version: 3, publishedAt: '2026-12-01T04:00:00.000Z', changeNote: 'x' },
              draft: { version: 4 },
            },
            {
              id: 8,
              key: 'circular.default',
              name: 'Circular form',
              purpose: 'CIRCULAR',
              department: null,
              published: { version: 1, publishedAt: '2026-12-01T04:00:00.000Z', changeNote: 'x' },
              draft: null,
            },
          ],
        },
      },
    });
    renderApp('/app/admin/forms');
    const app = await screen.findByRole('region', { name: 'Application' });
    expect(within(app).getByText('Application form')).toBeInTheDocument();
    expect(within(app).getByText('Draft v4')).toBeInTheDocument();
    expect(within(app).getByText(/Published v3/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Circular' })).toBeInTheDocument();
  });
});

describe('form editor', () => {
  it('without a draft it is read only and offers to start one', async () => {
    const calls = mockApi({
      ...base,
      'GET /forms/7': { body: { data: detail() } },
      'POST /forms/7/draft': { status: 201, body: { data: { id: 'v4', version: 4 } } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    expect(await screen.findByText('v3 Published')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add field' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start editing' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/forms/7/draft' && c.method === 'POST')).toBe(true),
    );
  });

  it('shows the badges, locks system fields (no Remove) and reorders', async () => {
    const calls = mockApi({
      ...base,
      'GET /forms/7': { body: { data: withDraft } },
      'POST /form-versions/v4/reorder': { status: 204 },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    expect(await screen.findByText(/v3 Published · editing Draft v4/)).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Full name' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Expected salary' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move Expected salary up' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/form-versions/v4/reorder')?.body).toEqual({
        fieldIds: ['f2', 'f1'],
      }),
    );
  });

  it('adds a field: type picker, label, key made from the label', async () => {
    const calls = mockApi({
      ...base,
      'GET /forms/7': { body: { data: withDraft } },
      'POST /form-versions/v4/fields': { status: 201, body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    await user.click(await screen.findByRole('button', { name: 'Add field' }));
    await user.click(await screen.findByRole('button', { name: 'Short text' }));
    await user.type(await screen.findByLabelText('Label'), 'Portfolio website');
    expect(screen.getByLabelText('Key')).toHaveValue('portfolio_website');
    await user.click(screen.getByRole('button', { name: 'Save field' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/form-versions/v4/fields')?.body).toMatchObject({
        key: 'portfolio_website',
        label: 'Portfolio website',
        type: 'TEXT',
        required: false,
      }),
    );
  });

  it('a published key cannot be renamed and a system field stays required', async () => {
    mockApi({ ...base, 'GET /forms/7': { body: { data: withDraft } } });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    await user.click(await screen.findByRole('button', { name: 'Edit Full name' }));
    expect(await screen.findByLabelText('Key')).toBeDisabled();
    expect(screen.getByLabelText('Required')).toBeDisabled();
    expect(screen.getByLabelText('Required')).toBeChecked();
  });

  it('edit: the input type, required, placeholder and limits can all be changed on a new field; a published one keeps its type', async () => {
    const withNew = detail({
      ...withDraft,
      draft: {
        ...draft,
        fields: [...draft.fields, field('f3', 'portfolio', 'Portfolio', { position: 3 })],
      },
    });
    const calls = mockApi({
      ...base,
      'GET /forms/7': { body: { data: withNew } },
      'PATCH /form-fields/f3': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');

    // a field that went out in a published version: its type is fixed
    await user.click(await screen.findByRole('button', { name: 'Edit Expected salary' }));
    expect(await screen.findByLabelText('Input type')).toBeDisabled();
    await user.keyboard('{Escape}');

    // a new field: pick any type, make it required, add a placeholder
    await user.click(await screen.findByRole('button', { name: 'Edit Portfolio' }));
    const type = await screen.findByLabelText('Input type');
    expect(type).toBeEnabled();
    await user.selectOptions(type, 'TEXTAREA');
    await user.click(screen.getByLabelText('Required'));
    await user.type(screen.getByLabelText('Placeholder'), 'Link to your best work');
    await user.type(screen.getByLabelText('Longest answer (characters)'), '300');
    await user.click(screen.getByRole('button', { name: 'Save field' }));
    await vi.waitFor(() =>
      expect(
        calls.find((c) => c.method === 'PATCH' && c.path === '/form-fields/f3')?.body,
      ).toMatchObject({
        type: 'TEXTAREA',
        required: true,
        config: { placeholder: 'Link to your best work', maxLength: 300 },
      }),
    );
  });

  it('options fields need at least one option', async () => {
    const calls = mockApi({ ...base, 'GET /forms/7': { body: { data: withDraft } } });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    await user.click(await screen.findByRole('button', { name: 'Add field' }));
    await user.click(await screen.findByRole('button', { name: 'Dropdown' }));
    await user.type(await screen.findByLabelText('Label'), 'Notice period');
    await user.click(screen.getByRole('button', { name: 'Save field' }));
    expect(await screen.findByText('Add at least one option.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/fields'))).toBe(false);
  });

  it('publishing shows what changed and needs a change note', async () => {
    const calls = mockApi({
      ...base,
      'GET /forms/7': { body: { data: withDraft } },
      'GET /form-versions/v4/preflight': {
        body: {
          data: {
            problems: [],
            diff: {
              added: ['portfolio'],
              removed: [],
              changed: [{ key: 'expected_salary', fields: ['label'] }],
            },
          },
        },
      },
      'POST /form-versions/v4/publish': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('1 field added · 1 changed')).toBeInTheDocument();
    const publish = screen.getAllByRole('button', { name: 'Publish' }).at(-1)!;
    expect(publish).toBeDisabled();
    await user.type(screen.getByLabelText(/What changed/), 'Added portfolio link');
    await user.click(publish);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/form-versions/v4/publish')?.body).toEqual({
        changeNote: 'Added portfolio link',
      }),
    );
  });

  it('publishing is blocked when the draft has problems', async () => {
    mockApi({
      ...base,
      'GET /forms/7': { body: { data: withDraft } },
      'GET /form-versions/v4/preflight': {
        body: {
          data: {
            problems: ['expected_salary: type changed from TEXT to CURRENCY.'],
            diff: { added: [], removed: [], changed: [] },
          },
        },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/type changed from TEXT to CURRENCY/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/What changed/), 'Trying anyway');
    expect(screen.getAllByRole('button', { name: 'Publish' }).at(-1)).toBeDisabled();
  });

  it('version history: view an old version and restore it as a draft', async () => {
    const calls = mockApi({
      ...base,
      'GET /forms/7': { body: { data: detail() } },
      'GET /form-versions/v3': {
        body: {
          data: { snapshot: { fields: [{ key: 'full_name', label: 'Full name', type: 'TEXT' }] } },
        },
      },
      'POST /forms/7/draft': { status: 201, body: { data: { id: 'v4', version: 4 } } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/forms/7');
    const history = await screen.findByRole('region', { name: 'Version history' });
    await user.click(within(history).getByRole('button', { name: 'View' }));
    expect(await within(history).findByText(/full_name/)).toBeInTheDocument();
    await user.click(within(history).getByRole('button', { name: 'Restore as draft' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/forms/7/draft')?.body).toEqual({ fromVersionId: 'v3' }),
    );
  });
});
