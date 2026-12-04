import { Lock, Inbox, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export const LoadingState = ({ rows = 5 }: { rows?: number }) => (
  <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => (
      <Skeleton key={i} className="h-11 w-full" />
    ))}
  </div>
);

export const EmptyState = ({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: React.ReactNode;
}) => (
  <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-input px-6 py-12 text-center">
    <Inbox className="size-6 text-faint" aria-hidden />
    <p className="text-lead font-semibold">{title}</p>
    {text && <p className="max-w-sm text-body text-muted-foreground">{text}</p>}
    {action}
  </div>
);

export const ErrorState = ({ what, onRetry }: { what: string; onRetry?: () => void }) => (
  <div
    role="alert"
    className="flex flex-col items-center gap-2 rounded-lg border border-banner-red-border bg-banner-red-bg px-6 py-10 text-center"
  >
    <AlertCircle className="size-6 text-banner-red-fg" aria-hidden />
    <p className="text-lead font-semibold text-banner-red-fg">Couldn’t load {what}</p>
    {onRetry && (
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    )}
  </div>
);

export const NoPermission = () => (
  <div className="flex flex-col items-center gap-2 rounded-lg border border-border px-6 py-12 text-center">
    <Lock className="size-6 text-faint" aria-hidden />
    <p className="text-lead font-semibold">You don’t have access to this page</p>
    <p className="text-body text-muted-foreground">Ask an admin if you think you should.</p>
  </div>
);
