import { RichHtml, toRichHtml } from '@/components/saf/RichText';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel, KeyValueGrid } from '@/components/saf/Panel';
import { Banner } from '@/components/saf/Banner';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { Field } from '@/components/saf/Field';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import {
  ReadOnlySubmission,
  type SubmissionItem,
} from '@/components/dynamic-form/ReadOnlySubmission';
import { Can, RequirePermission } from '@/app/guards';
import { api, get, newIdempotencyKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/format';
import { statusInfo } from '@/lib/status';
import { qk } from '@/lib/queryKeys';
import { useAction } from '@/features/admin/hooks';
import { AutoApproveCard } from './AutoApproveCard';
import { AssignmentsPanel } from './AssignmentsPanel';
import { EMPLOYMENT, WORK_MODE, useAssignments, useCircular, type CircularDetail } from './hooks';

const items = (c: CircularDetail): SubmissionItem[] =>
  (c.snapshot?.fields ?? [])
    .filter((f) => f.type !== 'SECTION' && f.key in c.answers && !f.config.hidden)
    .map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      sensitive: f.isSensitive,
      value: c.answers[f.key],
    }));

function ReopenDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSubmit: (v: { deadline: string; reason: string }) => Promise<unknown>;
}) {
  const [deadline, setDeadline] = useState('');
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Reopen this circular</DialogTitle>
        <DialogDescription>Candidates can apply again until the new date.</DialogDescription>
        <div className="mt-4 flex flex-col gap-4">
          <Field label="New deadline">
            <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </Field>
          <Field label="Reason" hint="At least 5 characters">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Go back
          </Button>
          <Button
            disabled={!deadline || reason.trim().length < 5}
            onClick={async () => {
              await onSubmit({ deadline, reason: reason.trim() });
              onOpenChange(false);
            }}
          >
            Reopen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShareButtons({ id }: { id: string }) {
  const copy = async (channel: 'facebook' | 'linkedin' | 'bdjobs') => {
    try {
      const { text } = await get<{ text: string; url: string }>(
        `/circulars/${id}/share-text?channel=${channel}`,
      );
      await navigator.clipboard.writeText(text);
      toast.success(
        `Copied for ${channel === 'bdjobs' ? 'Bdjobs' : channel[0]!.toUpperCase() + channel.slice(1)}.`,
      );
    } catch {
      toast.error('Could not copy. Try again.');
    }
  };
  return (
    <Panel title="Share">
      <p className="mb-3 text-small text-muted-foreground">
        Copy the job post text, then paste it where you advertise.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => copy('facebook')}>
          Copy for Facebook
        </Button>
        <Button variant="outline" onClick={() => copy('linkedin')}>
          Copy for LinkedIn
        </Button>
        <Button variant="outline" onClick={() => copy('bdjobs')}>
          Copy for Bdjobs
        </Button>
      </div>
    </Panel>
  );
}

function DetailContent() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const q = useCircular(id);
  const [tab, setTab] = useState<'overview' | 'assignments' | 'pipeline'>('overview');
  const [dialog, setDialog] = useState<
    null | 'submit' | 'delete' | 'approve' | 'return' | 'close' | 'reopen'
  >(null);
  const assignments = useAssignments(id);
  const noSorter =
    assignments.data !== undefined &&
    !assignments.data.assignments.some((a) => a.role === 'CV_SORTER');
  const noInterviewer =
    assignments.data !== undefined &&
    !assignments.data.assignments.some((a) => a.role === 'INTERVIEWER');
  const invalidate = [qk.circulars.one(id), ['circulars', 'list']];
  const call = (path: string, body?: unknown, idempotencyKey?: string) =>
    api(`/circulars/${id}/${path}`, { method: 'POST', body: body ?? {}, idempotencyKey });
  const submit = useAction(() => call('submit'), {
    success: 'Submitted. HR will review it.',
    invalidate,
  });
  const approve = useAction(
    () => call('approve', { version: q.data?.version }, newIdempotencyKey()),
    { success: 'Circular published. Candidates can apply now.', invalidate },
  );
  const ret = useAction((comment: string) => call('return', { comment }), {
    success: 'Returned to the creator.',
    invalidate,
  });
  const close = useAction(() => call('close'), { success: 'Circular closed.', invalidate });
  const reopen = useAction((v: { deadline: string; reason: string }) => call('reopen', v), {
    success: 'Circular reopened.',
    invalidate,
  });
  const remove = useAction(() => api(`/circulars/${id}`, { method: 'DELETE' }), {
    success: 'Draft deleted.',
    invalidate: [['circulars']],
  });

  if (q.isLoading) return <LoadingState rows={5} />;
  if (q.isError || !q.data) return <ErrorState what="this circular" onRetry={() => q.refetch()} />;
  const c = q.data;
  const can = (a: string) => c.allowedActions.includes(a as never);
  const pipelineTotal = Object.values(c.counts).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Hiring' },
          { label: 'Circulars', to: '/app/circulars' },
          { label: c.title },
        ]}
        title={c.title}
        subtitle={`${c.code} · ${c.department.name}`}
        showTimezone
        actions={
          <>
            <StatusBadge kind="circular" code={c.status} />
            {can('edit') && (
              <Button variant="outline" asChild>
                <Link to={`/app/circulars/${c.id}/edit`}>Edit</Link>
              </Button>
            )}
            {can('delete') && (
              <Button
                variant="outline"
                className="text-destructive-text"
                onClick={() => setDialog('delete')}
              >
                Delete
              </Button>
            )}
            {can('submit') && (
              <Button onClick={() => setDialog('submit')}>Submit for approval</Button>
            )}
            <Can perm="shortlist.approve">
              <Button variant="outline" asChild>
                <Link to={`/app/circulars/${c.id}/shortlist`}>Shortlist</Link>
              </Button>
            </Can>
            {can('sort') && (
              <Button asChild>
                <Link to={`/app/circulars/${c.id}/sort`}>Sort CVs</Link>
              </Button>
            )}
            {can('close') && (
              <Button variant="outline" onClick={() => setDialog('close')}>
                Close circular
              </Button>
            )}
            {can('reopen') && <Button onClick={() => setDialog('reopen')}>Reopen</Button>}
          </>
        }
      />
      {c.status === 'RETURNED' && c.returnComment && (
        <Banner kind="amber" title="HR returned this circular" className="mb-4">
          {c.returnComment}
        </Banner>
      )}
      {['PENDING_APPROVAL', 'PUBLISHED'].includes(c.status) &&
        can('assign') &&
        (noSorter || noInterviewer) && (
          <Banner kind="amber" title="Assign people to this circular" className="mb-4">
            {noSorter && <span className="block">No CV sorter yet: nobody can read the CVs.</span>}
            {noInterviewer && (
              <span className="block">No interviewer yet: a shortlist cannot be approved.</span>
            )}
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => setTab('assignments')}
            >
              Open Assignments
            </Button>
          </Banner>
        )}
      {c.status === 'PENDING_APPROVAL' && (
        <Banner
          kind="teal"
          title={
            can('approve')
              ? 'This circular is waiting for your approval'
              : 'Waiting for HR approval'
          }
          className="mb-4"
        >
          {can('approve') ? (
            <span className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => setDialog('approve')}>
                Approve and publish
              </Button>
              <Button size="sm" variant="outline" asChild>
                <Link to={`/app/circulars/${c.id}/edit`}>Edit first</Link>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-destructive-text"
                onClick={() => setDialog('return')}
              >
                Return with comment
              </Button>
            </span>
          ) : (
            'You will be told when it is published or returned.'
          )}
        </Banner>
      )}
      <div className="mb-4 flex gap-1 border-b border-border" role="tablist">
        {(
          [
            ['overview', 'Overview'],
            ['assignments', 'Assignments'],
            ['pipeline', `Pipeline ${pipelineTotal}`],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-body',
              tab === value
                ? 'border-primary font-medium text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'overview' && (
        <div className="flex flex-col gap-4">
          <Panel title="Key facts">
            <KeyValueGrid
              items={[
                { label: 'Department', value: c.department.name },
                { label: 'Work mode', value: WORK_MODE[c.workMode] },
                { label: 'Employment type', value: EMPLOYMENT[c.employmentType] },
                { label: 'Vacancies', value: c.vacancies },
                { label: 'Apply by', value: formatDate(c.deadline) },
                { label: 'Tech role', value: c.isTechRole ? 'Yes, needs tech review' : 'No' },
                {
                  label: 'Salary',
                  value:
                    c.salaryMin || c.salaryMax
                      ? `৳ ${c.salaryMin ?? '…'} – ${c.salaryMax ?? '…'}${c.showSalary ? ' (shown on the job page)' : ' (hidden)'}`
                      : '—',
                },
                { label: 'Published', value: c.publishedAt ? formatDateTime(c.publishedAt) : '—' },
                { label: 'Status', value: statusInfo('circular', c.status).label },
              ]}
            />
          </Panel>
          <Panel title="Circular details">
            <div className="grid gap-4 md:grid-cols-2">
              {(['qualifications', 'responsibilities'] as const)
                .filter((k) => c.answers[k])
                .map((k) => (
                  <div key={k}>
                    <h3 className="mb-1 text-body font-semibold">
                      {k === 'qualifications' ? 'Required qualifications' : 'Job responsibilities'}
                    </h3>
                    <RichHtml html={toRichHtml(c.answers[k])} />
                  </div>
                ))}
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <ReadOnlySubmission
                items={items(c).filter(
                  (i) => !['qualifications', 'responsibilities', 'title'].includes(i.key),
                )}
              />
            </div>
          </Panel>
          {can('share') && <ShareButtons id={c.id} />}
        </div>
      )}
      {tab === 'assignments' && (
        <>
          <Can perm="shortlist.approve">
            <AutoApproveCard circularId={c.id} hours={c.shortlistAutoApproveHours} />
          </Can>
          <AssignmentsPanel circularId={c.id} />
        </>
      )}
      {tab === 'pipeline' && (
        <Panel title="Applications by status">
          {pipelineTotal === 0 ? (
            <p className="text-body text-muted-foreground">No applications yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {Object.entries(c.counts).map(([status, n]) => (
                <li key={status} className="flex items-center justify-between py-2">
                  <StatusBadge kind="application" code={status} />
                  <span className="font-medium">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      <ConfirmDialog
        open={dialog === 'submit'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Submit for HR approval?"
        description="HR is told straight away. You cannot edit it while it waits."
        confirmLabel="Submit"
        onConfirm={() => submit.mutateAsync(undefined)}
      />
      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Approve and publish?"
        description="The job page goes live now and candidates can apply until the deadline."
        confirmLabel="Approve and publish"
        onConfirm={() => approve.mutateAsync(undefined)}
      >
        {(noSorter || noInterviewer) && (
          <Banner kind="amber" className="mt-4" title="Nobody is assigned yet">
            {noSorter && <span className="block">No CV sorter: nobody can read the CVs.</span>}
            {noInterviewer && (
              <span className="block">No interviewer: a shortlist cannot be approved.</span>
            )}
            <span className="mt-1 block">
              You can publish now and add people in the Assignments tab afterwards.
            </span>
          </Banner>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'return'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        title="Return to the creator"
        description="Say what needs to change. They can edit and resubmit."
        confirmLabel="Return"
        onConfirm={(reason) => ret.mutateAsync(reason)}
      />
      <ConfirmDialog
        open={dialog === 'close'}
        onOpenChange={(o) => !o && setDialog(null)}
        danger
        title="Close this circular?"
        description="Candidates can no longer apply. Sorting and interviews carry on."
        confirmLabel="Close circular"
        onConfirm={() => close.mutateAsync(undefined)}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(o) => !o && setDialog(null)}
        danger
        title="Delete this draft?"
        description="It was never submitted, so nothing else depends on it."
        confirmLabel="Delete"
        onConfirm={async () => {
          await remove.mutateAsync(undefined);
          navigate('/app/circulars');
        }}
      />
      <ReopenDialog
        open={dialog === 'reopen'}
        onOpenChange={(o) => !o && setDialog(null)}
        onSubmit={(v) => reopen.mutateAsync(v)}
      />
    </>
  );
}

export const CircularDetailPage = () => (
  <RequirePermission anyOf="circular.view">
    <DetailContent />
  </RequirePermission>
);
