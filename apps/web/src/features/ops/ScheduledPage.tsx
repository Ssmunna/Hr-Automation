import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { api } from '@/lib/api';
import { formatDateTime, relativeTime } from '@/lib/format';
import { errorMessage, post } from '@/features/admin/hooks';

interface Row {
  id: string;
  type: string;
  entityType: string;
  entityId: string;
  runAt: string;
  status: 'PENDING' | 'ENQUEUED' | 'RUNNING' | 'DONE' | 'ON_HOLD' | 'CANCELLED' | 'FAILED';
  attemptCount: number;
  lastError: string | null;
  holdReason: string | null;
}

const TYPES: Record<string, string> = {
  'rejection.send': 'Send rejection',
  'interview.complete': 'Complete interview',
};
const STATUS_TONE = {
  PENDING: 'blue',
  ENQUEUED: 'blue',
  RUNNING: 'blue',
  DONE: 'green',
  ON_HOLD: 'amber',
  CANCELLED: 'grey',
  FAILED: 'red',
} as const;
const STATUS_LABEL = {
  PENDING: 'Scheduled',
  ENQUEUED: 'Scheduled',
  RUNNING: 'Running',
  DONE: 'Done',
  ON_HOLD: 'On hold',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed',
} as const;

const recordLink = (r: Row) =>
  r.entityType === 'Application'
    ? `/app/applications/${r.entityId}`
    : r.entityType === 'Interview'
      ? `/app/interviews/${r.entityId}`
      : null;

type Dialog =
  { kind: 'hold' | 'cancel'; row: Row } | { kind: 'bulk'; op: 'hold' | 'cancel' } | null;

function ScheduledContent() {
  const qc = useQueryClient();
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialog>(null);
  const qs = new URLSearchParams({
    page: String(page),
    pageSize: '25',
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(from ? { from: new Date(`${from}T00:00:00+06:00`).toISOString() } : {}),
    ...(to ? { to: new Date(`${to}T23:59:59+06:00`).toISOString() } : {}),
  });
  const q = useQuery({
    queryKey: ['scheduled-actions', qs.toString()],
    queryFn: () =>
      api<{ data: Row[]; meta: { total: number; pageSize: number } }>(`/scheduled-actions?${qs}`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['scheduled-actions'] });
  async function act(path: string, body: unknown, ok: string) {
    try {
      const res = await post<{ affected?: number; skipped?: number }>(path, body);
      toast.success(
        res?.affected != null
          ? `${ok} ${res.affected} action${res.affected === 1 ? '' : 's'}.`
          : ok,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setDialog(null);
    await refresh();
  }
  const rows = q.data?.data ?? [];
  const pages = Math.max(1, Math.ceil((q.data?.meta.total ?? 0) / 25));
  const filterBody = {
    ...(type ? { type } : {}),
    ...(from ? { from: new Date(`${from}T00:00:00+06:00`).toISOString() } : {}),
    ...(to ? { to: new Date(`${to}T23:59:59+06:00`).toISOString() } : {}),
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Scheduled actions' }]}
        title="Scheduled actions"
        subtitle="Things SAF will do later: rejection emails, finishing interviews. Hold one to stop it for now."
        showTimezone
        actions={
          <>
            <Button
              variant="outline"
              disabled={!type}
              onClick={() => setDialog({ kind: 'bulk', op: 'hold' })}
            >
              Hold all shown type
            </Button>
            <Button
              variant="outline"
              disabled={!type}
              className="text-destructive-text"
              onClick={() => setDialog({ kind: 'bulk', op: 'cancel' })}
            >
              Cancel all shown type
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-small">
          Type
          <Select
            aria-label="Type"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All types</option>
            {Object.entries(TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-small">
          Status
          <Select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Any</option>
            {(['ENQUEUED', 'ON_HOLD', 'DONE', 'CANCELLED', 'FAILED'] as const).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-small">
          From
          <Input
            aria-label="From"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="grid gap-1 text-small">
          To
          <Input
            aria-label="To"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      {q.isLoading ? (
        <LoadingState rows={6} />
      ) : q.isError ? (
        <ErrorState what="the scheduled actions" onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing scheduled" text="Change the filters, or come back later." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[820px] text-body">
            <thead className="bg-muted text-small text-muted-foreground">
              <tr>
                {['Type', 'Record', 'Runs at', 'Status', 'Attempts', 'Last error', ''].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const link = recordLink(r);
                const open = ['PENDING', 'ENQUEUED'].includes(r.status);
                return (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2">{TYPES[r.type] ?? r.type}</td>
                    <td className="px-3 py-2">
                      {link ? (
                        <Link className="text-primary hover:underline" to={link}>
                          {r.entityType}
                        </Link>
                      ) : (
                        r.entityType
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {formatDateTime(r.runAt)}
                      <span className="block text-small text-muted-foreground">
                        {open || r.status === 'ON_HOLD' ? relativeTime(r.runAt) : ''}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge
                        label={STATUS_LABEL[r.status]}
                        tone={STATUS_TONE[r.status]}
                        subline={r.holdReason ?? undefined}
                      />
                    </td>
                    <td className="px-3 py-2">{r.attemptCount}</td>
                    <td
                      className="max-w-48 truncate px-3 py-2 text-small text-muted-foreground"
                      title={r.lastError ?? ''}
                    >
                      {r.lastError ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex justify-end gap-1">
                        {open && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Hold ${r.id}`}
                            onClick={() => setDialog({ kind: 'hold', row: r })}
                          >
                            Hold
                          </Button>
                        )}
                        {r.status === 'ON_HOLD' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Resume ${r.id}`}
                            onClick={() => act(`/scheduled-actions/${r.id}/resume`, {}, 'Resumed.')}
                          >
                            Resume
                          </Button>
                        )}
                        {open && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Run now ${r.id}`}
                            onClick={() =>
                              act(`/scheduled-actions/${r.id}/run-now`, {}, 'Running now.')
                            }
                          >
                            Run now
                          </Button>
                        )}
                        {(open || r.status === 'ON_HOLD') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Cancel ${r.id}`}
                            onClick={() => setDialog({ kind: 'cancel', row: r })}
                          >
                            Cancel
                          </Button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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

      <ConfirmDialog
        open={dialog?.kind === 'hold' || (dialog?.kind === 'bulk' && dialog.op === 'hold')}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        title={
          dialog?.kind === 'bulk'
            ? `Hold every ${TYPES[type] ?? type} action?`
            : 'Hold this action?'
        }
        description="Nothing runs until you resume it."
        confirmLabel="Hold"
        onConfirm={(reason) =>
          dialog?.kind === 'bulk'
            ? act('/scheduled-actions/bulk', { op: 'hold', filter: filterBody, reason }, 'Held')
            : act(
                `/scheduled-actions/${(dialog as { row: Row }).row.id}/hold`,
                { reason },
                'On hold.',
              )
        }
      />
      <ConfirmDialog
        open={dialog?.kind === 'cancel' || (dialog?.kind === 'bulk' && dialog.op === 'cancel')}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        danger
        title={
          dialog?.kind === 'bulk'
            ? `Cancel every ${TYPES[type] ?? type} action?`
            : 'Cancel this action?'
        }
        description="It will never run."
        confirmLabel="Cancel"
        onConfirm={(reason) =>
          dialog?.kind === 'bulk'
            ? act(
                '/scheduled-actions/bulk',
                { op: 'cancel', filter: filterBody, reason },
                'Cancelled',
              )
            : act(
                `/scheduled-actions/${(dialog as { row: Row }).row.id}/cancel`,
                { reason },
                'Cancelled.',
              )
        }
      />
    </>
  );
}

export const ScheduledPage = () => (
  <RequirePermission anyOf="job.monitor">
    <ScheduledContent />
  </RequirePermission>
);
