import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { baseHandlers, meBody, mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const unauthenticated = {
  'GET /auth/me': {
    status: 401,
    body: { error: { code: 'UNAUTHENTICATED', message: 'Sign in required' } },
  },
};

describe('sign in', () => {
  it('sends an unauthenticated visitor to /login', async () => {
    mockApi({ ...unauthenticated });
    const { router } = renderApp('/app');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(router.state.location.pathname).toBe('/login');
  });

  it('signs in and lands on the home page with the user in the header', async () => {
    let signedIn = false;
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': () =>
        signedIn ? { body: meBody({ name: 'Safwana Rahman' }) } : unauthenticated['GET /auth/me'],
      'POST /auth/login': () => ((signedIn = true), { body: { data: { id: 'u1' } } }),
    });
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'safwana@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'My tasks' });
    expect(screen.getByText('Safwana Rahman')).toBeInTheDocument();
    const login = calls.find((c) => c.path === '/auth/login');
    expect(login?.body).toEqual({
      email: 'safwana@example.com',
      password: 'correct horse battery',
    });
  });

  it('shows a friendly error for a wrong password and the lock banner after too many attempts', async () => {
    let status = 401;
    mockApi({
      ...unauthenticated,
      'POST /auth/login': () => ({
        status,
        body: {
          error: { code: status === 429 ? 'RATE_LIMITED' : 'UNAUTHENTICATED', message: 'x' },
        },
      }),
    });
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'a@example.com');
    await user.type(screen.getByLabelText('Password'), 'whatever password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email or password is wrong.')).toBeInTheDocument();
    status = 429;
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByText('Too many attempts. Try again in 15 minutes.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  it('forgot password always shows the same confirmation', async () => {
    const calls = mockApi({
      ...unauthenticated,
      'POST /auth/password/forgot': {
        status: 429,
        body: { error: { code: 'RATE_LIMITED', message: 'slow down' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/forgot');
    await user.type(await screen.findByLabelText('Email'), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(
      await screen.findByText('If this email exists, we sent a reset link.'),
    ).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/auth/password/forgot')).toBe(true);
  });
});

describe('set password from an invite link', () => {
  it('validates length and match before calling the API, then signs in', async () => {
    let done = false;
    const calls = mockApi({
      ...baseHandlers,
      'GET /auth/me': () => (done ? { body: meBody() } : unauthenticated['GET /auth/me']),
      'POST /auth/invite/accept': () => ((done = true), { body: { data: { ok: true } } }),
    });
    const user = userEvent.setup();
    renderApp('/set-password/tok_abcdefghijklmnopqrstuvwxyz');
    await user.type(await screen.findByLabelText('Password'), 'short');
    await user.type(screen.getByLabelText('Confirm password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Set password and sign in' }));
    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/auth/invite/accept')).toBe(false);

    await user.clear(screen.getByLabelText('Password'));
    await user.clear(screen.getByLabelText('Confirm password'));
    await user.type(screen.getByLabelText('Password'), 'a long enough passphrase');
    await user.type(screen.getByLabelText('Confirm password'), 'a long enough passphrase');
    await user.click(screen.getByRole('button', { name: 'Set password and sign in' }));
    await screen.findByRole('heading', { name: 'My tasks' });
    expect(calls.find((c) => c.path === '/auth/invite/accept')?.body).toEqual({
      token: 'tok_abcdefghijklmnopqrstuvwxyz',
      password: 'a long enough passphrase',
    });
  });

  it('an expired or used link shows the expired card', async () => {
    mockApi({
      ...unauthenticated,
      'POST /auth/invite/accept': {
        status: 410,
        body: { error: { code: 'TOKEN_INVALID', message: 'expired' } },
      },
    });
    const user = userEvent.setup();
    renderApp('/set-password/tok_abcdefghijklmnopqrstuvwxyz');
    await user.type(await screen.findByLabelText('Password'), 'a long enough passphrase');
    await user.type(screen.getByLabelText('Confirm password'), 'a long enough passphrase');
    await user.click(screen.getByRole('button', { name: 'Set password and sign in' }));
    expect(
      await screen.findByRole('heading', { name: 'This link has expired' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Back to sign in' })).toBeInTheDocument(),
    );
  });
});
