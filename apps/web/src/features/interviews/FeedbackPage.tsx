import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { ApiError, get } from '@/lib/api';
import { initials } from '@/lib/format';
import { errorMessage, post } from '@/features/admin/hooks';

interface Field {
  key: string;
  label: string;
  type: string;
  required: boolean;
  systemKey: string | null;
  config: { scale?: number; minLength?: number };
}
interface FormView {
  versionId: string;
  snapshot: { fields: Field[] };
  role: string;
  candidate: { name: string };
  circular: { id: string; title: string };
}

function FeedbackContent() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['interviews', id, 'feedback-form'],
    queryFn: () => get<FormView>(`/interviews/${id}/feedback/form`),
    retry: false,
  });
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [verdict, setVerdict] = useState<'like' | 'dislike' | ''>('');
  const [why, setWhy] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (q.isLoading) return <LoadingState rows={4} />;
  if (q.isError || !q.data) {
    const e = q.error;
    return (
      <>
        <PageHeader
          crumbs={[{ label: 'Hiring' }, { label: 'Interviews', to: '/app/interviews' }]}
          title="Interview feedback"
        />
        {e instanceof ApiError && e.status === 409 ? (
          <div className="rounded-lg border border-border bg-card p-6">
            <p className="text-body font-medium">{e.message}</p>
            <Link
              className="mt-2 inline-block text-primary hover:underline"
              to={`/app/interviews/${id}`}
            >
              Back to the interview
            </Link>
          </div>
        ) : (
          <ErrorState what="the feedback form" onRetry={() => q.refetch()} />
        )}
      </>
    );
  }
  const form = q.data;
  const rated = form.snapshot.fields.filter((f) => f.type === 'RATING');
  const reasonField = form.snapshot.fields.find((f) => f.systemKey === 'feedback.reasoning');
  const verdictField = form.snapshot.fields.find((f) => f.systemKey === 'feedback.verdict');
  const minWhy = reasonField?.config.minLength ?? 10;

  async function submit() {
    const next: Record<string, string> = {};
    for (const f of rated) if (f.required && !ratings[f.key]) next[f.key] = 'Pick a rating';
    if (!verdict) next.verdict = 'Choose Like or Don’t like';
    if (why.trim().length < minWhy) next.why = `Write at least ${minWhy} characters`;
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await post(`/interviews/${id}/feedback`, {
        versionId: form.versionId,
        answers: {
          ...ratings,
          ...(verdictField ? { [verdictField.key]: verdict } : {}),
          ...(reasonField ? { [reasonField.key]: why.trim() } : {}),
        },
      });
      toast.success('Feedback submitted. Thank you.');
      await qc.invalidateQueries({ queryKey: ['interviews'] });
      nav(`/app/interviews/${id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') setErrors(e.fieldErrors());
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Hiring' },
          { label: 'Interviews', to: '/app/interviews' },
          { label: form.candidate.name },
        ]}
        title={form.role === 'TECH_REVIEWER' ? 'Technical review' : 'Interview feedback'}
        subtitle="Only the hiring team sees this. The candidate never does."
      />
      <div className="mb-4 flex items-center gap-3 rounded-lg border border-border bg-card p-4">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary-tint font-medium text-primary">
          {initials(form.candidate.name)}
        </span>
        <div>
          <p className="text-lead font-semibold">{form.candidate.name}</p>
          <p className="text-body text-muted-foreground">{form.circular.title}</p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="h-fit rounded-lg border border-border bg-card p-5">
          <p className="mb-4 text-body font-semibold">Rate each one from 1 to 5</p>
          <div className="grid gap-3">
            {rated.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-3">
                <span id={`r-${f.key}`} className="text-body">
                  {f.label}
                </span>
                <div role="group" aria-labelledby={`r-${f.key}`} className="flex gap-1.5">
                  {Array.from({ length: f.config.scale ?? 5 }, (_, n) => n + 1).map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={ratings[f.key] === n}
                      aria-label={`${f.label} ${n}`}
                      onClick={() => setRatings({ ...ratings, [f.key]: n })}
                      className={cn(
                        'size-10 rounded-md border text-body',
                        ratings[f.key] === n
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-background hover:bg-muted',
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {Object.keys(errors).some((k) => rated.some((f) => f.key === k)) && (
            <p className="mt-3 text-small text-destructive">Please rate every line.</p>
          )}
        </div>
        <div className="grid h-fit gap-3">
          <div className="grid grid-cols-2 gap-3" role="group" aria-label="Verdict">
            {(
              [
                ['like', 'Like', 'border-tone-green-dot bg-tone-green-bg text-tone-green-fg'],
                ['dislike', 'Don’t like', 'border-tone-red-dot bg-tone-red-bg text-tone-red-fg'],
              ] as const
            ).map(([v, label, on]) => (
              <button
                key={v}
                type="button"
                aria-pressed={verdict === v}
                onClick={() => setVerdict(v)}
                className={cn(
                  'h-16 rounded-lg border-2 text-lead font-semibold',
                  verdict === v
                    ? on
                    : cn(
                        'border-input bg-background',
                        v === 'like' ? 'text-tone-green-fg' : 'text-tone-red-fg',
                      ),
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {errors.verdict && <p className="text-small text-destructive">{errors.verdict}</p>}
          <div className="grid gap-1.5">
            <label htmlFor="why" className="text-small font-medium">
              Why? (required)
            </label>
            <Textarea
              id="why"
              rows={6}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              aria-invalid={Boolean(errors.why || errors.comments) || undefined}
            />
            {(errors.why || errors.comments) && (
              <p className="text-small text-destructive">{errors.why ?? errors.comments}</p>
            )}
          </div>
          <div className="flex justify-end">
            <Button disabled={busy} onClick={submit}>
              Submit feedback
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

export const FeedbackPage = () => (
  <RequirePermission anyOf="interview.feedback">
    <FeedbackContent />
  </RequirePermission>
);
