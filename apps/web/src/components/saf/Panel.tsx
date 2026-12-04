import { cn } from '@/lib/cn';
import { Card } from '@/components/ui/card';

export function Panel({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('p-4', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-lead font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </Card>
  );
}

export function KeyValueGrid({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-caption text-muted-foreground">{i.label}</dt>
          <dd className="mt-0.5 text-body">{i.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'teal' | 'amber' | 'red';
}) {
  const color = { teal: 'text-primary', amber: 'text-warning', red: 'text-destructive-text' }[
    tone ?? 'teal'
  ];
  return (
    <Card className="p-4">
      <p className="text-small text-muted-foreground">{label}</p>
      <p className={cn('mt-1 text-title font-semibold', tone ? color : '')}>{value}</p>
    </Card>
  );
}
