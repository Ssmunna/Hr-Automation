import { useRef, useState } from 'react';
import { useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel } from '@/components/saf/Panel';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ReadOnlySubmission } from '@/components/dynamic-form/ReadOnlySubmission';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { get } from '@/lib/api';
import { formatDate, formatDateTime, initials } from '@/lib/format';
import { statusInfo } from '@/lib/status';
import { qk } from '@/lib/queryKeys';
import { post, useAction } from '@/features/admin/hooks';
import { useApplication, useHistory, useMessages } from './hooks';
import { FollowUpActions, RejectionPanel } from './RejectionPanel';

const TABS = ['Application', 'CV', 'Interviews', 'Feedback', 'Messages', 'History'] as const;
type Tab = (typeof TABS)[number];

/** Asks for a reason and resolves with the text (or rejects if cancelled): lets MaskedValue's Reveal button stay simple. */
function useReasonPrompt() {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const resolver = useRef<{ ok: (r: string) => void; cancel: () => void } | undefined>(undefined);
  const ask = () =>
    new Promise<string>((ok, cancel) => {
      resolver.current = { ok, cancel: () => cancel(new Error('cancelled')) };
      setOpen(true);
    });
  const dialog = (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setOpen(false);
          resolver.current?.cancel();
        }
      }}
    >
      <DialogContent>
        <DialogTitle>Why do you need the full number?</DialogTitle>
        <p className="mt-1 text-body text-muted-foreground">
          This is recorded in the audit log with your name.
        </p>
        <label htmlFor="reveal-reason" className="mt-4 block text-small font-medium">
          Reason
        </label>
        <Textarea
          id="reveal-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="mt-1.5"
        />
        <p className="mt-1 text-caption text-muted-foreground">At least 5 characters to continue</p>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              setOpen(false);
              resolver.current?.cancel();
            }}
          >
            Go back
          </Button>
          <Button
            disabled={reason.trim().length < 5}
            onClick={() => {
              setOpen(false);
              resolver.current?.ok(reason.trim());
              setReason('');
            }}
          >
            Show number
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { ask, dialog };
}

function MessageDialog({
  appId,
  id,
  onClose,
}: {
  appId: string;
  id: string | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<{
    subject: string | null;
    body: string | null;
    channel: string;
    toAddress: string | null;
  } | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  if (id && loaded !== id) {
    setLoaded(id);
    get<typeof data>(`/applications/${appId}/messages/${id}`)
      .then(setData)
      .catch(() => setData(null));
  }
  return (
    <Dialog
      open={Boolean(id)}
      onOpenChange={(o) => {
        if (!o) {
          setData(null);
          setLoaded(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-[560px]">
        <DialogTitle>{data?.subject ?? 'Message'}</DialogTitle>
        {data ? (
          <>
            <p className="mt-1 text-small text-muted-foreground">
              {data.channel} · {data.toAddress ?? 'in-app'}
            </p>
            <div className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-body">
              {(
                data.body ??
                'This message is no longer stored because it contained a personal link.'
              )
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()}
            </div>
          </>
        ) : (
          <LoadingState rows={2} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetailContent() {
  const { id = '' } = useParams();
  const q = useApplication(id);
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('Application');
  const [dialog, setDialog] = useState<null | 'hold' | 'withdraw' | 'release'>(null);
  const [openMessage, setOpenMessage] = useState<string | null>(null);
  const history = useHistory(id, tab === 'History');
  const messages = useMessages(id, tab === 'Messages');
  const reveal = useReasonPrompt();
  const invalidate = [qk.applications.one(id), ['applications', 'list'], qk.applications.tree];
  const hold = useAction(
    (reason: string) =>
      post('/applications/hold', { ids: [id], reason }).then((r) => {
        const res = r as { skipped: { reason: string }[] };
        if (res.skipped.length) throw new Error(res.skipped[0]!.reason);
      }),
    { success: 'Put on hold.', invalidate },
  );
  const release = useAction(
    (reason: string) => post(`/applications/${id}/release-hold`, { reason: reason || undefined }),
    { success: 'Hold released. It is back in the sorting queue.', invalidate },
  );
  const withdraw = useAction((reason: string) => post(`/applications/${id}/withdraw`, { reason }), {
    success: 'Application withdrawn.',
    invalidate,
  });

  if (q.isLoading) return <LoadingState rows={5} />;
  if (q.isError || !q.data)
    return <ErrorState what="this application" onRetry={() => q.refetch()} />;
  const a = q.data;
  const has = (x: string) => a.allowedActions.includes(x as never);

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Hiring' },
          { label: 'Applications', to: '/app/applications' },
          { label: a.candidate.name },
        ]}
        title={a.candidate.name}
        subtitle={a.circular.title}
        showTimezone
      />
      {a.flags.map((f) => (
        <Banner
          key={f.candidateName}
          kind="amber"
          title={`Same national ID as ${f.candidateName}`}
          className="mb-4"
        >
          This person applied with a different email
          {f.applications.length ? ` (${f.applications.join(', ')})` : ''}. Check before going
          further.
        </Banner>
      ))}
      {a.status === 'REJECTED' && <RejectionPanel applicationId={id} />}
      <div className="mb-4 flex flex-wrap items-center gap-4 rounded-lg border border-border bg-card p-4">
        <span className="flex size-14 items-center justify-center rounded-full bg-accent text-lead font-semibold text-accent-foreground">
          {initials(a.candidate.name)}
        </span>
        <div className="min-w-0 flex-1 leading-snug">
          <p className="text-lead font-semibold">{a.candidate.name}</p>
          <p className="text-body text-foreground-3">
            {a.candidate.email}
            {a.candidate.phone ? ` · ${a.candidate.phone}` : ''}
          </p>
          <p className="text-small text-muted-foreground">
            {a.source === 'EMAIL' ? 'Email' : 'Web form'} · Applied {formatDate(a.appliedAt)} ·{' '}
            {a.circular.title}
          </p>
        </div>
        <StatusBadge
          kind="application"
          code={a.status}
          subline={a.status === 'ON_HOLD' ? (a.holdReason ?? undefined) : undefined}
        />
        {has('hold') && (
          <Button variant="outline" onClick={() => setDialog('hold')}>
            Put on hold
          </Button>
        )}
        {has('release_hold') && (
          <Button variant="outline" onClick={() => setDialog('release')}>
            Release hold
          </Button>
        )}
        <FollowUpActions
          applicationId={id}
          actions={a.allowedActions}
          onDone={() => qc.invalidateQueries({ queryKey: ['applications'] })}
        />
        {has('withdraw') && (
          <Button
            variant="outline"
            className="text-destructive-text"
            onClick={() => setDialog('withdraw')}
          >
            Withdraw
          </Button>
        )}
      </div>

      <div className="mb-4 flex gap-1 border-b border-border" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-body',
              tab === t
                ? 'border-primary font-medium text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'Application' && (
        <Panel>
          <p className="mb-3 text-small text-muted-foreground">
            Filled with {a.form.name} v{a.form.version}
            {a.form.revision > 1 ? ` · revision ${a.form.revision}` : ''} · read only
          </p>
          <ReadOnlySubmission
            items={a.answers}
            onReveal={
              has('reveal_nid')
                ? async () => {
                    const reason = await reveal.ask();
                    const res = await post<{ nid: string }>(`/applications/${id}/nid/reveal`, {
                      reason,
                    });
                    return res.nid;
                  }
                : undefined
            }
          />
          {reveal.dialog}
        </Panel>
      )}
      {tab === 'CV' && (
        <Panel
          title="CV"
          action={
            a.cv && (
              <Button variant="outline" asChild>
                <a href={a.cv.url} download>
                  Download
                </a>
              </Button>
            )
          }
        >
          {!a.cv ? (
            <EmptyState title="No CV uploaded" />
          ) : a.cv.mimeType === 'application/pdf' ? (
            <iframe
              title={`CV of ${a.candidate.name}`}
              src={`${a.cv.url}&inline=1`}
              className="h-[640px] w-full rounded-md border border-border"
            />
          ) : (
            <p className="text-body">
              This file ({a.cv.name}) cannot be previewed. Use Download to open it.
            </p>
          )}
        </Panel>
      )}
      {tab === 'Interviews' && (
        <Panel>
          <EmptyState
            title="No interviews yet"
            text="Interviews show up here once the shortlist is approved."
          />
        </Panel>
      )}
      {tab === 'Feedback' && (
        <Panel>
          <EmptyState
            title="No feedback yet"
            text="Reviewers' verdicts and notes appear here after the interview."
          />
        </Panel>
      )}
      {tab === 'Messages' && (
        <Panel title="Messages sent to this candidate">
          {messages.isLoading && <LoadingState rows={3} />}
          {messages.isError && (
            <p className="text-body text-muted-foreground">
              Only HR and the CEO can see these messages.
            </p>
          )}
          {messages.data?.length === 0 && <EmptyState title="Nothing sent yet" />}
          <ul className="divide-y divide-border">
            {messages.data?.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setOpenMessage(m.id)}
                  className="flex w-full items-center justify-between gap-4 py-3 text-left hover:bg-muted/50"
                >
                  <span>
                    <span className="block text-body font-medium">{m.subject ?? m.eventKey}</span>
                    <span className="block text-small text-muted-foreground">
                      {m.channel} · {formatDateTime(m.sentAt ?? m.scheduledFor)}
                      {m.lastError ? ` · ${m.lastError.replace(/_/g, ' ')}` : ''}
                    </span>
                  </span>
                  <StatusBadge kind="notification" code={m.status} />
                </button>
              </li>
            ))}
          </ul>
          <MessageDialog appId={id} id={openMessage} onClose={() => setOpenMessage(null)} />
        </Panel>
      )}
      {tab === 'History' && (
        <Panel title="History">
          {history.isLoading && <LoadingState rows={3} />}
          <ol className="relative ml-2 border-l border-border pl-5">
            {history.data?.map((h, i) => (
              <li key={i} className="relative pb-5 last:pb-0">
                <span
                  className="absolute -left-[27px] top-1.5 size-2.5 rounded-full bg-primary"
                  aria-hidden
                />
                <p className="text-body">
                  <b>{h.actor}</b>{' '}
                  {h.kind === 'STATUS' ? (
                    h.from ? (
                      <>
                        moved it from <b>{statusInfo('application', h.from).label}</b> to{' '}
                        <b>{statusInfo('application', h.to!).label}</b>
                      </>
                    ) : (
                      <>
                        applied: <b>{statusInfo('application', h.to!).label}</b>
                      </>
                    )
                  ) : (
                    h.action!.replace(/[._]/g, ' ')
                  )}
                </p>
                <p className="text-caption text-muted-foreground">{formatDateTime(h.at)}</p>
                {h.reason && (
                  <p className="mt-1 rounded-md bg-muted px-3 py-1.5 text-small">{h.reason}</p>
                )}
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <ConfirmDialog
        open={dialog === 'hold'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        title="Put on hold?"
        description="It stays out of the sorting queue until someone releases the hold."
        confirmLabel="Put on hold"
        onConfirm={(r) => hold.mutateAsync(r)}
      />
      <ConfirmDialog
        open={dialog === 'release'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Release the hold?"
        description="The application goes back to the sorting queue."
        confirmLabel="Release hold"
        onConfirm={(r) => release.mutateAsync(r)}
      />
      <ConfirmDialog
        open={dialog === 'withdraw'}
        onOpenChange={(o) => !o && setDialog(null)}
        danger
        requireReason
        title="Withdraw this application?"
        description="Use this when the candidate no longer wants the job. Open tasks about them are closed."
        confirmLabel="Withdraw"
        onConfirm={(r) => withdraw.mutateAsync(r)}
      />
    </>
  );
}

export const ApplicationDetailPage = () => (
  <RequirePermission anyOf={['application.view', 'application.sort']}>
    <DetailContent />
  </RequirePermission>
);
