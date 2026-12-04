import { useEffect } from 'react';
import { Check } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { useStatus, type StatusView } from './apply';

const STEPS = [
  {
    key: 'REVIEW',
    label: 'Review',
    done: 'We have read your application.',
    next: 'We will read your application.',
  },
  {
    key: 'INTERVIEW',
    label: 'Interview',
    done: 'Your interview is done.',
    next: 'A short conversation with our team.',
  },
  {
    key: 'FINAL_INTERVIEW',
    label: 'Final interview',
    done: 'You met the CEO.',
    next: 'A short meeting with the CEO.',
  },
  {
    key: 'DECISION',
    label: 'Decision',
    done: 'You received our decision.',
    next: 'We will email you the result.',
  },
] as const;

const indexOf = (step: StatusView['step']) =>
  Math.max(
    0,
    STEPS.findIndex((s) => s.key === (step === 'APPLIED' ? 'REVIEW' : step)),
  );

export function StatusPage() {
  const { token = '' } = useParams();
  const q = useStatus(token);
  useEffect(() => {
    document.title = 'Your application';
  }, []);

  if (q.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-60" />
      </div>
    );
  if (q.isError || !q.data) {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-h2 font-semibold">This link is not valid any more</p>
        <p className="mt-2 text-body text-muted-foreground">
          Check the latest email we sent you, or apply again.
        </p>
        <Link to="/jobs" className="mt-4 inline-block font-medium text-primary hover:underline">
          See open positions
        </Link>
      </div>
    );
  }
  const s = q.data;
  const current = indexOf(s.step);

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-title font-semibold">Your application</h1>
      <p className="mt-1 text-body text-muted-foreground">
        {s.circularTitle}
        {s.appliedAt ? ` · applied ${formatDate(s.appliedAt)}` : ''}
      </p>
      {s.rejected ? (
        <section className="mt-6 rounded-lg border border-border bg-card p-6">
          <h2 className="text-lead font-semibold">Thank you for applying</h2>
          <p className="mt-2 text-body">{s.message}</p>
        </section>
      ) : (
        <>
          <ol className="mt-6 rounded-lg border border-border bg-card p-5" aria-label="Progress">
            {STEPS.map((step, i) => {
              const state = i < current ? 'done' : i === current ? 'current' : 'next';
              return (
                <li
                  key={step.key}
                  aria-current={state === 'current' ? 'step' : undefined}
                  className="flex gap-4 py-3"
                >
                  <span
                    className={cn(
                      'flex size-10 shrink-0 items-center justify-center rounded-full border-2 text-body font-semibold',
                      state === 'done' && 'border-primary bg-primary text-primary-foreground',
                      state === 'current' && 'border-primary text-primary',
                      state === 'next' && 'border-input text-faint',
                    )}
                  >
                    {state === 'done' ? <Check className="size-4" aria-label="Done" /> : i + 1}
                  </span>
                  <span>
                    <span
                      className={cn(
                        'block text-body font-semibold',
                        state === 'next' && 'text-faint',
                      )}
                    >
                      {step.label}
                    </span>
                    <span className="block text-body text-muted-foreground">
                      {state === 'done' ? step.done : state === 'current' ? s.message : step.next}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
          {s.canEdit && (
            <Button asChild variant="outline" className="mt-4 w-full">
              <Link to={`/status/${token}/edit`}>Edit my application</Link>
            </Button>
          )}
        </>
      )}
    </div>
  );
}
