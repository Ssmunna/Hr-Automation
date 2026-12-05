import { Select } from '@/components/ui/input';
import { Field } from '@/components/saf/Field';
import { qk } from '@/lib/queryKeys';
import { put, useAction } from '@/features/admin/hooks';

const CHOICES = [12, 24, 48, 72];

/**
 * HR and the CEO decide whether a submitted shortlist waits for a person or approves itself after a time limit
 * (off by default). A shortlist already waiting keeps the time it was given.
 */
export function AutoApproveCard({
  circularId,
  hours,
}: {
  circularId: string;
  hours: number | null | undefined;
}) {
  const save = useAction(
    (h: number | null) => put(`/circulars/${circularId}/shortlist-auto-approve`, { hours: h }),
    { success: 'Saved.', invalidate: [qk.circulars.one(circularId)] },
  );
  const current = hours ?? null;
  const options =
    current && !CHOICES.includes(current) ? [...CHOICES, current].sort((a, b) => a - b) : CHOICES;
  return (
    <section
      aria-label="Shortlist approval"
      className="mb-4 rounded-lg border border-border bg-card p-5"
    >
      <h2 className="text-lead font-semibold">Shortlist approval</h2>
      <p className="mt-1 text-body text-muted-foreground">
        When the CV sorter sends a shortlist, HR or the CEO approves it and the interview
        invitations go out. If nobody has acted after the time you choose, SAF approves it and sends
        them. HR or the CEO can still approve or return it before then.
      </p>
      <div className="mt-3 max-w-sm">
        <Field label="Approve it automatically if nobody acts within">
          <Select
            value={current === null ? 'off' : String(current)}
            disabled={save.isPending}
            onChange={(e) => save.mutate(e.target.value === 'off' ? null : Number(e.target.value))}
          >
            <option value="off">Never: a person always approves</option>
            {options.map((h) => (
              <option key={h} value={h}>
                {h} hours
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </section>
  );
}
