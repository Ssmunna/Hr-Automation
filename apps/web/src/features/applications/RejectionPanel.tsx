import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/saf/Banner';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Can } from '@/app/guards';
import { get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { errorMessage, post } from '@/features/admin/hooks';

interface Rejection {
  stage: string;
  reason: string | null;
  rejectedAt: string;
  email: {
    state: 'SCHEDULED' | 'ON_HOLD' | 'SENT' | 'CANCELLED' | 'OFF' | 'FAILED';
    runAt: string | null;
    sentAt: string | null;
    holdReason: string | null;
  };
}

type Kind = 'hold' | 'cancel' | 'reopen';

/** What happens to a rejected candidate's email, with the HR tools around it (H-17). Hidden for people who may not see it. */
export function RejectionPanel({ applicationId }: { applicationId: string }) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<Kind | null>(null);
  const q = useQuery({
    queryKey: ['applications', applicationId, 'rejection'],
    queryFn: () => get<Rejection | null>(`/applications/${applicationId}/rejection`),
    retry: false,
  });
  if (!q.data) return null;
  const { email } = q.data;
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['applications'] }),
      qc.invalidateQueries({ queryKey: ['interviews'] }),
    ]);
  async function run(path: string, body: unknown, success: string) {
    try {
      await post(`/applications/${applicationId}/${path}`, body);
      toast.success(success);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setDialog(null);
    await refresh();
  }

  const line = {
    SCHEDULED: `Rejected · email scheduled ${email.runAt ? formatDateTime(email.runAt) : ''}`,
    ON_HOLD: `Rejected · email on hold${email.holdReason ? ` (${email.holdReason})` : ''}`,
    SENT: `Rejected · email sent ${email.sentAt ? formatDateTime(email.sentAt) : ''}`,
    CANCELLED: 'Rejected · email cancelled',
    OFF: 'Rejected · no email (turned off for this stage)',
    FAILED: 'Rejected · the email could not be sent',
  }[email.state];

  return (
    <>
      <Banner kind={email.state === 'SENT' ? 'info' : 'red'} className="mb-4" title={line}>
        {q.data.reason && (
          <span className="block text-small">Internal reason: {q.data.reason}</span>
        )}
        <Can perm="application.reject">
          <span className="mt-2 flex flex-wrap gap-2">
            {email.state === 'SCHEDULED' && (
              <Button size="sm" variant="outline" onClick={() => setDialog('hold')}>
                Hold email
              </Button>
            )}
            {email.state === 'ON_HOLD' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => run('rejection/resume', undefined, 'Email resumed.')}
              >
                Resume email
              </Button>
            )}
            {['SCHEDULED', 'ON_HOLD'].includes(email.state) && (
              <Button size="sm" variant="outline" onClick={() => setDialog('cancel')}>
                Cancel email
              </Button>
            )}
            {email.state !== 'SENT' && (
              <Button size="sm" variant="outline" onClick={() => setDialog('reopen')}>
                Reopen
              </Button>
            )}
          </span>
        </Can>
      </Banner>
      <ConfirmDialog
        open={dialog === 'hold'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        title="Hold the rejection email?"
        description="The candidate stays rejected but nothing is sent until you resume."
        confirmLabel="Hold email"
        onConfirm={(reason) => run('rejection/hold', { reason }, 'Email on hold.')}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        danger
        title="Cancel the rejection email?"
        description="The candidate stays rejected and is never emailed for this stage."
        confirmLabel="Cancel email"
        onConfirm={(reason) => run('rejection/cancel-email', { reason }, 'Email cancelled.')}
      />
      <ConfirmDialog
        open={dialog === 'reopen'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        title="Reopen this application?"
        description="It goes back on hold, the email is cancelled and earlier CEO decisions are replaced. You then release it or invite the candidate again."
        confirmLabel="Reopen"
        onConfirm={(reason) => run('reopen', { reason }, 'Application reopened.')}
      />
    </>
  );
}

/** After a no-show or an expired link: invite again or reject. */
export function FollowUpActions({
  applicationId,
  actions,
  onDone,
}: {
  applicationId: string;
  actions: string[];
  onDone: () => void;
}) {
  const [dialog, setDialog] = useState<'reinvite' | 'reject' | null>(null);
  async function run(path: string, body: unknown, success: string) {
    try {
      await post(`/applications/${applicationId}/${path}`, body);
      toast.success(success);
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setDialog(null);
  }
  return (
    <>
      {actions.includes('reinvite') && (
        <Button variant="outline" onClick={() => setDialog('reinvite')}>
          Invite again
        </Button>
      )}
      {actions.includes('reject_after_interview') && (
        <Button
          variant="outline"
          className="text-destructive-text"
          onClick={() => setDialog('reject')}
        >
          Reject
        </Button>
      )}
      <ConfirmDialog
        open={dialog === 'reinvite'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        title="Invite this candidate again?"
        description="They get a fresh booking link by email. The old link stops working."
        confirmLabel="Invite again"
        onConfirm={(reason) => run('reinvite', { round: 'FIRST', reason }, 'Invitation sent.')}
      />
      <ConfirmDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => !o && setDialog(null)}
        requireReason
        danger
        title="Reject this candidate?"
        description="Your reason is internal. The candidate gets a polite email 20 to 48 hours later."
        confirmLabel="Reject"
        onConfirm={(reason) =>
          run('reject', { stage: 'AFTER_INTERVIEW', reason }, 'Rejected. An email is scheduled.')
        }
      />
    </>
  );
}
