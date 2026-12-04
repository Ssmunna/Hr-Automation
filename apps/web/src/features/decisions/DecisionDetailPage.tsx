import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { ApiError, api, get, newIdempotencyKey } from '@/lib/api';
import { formatBDT, formatDateTime, initials } from '@/lib/format';
import { errorMessage } from '@/features/admin/hooks';

interface Detail {
  applicationId: string;
  status: string;
  kind: 'choice' | 'final' | null;
  candidate: { name: string; email: string; phone: string | null; expectedSalary: string | null };
  circular: { id: string; title: string };
  cv: { name: string; url: string } | null;
  firstInterview: { startsAt: string } | null;
  feedback: {
    id: string;
    reviewer: string;
    role: string;
    verdict: 'LIKE' | 'DISLIKE';
    reasoning: string;
    ratings: { label: string; value: number }[];
  }[];
  finalInterview: {
    status: string;
    startsAt: string;
    mode: 'ON_SITE' | 'ONLINE';
    meetingUrl: string | null;
    location: { name: string; address: string } | null;
  } | null;
  finalInvitation: { status: string; invitedAt: string; expiresAt: string } | null;
  decisions: {
    id: string;
    kind: string;
    outcome: string;
    note: string | null;
    decidedBy: string;
    decidedAt: string;
    onBehalf: boolean;
  }[];
  canDecide: boolean;
}

function Rating({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-3 text-body">
      <span className="w-40 shrink-0">{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width: `${(value / 5) * 100}%` }}
        />
      </span>
      <span className="w-10 text-right font-medium">{value} / 5</span>
    </div>
  );
}

function DecisionContent() {
  const { applicationId = '' } = useParams();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'take' | 'select' | 'reject' | null>(null);
  const q = useQuery({
    queryKey: ['decisions', applicationId],
    queryFn: () => get<Detail>(`/decisions/${applicationId}`),
    retry: false,
  });
  if (q.isLoading) return <LoadingState rows={5} />;
  if (q.isError || !q.data)
    return q.error instanceof ApiError && q.error.status === 404 ? (
      <Banner kind="amber" title="Nothing to decide">
        This application is not waiting for a CEO decision.{' '}
        <Link className="underline" to="/app/decisions">
          Back to decisions
        </Link>
      </Banner>
    ) : (
      <ErrorState what="the decision" onRetry={() => q.refetch()} />
    );
  const d = q.data;
  const choice = d.kind === 'choice';
  const likes = d.feedback.filter((f) => f.verdict === 'LIKE').length;
  const decided = d.decisions.at(-1);

  async function send(
    kind: 'choice' | 'final',
    body: { outcome: string; note?: string },
    success: string,
  ) {
    try {
      await api(`/decisions/${applicationId}/${kind}`, {
        method: 'POST',
        body,
        idempotencyKey: newIdempotencyKey(),
      });
      toast.success(success);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setDialog(null);
    await qc.invalidateQueries({ queryKey: ['decisions'] });
  }

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Decisions', to: '/app/decisions' },
          { label: choice ? 'Interview choices' : 'Final decisions' },
        ]}
        title={
          choice
            ? 'Take the final interview?'
            : d.kind === 'final'
              ? 'Final decision'
              : d.candidate.name
        }
        subtitle={
          choice
            ? `${d.candidate.name} · ${likes} of ${d.feedback.length} reviewers liked`
            : `${d.circular.title}${d.kind === 'final' ? ' · after the final interview' : ''}`
        }
        actions={
          d.canDecide &&
          (choice ? (
            <>
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDialog('reject')}
              >
                Reject
              </Button>
              <Button onClick={() => setDialog('take')}>Take the final interview</Button>
            </>
          ) : null)
        }
      />
      {decided && (
        <Banner kind={decided.outcome === 'REJECT' ? 'red' : 'green'} className="mb-4">
          {decided.outcome === 'SELECT'
            ? 'Selected'
            : decided.outcome === 'REJECT'
              ? 'Rejected'
              : 'Final interview chosen'}{' '}
          by {decided.onBehalf ? `${decided.decidedBy} (for the CEO)` : 'the CEO'} on{' '}
          {formatDateTime(decided.decidedAt)}.
        </Banner>
      )}
      {d.status === 'SELECTED' && (
        <Banner kind="info" className="mb-4" title="Next step: the offer">
          Send the offer outside SAF for now. On 17 Dec, record it in SAF (Offers → Record an offer
          already sent).
        </Banner>
      )}
      {d.finalInvitation && ['FINAL_INVITED', 'FINAL_BOOKED'].includes(d.status) && (
        <Banner kind="green" className="mb-4" title="Invited to the final interview">
          {d.status === 'FINAL_INVITED'
            ? `The booking link works until ${formatDateTime(d.finalInvitation.expiresAt)}.`
            : d.finalInterview && `Booked for ${formatDateTime(d.finalInterview.startsAt)}.`}
        </Banner>
      )}

      <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary-tint font-medium text-primary">
            {initials(d.candidate.name)}
          </span>
          <div>
            <p className="text-lead font-semibold">{d.candidate.name}</p>
            <p className="text-body text-muted-foreground">
              {d.circular.title}
              {d.candidate.expectedSalary
                ? ` · ${formatBDT(d.candidate.expectedSalary)} expected`
                : ''}
            </p>
          </div>
        </div>
        {d.cv && (
          <a
            className="text-body font-medium text-primary hover:underline"
            href={d.cv.url}
            target="_blank"
            rel="noreferrer"
          >
            Open CV
          </a>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {d.feedback.map((f) => (
          <div key={f.id} className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-body font-semibold">{f.reviewer}</p>
                <p className="text-small text-muted-foreground">
                  {f.role === 'TECH_REVIEWER' ? 'Tech review' : 'Interviewer'}
                  {d.firstInterview
                    ? ` · ${formatDateTime(d.firstInterview.startsAt).split(',')[0]}`
                    : ''}
                </p>
              </div>
              <StatusBadge
                label={f.verdict === 'LIKE' ? 'Like' : 'Dislike'}
                tone={f.verdict === 'LIKE' ? 'green' : 'red'}
              />
            </div>
            <div className="mt-3 grid gap-2">
              {f.ratings.map((r) => (
                <Rating key={r.label} {...r} />
              ))}
            </div>
            <p className="mt-3 text-body">{f.reasoning}</p>
          </div>
        ))}
      </div>

      {d.finalInterview && (
        <div className="mt-4 rounded-lg border border-border bg-card p-5">
          <p className="text-body font-semibold">Final interview</p>
          <p className="text-small text-muted-foreground">
            {formatDateTime(d.finalInterview.startsAt)} (Dhaka time)
          </p>
          <p className="text-body">
            {d.finalInterview.mode === 'ONLINE'
              ? `Online · ${d.finalInterview.meetingUrl}`
              : `On-site · ${[d.finalInterview.location?.name, d.finalInterview.location?.address].filter(Boolean).join(', ')}`}
          </p>
        </div>
      )}

      {d.canDecide && d.kind === 'final' && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button size="mobile" onClick={() => setDialog('select')}>
            Select
          </Button>
          <Button
            size="mobile"
            variant="outline"
            className="text-destructive"
            onClick={() => setDialog('reject')}
          >
            Reject
          </Button>
        </div>
      )}
      {d.canDecide && (
        <p className="mt-4 rounded-lg border border-border bg-muted p-3 text-body text-muted-foreground">
          {choice
            ? 'If you reject, the rejection email is sent automatically 20 to 48 hours later.'
            : 'You’ll get a daily reminder until you decide.'}
        </p>
      )}

      <ConfirmDialog
        open={dialog === 'take'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Take ${d.candidate.name} to the final interview?`}
        description="The candidate gets an email with a link to book a time with you."
        confirmLabel="Take the final interview"
        onConfirm={() => send('choice', { outcome: 'TAKE_INTERVIEW' }, 'Invitation sent.')}
      />
      <ConfirmDialog
        open={dialog === 'select'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Select ${d.candidate.name} for ${d.circular.title}?`}
        description="HR and you will be notified. The candidate is not told yet; the offer is sent from the offer form."
        confirmLabel="Select"
        onConfirm={() => send('final', { outcome: 'SELECT' }, 'Selected. HR has been told.')}
      />
      <ConfirmDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Reject ${d.candidate.name}?`}
        description="Your note is internal only. The candidate gets a polite email 20 to 48 hours later."
        confirmLabel="Reject"
        danger
        requireReason
        onConfirm={(note) =>
          send(
            choice ? 'choice' : 'final',
            { outcome: 'REJECT', note },
            'Rejected. A polite email is scheduled.',
          )
        }
      />
    </>
  );
}

export const DecisionDetailPage = () => (
  <RequirePermission anyOf={['selection.decide', 'application.view']}>
    <DecisionContent />
  </RequirePermission>
);
