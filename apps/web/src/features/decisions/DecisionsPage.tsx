import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { get } from '@/lib/api';
import { relativeTime } from '@/lib/format';

export interface Waiting {
  applicationId: string;
  kind: 'choice' | 'final';
  candidateName: string;
  circular: { id: string; title: string };
  waitingSince: string;
  verdicts: ('LIKE' | 'DISLIKE')[];
}

function Group({ title, rows }: { title: string; rows: Waiting[] }) {
  return (
    <section className="mb-6" aria-label={title}>
      <h2 className="mb-2 text-lead font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-body text-muted-foreground">Nothing is waiting.</p>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border bg-card">
          {rows.map((r) => (
            <li key={r.applicationId} className="border-b border-border last:border-b-0">
              <Link
                to={`/app/decisions/${r.applicationId}`}
                className="flex items-center justify-between gap-4 p-4 hover:bg-muted"
              >
                <span>
                  <span className="block text-body font-medium">{r.candidateName}</span>
                  <span className="block text-small text-muted-foreground">{r.circular.title}</span>
                </span>
                <span className="flex items-center gap-3">
                  {r.verdicts.map((v, i) => (
                    <StatusBadge
                      key={i}
                      label={v === 'LIKE' ? 'Like' : 'Don’t like'}
                      tone={v === 'LIKE' ? 'green' : 'red'}
                    />
                  ))}
                  <span className="text-small text-muted-foreground">
                    waiting {relativeTime(r.waitingSince).replace(' ago', '')}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DecisionsContent() {
  const q = useQuery({ queryKey: ['decisions'], queryFn: () => get<Waiting[]>('/decisions') });
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Decisions' }]}
        title="Decisions"
        subtitle="Everything waiting on the CEO, oldest first"
      />
      {q.isLoading ? (
        <LoadingState rows={4} />
      ) : q.isError ? (
        <ErrorState what="the decisions" onRetry={() => q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState
          title="Nothing to decide"
          text="New decisions show up here when interviews are done."
        />
      ) : (
        <>
          <Group
            title="Choose: take the final interview?"
            rows={(q.data ?? []).filter((r) => r.kind === 'choice')}
          />
          <Group title="Final decision" rows={(q.data ?? []).filter((r) => r.kind === 'final')} />
        </>
      )}
    </>
  );
}

export const DecisionsPage = () => (
  <RequirePermission anyOf={['selection.decide', 'application.view']}>
    <DecisionsContent />
  </RequirePermission>
);
