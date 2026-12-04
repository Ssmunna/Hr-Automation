import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Table, THead, TH, TR, TD } from '@/components/ui/table';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { PageHeader } from '@/components/saf/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { api } from '@/lib/api';
import { formatDateTime, initials } from '@/lib/format';

type Tab = 'upcoming' | 'needs-feedback' | 'past';
interface Row {
  id: string;
  candidateName: string;
  circular: { id: string; title: string };
  round: 'FIRST' | 'FINAL';
  startsAt: string;
  mode: 'ON_SITE' | 'ONLINE';
  status: string;
  panel: { userId: string; name: string; role: string }[];
  feedback: { submitted: number; expected: number };
}

const TABS: { key: Tab; label: string }[] = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'needs-feedback', label: 'Needs feedback' },
  { key: 'past', label: 'Past' },
];
export const INTERVIEW_STATUS: Record<
  string,
  { label: string; tone: 'blue' | 'green' | 'amber' | 'red' | 'grey' }
> = {
  BOOKED: { label: 'Booked', tone: 'blue' },
  COMPLETED: { label: 'Completed', tone: 'green' },
  NO_SHOW: { label: 'No-show', tone: 'red' },
  CANCELLED: { label: 'Cancelled', tone: 'grey' },
  RESCHEDULED: { label: 'Rescheduled', tone: 'amber' },
};

function InterviewsContent() {
  const [tab, setTab] = useState<Tab>('upcoming');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['interviews', tab, page],
    queryFn: () =>
      api<{ data: Row[]; meta: { page: number; pageSize: number; total: number } }>(
        `/interviews?tab=${tab}&page=${page}`,
      ),
  });
  const rows = q.data?.data ?? [];
  const total = q.data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (q.data?.meta.pageSize ?? 20)));

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Hiring' }, { label: 'Interviews' }]}
        title="Interviews"
        subtitle="Booked, waiting for feedback, or done"
        showTimezone
      />
      <div className="mb-4 flex gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              setPage(1);
            }}
            className={cn(
              'h-9 rounded-full border px-4 text-body',
              tab === t.key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input bg-background hover:bg-muted',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {q.isLoading ? (
        <LoadingState rows={6} />
      ) : q.isError ? (
        <ErrorState what="the interviews" onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing here" text="Interviews appear when candidates book a time." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Candidate</TH>
              <TH>Circular</TH>
              <TH>Round</TH>
              <TH>Date and time</TH>
              <TH>Mode</TH>
              <TH>Panel</TH>
              <TH>Status</TH>
              <TH>Feedback</TH>
            </TR>
          </THead>
          <tbody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD>
                  <Link to={`/app/interviews/${r.id}`} className="font-medium hover:underline">
                    {r.candidateName}
                  </Link>
                </TD>
                <TD>{r.circular.title}</TD>
                <TD>{r.round === 'FINAL' ? 'Final interview with CEO' : 'First interview'}</TD>
                <TD>{formatDateTime(r.startsAt)}</TD>
                <TD>{r.mode === 'ONLINE' ? 'Online' : 'On-site'}</TD>
                <TD>
                  <span className="flex gap-1">
                    {r.panel.map((m) => (
                      <span
                        key={m.userId}
                        title={m.name}
                        className="flex size-7 items-center justify-center rounded-full bg-primary-tint text-small font-medium text-primary"
                      >
                        {initials(m.name)}
                      </span>
                    ))}
                  </span>
                </TD>
                <TD>
                  <StatusBadge {...INTERVIEW_STATUS[r.status]} />
                </TD>
                <TD>
                  {r.round === 'FINAL' || r.feedback.expected === 0
                    ? 'None needed'
                    : `${r.feedback.submitted} of ${r.feedback.expected} submitted`}
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-3 text-small text-muted-foreground">
          <button
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="underline disabled:opacity-40"
          >
            Previous
          </button>
          Page {page} of {pages}
          <button
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
            className="underline disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}

export const InterviewsPage = () => (
  <RequirePermission anyOf="interview.view">
    <InterviewsContent />
  </RequirePermission>
);
