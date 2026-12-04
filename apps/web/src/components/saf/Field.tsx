import * as React from 'react';
import { cn } from '@/lib/cn';
import { Label } from '@/components/ui/input';

/** Label above, control, then the error in red (or a hint). The control gets aria-invalid for the red border. */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  className,
  children,
  inject = true,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
  /** Set false when the child is not the input itself (the caller wires id and aria-invalid). */
  inject?: boolean;
}) {
  const generated = React.useId();
  const id = htmlFor ?? generated;
  const child =
    inject &&
    React.isValidElement<{
      id?: string;
      'aria-invalid'?: boolean;
      'aria-describedby'?: string;
    }>(children)
      ? React.cloneElement(children, {
          id,
          'aria-invalid': Boolean(error) || undefined,
          'aria-describedby': error || hint ? `${id}-note` : undefined,
        })
      : children;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {child}
      {(error || hint) && (
        <p
          id={`${id}-note`}
          className={cn('text-caption', error ? 'text-destructive-text' : 'text-muted-foreground')}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
