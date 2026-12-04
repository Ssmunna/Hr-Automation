import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';

const KINDS = {
  teal: { box: 'border-primary/30 bg-primary-tint text-foreground', icon: Info },
  amber: {
    box: 'border-banner-amber-border bg-banner-amber-bg text-banner-amber-fg',
    icon: AlertTriangle,
  },
  red: { box: 'border-banner-red-border bg-banner-red-bg text-banner-red-fg', icon: XCircle },
  green: {
    box: 'border-banner-green-border bg-banner-green-bg text-banner-green-fg',
    icon: CheckCircle2,
  },
  info: { box: 'border-info/30 bg-info/5 text-info', icon: Info },
} as const;

export function Banner({
  kind = 'teal',
  title,
  children,
  className,
}: {
  kind?: keyof typeof KINDS;
  title?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const { box, icon: Icon } = KINDS[kind];
  return (
    <div
      role={kind === 'red' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border px-4 py-3', box, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="text-body">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'text-small' : ''}>{children}</div>}
      </div>
    </div>
  );
}
