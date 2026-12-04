import { useState } from 'react';
import { Link } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { PageHeader } from '@/components/saf/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { api, get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

interface Row {
  id: string;
  occurredAt: string;
  actor: string;
  onBehalfOf: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
}
interface Detail extends Row {
  requestId: string | null;
  diff: { field: string; before: unknown; after: unknown }[];
}

const LINKS: Record<string, (id: string) => string> = {
  Application: (id) => `/app/applications/${id}`,
  Circular: (id) => `/app/circulars/${id}`,
  Interview: (id) => `/app/interviews/${id}`,
  User: (id) => `/app/admin/users/${id}`,
};
const text = (v: unknown) => (v === null || v === undefined ? '—' : String(v));

function Drawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['audit', id], queryFn: () => get<Detail>(`/audit/${id}`) });
  const d = q.data;
  return (
    <SheetContent aria-describedby={undefined}>
      <div>
        <DialogTitle>{d?.action ?? 'Change'}</DialogTitle>
        <DialogDescription>
          {d
            ? `${d.actor}${d.onBehalfOf ? ` on behalf of ${d.onBehalfOf}` : ''} · ${formatDateTime(d.occurredAt)}`
            : 'Loading…'}
        </DialogDescription>
      </div>
      {q.isError && <p className="text-body text-destructive">Could not load this entry.</p>}
      {d && (
        <div className="grid gap-4">
          {d.reason && (
            <p className="rounded-md bg-muted p-3 text-body">
              <span className="font-medium">Reason: </span>
              {d.reason}
            </p>
          )}
          {d.diff.length === 0 ? (
            <p className="text-body text-muted-foreground">
              No field values were recorded for this action.
            </p>
          ) : (
            <table className="w-full text-body">
              <thead>
                <tr className="text-left text-small text-muted-foreground">
                  <th className="py-1">Field</th>
                  <th className="py-1">Before</th>
                  <th className="py-1">After</th>
                </tr>
              </thead>
              <tbody>
                {d.diff.map((f) => (
                  <tr key={f.field} className="border-t border-border align-top">
                    <td className="py-1.5 font-mono text-small">{f.field}</td>
                    <td className="py-1.5 text-muted-foreground">{text(f.before)}</td>
                    <td className="py-1.5 font-medium">{text(f.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-small text-muted-foreground">
            {d.entityType} · <span className="font-mono">{d.entityId}</span>
            {d.requestId ? ` · request ${d.requestId}` : ''}
          </p>
          <div className="flex justify-end">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </SheetContent>
  );
}

function AuditContent() {
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const filters = new URLSearchParams({
    ...(entityType ? { entityType } : {}),
    ...(entityId ? { entityId } : {}),
    ...(action ? { action } : {}),
    ...(from ? { from: new Date(`${from}T00:00:00+06:00`).toISOString() } : {}),
    ...(to ? { to: new Date(`${to}T23:59:59+06:00`).toISOString() } : {}),
  });
  const q = useInfiniteQuery({
    queryKey: ['audit', 'list', filters.toString()],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ data: Row[]; meta: { next: string | null } }>(
        `/audit?${new URLSearchParams({ ...Object.fromEntries(filters), ...(pageParam ? { after: pageParam } : {}) })}`,
      ),
    getNextPageParam: (last) => last.meta.next ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Monitoring' }, { label: 'Audit log' }]}
        title="Audit log"
        subtitle="Who did what, and when. Entries cannot be changed or deleted."
        showTimezone
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-small">
          Record type
          <Input
            aria-label="Record type"
            className="w-40"
            placeholder="e.g. Application"
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-small">
          Record id
          <Input
            aria-label="Record id"
            className="w-64"
            value={entityId}
            onChange={(e) => setEntityId(e.target.value.trim())}
          />
        </label>
        <label className="grid gap-1 text-small">
          Action
          <Input
            aria-label="Action"
            className="w-48"
            placeholder="e.g. publish"
            value={action}
            onChange={(e) => setAction(e.target.value.trim())}
          />
        </label>
        <label className="grid gap-1 text-small">
          From
          <Input
            aria-label="From"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-small">
          To
          <Input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {q.isLoading ? (
        <LoadingState rows={8} />
      ) : q.isError ? (
        <ErrorState what="the audit log" onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing found" text="Try other filters." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[760px] text-body">
            <thead className="bg-muted text-small text-muted-foreground">
              <tr>
                {['Time', 'Who', 'Action', 'Record', 'Reason'].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const link = LINKS[r.entityType]?.(r.entityId);
                return (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2 text-small">{formatDateTime(r.occurredAt)}</td>
                    <td className="px-3 py-2">
                      {r.actor}
                      {r.onBehalfOf && (
                        <span className="block text-small text-muted-foreground">
                          on behalf of {r.onBehalfOf}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="font-mono text-small hover:underline"
                        onClick={() => setOpen(r.id)}
                      >
                        {r.action}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-small">
                      {link ? (
                        <Link className="text-primary hover:underline" to={link}>
                          {r.entityType}
                        </Link>
                      ) : (
                        r.entityType
                      )}
                    </td>
                    <td
                      className="max-w-56 truncate px-3 py-2 text-small text-muted-foreground"
                      title={r.reason ?? ''}
                    >
                      {r.reason ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {q.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outline"
            disabled={q.isFetchingNextPage}
            onClick={() => q.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <Drawer id={open} onClose={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}

export const AuditPage = () => (
  <RequirePermission anyOf="audit.view">
    <AuditContent />
  </RequirePermission>
);
