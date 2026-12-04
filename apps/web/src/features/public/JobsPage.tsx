import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState } from '@/components/feedback/States';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/format';
import { EMPLOYMENT, WORK_MODE } from '@/features/circulars/hooks';
import { useJobs } from './jobs';

export function JobsPage() {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    document.title = 'Open positions';
  }, []);
  const jobs = useJobs(debounced);

  return (
    <>
      <h1 className="text-title font-semibold">Open positions</h1>
      <p className="mt-1 text-body text-muted-foreground">
        Join the team at {jobs.data?.company.name ?? 'Second Source'} in{' '}
        {jobs.data?.company.area ?? 'Dhaka'}.
      </p>
      <Input
        aria-label="Search by position or department"
        placeholder="Search by position or department"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="mt-5 h-11 bg-background"
      />
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {jobs.isLoading &&
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36" />)}
        {jobs.data?.jobs.map((j) => (
          <article
            key={j.slug}
            className="flex flex-col rounded-lg border border-border bg-card p-5"
          >
            <h2 className="text-lead font-semibold">{j.title}</h2>
            <p className="mt-1 text-body text-muted-foreground">{j.department.name}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[WORK_MODE[j.workMode], EMPLOYMENT[j.employmentType]].map((chip) => (
                <span
                  key={chip}
                  className="rounded-full bg-secondary px-2.5 py-1 text-caption font-medium text-foreground-2"
                >
                  {chip}
                </span>
              ))}
            </div>
            <div className="mt-auto flex items-end justify-between pt-4">
              <span className="text-small text-muted-foreground">
                Apply by {formatDate(j.deadline)}
              </span>
              <Link
                to={`/jobs/${j.slug}`}
                className="text-body font-medium text-primary hover:underline"
                aria-label={`View ${j.title}`}
              >
                View
              </Link>
            </div>
          </article>
        ))}
      </div>
      {jobs.isError && <ErrorState what="the open positions" onRetry={() => jobs.refetch()} />}
      {jobs.data && jobs.data.jobs.length === 0 && (
        <div className="mt-4">
          <EmptyState
            title={debounced ? 'No positions match your search' : 'No open positions right now'}
            text={debounced ? 'Try a different word.' : 'Check back soon.'}
          />
        </div>
      )}
    </>
  );
}
