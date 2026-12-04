import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

beforeAll(() => {
  // ProseMirror measures text with these; jsdom has none.
  const rect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    toJSON: () => ({}),
  };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: [][Symbol.iterator],
    }) as unknown as DOMRectList;
  Document.prototype.elementFromPoint = () => null;
});
afterEach(() => vi.unstubAllGlobals());

const asHr = (roles = [{ key: 'HR', departmentId: null }]) => ({
  ...baseHandlers,
  'GET /auth/me': { body: meBody({ permissions: ['template.manage'], roles }) },
  'GET /events': {
    body: {
      data: [
        {
          key: 'application.received',
          variables: [
            { path: 'candidate.firstName', example: 'Rafi' },
            { path: 'status.url', example: 'https://x' },
          ],
          secret: ['status.url'],
        },
      ],
    },
  },
});
const tpl = (over = {}) => ({
  id: 5,
  key: 'application.received.email',
  name: 'Application received (EMAIL)',
  category: 'RECRUITMENT',
  eventKey: 'application.received',
  channel: 'EMAIL',
  locale: 'en',
  departmentId: null,
  designationKey: null,
  isEnabled: true,
  versions: [
    {
      id: 'v1',
      version: 1,
      status: 'PUBLISHED',
      publishedAt: '2026-12-01T04:00:00.000Z',
      changeNote: 'Initial',
    },
  ],
  ...over,
});
const version = (over = {}) => ({
  id: 'v1',
  version: 1,
  status: 'PUBLISHED',
  subject: 'We received your application',
  bodyHtml: '<p>Dear {{candidate.firstName}}</p>',
  bodyText: null,
  waTemplateName: null,
  waLanguage: null,
  waParams: null,
  ...over,
});
const withDraft = (over = {}) =>
  tpl({
    versions: [
      { id: 'v2', version: 2, status: 'DRAFT' },
      {
        id: 'v1',
        version: 1,
        status: 'PUBLISHED',
        publishedAt: '2026-12-01T04:00:00.000Z',
        changeNote: 'Initial',
      },
    ],
    ...over,
  });

describe('templates list', () => {
  it('groups templates by category with enabled switch', async () => {
    const calls = mockApi({
      ...asHr(),
      'GET /templates': {
        body: {
          data: [
            tpl(),
            tpl({
              id: 6,
              name: 'Circular returned',
              category: 'RECRUITMENT',
              channel: 'IN_APP',
              versions: [
                { id: 'x', version: 1, status: 'PUBLISHED' },
                { id: 'y', version: 2, status: 'DRAFT' },
              ],
            }),
            tpl({ id: 7, name: 'Polite rejection', category: 'REJECTION' }),
          ],
        },
      },
      'PATCH /templates/5': { body: { data: tpl({ isEnabled: false }) } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates');
    const rec = await screen.findByRole('region', { name: 'Recruitment' });
    expect(within(rec).getByText('Application received (EMAIL)')).toBeInTheDocument();
    expect(within(rec).getByText('Draft v2')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Rejection' })).toHaveTextContent('Polite rejection');
    await user.click(screen.getByRole('switch', { name: 'Application received (EMAIL) enabled' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/templates/5')?.body).toEqual({ isEnabled: false }),
    );
  });
});

describe('template editor', () => {
  it('shows the published wording read only and starts a draft', async () => {
    const calls = mockApi({
      ...asHr(),
      'GET /templates/5': { body: { data: tpl() } },
      'GET /template-versions/v1': { body: { data: version() } },
      'POST /templates/5/versions': { status: 201, body: { data: { id: 'v2' } } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates/5');
    expect(await screen.findByText('We received your application')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start editing' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.path === '/templates/5/versions')).toBe(
        true,
      ),
    );
  });

  it('an in-app draft saves, shows problems and blocks publishing until it is valid', async () => {
    let ok = false;
    const calls = mockApi({
      ...asHr(),
      'GET /templates/6': {
        body: {
          data: tpl({
            id: 6,
            channel: 'IN_APP',
            name: 'Inbox note',
            versions: [{ id: 'd1', version: 2, status: 'DRAFT' }],
          }),
        },
      },
      'GET /template-versions/d1': {
        body: {
          data: version({
            id: 'd1',
            status: 'DRAFT',
            channel: 'IN_APP',
            subject: null,
            bodyHtml: null,
            bodyText: 'Hello {{candidate.salary}}',
          }),
        },
      },
      'PATCH /template-versions/d1': { body: { data: {} } },
      'POST /template-versions/d1/validate': () => ({
        body: {
          data: ok
            ? { ok: true, errors: [] }
            : {
                ok: false,
                errors: [
                  {
                    message:
                      'Text body uses variables this event does not provide: candidate.salary',
                  },
                ],
              },
        },
      }),
      'POST /template-versions/d1/preview': {
        body: { data: { subject: null, html: null, text: 'Hello Rafi' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates/6');
    expect(await screen.findByText(/candidate\.salary/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    ok = true;
    const box = screen.getByLabelText('Message');
    await user.clear(box);
    await user.type(box, 'Hello there');
    await vi.waitFor(
      () =>
        expect(
          calls.find((c) => c.method === 'PATCH' && c.path === '/template-versions/d1')?.body,
        ).toMatchObject({ bodyText: 'Hello there' }),
      { timeout: 4000 },
    );
    expect(await screen.findByText('Hello Rafi')).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled(), {
      timeout: 3000,
    });
  });

  it('inserts a variable at the cursor, and publish needs a change note', async () => {
    const calls = mockApi({
      ...asHr(),
      'GET /templates/6': {
        body: {
          data: tpl({
            id: 6,
            channel: 'IN_APP',
            name: 'Inbox note',
            versions: [{ id: 'd1', version: 2, status: 'DRAFT' }],
          }),
        },
      },
      'GET /template-versions/d1': {
        body: {
          data: version({
            id: 'd1',
            status: 'DRAFT',
            subject: null,
            bodyHtml: null,
            bodyText: 'Hi ',
          }),
        },
      },
      'PATCH /template-versions/d1': { body: { data: {} } },
      'POST /template-versions/d1/validate': { body: { data: { ok: true, errors: [] } } },
      'POST /template-versions/d1/preview': {
        body: { data: { subject: null, html: null, text: 'Hi Rafi' } },
      },
      'POST /template-versions/d1/publish': { body: { data: {} } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates/6');
    await user.selectOptions(
      await screen.findByLabelText('Insert variable'),
      'candidate.firstName',
    );
    expect(screen.getByLabelText('Message')).toHaveValue('Hi {{candidate.firstName}}');
    expect(
      within(screen.getByLabelText('Insert variable')).getByText('status.url (private link)'),
    ).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled(), {
      timeout: 3000,
    });
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    const confirm = screen.getAllByRole('button', { name: 'Publish' }).at(-1)!;
    expect(confirm).toBeDisabled();
    await user.type(await screen.findByLabelText(/What changed/), 'Warmer greeting');
    await user.click(confirm);
    await vi.waitFor(() =>
      expect(calls.find((c) => c.path === '/template-versions/d1/publish')?.body).toEqual({
        changeNote: 'Warmer greeting',
      }),
    );
  });

  it('an email draft has the visual editor and plain text, the HTML tab only for admins, and can send a test', async () => {
    const calls = mockApi({
      ...asHr(),
      'GET /templates/5': { body: { data: withDraft() } },
      'GET /template-versions/v2': {
        body: { data: version({ id: 'v2', version: 2, status: 'DRAFT' }) },
      },
      'PATCH /template-versions/v2': { body: { data: {} } },
      'POST /template-versions/v2/validate': { body: { data: { ok: true, errors: [] } } },
      'POST /template-versions/v2/preview': {
        body: {
          data: {
            subject: 'We received your application',
            html: '<p>Dear Rafi</p>',
            text: 'Dear Rafi',
          },
        },
      },
      'POST /template-versions/v2/test-send': {
        status: 202,
        body: { data: { sentTo: 'hr@example.test' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates/5');
    expect(await screen.findByLabelText('Subject')).toHaveValue('We received your application');
    expect(screen.getByRole('tab', { name: 'Visual' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Plain text' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'HTML' })).not.toBeInTheDocument();
    expect(await screen.findByTitle('Email preview')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send test to me' }));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.path === '/template-versions/v2/test-send')).toBe(true),
    );
  });

  it('admins also get the raw HTML tab', async () => {
    mockApi({
      ...asHr([{ key: 'ADMIN', departmentId: null }]),
      'GET /templates/5': { body: { data: withDraft() } },
      'GET /template-versions/v2': {
        body: { data: version({ id: 'v2', version: 2, status: 'DRAFT' }) },
      },
      'POST /template-versions/v2/validate': { body: { data: { ok: true, errors: [] } } },
      'POST /template-versions/v2/preview': {
        body: { data: { subject: 's', html: '<p>x</p>', text: 'x' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates/5');
    await user.click(await screen.findByRole('tab', { name: 'HTML' }));
    expect(screen.getByLabelText('HTML body')).toHaveValue('<p>Dear {{candidate.firstName}}</p>');
  });

  it('a WhatsApp template is read only: approved name and the numbered slots', async () => {
    mockApi({
      ...asHr(),
      'GET /templates/9': {
        body: {
          data: tpl({ id: 9, channel: 'WHATSAPP', name: 'Application received (WHATSAPP)' }),
        },
      },
      'GET /template-versions/v1': {
        body: {
          data: version({
            subject: null,
            bodyHtml: null,
            waTemplateName: 'saf_application_received',
            waLanguage: 'en',
            waParams: ['candidate.firstName', 'circular.title'],
          }),
        },
      },
    });
    renderApp('/app/admin/templates/9');
    expect(await screen.findByText('saf_application_received')).toBeInTheDocument();
    expect(screen.getByText('{{1}}')).toBeInTheDocument();
    expect(screen.getByText('candidate.firstName')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start editing' })).not.toBeInTheDocument();
  });

  it('a department variant is created from the current wording', async () => {
    const calls = mockApi({
      ...asHr(),
      'GET /templates/5': { body: { data: tpl() } },
      'GET /template-versions/v1': { body: { data: version() } },
      'GET /departments': {
        body: { data: [{ id: 3, code: 'ENG', name: 'Engineering', isActive: true }] },
      },
      'POST /templates': { status: 201, body: { data: { id: 11 } } },
    });
    const user = userEvent.setup();
    renderApp('/app/admin/templates/5');
    await user.click(await screen.findByRole('button', { name: 'Add department variant' }));
    await user.selectOptions(await screen.findByLabelText('Department'), '3');
    await user.click(screen.getByRole('button', { name: 'Create variant' }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'POST' && c.path === '/templates')?.body).toMatchObject(
        {
          key: 'application.received.email.eng',
          departmentId: 3,
          eventKey: 'application.received',
          channel: 'EMAIL',
          bodyHtml: '<p>Dear {{candidate.firstName}}</p>',
        },
      ),
    );
  });
});
