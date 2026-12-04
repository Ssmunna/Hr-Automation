import { Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { useAction, post } from '@/features/admin/hooks';
import { useAssignments, type AssignmentRole } from './hooks';

const COLUMNS: {
  role: AssignmentRole;
  title: string;
  blurb: string;
  add: string;
  person: string;
  only: string;
}[] = [
  {
    role: 'CV_SORTER',
    title: 'CV sorters',
    blurb: 'They read CVs and shortlist.',
    add: 'Add a CV sorter',
    person: 'CV sorter',
    only: 'Only people with the CV sorter role can be picked.',
  },
  {
    role: 'INTERVIEWER',
    title: 'Interviewers',
    blurb: 'They meet the candidates and give feedback.',
    add: 'Add an interviewer',
    person: 'Interviewer',
    only: 'Only people with the Interviewer role can be picked.',
  },
  {
    role: 'TECH_REVIEWER',
    title: 'Tech reviewers',
    blurb: 'Added because this is a tech role.',
    add: 'Add a tech reviewer',
    person: 'Tech reviewer',
    only: 'Only people with the Tech reviewer role can be picked.',
  },
];

/** Three cards: who sorts CVs, who interviews, who reviews tech. Adding and removing take effect at once. */
export function AssignmentsPanel({ circularId }: { circularId: string }) {
  const q = useAssignments(circularId);
  const invalidate = [['circulars', circularId, 'assignments']];
  const add = useAction(
    (v: { userId: string; role: AssignmentRole }) =>
      post(`/circulars/${circularId}/assignments`, v),
    { success: 'Added.', invalidate },
  );
  const remove = useAction(
    (id: string) => api(`/circulars/${circularId}/assignments/${id}`, { method: 'DELETE' }),
    { success: 'Removed.', invalidate },
  );

  if (q.isLoading) return <LoadingState rows={3} />;
  if (q.isError || !q.data)
    return <ErrorState what="the assignments" onRetry={() => q.refetch()} />;
  const v = q.data;
  const columns = COLUMNS.filter((c) => c.role !== 'TECH_REVIEWER' || v.circular.isTechRole);

  return (
    <div className={`grid gap-4 ${columns.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
      {columns.map((col) => {
        const rows = v.assignments.filter((a) => a.role === col.role);
        return (
          <section
            key={col.role}
            aria-label={col.title}
            className="rounded-lg border border-border bg-card p-4"
          >
            <h3 className="text-lead font-semibold">{col.title}</h3>
            <p className="mb-3 text-small text-muted-foreground">{col.blurb}</p>
            <ul className="divide-y divide-border">
              {rows.length === 0 && (
                <li className="py-3 text-body text-muted-foreground">Nobody yet.</li>
              )}
              {rows.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-accent text-caption font-semibold text-accent-foreground">
                    {initials(a.user.name)}
                  </span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate font-medium">{a.user.name}</span>
                    <span className="block text-small text-muted-foreground">{col.person}</span>
                  </span>
                  {v.canAssign && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive-text"
                      onClick={() => remove.mutate(a.id)}
                      aria-label={`Remove ${a.user.name}`}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {v.canAssign && (
              <>
                <Select
                  aria-label={col.add}
                  className="mt-3"
                  value=""
                  onChange={(e) =>
                    e.target.value && add.mutate({ userId: e.target.value, role: col.role })
                  }
                >
                  <option value="">{col.add}</option>
                  {v.eligible[col.role].map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </Select>
                <p className="mt-2 text-small text-muted-foreground">{col.only}</p>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
