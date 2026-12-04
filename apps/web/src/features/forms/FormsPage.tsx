import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { get } from '@/lib/api';
import { formatDate } from '@/lib/format';

export interface FormRow {
  id: number;
  key: string;
  name: string;
  purpose: string;
  department: { id: number; name: string } | null;
  published: { version: number; publishedAt: string | null; changeNote: string | null } | null;
  draft: { version: number } | null;
}

const GROUPS: [string, string][] = [
  ['CIRCULAR', 'Circular'],
  ['APPLICATION', 'Application'],
  ['INTERVIEW_FEEDBACK', 'Interview feedback'],
  ['TECH_REVIEW', 'Tech review'],
  ['ENROLLMENT', 'Enrollment'],
  ['OFFER', 'Offer'],
  ['CUSTOM', 'Other'],
];

function FormsContent() {
  const q = useQuery({ queryKey: ['forms'], queryFn: () => get<FormRow[]>('/forms') });
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Forms' }]}
        title="Forms"
        subtitle="The questions candidates, interviewers and staff answer"
      />
      {q.isLoading ? (
        <LoadingState rows={5} />
      ) : q.isError ? (
        <ErrorState what="the forms" onRetry={() => q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState title="No forms yet" />
      ) : (
        GROUPS.map(([purpose, label]) => {
          const rows = (q.data ?? []).filter((f) => f.purpose === purpose);
          if (!rows.length) return null;
          return (
            <section key={purpose} className="mb-6" aria-label={label}>
              <h2 className="mb-2 text-lead font-semibold">{label}</h2>
              <ul className="overflow-hidden rounded-lg border border-border bg-card">
                {rows.map((f) => (
                  <li key={f.id} className="border-b border-border last:border-b-0">
                    <Link
                      to={`/app/admin/forms/${f.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-muted"
                    >
                      <span>
                        <span className="block text-body font-medium">{f.name}</span>
                        <span className="block font-mono text-small text-muted-foreground">
                          {f.key}
                          {f.department ? ` · ${f.department.name}` : ''}
                        </span>
                      </span>
                      <span className="flex items-center gap-3 text-small text-muted-foreground">
                        {f.draft && (
                          <StatusBadge label={`Draft v${f.draft.version}`} tone="amber" />
                        )}
                        {f.published ? (
                          <span>
                            Published v{f.published.version}
                            {f.published.publishedAt
                              ? ` · ${formatDate(f.published.publishedAt)}`
                              : ''}
                          </span>
                        ) : (
                          <span>Not published</span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}

export const FormsPage = () => (
  <RequirePermission anyOf="form.manage">
    <FormsContent />
  </RequirePermission>
);
