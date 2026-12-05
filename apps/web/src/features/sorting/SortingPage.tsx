import { OpenLink, safeHref } from '@/components/saf/OpenLink';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { cn } from '@/lib/cn';
import { api, ApiError, get, send } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { RequirePermission } from '@/app/guards';

type Decision = 'SHORTLIST' | 'NOT_SHORTLIST' | 'HOLD';
interface Row {
  id: string;
  candidateName: string;
  appliedAt: string;
  expectedSalary: string | null;
  experienceYears: number | null;
  mark: { decision: Decision; note: string | null; decidedBy: string | null } | null;
}
interface Counts {
  toSort: number;
  shortlisted: number;
  notShortlisted: number;
  onHold: number;
}
interface Overview {
  circular: { id: string; title: string; code: string };
  batch: { id: string; batchNo: number; status: string; returnComment: string | null } | null;
  counts: Counts;
  queue: Row[];
  marked: Row[];
  page: number;
  pages: number;
}
interface Detail extends Row {
  answers: { key: string; label: string; type: string; value: unknown }[];
  cv: { name: string; mimeType: string; url: string } | null;
}

const isEducation = (key: string) => key === 'education' || key.startsWith('education_');
/** "BSc in CSE · BUET · 2019 · 3.75": the education answers (one field each, or the older single box) on one line. */
const educationLine = (answers: { key: string; value: unknown }[]) =>
  answers
    .filter((a) => isEducation(a.key) && a.value != null && a.value !== '')
    .map((a) => String(a.value))
    .join(' · ');

const LABEL: Record<Decision, { text: string; tone: string }> = {
  SHORTLIST: { text: 'Shortlisted', tone: 'text-tone-green-fg [&>i]:bg-tone-green-dot' },
  NOT_SHORTLIST: { text: 'Not shortlisted', tone: 'text-tone-red-fg [&>i]:bg-tone-red-dot' },
  HOLD: { text: 'Hold', tone: 'text-tone-grey-fg [&>i]:bg-tone-grey-dot' },
};
const show = (v: unknown) =>
  Array.isArray(v)
    ? v.join(', ')
    : typeof v === 'boolean'
      ? v
        ? 'Yes'
        : 'No'
      : v === 'yes'
        ? 'Yes'
        : v === 'no'
          ? 'No'
          : String(v ?? '—');

function SortingContent() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [needNote, setNeedNote] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const overview = useQuery({
    queryKey: ['sorting', id, page],
    queryFn: () => get<Overview>(`/circulars/${id}/sorting?page=${page}`),
    placeholderData: (p) => p,
    retry: false,
  });
  const o = overview.data;
  const list = useMemo(() => (o ? [...[...o.marked].reverse(), ...o.queue] : []), [o]);
  const selected = list.find((r) => r.id === selectedId) ?? list.find((r) => !r.mark) ?? list[0];
  const detail = useQuery({
    queryKey: ['sorting', id, 'detail', selected?.id],
    queryFn: () => get<Detail>(`/circulars/${id}/sorting/${selected!.id}`),
    enabled: Boolean(selected),
  });

  // The note box shows the existing note when the application was already marked.
  useEffect(() => {
    setNote(selected?.mark?.note ?? '');
    setNeedNote(null);
  }, [selected?.id, selected?.mark?.note]);

  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ['sorting', id] }), [qc, id]);
  const move = useCallback(
    (delta: number) => {
      if (!list.length || !selected) return;
      const i = list.findIndex((r) => r.id === selected.id);
      setSelectedId(list[Math.min(list.length - 1, Math.max(0, i + delta))]!.id);
    },
    [list, selected],
  );

  const decide = useCallback(
    async (decision: Decision) => {
      if (!selected || busy) return;
      const trimmed = note.trim();
      if (decision !== 'SHORTLIST' && trimmed.length < 5) {
        setNeedNote(decision);
        noteRef.current?.focus();
        return;
      }
      setBusy(true);
      try {
        await api(`/circulars/${id}/sorting/${selected.id}`, {
          method: 'PUT',
          body: { decision, note: trimmed || undefined },
        });
        const nextUnmarked = list.find((r) => r.id !== selected.id && !r.mark);
        await refresh();
        setSelectedId(nextUnmarked?.id ?? selected.id);
        setNeedNote(null);
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : 'Could not save the mark. Try again.');
      } finally {
        setBusy(false);
      }
    },
    [selected, busy, note, list, id, refresh],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        el.closest('textarea, input, select, [role=dialog]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      const k = e.key.toLowerCase();
      if (k === 's') void decide('SHORTLIST');
      else if (k === 'n') void decide('NOT_SHORTLIST');
      else if (k === 'h') void decide('HOLD');
      else if (k === 'j') move(1);
      else if (k === 'k') move(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, move]);

  if (overview.isLoading) return <LoadingState rows={6} />;
  if (overview.isError || !o) {
    const hidden = overview.error instanceof ApiError && overview.error.status === 404;
    return hidden ? (
      <ErrorState what="this page (it is only for the CV sorters of this circular)" />
    ) : (
      <ErrorState what="the sorting queue" onRetry={() => overview.refetch()} />
    );
  }
  const sorted = o.counts.shortlisted + o.counts.notShortlisted + o.counts.onHold;
  const total = sorted + o.counts.toSort;
  const submittable = o.counts.shortlisted + o.counts.notShortlisted > 0;

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Hiring' },
          { label: 'Circulars', to: '/app/circulars' },
          { label: o.circular.title, to: `/app/circulars/${id}` },
          { label: 'Sort CVs' },
        ]}
        title="Sort CVs"
        subtitle={`${o.circular.title} · choose Shortlist, Not shortlisted or Hold`}
      />
      {o.batch?.returnComment && (
        <Banner kind="amber" title="HR returned this shortlist" className="mb-4">
          {o.batch.returnComment}
        </Banner>
      )}
      {list.length === 0 ? (
        <div className="rounded-lg border border-dashed border-input p-12 text-center">
          <p className="text-lead font-semibold">Nothing to sort right now</p>
          <p className="mt-1 text-body text-muted-foreground">
            New applications show up here as they arrive.
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)_340px]">
          <section
            aria-label="Applications"
            className="rounded-lg border border-border bg-card p-3"
          >
            <div className="mb-2 flex items-baseline justify-between">
              <p className="font-semibold">
                {sorted} of {total} sorted
              </p>
            </div>
            <div
              className="mb-3 h-1.5 overflow-hidden rounded-full bg-secondary"
              role="progressbar"
              aria-valuenow={sorted}
              aria-valuemax={total}
            >
              <div
                className="h-full bg-primary"
                style={{ width: `${total ? (sorted / total) * 100 : 0}%` }}
              />
            </div>
            <ul className="max-h-[520px] overflow-y-auto">
              {list.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={r.id === selected?.id}
                    onClick={() => setSelectedId(r.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-left text-body',
                      r.id === selected?.id ? 'bg-accent font-medium' : 'hover:bg-muted',
                    )}
                  >
                    <span className="truncate">{r.candidateName}</span>
                    {r.mark ? (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 text-small',
                          LABEL[r.mark.decision].tone,
                        )}
                      >
                        <i className="size-1.5 rounded-full" aria-hidden />
                        {LABEL[r.mark.decision].text}
                      </span>
                    ) : r.id === selected?.id ? (
                      <span className="text-small text-primary">Reviewing</span>
                    ) : (
                      <span className="text-small text-faint">Not sorted</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {o.pages > 1 && (
              <div className="mt-2 flex items-center justify-between text-small text-muted-foreground">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <span>
                  {page} / {o.pages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= o.pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </section>

          <section aria-label="CV" className="min-w-0 rounded-lg border border-border bg-card p-3">
            <p className="mb-2 text-small text-muted-foreground">
              CV preview{detail.data?.cv ? ` · ${detail.data.cv.name}` : ''}
            </p>
            {detail.isLoading && <LoadingState rows={4} />}
            {detail.data && !detail.data.cv && (
              <p className="rounded-md bg-muted p-6 text-body text-muted-foreground">
                This candidate did not upload a CV.
              </p>
            )}
            {detail.data?.cv &&
              (detail.data.cv.mimeType === 'application/pdf' ? (
                <iframe
                  title={`CV of ${detail.data.candidateName}`}
                  src={`${detail.data.cv.url}&inline=1`}
                  className="h-[600px] w-full rounded-md border border-border"
                />
              ) : (
                <div className="rounded-md bg-muted p-6 text-body">
                  This file cannot be previewed here.{' '}
                  <Button variant="link" asChild>
                    <a href={detail.data.cv.url} download>
                      Download {detail.data.cv.name}
                    </a>
                  </Button>
                </div>
              ))}
          </section>

          <section aria-label="Decision" className="flex flex-col gap-3">
            <div className="rounded-lg border border-border bg-card p-4">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div>
                  <dt className="text-caption text-muted-foreground">Expected salary</dt>
                  <dd className="text-body font-semibold">
                    {selected?.expectedSalary
                      ? `BDT ${Number(selected.expectedSalary).toLocaleString('en-IN')}`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Experience</dt>
                  <dd className="text-body font-semibold">
                    {selected?.experienceYears != null ? `${selected.experienceYears} years` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-muted-foreground">Applied</dt>
                  <dd className="text-body font-semibold">
                    {selected ? formatDate(selected.appliedAt) : '—'}
                  </dd>
                </div>
                {detail.data?.answers
                  .filter(
                    (a) =>
                      !['experience_years', 'experience'].includes(a.key) && !isEducation(a.key),
                  )
                  .slice(0, 5)
                  .map((a) => (
                    <div key={a.key}>
                      <dt className="text-caption text-muted-foreground">
                        {a.label.replace(/\?$/, '')}
                      </dt>
                      <dd className="text-body font-semibold">
                        {a.type === 'URL' && safeHref(a.value) ? (
                          <OpenLink href={safeHref(a.value)!} />
                        ) : (
                          show(a.value)
                        )}
                      </dd>
                    </div>
                  ))}
              </dl>
              {educationLine(detail.data?.answers ?? []) && (
                <div className="mt-3 border-t border-border pt-3">
                  <p className="text-caption text-muted-foreground">Education</p>
                  <p className="text-body">{educationLine(detail.data?.answers ?? [])}</p>
                </div>
              )}
              {detail.data?.answers
                .filter((a) => a.key === 'experience')
                .map((a) => (
                  <div key={a.key} className="mt-3 border-t border-border pt-3">
                    <p className="text-caption text-muted-foreground">{a.label}</p>
                    <p className="whitespace-pre-line text-body">{show(a.value)}</p>
                  </div>
                ))}
            </div>
            <div>
              <label htmlFor="sort-note" className="mb-1 block text-small font-medium">
                Your notes
              </label>
              <Textarea
                id="sort-note"
                ref={noteRef}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-invalid={needNote ? true : undefined}
              />
              {needNote && (
                <p role="alert" className="mt-1 text-caption text-destructive-text">
                  {needNote === 'HOLD'
                    ? 'Say why you are holding this one'
                    : 'Say why it is not shortlisted'}{' '}
                  (at least 5 characters).
                </p>
              )}
            </div>
            <Button
              size="mobile"
              className="h-11 text-lead"
              disabled={busy}
              onClick={() => decide('SHORTLIST')}
            >
              Shortlist{' '}
              <kbd className="ml-2 rounded border border-primary-foreground/40 px-1.5 text-small">
                S
              </kbd>
            </Button>
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant="outline"
                className="h-11 border-destructive/40 text-destructive-text"
                disabled={busy}
                onClick={() => decide('NOT_SHORTLIST')}
              >
                Not shortlisted{' '}
                <kbd className="ml-1 rounded border border-current px-1.5 text-small">N</kbd>
              </Button>
              <Button
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() => decide('HOLD')}
              >
                Hold <kbd className="ml-1 rounded border border-input px-1.5 text-small">H</kbd>
              </Button>
            </div>
            <p className="text-caption text-muted-foreground">
              Keys: S, N, H to decide, J and K to move.
            </p>
          </section>
        </div>
      )}
      <div className="mt-4 flex items-center justify-between rounded-lg border border-border bg-muted px-5 py-3">
        <p className="text-body">
          {o.counts.toSort === 0
            ? 'Everything is sorted.'
            : `${o.counts.toSort} CV${o.counts.toSort === 1 ? '' : 's'} left.`}
          {o.batch ? ` Batch ${o.batch.batchNo}.` : ''}
        </p>
        <Button disabled={!submittable} onClick={() => setConfirming(true)}>
          Submit shortlist ({o.counts.shortlisted} shortlisted, {o.counts.notShortlisted} not
          shortlisted, {o.counts.onHold} on hold)
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Submit this shortlist?"
        description={`${o.counts.shortlisted} shortlisted, ${o.counts.notShortlisted} not shortlisted${o.counts.onHold ? `, ${o.counts.onHold} on hold (these stay out of the shortlist)` : ''}. HR and the CEO will be asked to approve it. Then the shortlisted candidates are invited to interview.${o.counts.toSort ? ` ${o.counts.toSort} CV${o.counts.toSort === 1 ? ' is' : 's are'} still not sorted and will go into the next batch.` : ''}`}
        confirmLabel="Submit shortlist"
        onConfirm={async () => {
          await send('POST', `/circulars/${id}/shortlists/submit`);
          toast.success('Shortlist submitted. HR and the CEO have been told.');
          await refresh();
        }}
      />
      <p className="mt-3 text-small">
        <Link to={`/app/circulars/${id}`} className="text-primary hover:underline">
          Back to the circular
        </Link>
      </p>
    </>
  );
}

export const SortingPage = () => (
  <RequirePermission anyOf={['application.sort']}>
    <SortingContent />
  </RequirePermission>
);
