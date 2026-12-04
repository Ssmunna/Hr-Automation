import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel } from '@/components/saf/Panel';
import { RelativeTime } from '@/components/saf/RelativeTime';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { cn } from '@/lib/cn';
import { api, send } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

interface Item {
  id: string;
  eventKey: string;
  subject: string | null;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}
interface Page {
  data: Item[];
  meta: { page: number; pageSize: number; total: number };
}

export function InboxPage() {
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const qc = useQueryClient();
  const params = { page, unreadOnly };
  const list = useQuery({
    queryKey: qk.notifications.mine(params),
    queryFn: () =>
      api<Page>(`/notifications/mine?page=${page}&pageSize=15&unreadOnly=${unreadOnly}`),
    placeholderData: (p) => p,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  const markRead = useMutation({
    mutationFn: (id: string) => send('POST', `/notifications/${id}/read`),
    onSuccess: refresh,
  });
  const readAll = useMutation({
    mutationFn: () => send('POST', '/notifications/read-all'),
    onSuccess: refresh,
  });
  const meta = list.data?.meta;

  return (
    <>
      <PageHeader
        title="Inbox"
        subtitle="Everything SAF told you."
        actions={
          <Button variant="outline" onClick={() => readAll.mutate()} disabled={readAll.isPending}>
            Mark all read
          </Button>
        }
      />
      <div className="mb-3 flex gap-2" role="group" aria-label="Filter">
        {[
          ['All', false],
          ['Unread', true],
        ].map(([label, value]) => (
          <button
            key={String(label)}
            type="button"
            aria-pressed={unreadOnly === value}
            onClick={() => {
              setUnreadOnly(Boolean(value));
              setPage(1);
            }}
            className={cn(
              'h-8 rounded-full border px-3 text-small',
              unreadOnly === value
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input bg-background hover:bg-muted',
            )}
          >
            {String(label)}
          </button>
        ))}
      </div>
      <Panel>
        {list.isLoading && <LoadingState rows={4} />}
        {list.isError && <ErrorState what="your inbox" onRetry={() => list.refetch()} />}
        {list.data?.data.length === 0 && (
          <EmptyState title={unreadOnly ? 'No unread messages' : 'Your inbox is empty'} />
        )}
        <ul className="divide-y divide-border">
          {list.data?.data.map((n) => (
            <li
              key={n.id}
              className={cn(
                'flex items-start justify-between gap-4 px-2 py-3',
                !n.readAt && 'bg-primary-tint',
              )}
            >
              <div>
                <p className={cn('text-body', !n.readAt && 'font-semibold')}>
                  {n.subject ?? n.eventKey}
                </p>
                {n.body && <p className="text-small text-muted-foreground">{n.body}</p>}
                <p className="mt-1 text-caption text-muted-foreground">
                  <RelativeTime value={n.createdAt} />
                </p>
              </div>
              {!n.readAt && (
                <Button size="sm" variant="outline" onClick={() => markRead.mutate(n.id)}>
                  Mark read
                </Button>
              )}
            </li>
          ))}
        </ul>
        {meta && meta.total > meta.pageSize && (
          <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-small text-muted-foreground">
            <span>
              {(meta.page - 1) * meta.pageSize + 1}–
              {Math.min(meta.page * meta.pageSize, meta.total)} of {meta.total}
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page * meta.pageSize >= meta.total}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </span>
          </div>
        )}
      </Panel>
    </>
  );
}
