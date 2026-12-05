import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const company = {
  name: 'Second Source',
  area: 'Dhaka',
  address: 'House 12, Road 5',
  email: 'jobs@example.test',
};
const f = (key: string, type: string, over: Record<string, unknown> = {}) => ({
  key,
  label: key,
  type,
  required: false,
  config: {},
  isSensitive: false,
  systemKey: null,
  ...over,
});
const snapshot = {
  fields: [
    f('sec_personal', 'SECTION', { label: 'Personal information' }),
    f('full_name', 'TEXT', { label: 'Full name', required: true }),
    f('email', 'EMAIL', { label: 'Email', required: true }),
    f('nid', 'TEXT', {
      label: 'NID number',
      required: true,
      isSensitive: true,
      config: {
        pattern: '^\\d{10}$|^\\d{13}$|^\\d{17}$',
        patternMessage: 'Enter 10, 13 or 17 digits',
      },
    }),
    f('sec_cv', 'SECTION', { label: 'Your CV' }),
    f('cv', 'FILE', { label: 'CV', required: true, config: { accept: ['application/pdf'] } }),
    f('consent', 'CHECKBOX', {
      label: 'WhatsApp',
      required: true,
      config: { help: 'Send me updates on WhatsApp' },
    }),
  ],
};
const form = {
  versionId: 'v1',
  snapshot,
  uploadToken: 'up.token',
  circular: { title: 'Backend Engineer', department: 'Engineering' },
};
const base = { 'GET /public/company': { body: { data: company } } };

describe('apply page', () => {
  it('walks through one step per section, marks required fields with *, and holds you on a step with problems', async () => {
    const calls = mockApi({
      ...base,
      'GET /public/jobs/be/application-form': { body: { data: form } },
    });
    const user = userEvent.setup();
    renderApp('/apply/be');
    expect(
      await screen.findByRole('heading', { name: 'Apply for Backend Engineer' }),
    ).toBeInTheDocument();
    // the progress shows both steps; only the first is open
    const progress = screen.getByRole('navigation', { name: 'Progress' });
    expect(within(progress).getAllByText('Personal information').length).toBeGreaterThan(0);
    expect(within(progress).getAllByText('Your CV').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: 'Personal information' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Your CV' })).not.toBeInTheDocument(); // hidden step
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send my application' })).not.toBeInTheDocument();

    // Next with problems stays on the step and shows them
    await user.type(screen.getByLabelText('Email *'), 'tanvir@gmail');
    await user.type(screen.getByLabelText('NID number *'), '123');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Enter 10, 13 or 17 digits')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Personal information' })).toBeVisible();

    // fixing them lets you on; Back returns without losing what was typed
    await user.type(screen.getByLabelText('Full name *'), 'Tanvir');
    await user.clear(screen.getByLabelText('Email *'));
    await user.type(screen.getByLabelText('Email *'), 'tanvir@example.com');
    await user.clear(screen.getByLabelText('NID number *'));
    await user.type(screen.getByLabelText('NID number *'), '1990123456789');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Your CV' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Send my application' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Full name *')).toHaveValue('Tanvir');

    // sending from the last step with the CV missing says so and sends nothing
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Send my application' }));
    const summary = await screen.findByRole('alert');
    expect(within(summary).getByText('Upload your CV.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('uploads the CV with the upload token, submits, and lands on the submitted page with a link to the status page', async () => {
    const uploads: Record<string, string>[] = [];
    const calls = mockApi({
      ...base,
      'GET /public/jobs/be/application-form': { body: { data: form } },
      'POST /public/jobs/be/applications': {
        status: 201,
        body: { data: { statusUrl: '/status/tok123' } },
      },
    });
    const mocked = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (String(url).endsWith('/public/files')) {
          uploads.push(init.headers as Record<string, string>);
          return {
            ok: true,
            status: 201,
            json: async () => ({
              data: { fileId: '0190a000-0000-7000-8000-000000000001', name: 'cv.pdf' },
            }),
          } as Response;
        }
        return (mocked as typeof fetch)(url, init);
      }),
    );
    const user = userEvent.setup();
    renderApp('/apply/be');
    await user.type(await screen.findByLabelText('Full name *'), 'Rafi Ahmed');
    await user.type(screen.getByLabelText('Email *'), 'rafi@example.com');
    await user.type(screen.getByLabelText('NID number *'), '1990123456789');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.upload(
      screen.getByLabelText('CV *'),
      new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' }),
    );
    await screen.findByText('cv.pdf');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Send my application' }));
    expect(
      await screen.findByRole('heading', { name: 'Application submitted' }),
    ).toBeInTheDocument();
    expect(uploads[0]!['X-Upload-Token']).toBe('up.token');
    const post = calls.find((c) => c.method === 'POST' && c.path.endsWith('/applications'));
    expect(post?.body).toEqual({
      versionId: 'v1',
      answers: {
        full_name: 'Rafi Ahmed',
        email: 'rafi@example.com',
        nid: '1990123456789',
        cv: ['0190a000-0000-7000-8000-000000000001'],
        consent: true,
      },
    });
    expect(screen.getByRole('link', { name: 'Follow my application' })).toHaveAttribute(
      'href',
      '/status/tok123',
    );
  });

  it('a duplicate shows "You have already applied" and never reveals the link', async () => {
    mockApi({
      ...base,
      'GET /public/jobs/be/application-form': { body: { data: form } },
      'POST /public/jobs/be/applications': {
        status: 409,
        body: {
          error: {
            code: 'CONFLICT',
            message: 'dup',
            details: [{ path: 'answers.email', message: 'x', reason: 'ALREADY_APPLIED' }],
          },
        },
      },
    });
    const mocked = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) =>
        String(url).endsWith('/public/files')
          ? ({
              ok: true,
              status: 201,
              json: async () => ({
                data: { fileId: '0190a000-0000-7000-8000-000000000001', name: 'cv.pdf' },
              }),
            } as Response)
          : (mocked as typeof fetch)(url, init),
      ),
    );
    const user = userEvent.setup();
    renderApp('/apply/be');
    await user.type(await screen.findByLabelText('Full name *'), 'Rafi Ahmed');
    await user.type(screen.getByLabelText('Email *'), 'rafi@example.com');
    await user.type(screen.getByLabelText('NID number *'), '1990123456789');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.upload(
      screen.getByLabelText('CV *'),
      new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' }),
    );
    await screen.findByText('cv.pdf');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Send my application' }));
    expect(await screen.findByText('You have already applied')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /status/i })).not.toBeInTheDocument();
  });

  it('a closed position shows the closed card instead of the form', async () => {
    mockApi({
      ...base,
      'GET /public/jobs/be/application-form': {
        status: 409,
        body: { error: { code: 'INVALID_STATE', message: 'closed' } },
      },
    });
    renderApp('/apply/be');
    expect(await screen.findByText('This position is closed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send my application' })).not.toBeInTheDocument();
  });
});

describe('status page', () => {
  const status = (over = {}) => ({
    circularTitle: 'Backend Engineer (Node.js)',
    company: 'Second Source',
    step: 'INTERVIEW',
    stepLabel: 'Interview',
    canEdit: false,
    message: 'You are here. Pick a time that suits you.',
    appliedAt: '2026-11-20T04:00:00.000Z',
    ...over,
  });

  it('shows the four steps with done, current and next states', async () => {
    mockApi({ ...base, 'GET /public/status/tok': { body: { data: status() } } });
    renderApp(
      '/status/tok_abcdefghijklmnopqrstuvwxyz'.replace('tok_abcdefghijklmnopqrstuvwxyz', 'tok'),
    );
    expect(
      await screen.findByText('Backend Engineer (Node.js) · applied 20 Nov 2026'),
    ).toBeInTheDocument();
    const steps = within(screen.getByRole('list', { name: 'Progress' })).getAllByRole('listitem');
    expect(steps.map((li) => li.textContent)).toEqual([
      expect.stringContaining('We have read your application.'),
      expect.stringContaining('You are here. Pick a time that suits you.'),
      expect.stringContaining('A short meeting with the CEO.'),
      expect.stringContaining('We will email you the result.'),
    ]);
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByRole('link', { name: 'Edit my application' })).not.toBeInTheDocument();
  });

  it('offers Edit my application only while it can still be edited', async () => {
    mockApi({
      ...base,
      'GET /public/status/tok': {
        body: {
          data: status({
            step: 'APPLIED',
            canEdit: true,
            message: 'We received your application.',
          }),
        },
      },
    });
    renderApp('/status/tok');
    expect(await screen.findByRole('link', { name: 'Edit my application' })).toHaveAttribute(
      'href',
      '/status/tok/edit',
    );
  });

  it('a rejection shows only the polite message', async () => {
    mockApi({
      ...base,
      'GET /public/status/tok': {
        body: {
          data: status({
            rejected: true,
            step: 'DECISION',
            message:
              'Thank you for your interest. We will not be moving forward with your application.',
          }),
        },
      },
    });
    renderApp('/status/tok');
    expect(await screen.findByText(/will not be moving forward/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Progress' })).not.toBeInTheDocument();
  });

  it('an invalid or expired link says so', async () => {
    mockApi({
      ...base,
      'GET /public/status/tok': {
        status: 410,
        body: { error: { code: 'TOKEN_INVALID', message: 'no' } },
      },
    });
    renderApp('/status/tok');
    expect(await screen.findByText('This link is not valid any more')).toBeInTheDocument();
  });
});
