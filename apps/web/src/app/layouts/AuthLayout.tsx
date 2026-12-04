import { Outlet } from 'react-router';

export function Logo({ subtitle }: { subtitle?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex size-10 items-center justify-center rounded-lg bg-primary text-lead font-semibold text-primary-foreground">
        S
      </div>
      <span className="text-lead font-semibold">SAF</span>
      {subtitle && <span className="text-body text-muted-foreground">Second Source</span>}
    </div>
  );
}

/** Centred card on the page background, used by sign-in, forgot and set-password. */
export function AuthLayout() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-10">
      <div className="w-full max-w-[420px] rounded-lg border border-border bg-card p-8">
        <Outlet />
      </div>
    </main>
  );
}
