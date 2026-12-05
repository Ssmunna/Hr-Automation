import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Can, RequirePermission } from '@/app/guards';
import { ApiError, api, get, newIdempotencyKey } from '@/lib/api';
import { formatBDT, formatDateTime } from '@/lib/format';
import { useState } from 'react';

interface Row {
  applicationId: string;
  candidateName: string;
  expectedSalary: string | null;
  sorterName: string;
  note: string | null;
  status: string;
}
interface Batch {
  id: string;
  batchNo: number;
  status: 'DRAFT' | 'SUBMITTED' | 'RETURNED' | 'APPROVED';
  version: number;
  circular: { id: string; title: string; code: string };
  /** When SAF approves it by itself, if nobody decides first (only while it waits). */
  autoApproveAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  returnComment: string | null;
  shortlisted: Row[];
  notShortlisted: Row[];
  onHold: Row[];
  warnings: { noInterviewer: boolean; slotShortage: boolean; openSlots: number };
}
interface BatchSummary {
  id: string;
  batchNo: number;
  status: Batch['status'];
}

function ShortlistContent() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'approve' | 'return' | null>(null);
  const batches = useQuery({
    queryKey: ['circulars', id, 'shortlists'],
    queryFn: () => get<BatchSummary[]>(`/circulars/${id}/shortlists`),
  });
  // The batch waiting for a decision; otherwise the latest one that was decided.
  const pick =
    batches.data?.find((b) => b.status === 'SUBMITTED') ??
    batches.data?.find((b) => b.status === 'APPROVED' || b.status === 'RETURNED');
  const q = useQuery({
    queryKey: ['shortlists', pick?.id],
    queryFn: () => get<Batch>(`/shortlists/${pick!.id}`),
    enabled: Boolean(pick),
  });
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['shortlists'] }),
      qc.invalidateQueries({ queryKey: ['circulars', id, 'shortlists'] }),
    ]);

  if (batches.isLoading || (pick && q.isLoading)) return <LoadingState rows={5} />;
  if (batches.isError || q.isError)
    return (
      <ErrorState
        what="the shortlist"
        onRetry={() => (batches.isError ? batches.refetch() : q.refetch())}
      />
    );
  if (!pick || !q.data)
    return (
      <>
        <PageHeader
          crumbs={[{ label: 'Hiring' }, { label: 'Shortlist' }]}
          title="Approve shortlist"
        />
        <EmptyState
          title="No shortlist is waiting"
          text="Sorters submit a shortlist when they finish sorting."
        />
      </>
    );

  const b = q.data;
  const waiting = b.status === 'SUBMITTED';
  const sorter = b.shortlisted[0]?.sorterName ?? b.notShortlisted[0]?.sorterName;

  async function act(path: string, body: unknown, done: (r: never) => string) {
    try {
      const res = await api<{ data: never }>(`/shortlists/${b.id}/${path}`, {
        method: 'POST',
        body,
        idempotencyKey: newIdempotencyKey(),
      });
      toast.success(done(res.data));
    } catch (e) {
      // Someone else decided first: the page now shows who.
      if (e instanceof ApiError && e.code === 'INVALID_STATE' && b.status === 'SUBMITTED') {
        toast.error(e.message);
        await refresh();
        return;
      }
      throw e;
    }
    await refresh();
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Hiring' }, { label: 'Applications' }, { label: 'Shortlist' }]}
        title="Approve shortlist"
        subtitle={`${b.circular.title}${sorter ? ` · sorted by ${sorter}` : ''}.${waiting ? ' Returning needs a comment.' : ''}`}
        actions={
          <Can perm="shortlist.approve">
            <Button variant="outline" disabled={!waiting} onClick={() => setDialog('return')}>
              Return to sorter
            </Button>
            <Button
              disabled={!waiting || b.warnings.noInterviewer}
              onClick={() => setDialog('approve')}
            >
              Approve and send invitations
            </Button>
          </Can>
        }
      />
      {b.status === 'APPROVED' && (
        <Banner kind="green" className="mb-4">
          Approved by {b.decidedBy}
          {b.decidedAt ? ` at ${formatDateTime(b.decidedAt)}` : ''}. {b.shortlisted.length}{' '}
          interview invitation{b.shortlisted.length === 1 ? ' is' : 's are'} on{' '}
          {b.shortlisted.length === 1 ? 'its' : 'their'} way.
        </Banner>
      )}
      {waiting && b.autoApproveAt && (
        <Banner kind="teal" className="mb-4" title="This shortlist approves itself">
          If nobody approves or returns it first, SAF approves it on{' '}
          {formatDateTime(b.autoApproveAt)} and the interview invitations go out then.
        </Banner>
      )}
      {b.status === 'RETURNED' && (
        <Banner kind="amber" className="mb-4" title={`Returned by ${b.decidedBy}`}>
          {b.returnComment}
        </Banner>
      )}
      {waiting && b.warnings.noInterviewer && (
        <Banner kind="red" className="mb-4" title="No interviewer is assigned">
          Assign an interviewer to this circular before approving.{' '}
          <Link className="underline" to={`/app/circulars/${b.circular.id}`}>
            Open the circular
          </Link>
        </Banner>
      )}
      {waiting && !b.warnings.noInterviewer && b.warnings.slotShortage && (
        <Banner kind="amber" className="mb-4" title="Not enough interview slots">
          Only {b.warnings.openSlots} open slot{b.warnings.openSlots === 1 ? '' : 's'} for{' '}
          {b.shortlisted.length} shortlisted candidates. The interviewers will be asked to add more
          when you approve.
        </Banner>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-body">
          <thead className="bg-muted text-small text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-left font-medium">Candidate</th>
              <th className="px-4 py-3 text-left font-medium">Expected salary</th>
              <th className="px-4 py-3 text-left font-medium">
                Sorter&apos;s note{sorter ? ` (${sorter})` : ''}
              </th>
            </tr>
          </thead>
          <tbody>
            {b.shortlisted.map((r) => (
              <tr key={r.applicationId} className="border-t border-border">
                <td className="px-4 py-3">
                  <Link
                    to={`/app/applications/${r.applicationId}`}
                    className="font-medium hover:underline"
                  >
                    {r.candidateName}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  {r.expectedSalary ? formatBDT(r.expectedSalary) : '—'}
                </td>
                <td className="px-4 py-3 text-muted-foreground">{r.note ?? '—'}</td>
              </tr>
            ))}
            {b.shortlisted.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-muted-foreground">
                  Nobody was shortlisted in this batch.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <details className="mt-3 rounded-lg border border-border bg-muted px-4 py-3">
        <summary className="cursor-pointer text-body">
          <strong>{b.notShortlisted.length} not shortlisted</strong>{' '}
          <span className="text-muted-foreground">
            They get a polite email 20 to 48 hours after approval.
            {b.onHold.length > 0 &&
              ` ${b.onHold.length} more ${b.onHold.length === 1 ? 'is' : 'are'} on hold.`}
          </span>
        </summary>
        <ul className="mt-3 space-y-1 text-body">
          {b.notShortlisted.map((r) => (
            <li key={r.applicationId}>
              <span className="font-medium">{r.candidateName}</span>
              <span className="text-muted-foreground"> · {r.note}</span>
            </li>
          ))}
        </ul>
      </details>
      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Approve this shortlist?"
        description={`${b.shortlisted.length} candidate${b.shortlisted.length === 1 ? '' : 's'} will get a link to book an interview. ${b.notShortlisted.length} will get a polite rejection email 20 to 48 hours from now.`}
        confirmLabel="Approve and send invitations"
        onConfirm={() =>
          act(
            'approve',
            { version: b.version },
            (r: { invited: string[]; skipped: unknown[] }) =>
              `Approved. ${r.invited.length} invitation${r.invited.length === 1 ? '' : 's'} sent${r.skipped.length ? `, ${r.skipped.length} skipped (no longer eligible)` : ''}.`,
          ).finally(() => setDialog(null))
        }
      />
      <ConfirmDialog
        open={dialog === 'return'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Return to the sorter?"
        description="Tell the sorter what to change. The shortlisted candidates go back to the sorting queue."
        confirmLabel="Return shortlist"
        requireReason
        onConfirm={(comment) =>
          act('return', { comment }, () => 'Returned to the sorter.').finally(() => setDialog(null))
        }
      />
    </>
  );
}

export const ShortlistPage = () => (
  <RequirePermission anyOf={['shortlist.approve', 'application.view', 'application.sort']}>
    <ShortlistContent />
  </RequirePermission>
);
