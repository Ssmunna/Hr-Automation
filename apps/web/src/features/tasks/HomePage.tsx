import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel } from '@/components/saf/Panel';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RelativeTime } from '@/components/saf/RelativeTime';
import { get } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import { useMe } from '@/features/auth/useMe';

interface Task {
  id: string;
  title: string;
  actionUrl: string;
  dueFrom: string;
  remindCount: number;
}

export function HomePage() {
  const { data: me } = useMe();
  const tasks = useQuery({ queryKey: qk.tasks.mine, queryFn: () => get<Task[]>('/tasks/mine') });
  return (
    <>
      <PageHeader
        title="My tasks"
        subtitle={`Welcome, ${me?.user.name.split(' ')[0] ?? ''}. These are waiting for you.`}
      />
      <Panel>
        {tasks.isLoading && <LoadingState rows={3} />}
        {tasks.isError && <ErrorState what="your tasks" onRetry={() => tasks.refetch()} />}
        {tasks.data?.length === 0 && (
          <EmptyState
            title="Nothing is waiting for you"
            text="New tasks show up here and in your daily email digest."
          />
        )}
        <ul className="divide-y divide-border">
          {tasks.data?.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 py-3">
              <Link to={t.actionUrl} className="text-body font-medium text-primary hover:underline">
                {t.title}
              </Link>
              <span className="text-small text-muted-foreground">
                <RelativeTime value={t.dueFrom} />
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
