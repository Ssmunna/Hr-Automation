import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { forgotPasswordSchema, loginSchema, passwordSchema } from '@saf/schemas';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/saf/Field';
import { Banner } from '@/components/saf/Banner';
import { Logo } from '@/app/layouts/AuthLayout';
import { ApiError, send } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import { useMe } from './useMe';

const h1 = 'mt-6 text-title font-semibold';
const sub = 'mt-1 text-body text-muted-foreground';
const linkClass = 'text-primary underline underline-offset-2';

export function LoginPage() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const [error, setError] = useState<{ locked: boolean; message: string }>();
  const form = useForm<z.input<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  if (me)
    return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/app'} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      await send('POST', '/auth/login', values);
      await qc.invalidateQueries({ queryKey: qk.me });
      navigate((location.state as { from?: string } | null)?.from ?? '/app', { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.status === 429)
        setError({ locked: true, message: 'Too many attempts. Try again in 15 minutes.' });
      else
        setError({
          locked: false,
          message:
            e instanceof ApiError && e.status === 401
              ? 'Email or password is wrong.'
              : 'Something went wrong. Try again.',
        });
    }
  });

  return (
    <>
      <Logo subtitle />
      <h1 className={h1}>Sign in</h1>
      {!error && <p className={sub}>Use your work email.</p>}
      {error && (
        <Banner kind="red" className="mt-4">
          {error.message}
        </Banner>
      )}
      <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
        <Field label="Email" error={form.formState.errors.email?.message}>
          <Input type="email" autoComplete="username" {...form.register('email')} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="text-small font-medium">
              Password
            </label>
            <Link to="/forgot" className="text-small text-primary underline underline-offset-2">
              Forgot password?
            </Link>
          </div>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            aria-invalid={Boolean(form.formState.errors.password) || undefined}
            {...form.register('password')}
          />
        </div>
        <Button type="submit" disabled={form.formState.isSubmitting || error?.locked}>
          Sign in
        </Button>
      </form>
    </>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm<z.input<typeof forgotPasswordSchema>>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });
  const onSubmit = form.handleSubmit(async (values) => {
    await send('POST', '/auth/password/forgot', values).catch(() => undefined); // always shows the same answer
    setSent(true);
  });
  if (sent) {
    return (
      <>
        <Logo />
        <h1 className={h1}>Check your email</h1>
        <Banner kind="info" className="mt-4">
          If this email exists, we sent a reset link.
        </Banner>
        <p className="mt-4 text-center">
          <Link to="/login" className={linkClass}>
            Back to sign in
          </Link>
        </p>
      </>
    );
  }
  return (
    <>
      <Logo />
      <h1 className={h1}>Reset your password</h1>
      <p className={sub}>Enter your email and we will send a reset link.</p>
      <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
        <Field label="Email" error={form.formState.errors.email?.message}>
          <Input type="email" autoComplete="username" {...form.register('email')} />
        </Field>
        <Button type="submit" disabled={form.formState.isSubmitting}>
          Send reset link
        </Button>
        <p className="text-center">
          <Link to="/login" className={linkClass}>
            Back to sign in
          </Link>
        </p>
      </form>
    </>
  );
}

const newPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'The passwords do not match',
  });

/** Invite link (`/set-password/:token`) and reset link (`/reset-password/:token`): same form, different endpoint. */
export function SetPasswordPage({ mode }: { mode: 'invite' | 'reset' }) {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [expired, setExpired] = useState(false);
  const form = useForm<z.input<typeof newPasswordSchema>>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: '', confirm: '' },
  });

  const onSubmit = form.handleSubmit(async ({ password }) => {
    try {
      await send('POST', mode === 'invite' ? '/auth/invite/accept' : '/auth/password/reset', {
        token,
        password,
      });
      await qc.invalidateQueries({ queryKey: qk.me });
      navigate(mode === 'invite' ? '/app' : '/login', { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) setExpired(true);
      else if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') {
        for (const [path, message] of Object.entries(e.fieldErrors()))
          form.setError(path as 'password', { message });
      } else form.setError('root', { message: 'Something went wrong. Try again.' });
    }
  });

  if (expired) {
    return (
      <>
        <Logo />
        <div className="mt-6 flex size-14 items-center justify-center rounded-full bg-tone-amber-bg text-tone-amber-fg">
          <Clock className="size-6" aria-hidden />
        </div>
        <h1 className="mt-4 text-title font-semibold">This link has expired</h1>
        <p className={sub}>
          {mode === 'invite'
            ? 'Ask your admin to send you a new invite.'
            : 'Request a new reset link.'}
        </p>
        <p className="mt-4">
          <Link to={mode === 'invite' ? '/login' : '/forgot'} className={linkClass}>
            {mode === 'invite' ? 'Back to sign in' : 'Send a new link'}
          </Link>
        </p>
      </>
    );
  }
  return (
    <>
      <Logo />
      <h1 className={h1}>{mode === 'invite' ? 'Set your password' : 'Choose a new password'}</h1>
      <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
        <Field
          label="Password"
          hint="At least 10 characters"
          error={form.formState.errors.password?.message}
        >
          <Input type="password" autoComplete="new-password" {...form.register('password')} />
        </Field>
        <Field label="Confirm password" error={form.formState.errors.confirm?.message}>
          <Input type="password" autoComplete="new-password" {...form.register('confirm')} />
        </Field>
        {form.formState.errors.root && (
          <Banner kind="red">{form.formState.errors.root.message}</Banner>
        )}
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {mode === 'invite' ? 'Set password and sign in' : 'Save password'}
        </Button>
      </form>
    </>
  );
}
