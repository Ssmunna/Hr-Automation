import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { formatBDT, formatDate } from '@/lib/format';
import { EMPLOYMENT, WORK_MODE } from '@/features/circulars/hooks';
import { RichHtml } from '@/components/saf/RichText';
import { useJob } from './jobs';

/** `html` is safe HTML from the API (sanitised there; older circulars arrive as a list). */
const Card = ({ title, html }: { title: string; html?: string }) =>
  html ? (
    <section className="rounded-lg border border-border bg-card p-5">
      <h2 className="text-lead font-semibold">{title}</h2>
      <RichHtml html={html} className="mt-2" />
    </section>
  ) : null;

export function JobPage() {
  const { slug = '' } = useParams();
  const job = useJob(slug);
  const j = job.data;
  useEffect(() => {
    document.title = j ? `${j.title} · ${j.company.name}` : 'Job';
  }, [j]);

  if (job.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );
  if (job.isError) {
    const missing = job.error instanceof ApiError && job.error.status === 404;
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-title font-semibold">
          {missing ? 'We couldn’t find this position' : 'Something went wrong'}
        </p>
        <p className="mt-1 text-body text-muted-foreground">
          {missing ? 'The link may be old.' : 'Please try again in a moment.'}
        </p>
        <Link to="/jobs" className="mt-4 inline-block font-medium text-primary hover:underline">
          See all open positions
        </Link>
      </div>
    );
  }
  if (!j) return null;

  if (!j.isOpen) {
    return (
      <>
        <h1 className="text-title font-semibold">{j.title}</h1>
        <p className="mt-1 text-body text-muted-foreground">
          {j.department.name} · {j.company.name}
        </p>
        <section className="mt-5 rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-h2 font-semibold">This position is closed</p>
          <p className="mt-1 text-body text-muted-foreground">
            We are no longer taking applications for it.
          </p>
          <Link to="/jobs" className="mt-4 inline-block font-medium text-primary hover:underline">
            See all open positions
          </Link>
        </section>
      </>
    );
  }

  const facts: [string, string][] = [
    ['Department', j.department.name],
    ['Work mode', WORK_MODE[j.workMode ?? ''] ?? ''],
    ['Type', EMPLOYMENT[j.employmentType ?? ''] ?? ''],
    ...(j.salary
      ? ([
          [
            'Salary',
            `${j.salary.min ? formatBDT(j.salary.min) : ''}${j.salary.min && j.salary.max ? ' to ' : ''}${j.salary.max ? formatBDT(j.salary.max) : ''}`,
          ],
        ] as [string, string][])
      : []),
    ['Apply by', formatDate(j.deadline ?? '')],
  ];

  return (
    <div className="grid gap-6 pb-20 lg:grid-cols-[1fr_320px] lg:pb-0">
      <div className="flex flex-col gap-4">
        <header>
          <h1 className="text-title font-semibold">{j.title}</h1>
          <p className="mt-1 text-body text-muted-foreground">
            {j.department.name} · {j.company.name}, {j.company.area}
          </p>
        </header>
        <Card title="Required qualifications" html={j.qualifications} />
        <Card title="Job responsibilities" html={j.responsibilities} />
        <Card title="Benefits" html={j.benefits} />
        {j.aboutTeam && (
          <section className="rounded-lg border border-border bg-card p-5">
            <h2 className="text-lead font-semibold">About the team</h2>
            <RichHtml html={j.aboutTeam} className="mt-2" />
          </section>
        )}
      </div>
      <aside className="h-fit rounded-lg border border-border bg-card p-5 lg:sticky lg:top-6">
        <h2 className="text-lead font-semibold">Key facts</h2>
        <dl className="mt-2">
          {facts.map(([k, v]) => (
            <div
              key={k}
              className="flex justify-between gap-4 border-b border-border py-3 last:border-0"
            >
              <dt className="text-body text-muted-foreground">{k}</dt>
              <dd className="text-right text-body font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <Button asChild size="default" className="mt-3 hidden w-full lg:inline-flex">
          <Link to={`/apply/${j.slug}`}>Apply now</Link>
        </Button>
      </aside>
      <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background p-3 lg:hidden">
        <Button asChild size="mobile">
          <Link to={`/apply/${j.slug}`}>Apply now</Link>
        </Button>
      </div>
    </div>
  );
}
