import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Mail, MessageCircle, Bell, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { api, get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { errorMessage, post } from '@/features/admin/hooks';

type Channel = 'EMAIL' | 'IN_APP' | 'WHATSAPP' | 'TELEGRAM';
interface Row {
  id: string;
  eventKey: string;
  channel: Channel;
  audience: string;
  toAddress: string | null;
  recipientName: string | null;
  status: string;
  lastError: string | null;
  attemptCount: number;
  sentAt: string | null;
  createdAt: string;
}
interface Detail extends Row {
  subject: string | null;
  body: string | null;
  template: { key: string; version: number } | null;
  attempts: {
    attemptNo: number;
    success: boolean;
    error: string | null;
    durationMs: number | null;
    response: unknown;
  }[];
}

const ICON = { EMAIL: Mail, IN_APP: Bell, WHATSAPP: MessageCircle, TELEGRAM: Send };
const TONE: Record<string, 'grey' | 'blue' | 'green' | 'amber' | 'red'> = {
  PENDING: 'blue',
  SENDING: 'blue',
  SENT: 'green',
  DELIVERED: 'green',
  READ: 'green',
  FAILED: 'red',
  SKIPPED: 'amber',
  CANCELLED: 'grey',
};
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

function Drawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['deliveries', id],
    queryFn: () => get<Detail>(`/notifications/${id}`),
  });
  const d = q.data;
  return (
    <SheetContent aria-describedby={undefined}>
      <div>
        <DialogTitle>{d?.eventKey ?? 'Message'}</DialogTitle>
        <DialogDescription>
          {d ? `${label(d.channel)} to ${d.recipientName ?? d.toAddress ?? 'unknown'}` : 'Loading…'}
        </DialogDescription>
      </div>
      {q.isError && <p className="text-body text-destructive">Could not load this message.</p>}
      {d && (
        <div className="grid gap-4">
          <div className="flex items-center gap-3">
            <StatusBadge label={label(d.status)} tone={TONE[d.status] ?? 'grey'} />
            {d.template && (
              <span className="text-small text-muted-foreground">
                Template {d.template.key} v{d.template.version}
              </span>
            )}
          </div>
          {d.lastError && (
            <p className="rounded-md bg-banner-red-bg p-2 text-small text-banner-red-fg">
              {d.lastError}
            </p>
          )}
          {d.subject && <p className="text-body font-medium">{d.subject}</p>}
          {d.body ? (
            <iframe
              title="Message body"
              sandbox=""
              srcDoc={d.body}
              className="h-64 w-full rounded-md border border-border bg-white"
            />
          ) : (
            <p className="text-small text-muted-foreground">No text was stored for this message.</p>
          )}
          <div>
            <p className="mb-1 text-small font-medium">Attempts</p>
            {d.attempts.length === 0 && (
              <p className="text-small text-muted-foreground">None yet.</p>
            )}
            <ul className="grid gap-1 text-small">
              {d.attempts.map((a) => (
                <li key={a.attemptNo} className="rounded border border-border p-2">
                  #{a.attemptNo} · {a.success ? 'Sent' : 'Failed'}
                  {a.durationMs != null ? ` · ${a.durationMs} ms` : ''}
                  {a.error ? ` · ${a.error}` : ''}
                  {a.response ? (
                    <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px]">
                      {JSON.stringify(a.response)}
                    </pre>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {['FAILED', 'SENT', 'DELIVERED', 'SKIPPED'].includes(d.status) && (
              <Button
                onClick={async () => {
                  try {
                    await post(`/notifications/${d.id}/resend`, {});
                    toast.success('Sent again as a new message.');
                    await qc.invalidateQueries({ queryKey: ['deliveries'] });
                    onClose();
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
              >
                Resend
              </Button>
            )}
          </div>
        </div>
      )}
    </SheetContent>
  );
}

function DeliveriesContent() {
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [eventKey, setEventKey] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const events = useQuery({
    queryKey: ['notification-rules'],
    queryFn: () => get<{ events: { key: string; name: string }[] }>('/notification-rules'),
    retry: false,
  });
  const qs = new URLSearchParams({
    page: String(page),
    pageSize: '25',
    ...(channel ? { channel } : {}),
    ...(status ? { status } : {}),
    ...(eventKey ? { eventKey } : {}),
  });
  const q = useQuery({
    queryKey: ['deliveries', 'list', qs.toString()],
    queryFn: () => api<{ data: Row[]; meta: { total: number } }>(`/notifications?${qs}`),
  });
  const rows = q.data?.data ?? [];
  const pages = Math.max(1, Math.ceil((q.data?.meta.total ?? 0) / 25));
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Delivery log' }]}
        title="Delivery log"
        subtitle="Every message SAF sent or tried to send"
        showTimezone
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-small">
          Event
          <Select
            aria-label="Event"
            value={eventKey}
            onChange={(e) => reset(setEventKey)(e.target.value)}
          >
            <option value="">All events</option>
            {events.data?.events.map((e) => (
              <option key={e.key} value={e.key}>
                {e.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-small">
          Channel
          <Select
            aria-label="Channel"
            value={channel}
            onChange={(e) => reset(setChannel)(e.target.value)}
          >
            <option value="">All channels</option>
            {(['EMAIL', 'IN_APP', 'WHATSAPP', 'TELEGRAM'] as const).map((c) => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-small">
          Status
          <Select
            aria-label="Status"
            value={status}
            onChange={(e) => reset(setStatus)(e.target.value)}
          >
            <option value="">Any status</option>
            {['PENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED'].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {q.isLoading ? (
        <LoadingState rows={8} />
      ) : q.isError ? (
        <ErrorState what="the delivery log" onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No messages" text="Nothing matches these filters." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[760px] text-body">
            <thead className="bg-muted text-small text-muted-foreground">
              <tr>
                {['Event', 'Channel', 'Recipient', 'Status', 'Time', 'Attempts'].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const Icon = ICON[r.channel];
                return (
                  <tr key={r.id} className="border-t border-border hover:bg-muted">
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="font-mono text-small hover:underline"
                        onClick={() => setOpen(r.id)}
                      >
                        {r.eventKey}
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <Icon className="size-4" aria-label={label(r.channel)} />
                    </td>
                    <td className="px-3 py-2">
                      {r.recipientName ?? r.toAddress ?? '—'}
                      {r.recipientName && r.toAddress && (
                        <span className="block text-small text-muted-foreground">
                          {r.toAddress}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge
                        label={label(r.status)}
                        tone={TONE[r.status] ?? 'grey'}
                        subline={r.lastError ? r.lastError.slice(0, 40) : undefined}
                      />
                    </td>
                    <td className="px-3 py-2 text-small">
                      {formatDateTime(r.sentAt ?? r.createdAt)}
                    </td>
                    <td className="px-3 py-2">{r.attemptCount}</td>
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
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <Drawer id={open} onClose={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}

export const DeliveriesPage = () => (
  <RequirePermission anyOf="job.monitor">
    <DeliveriesContent />
  </RequirePermission>
);
