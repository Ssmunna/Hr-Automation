import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Banner } from '@/components/saf/Banner';
import { cn } from '@/lib/cn';
import { ApiError, get, send } from '@/lib/api';
import { formatDate } from '@/lib/format';

interface Slot {
  id: string;
  startsAt: string;
  endsAt: string;
  mode: 'ON_SITE' | 'ONLINE';
  locationName: string | null;
  locationAddress: string | null;
  mapUrl: string | null;
}
interface Booking {
  interviewId: string;
  startsAt: string;
  endsAt: string;
  mode: 'ON_SITE' | 'ONLINE';
  locationName: string | null;
  locationAddress: string | null;
  mapUrl: string | null;
  meetingUrl: string | null;
}
interface View {
  candidateName: string;
  circularTitle: string;
  round: 'FIRST' | 'FINAL';
  expiresAt: string;
  booking: Booking | null;
  canChange: boolean;
  changeCutoffHours: number;
  contact: { email: string };
  slots: Slot[];
}

const tz = { timeZone: 'Asia/Dhaka' } as const;
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', tz);
const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    ...tz,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
const clock = (iso: string) =>
  new Date(iso)
    .toLocaleTimeString('en-GB', { ...tz, hour: 'numeric', minute: '2-digit', hour12: true })
    .toUpperCase();
const range = (a: string, b: string) => `${formatDate(a)}, ${clock(a)} to ${clock(b)}`;
const place = (s: { mode: string; locationName: string | null }) =>
  s.mode === 'ONLINE' ? 'Online' : 'On-site';

const REASONS = [
  'I am not available at that time',
  'I found another job',
  'I am no longer interested',
  'Something else',
];

function useBooking(token: string) {
  return useQuery({
    queryKey: ['public', 'book', token],
    queryFn: () => get<View>(`/public/book/${token}`),
    retry: false,
  });
}

function Invalid() {
  return (
    <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-8 text-center">
      <p className="text-h2 font-semibold">This link is not valid any more</p>
      <p className="mt-2 text-body text-muted-foreground">
        It may have expired, or the interview was changed. Please check your latest email, or
        contact us.
      </p>
    </div>
  );
}

function Loading() {
  return (
    <div className="grid gap-4">
      <Skeleton className="h-10 w-1/2" />
      <Skeleton className="h-60" />
    </div>
  );
}

/** Slots grouped by day as pills; picking one shows the confirm panel (design: Interview booking). */
function SlotPicker({
  view,
  confirmLabel,
  busy,
  onConfirm,
  taken,
}: {
  view: View;
  confirmLabel: string;
  busy: boolean;
  onConfirm: (slot: Slot) => void;
  taken: boolean;
}) {
  const [picked, setPicked] = useState<Slot | null>(null);
  const days = new Map<string, Slot[]>();
  for (const s of view.slots)
    days.set(dayKey(s.startsAt), [...(days.get(dayKey(s.startsAt)) ?? []), s]);
  const chosen = picked && view.slots.find((s) => s.id === picked.id) ? picked : null;
  const where = view.slots[0];

  if (view.slots.length === 0)
    return (
      <Banner kind="amber" title="No times are free right now">
        We&apos;ll email you when new times open.
      </Banner>
    );
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="h-fit rounded-lg border border-border bg-card p-5">
        <p className="text-body font-semibold">Where</p>
        <p className="mt-2 text-body">
          {where?.mode === 'ONLINE'
            ? 'Online. We will send you the meeting link once you book.'
            : (where?.locationAddress ?? where?.locationName)}
        </p>
        {where?.mapUrl && where.mode === 'ON_SITE' && (
          <Button variant="outline" className="mt-3 w-full" asChild>
            <a href={where.mapUrl} target="_blank" rel="noreferrer">
              Open in Google Maps
            </a>
          </Button>
        )}
        <p className="mt-3 text-small text-muted-foreground">All times are Dhaka time.</p>
      </div>
      <div className="grid gap-3">
        {taken && (
          <Banner kind="amber" title="That time was just taken">
            Someone else booked it a moment ago. Please pick another time.
          </Banner>
        )}
        {[...days.entries()].map(([key, slots]) => (
          <div key={key} className="rounded-lg border border-border bg-card p-5">
            <p className="text-body font-semibold">{dayLabel(slots[0].startsAt)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {slots.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={chosen?.id === s.id}
                  onClick={() => setPicked(s)}
                  className={cn(
                    'h-11 rounded-full border px-5 text-body',
                    chosen?.id === s.id
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input bg-background hover:bg-muted',
                  )}
                >
                  {clock(s.startsAt)}
                </button>
              ))}
            </div>
          </div>
        ))}
        {chosen && (
          <div className="rounded-lg border border-primary bg-primary-tint p-5">
            <p className="text-small text-muted-foreground">Your time</p>
            <p className="text-body font-semibold">
              {dayLabel(chosen.startsAt)}, {clock(chosen.startsAt)} to {clock(chosen.endsAt)} ·{' '}
              {place(chosen)}
            </p>
            <Button
              className="mt-3 w-full"
              size="mobile"
              disabled={busy}
              onClick={() => onConfirm(chosen)}
            >
              {confirmLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Confirmed({ view, token }: { view: View; token: string }) {
  const b = view.booking!;
  const until = new Date(
    new Date(b.startsAt).getTime() - view.changeCutoffHours * 3600_000,
  ).toISOString();
  return (
    <div className="mx-auto grid max-w-lg gap-4">
      <div className="rounded-lg border border-border bg-card p-8 text-center">
        <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-tone-green-bg text-tone-green-fg">
          <Check className="size-7" aria-hidden />
        </span>
        <h1 className="text-h1 font-semibold">Your interview is booked</h1>
        <p className="mt-2 text-body text-muted-foreground">
          We also sent these details to your email.
        </p>
      </div>
      <div className="rounded-lg border border-border bg-card p-5">
        <dl className="grid gap-3 text-body">
          <div>
            <dt className="text-small text-muted-foreground">Position</dt>
            <dd className="font-medium">{view.circularTitle} · Interview</dd>
          </div>
          <div>
            <dt className="text-small text-muted-foreground">Date and time (Dhaka time)</dt>
            <dd className="text-lead font-semibold">{range(b.startsAt, b.endsAt)}</dd>
          </div>
          <div>
            <dt className="text-small text-muted-foreground">Where</dt>
            <dd>
              {b.mode === 'ONLINE' ? (
                <a className="text-primary underline" href={b.meetingUrl ?? '#'}>
                  {b.meetingUrl}
                </a>
              ) : (
                [b.locationName, b.locationAddress].filter(Boolean).join(', ')
              )}
            </dd>
          </div>
        </dl>
        {b.mode === 'ON_SITE' && b.mapUrl && (
          <Button variant="outline" className="mt-4 w-full" asChild>
            <a href={b.mapUrl} target="_blank" rel="noreferrer">
              Open in Google Maps
            </a>
          </Button>
        )}
        <Button className="mt-3 w-full" asChild>
          <a href={`/api/v1/public/book/${token}/ics`}>Add to calendar (.ics)</a>
        </Button>
      </div>
      <div className="text-center">
        {view.canChange ? (
          <>
            <Link className="font-medium text-primary hover:underline" to={`/book/${token}/manage`}>
              Reschedule or cancel
            </Link>
            <p className="mt-1 text-small text-muted-foreground">
              You can change this until {view.changeCutoffHours} hours before, which is{' '}
              {formatDate(until)}, {clock(until)}.
            </p>
          </>
        ) : (
          <p className="text-small text-muted-foreground">
            Changes are closed. Please contact HR at {view.contact.email}.
          </p>
        )}
      </div>
    </div>
  );
}

function useTakenAware(token: string) {
  const qc = useQueryClient();
  const [taken, setTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(path: string, body: unknown) {
    setBusy(true);
    setError('');
    setTaken(false);
    try {
      await send('POST', `/public/book/${token}${path}`, body);
      await qc.invalidateQueries({ queryKey: ['public', 'book', token] });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFLICT') {
        const details = e.body.details as unknown as { slots?: Slot[] } | undefined;
        qc.setQueryData<View>(['public', 'book', token], (old) =>
          old && details?.slots ? { ...old, slots: details.slots } : old,
        );
        setTaken(true);
      } else if (e instanceof ApiError) {
        setError(e.message);
        await qc.invalidateQueries({ queryKey: ['public', 'book', token] });
      } else setError('Something went wrong. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, taken, busy, error };
}

export function BookingPage() {
  const { token = '' } = useParams();
  const q = useBooking(token);
  const act = useTakenAware(token);
  useEffect(() => {
    document.title = 'Your interview';
  }, []);

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <Invalid />;
  const view = q.data;
  if (view.booking) return <Confirmed view={view} token={token} />;
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-h1 font-semibold">Pick a time for your interview</h1>
      <p className="mb-5 mt-1 text-body text-muted-foreground">
        {view.circularTitle} · {view.round === 'FINAL' ? 'Final interview' : 'Interview'}
      </p>
      {act.error && (
        <Banner kind="red" className="mb-4">
          {act.error}
        </Banner>
      )}
      <SlotPicker
        view={view}
        taken={act.taken}
        busy={act.busy}
        confirmLabel="Confirm booking"
        onConfirm={(s) => act.run('', { slotId: s.id })}
      />
    </div>
  );
}

export function ManageBookingPage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const q = useBooking(token);
  const act = useTakenAware(token);
  const [choice, setChoice] = useState<'change' | 'cancel'>('change');
  const [step, setStep] = useState<'choose' | 'pick' | 'cancelled'>('choose');
  const [reason, setReason] = useState(REASONS[0]);
  useEffect(() => {
    document.title = 'Reschedule or cancel';
  }, []);

  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <Invalid />;
  const view = q.data;
  if (step === 'cancelled' || !view.booking)
    return (
      <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-8 text-center">
        <h1 className="text-h2 font-semibold">
          {step === 'cancelled' ? 'Your interview is cancelled' : 'You have no booking'}
        </h1>
        <p className="mt-2 text-body text-muted-foreground">
          You can book a new time with the same link.
        </p>
        <Button className="mt-4" asChild>
          <Link to={`/book/${token}`}>Pick a time</Link>
        </Button>
      </div>
    );
  const b = view.booking;
  if (!view.canChange)
    return (
      <div className="mx-auto max-w-md">
        <h1 className="text-h1 font-semibold">Reschedule or cancel</h1>
        <Banner kind="amber" className="mt-4" title="Changes are closed">
          Please contact HR at {view.contact.email}.
        </Banner>
        <Link className="mt-4 inline-block text-primary hover:underline" to={`/book/${token}`}>
          Back to my booking
        </Link>
      </div>
    );
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="text-h1 font-semibold">Reschedule or cancel</h1>
      <p className="mb-5 mt-1 text-body text-muted-foreground">{view.circularTitle} · Interview</p>
      <div className="mb-4 rounded-lg border border-border bg-card p-5">
        <p className="text-small text-muted-foreground">Your booking now</p>
        <p className="text-body font-semibold">{range(b.startsAt, b.endsAt)} (Dhaka time)</p>
        <p className="text-body text-muted-foreground">
          {b.mode === 'ONLINE' ? 'Online' : (b.locationName ?? 'On-site')}
        </p>
      </div>
      {act.error && (
        <Banner kind="red" className="mb-4">
          {act.error}
        </Banner>
      )}
      {step === 'pick' ? (
        <>
          <SlotPicker
            view={view}
            taken={act.taken}
            busy={act.busy}
            confirmLabel="Confirm new time"
            onConfirm={async (s) => {
              if (await act.run('/reschedule', { slotId: s.id })) navigate(`/book/${token}`); // the confirmation page, with the new time
            }}
          />
          <Button variant="ghost" className="mt-3" onClick={() => setStep('choose')}>
            Back
          </Button>
        </>
      ) : (
        <div className="rounded-lg border border-border bg-card p-5">
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-body font-semibold">What would you like to do?</legend>
            {(
              [
                ['change', 'Pick another time'],
                ['cancel', 'Cancel my interview'],
              ] as const
            ).map(([v, label]) => (
              <label
                key={v}
                className={cn(
                  'flex items-center gap-3 rounded-md border p-3 text-body',
                  choice === v ? 'border-primary bg-primary-tint' : 'border-input',
                )}
              >
                <input
                  type="radio"
                  name="choice"
                  checked={choice === v}
                  onChange={() => setChoice(v)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          {choice === 'cancel' && (
            <div className="mt-4 grid gap-1.5">
              <label htmlFor="reason" className="text-small font-medium">
                Reason
              </label>
              <Select id="reason" value={reason} onChange={(e) => setReason(e.target.value)}>
                {REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
            </div>
          )}
          <Button
            className="mt-4 w-full"
            size="mobile"
            disabled={act.busy}
            onClick={async () => {
              if (choice === 'change') setStep('pick');
              else if (await act.run('/cancel', { reason })) setStep('cancelled');
            }}
          >
            Continue
          </Button>
          <Button variant="outline" className="mt-3 w-full" asChild>
            <Link to={`/book/${token}`}>Keep my booking</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
