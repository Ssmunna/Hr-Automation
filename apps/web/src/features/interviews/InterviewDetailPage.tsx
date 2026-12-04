import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, Textarea } from '@/components/ui/input';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { get } from '@/lib/api';
import { formatDate, formatDateTime, initials } from '@/lib/format';
import { errorMessage, post } from '@/features/admin/hooks';
import type { AssignmentsView } from '@/features/circulars/hooks';
import { INTERVIEW_STATUS } from './InterviewsPage';

interface Detail {
  id: string;
  round: 'FIRST' | 'FINAL';
  status: string;
  startsAt: string;
  endsAt: string;
  mode: 'ON_SITE' | 'ONLINE';
  meetingUrl: string | null;
  location: { name: string; address: string; mapUrl: string | null } | null;
  cancelReason: string | null;
  application: {
    id: string;
    status: string;
    candidateName: string;
    email: string;
    phone: string | null;
    circular: { id: string; title: string };
  };
  panel: {
    userId: string;
    name: string;
    role: string;
    excused: boolean;
    feedbackSubmitted: boolean;
  }[];
  feedback: { submitted: number; expected: number };
  routing: {
    outcome: 'ALL_LIKE' | 'SOME_LIKE' | 'NONE_LIKE';
    routedAt: string;
    rejectionEmailAt: string | null;
  } | null;
  canGiveFeedback: boolean;
  actions: {
    reschedule: boolean;
    cancel: boolean;
    noShow: boolean;
    addPanel: boolean;
    manageFeedback?: boolean;
  };
}
interface FeedbackItem {
  id: string;
  reviewer: { id: string; name: string };
  role: string;
  verdict: 'LIKE' | 'DISLIKE';
  reasoning: string;
  answers: { label: string; type: string; value: unknown }[];
}
interface SlotOption {
  id: string;
  startsAt: string;
  endsAt: string;
  mode: 'ON_SITE' | 'ONLINE';
  ownerName: string | null;
  locationName: string | null;
}

const ROLE = {
  OWNER: 'Slot owner · Interviewer',
  PANEL: 'Interviewer',
  TECH_REVIEWER: 'Tech reviewer',
} as const;
const timeRange = (a: string, b: string) =>
  `${formatDateTime(a)} to ${new Date(b).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()}`;

function RescheduleDialog({
  d,
  onClose,
  onDone,
}: {
  d: Detail;
  onClose: () => void;
  onDone: () => void;
}) {
  const slots = useQuery({
    queryKey: ['interviews', d.id, 'slots'],
    queryFn: () => get<SlotOption[]>(`/interviews/${d.id}/slots`),
  });
  const [slotId, setSlotId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = slotId && reason.trim().length >= 5;
  return (
    <DialogContent>
      <DialogTitle>Reschedule interview</DialogTitle>
      <DialogDescription>
        Pick a new time for {d.application.candidateName}. They get an email with a new booking
        link.
      </DialogDescription>
      <div className="mt-4 grid gap-3">
        <div className="grid gap-1.5">
          <label htmlFor="slot" className="text-small font-medium">
            New time
          </label>
          <Select id="slot" value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="">{slots.isLoading ? 'Loading…' : 'Choose a slot'}</option>
            {slots.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {timeRange(s.startsAt, s.endsAt)} · {s.ownerName} ·{' '}
                {s.mode === 'ONLINE' ? 'Online' : (s.locationName ?? 'On-site')}
              </option>
            ))}
          </Select>
          {slots.data?.length === 0 && (
            <p className="text-small text-muted-foreground">
              No open slots. Ask an interviewer to add some.
            </p>
          )}
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="why" className="text-small font-medium">
            Reason
          </label>
          <Textarea id="why" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Go back
        </Button>
        <Button
          disabled={!valid || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await post(`/interviews/${d.id}/reschedule`, { slotId, reason });
              toast.success('Interview rescheduled.');
              onDone();
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Reschedule
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function AddPanelDialog({
  d,
  onClose,
  onDone,
}: {
  d: Detail;
  onClose: () => void;
  onDone: () => void;
}) {
  const q = useQuery({
    queryKey: ['circulars', d.application.circular.id, 'assignments'],
    queryFn: () => get<AssignmentsView>(`/circulars/${d.application.circular.id}/assignments`),
  });
  const people = (q.data?.assignments ?? []).filter(
    (a) => a.role === 'INTERVIEWER' && !d.panel.some((m) => m.userId === a.user.id),
  );
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent>
      <DialogTitle>Add panel member</DialogTitle>
      <DialogDescription>Only interviewers assigned to this circular can join.</DialogDescription>
      <div className="mt-4 grid gap-1.5">
        <label htmlFor="member" className="text-small font-medium">
          Interviewer
        </label>
        <Select id="member" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">{q.isLoading ? 'Loading…' : 'Choose a person'}</option>
          {people.map((a) => (
            <option key={a.user.id} value={a.user.id}>
              {a.user.name}
            </option>
          ))}
        </Select>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Go back
        </Button>
        <Button
          disabled={!userId || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await post<{ warnings: string[] }>(`/interviews/${d.id}/panel`, {
                userId,
              });
              if (res.warnings?.length) toast.warning(res.warnings[0]);
              else toast.success('Added to the panel.');
              onDone();
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Add to panel
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

const ROUTING_TITLE = (d: Detail, items?: FeedbackItem[]) => {
  const r = d.routing!;
  const total = d.panel.filter((m) => !m.excused).length;
  const likes = items?.filter((f) => f.verdict === 'LIKE').length;
  if (r.outcome === 'ALL_LIKE')
    return `${total === 2 ? 'Both reviewers' : 'All reviewers'} liked → invited to the final interview`;
  if (r.outcome === 'SOME_LIKE')
    return `${likes ?? 'Some'} of ${total} liked → waiting for the CEO to choose`;
  return `No reviewer liked → rejection email ${r.rejectionEmailAt ? `scheduled ${formatDateTime(r.rejectionEmailAt)}` : 'not scheduled'}`;
};

function InterviewDetailContent() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'reschedule' | 'cancel' | 'noshow' | 'panel' | null>(null);
  const [member, setMember] = useState<{
    kind: 'excuse' | 'reopen';
    userId: string;
    name: string;
  } | null>(null);
  const q = useQuery({
    queryKey: ['interviews', id],
    queryFn: () => get<Detail>(`/interviews/${id}`),
  });
  // Other people's feedback is only readable after giving your own; a 403 simply hides the section.
  const fb = useQuery({
    queryKey: ['interviews', id, 'feedback'],
    queryFn: () => get<{ items: FeedbackItem[] }>(`/interviews/${id}/feedback`),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['interviews'] });
  const close = () => setDialog(null);

  if (q.isLoading) return <LoadingState rows={5} />;
  if (q.isError || !q.data) return <ErrorState what="the interview" onRetry={() => q.refetch()} />;
  const d = q.data;
  const a = d.actions;
  const done = async (message: string) => {
    toast.success(message);
    await refresh();
  };
  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Hiring' },
          { label: 'Interviews', to: '/app/interviews' },
          { label: d.application.candidateName },
        ]}
        title={d.application.candidateName}
        subtitle={`${d.round === 'FINAL' ? 'Final interview' : 'First interview'} · ${d.application.circular.title}`}
        actions={
          <>
            {d.canGiveFeedback && (
              <Button asChild>
                <Link to={`/app/interviews/${d.id}/feedback`}>Give feedback</Link>
              </Button>
            )}
            {a.reschedule && (
              <Button variant="outline" onClick={() => setDialog('reschedule')}>
                Reschedule
              </Button>
            )}
            {a.noShow && (
              <Button variant="outline" onClick={() => setDialog('noshow')}>
                Mark no-show
              </Button>
            )}
            {a.cancel && (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDialog('cancel')}
              >
                Cancel
              </Button>
            )}
          </>
        }
      />
      {d.status === 'CANCELLED' && (
        <Banner kind="amber" className="mb-4" title="This interview was cancelled">
          {d.cancelReason}
        </Banner>
      )}
      {d.status === 'NO_SHOW' && (
        <Banner kind="red" className="mb-4" title="The candidate did not attend">
          The application is on hold. HR decides whether to re-invite or reject.
        </Banner>
      )}
      {d.routing && (
        <Banner
          kind={
            d.routing.outcome === 'ALL_LIKE'
              ? 'green'
              : d.routing.outcome === 'SOME_LIKE'
                ? 'amber'
                : 'red'
          }
          className="mb-4"
          title={ROUTING_TITLE(d, fb.data?.items)}
        >
          {d.routing.outcome === 'ALL_LIKE' &&
            'SAF sent the booking link to the candidate automatically.'}
          {d.routing.outcome === 'SOME_LIKE' &&
            'The CEO sees the reviews and decides whether to take the final interview.'}
          {d.routing.outcome === 'NONE_LIKE' &&
            'You can hold or cancel the email from Scheduled actions before it sends.'}
        </Banner>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="grid h-fit gap-4">
          <div className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex size-12 items-center justify-center rounded-full bg-primary-tint font-medium text-primary">
                  {initials(d.application.candidateName)}
                </span>
                <div>
                  <p className="text-lead font-semibold">{d.application.candidateName}</p>
                  <p className="text-body text-muted-foreground">
                    {d.application.email}
                    {d.application.phone ? ` · ${d.application.phone}` : ''}
                  </p>
                </div>
              </div>
              <Link
                className="text-body font-medium text-primary hover:underline"
                to={`/app/applications/${d.application.id}`}
              >
                Open application
              </Link>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-4 text-body">
              <div>
                <dt className="text-small text-muted-foreground">Circular</dt>
                <dd className="font-medium">{d.application.circular.title}</dd>
              </div>
              <div>
                <dt className="text-small text-muted-foreground">Status</dt>
                <dd>
                  <StatusBadge {...INTERVIEW_STATUS[d.status]} />
                </dd>
              </div>
              <div>
                <dt className="text-small text-muted-foreground">Round</dt>
                <dd className="font-medium">
                  {d.round === 'FINAL' ? 'Final interview' : 'First interview'}
                </dd>
              </div>
            </dl>
          </div>
          <div className="rounded-lg border border-border bg-card p-5">
            <p className="text-body font-semibold">When and where</p>
            <p className="mt-2 text-body">{timeRange(d.startsAt, d.endsAt)} (Dhaka time)</p>
            <p className="text-body">
              {d.mode === 'ONLINE' ? (
                <>
                  Online ·{' '}
                  <a className="text-primary underline" href={d.meetingUrl ?? '#'}>
                    {d.meetingUrl}
                  </a>
                </>
              ) : (
                `On-site · ${[d.location?.name, d.location?.address].filter(Boolean).join(', ')}`
              )}
            </p>
            {d.mode === 'ON_SITE' && d.location?.mapUrl && (
              <a
                className="mt-1 inline-block text-primary hover:underline"
                href={d.location.mapUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open in maps
              </a>
            )}
            <p className="mt-3 text-small text-muted-foreground">
              Cancelling needs a reason. Rescheduling sends the candidate a new booking link.
            </p>
          </div>
        </div>
        <div className="h-fit rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-4">
            <p className="text-body">
              <span className="font-semibold">Panel · feedback</span>{' '}
              <span className="text-muted-foreground">
                {d.feedback.submitted} of {d.feedback.expected} submitted
              </span>
            </p>
            {a.addPanel && (
              <Button variant="outline" size="sm" onClick={() => setDialog('panel')}>
                Add panel member
              </Button>
            )}
          </div>
          <ul>
            {d.panel.map((m) => (
              <li
                key={m.userId}
                className="flex items-center gap-3 border-b border-border p-4 last:border-b-0"
              >
                <span className="flex size-9 items-center justify-center rounded-full bg-primary-tint text-small font-medium text-primary">
                  {initials(m.name)}
                </span>
                <div className="flex-1">
                  <p className="text-body font-medium">{m.name}</p>
                  <p className="text-small text-muted-foreground">
                    {ROLE[m.role as keyof typeof ROLE]}
                  </p>
                </div>
                {a.manageFeedback && !m.excused && !m.feedbackSubmitted && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setMember({ kind: 'excuse', userId: m.userId, name: m.name })}
                  >
                    Excuse
                  </Button>
                )}
                {a.manageFeedback && m.feedbackSubmitted && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setMember({ kind: 'reopen', userId: m.userId, name: m.name })}
                  >
                    Reopen
                  </Button>
                )}
                {m.excused ? (
                  <StatusBadge label="Excused" tone="grey" />
                ) : m.feedbackSubmitted ? (
                  <StatusBadge label="Submitted" tone="green" />
                ) : (
                  <StatusBadge label="Waiting" tone="amber" />
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {fb.data && fb.data.items.length > 0 && (
        <section className="mt-6" aria-label="Feedback">
          <h2 className="mb-3 text-lead font-semibold">Feedback</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {fb.data.items.map((f) => (
              <div key={f.id} className="rounded-lg border border-border bg-card p-5">
                <div className="flex items-center justify-between">
                  <p className="text-body font-semibold">{f.reviewer.name}</p>
                  <StatusBadge
                    label={f.verdict === 'LIKE' ? 'Like' : 'Don’t like'}
                    tone={f.verdict === 'LIKE' ? 'green' : 'red'}
                  />
                </div>
                <p className="text-small text-muted-foreground">
                  {ROLE[f.role as keyof typeof ROLE]}
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-body">
                  {f.answers
                    .filter((x) => x.type === 'RATING')
                    .map((x) => (
                      <div key={x.label} className="flex justify-between">
                        <dt className="text-muted-foreground">{x.label}</dt>
                        <dd className="font-medium">{String(x.value)}/5</dd>
                      </div>
                    ))}
                </dl>
                <p className="mt-3 text-body">{f.reasoning}</p>
              </div>
            ))}
          </div>
        </section>
      )}
      <ConfirmDialog
        open={member !== null}
        onOpenChange={(o) => !o && setMember(null)}
        title={
          member?.kind === 'excuse'
            ? `Excuse ${member.name}?`
            : `Reopen ${member?.name}'s feedback?`
        }
        description={
          member?.kind === 'excuse'
            ? 'They no longer count, so the decision can be made without their feedback.'
            : 'Their feedback is removed (the record keeps a copy) and they are asked to give it again.'
        }
        confirmLabel={member?.kind === 'excuse' ? 'Excuse' : 'Reopen feedback'}
        requireReason
        onConfirm={async (reason) => {
          if (!member) return;
          try {
            await post(
              member.kind === 'excuse'
                ? `/interviews/${d.id}/panel/${member.userId}/excuse`
                : `/interviews/${d.id}/feedback/${member.userId}/reopen`,
              { reason },
            );
            setMember(null);
            await done(member.kind === 'excuse' ? 'Excused.' : 'Feedback reopened.');
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
      <Dialog open={dialog === 'reschedule'} onOpenChange={(o) => !o && close()}>
        {dialog === 'reschedule' && (
          <RescheduleDialog
            d={d}
            onClose={close}
            onDone={async () => {
              close();
              await refresh();
            }}
          />
        )}
      </Dialog>
      <Dialog open={dialog === 'panel'} onOpenChange={(o) => !o && close()}>
        {dialog === 'panel' && (
          <AddPanelDialog
            d={d}
            onClose={close}
            onDone={async () => {
              close();
              await refresh();
            }}
          />
        )}
      </Dialog>
      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={(o) => !o && close()}
        title="Cancel this interview?"
        description={`The slot opens again. ${d.application.candidateName} and the panel are told. Your reason is kept in the record.`}
        confirmLabel="Cancel interview"
        cancelLabel="Keep it"
        danger
        requireReason
        onConfirm={async (reason) => {
          try {
            await post(`/interviews/${d.id}/cancel`, { reason });
            close();
            await done('Interview cancelled.');
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
      <ConfirmDialog
        open={dialog === 'noshow'}
        onOpenChange={(o) => !o && close()}
        title="Mark as no-show?"
        description={`${d.application.candidateName} did not attend on ${formatDate(d.startsAt)}. The application goes on hold and HR decides whether to re-invite or reject.`}
        confirmLabel="Mark no-show"
        danger
        onConfirm={async () => {
          try {
            await post(`/interviews/${d.id}/no-show`);
            close();
            await done('Marked as no-show.');
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </>
  );
}

export const InterviewDetailPage = () => (
  <RequirePermission anyOf="interview.view">
    <InterviewDetailContent />
  </RequirePermission>
);
