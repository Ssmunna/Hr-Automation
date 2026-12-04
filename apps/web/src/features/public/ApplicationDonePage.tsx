import { CheckCircle2 } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';

export function ApplicationDonePage() {
  const statusUrl = (useLocation().state as { statusUrl?: string } | null)?.statusUrl;
  return (
    <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-8 text-center">
      <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
      <h1 className="mt-3 text-h2 font-semibold">Application submitted</h1>
      <p className="mt-2 text-body text-muted-foreground">
        Thank you. We sent a confirmation to your email. Keep it: it has your personal link to
        follow the application.
      </p>
      {statusUrl && (
        <Button asChild className="mt-5 w-full">
          <Link to={statusUrl}>Follow my application</Link>
        </Button>
      )}
      <Link to="/jobs" className="mt-4 inline-block font-medium text-primary hover:underline">
        See other open positions
      </Link>
    </div>
  );
}
