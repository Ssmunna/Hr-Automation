import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RelativeTime } from '@/components/saf/RelativeTime';
import { Can } from '@/app/guards';
import { get } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import { useMe } from '@/features/auth/useMe';

interface TaskItem {
  id: string;
  title: string;
  actionUrl: string;
  waitingSince: string;
  escalated: boolean;
  owner?: string;
}
interface Group {
  kind: string;
  label: string;
  items: TaskItem[];
}

function Groups({ groups, escalated }: { groups: Group[]; escalated?: boolean }) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label} className="mb-5">
          <h2 className="mb-2 text-lead font-semibold">
            {g.label} <span className="text-muted-foreground">· {g.items.length}</span>
          </h2>
          <ul className="grid gap-2">
            {g.items.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
              >
                <div className="min-w-0">
                  <p className="text-body font-medium">{t.title}</p>
                  <p className="flex items-center gap-2 text-small text-muted-foreground">
                    {t.owner ? `${t.owner} · ` : ''}Waiting <RelativeTime value={t.waitingSince} />
                    {t.escalated && !escalated && (
                      <StatusBadge label="Escalated to HR" tone="amber" />
                    )}
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link to={t.actionUrl}>{escalated ? 'Open' : 'Review'}</Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** The home page: what is waiting for this person, in the fixed order of the design (H-22). */
export function HomePage() {
  const { data: me } = useMe();
  const tasks = useQuery({ queryKey: qk.tasks.mine, queryFn: () => get<Group[]>('/tasks/mine') });
  return (
    <>
      <PageHeader
        title="My tasks"
        subtitle={`Welcome, ${me?.user.name.split(' ')[0] ?? ''}. These are waiting for you.`}
      />
      {tasks.isLoading && <LoadingState rows={3} />}
      {tasks.isError && <ErrorState what="your tasks" onRetry={() => tasks.refetch()} />}
      {tasks.data?.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-input px-6 py-12 text-center">
          <CheckCircle2 className="size-7 text-tone-green-fg" aria-hidden />
          <p className="text-lead font-semibold">You&apos;re all caught up</p>
          <p className="text-body text-muted-foreground">
            New tasks show up here and in your daily digest.
          </p>
        </div>
      )}
      {tasks.data && <Groups groups={tasks.data} />}
      <Can perm="job.monitor">
        <EscalatedGroup />
      </Can>
    </>
  );
}

function EscalatedGroup() {
  const q = useQuery({
    queryKey: qk.tasks.escalated,
    queryFn: () => get<Group[]>('/tasks/escalated'),
    retry: false,
  });
  const total = (q.data ?? []).reduce((n, g) => n + g.items.length, 0);
  if (!total) return null;
  return (
    <section aria-label="Escalated" className="mt-8 border-t border-border pt-5">
      <h2 className="mb-3 text-lead font-semibold">
        Escalated to HR <span className="text-muted-foreground">· {total}</span>
      </h2>
      <p className="mb-3 text-body text-muted-foreground">
        These were ignored for a few working days by the people they belong to.
      </p>
      <Groups groups={q.data ?? []} escalated />
    </section>
  );
}
