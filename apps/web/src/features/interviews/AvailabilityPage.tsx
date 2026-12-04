import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { dhakaToday } from '@saf/schemas';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  SheetContent,
} from '@/components/ui/dialog';
import { Banner } from '@/components/saf/Banner';
import { Field } from '@/components/saf/Field';
import { PageHeader } from '@/components/saf/PageHeader';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { cn } from '@/lib/cn';
import { ApiError, get } from '@/lib/api';
import { RequirePermission } from '@/app/guards';
import { useMe } from '@/features/auth/useMe';
import { errorMessage, post, useLocations } from '@/features/admin/hooks';

export interface Slot {
  id: string;
  round: 'FIRST' | 'FINAL';
  startsAt: string;
  endsAt: string;
  mode: 'ON_SITE' | 'ONLINE';
  locationName: string | null;
  meetingUrl: string | null;
  seriesId: string | null;
  status: 'OPEN' | 'BOOKED' | 'CANCELLED';
  booking: { candidateName: string } | null;
}

const DAY_MS = 86_400_000;
const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const HOUR_PX = 56;
const DURATIONS = [30, 45, 60];

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Sunday on or before the date (the week the calendar shows). */
const weekStart = (iso: string) => addDays(iso, -new Date(`${iso}T00:00:00Z`).getUTCDay());
/** Minutes after midnight, Dhaka, of an instant. */
const dhakaMinutes = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 6 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const dhakaDay = (iso: string) =>
  new Date(new Date(iso).getTime() + 6 * 3600_000).toISOString().slice(0, 10);
const clock = (min: number) => {
  const h = Math.floor(min / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
const rangeLabel = (a: string, b: string) => {
  const f = (iso: string, year: boolean) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  return `${f(a, false)} to ${f(b, true)}`;
};

function useSlots(from: string, to: string) {
  return useQuery({
    queryKey: ['slots', from, to],
    queryFn: () => get<Slot[]>(`/slots?from=${from}&to=${to}`),
  });
}

function SlotBlock({ slot, onClick }: { slot: Slot; onClick: () => void }) {
  const start = dhakaMinutes(slot.startsAt);
  const end = dhakaMinutes(slot.endsAt);
  const past = new Date(slot.endsAt) < new Date();
  const booked = slot.status === 'BOOKED';
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        top: ((start - FIRST_HOUR * 60) / 60) * HOUR_PX + 1,
        height: Math.max(((end - start) / 60) * HOUR_PX - 2, 22),
      }}
      className={cn(
        'absolute inset-x-1 overflow-hidden rounded-md border px-2 py-1 text-left text-small',
        past && 'opacity-60',
        booked
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-primary bg-background text-foreground hover:bg-primary-tint',
      )}
    >
      <span className="block truncate font-medium">
        {booked ? (slot.booking?.candidateName ?? 'Booked') : 'Open, not booked'}
      </span>
      <span className="block truncate">
        {clock(start)} · {slot.mode === 'ONLINE' ? 'Online' : (slot.locationName ?? 'On-site')}
      </span>
    </button>
  );
}

function NewSlotDrawer({ day, onClose }: { day: string; onClose: () => void }) {
  const locations = useLocations();
  const { data: me } = useMe();
  const isCeo = me?.roles.some((r) => r.key === 'CEO');
  const qc = useQueryClient();
  const [form, setForm] = useState({
    date: day,
    startTime: '10:00',
    durationMin: 30,
    round: 'FIRST',
    mode: 'ON_SITE',
    officeLocationId: '',
    meetingUrl: '',
    repeat: false,
    repeatWeeks: 4,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [clash, setClash] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const defaultLocation = locations.data?.find((l) => l.isDefault) ?? locations.data?.[0];
  const locationId = form.officeLocationId || String(defaultLocation?.id ?? '');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setClash('');
    setBusy(true);
    try {
      await post('/slots', {
        date: form.date,
        startTime: form.startTime,
        durationMin: form.durationMin,
        round: form.round,
        mode: form.mode,
        ...(form.mode === 'ON_SITE'
          ? { officeLocationId: Number(locationId) }
          : { meetingUrl: form.meetingUrl }),
        repeatWeeks: form.repeat ? form.repeatWeeks : 0,
      });
      await qc.invalidateQueries({ queryKey: ['slots'] });
      toast.success(form.repeat ? 'Slots created.' : 'Slot created.');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT')
        setClash(err.message + '. Pick another time.');
      else if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
        const fe = err.fieldErrors();
        if (Object.keys(fe).length) setErrors(fe);
        else toast.error(err.message);
      } else toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetContent aria-describedby={undefined}>
      <div>
        <DialogTitle>New slot</DialogTitle>
        <DialogDescription>Candidates pick from your open slots</DialogDescription>
      </div>
      <form onSubmit={submit} className="flex flex-1 flex-col gap-4" noValidate>
        {clash && <Banner kind="red">{clash}</Banner>}
        <Field label="Date" error={errors.date}>
          <Input
            type="date"
            value={form.date}
            min={dhakaToday()}
            onChange={(e) => set({ date: e.target.value })}
            aria-invalid={Boolean(clash) || undefined}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start" error={errors.startTime}>
            <Input
              type="time"
              value={form.startTime}
              onChange={(e) => set({ startTime: e.target.value })}
              aria-invalid={Boolean(clash) || undefined}
            />
          </Field>
          <Field label="Length" error={errors.durationMin}>
            <Select
              value={form.durationMin}
              onChange={(e) => set({ durationMin: Number(e.target.value) })}
            >
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d} minutes
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {isCeo && (
          <Field label="Round">
            <Select value={form.round} onChange={(e) => set({ round: e.target.value })}>
              <option value="FIRST">First interview</option>
              <option value="FINAL">Final interview</option>
            </Select>
          </Field>
        )}
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={form.repeat}
              onChange={(e) => set({ repeat: e.target.checked })}
            />
            Repeat weekly for
          </label>
          <Input
            aria-label="Weeks to repeat"
            type="number"
            min={1}
            max={8}
            disabled={!form.repeat}
            value={form.repeatWeeks}
            onChange={(e) => set({ repeatWeeks: Number(e.target.value) })}
            className="w-20"
          />
          <span className="text-small text-muted-foreground">more weeks</span>
        </div>
        {errors.repeatWeeks && <p className="text-small text-destructive">{errors.repeatWeeks}</p>}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-small font-medium">Type</legend>
          <div className="flex gap-5">
            {[
              ['ON_SITE', 'On-site'],
              ['ONLINE', 'Online'],
            ].map(([v, l]) => (
              <label key={v} className="flex items-center gap-2 text-body">
                <input
                  type="radio"
                  name="mode"
                  checked={form.mode === v}
                  onChange={() => set({ mode: v })}
                />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
        {form.mode === 'ON_SITE' ? (
          <Field label="Office location" error={errors.officeLocationId ?? errors.mode}>
            <Select value={locationId} onChange={(e) => set({ officeLocationId: e.target.value })}>
              {locations.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field
            label="Meeting link"
            error={errors.meetingUrl ?? errors.mode}
            hint="Paste the https:// link candidates will join"
          >
            <Input
              type="url"
              placeholder="https://meet.google.com/…"
              value={form.meetingUrl}
              onChange={(e) => set({ meetingUrl: e.target.value })}
            />
          </Field>
        )}
        <DialogFooter className="mt-auto">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Create slot
          </Button>
        </DialogFooter>
      </form>
    </SheetContent>
  );
}

function SlotDialog({ slot, onClose }: { slot: Slot; onClose: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function cancel(series: 'this' | 'following') {
    setBusy(true);
    try {
      await post(`/slots/${slot.id}/cancel`, { series });
      await qc.invalidateQueries({ queryKey: ['slots'] });
      toast.success(series === 'this' ? 'Slot cancelled.' : 'Slots cancelled.');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const s = dhakaMinutes(slot.startsAt);
  const e = dhakaMinutes(slot.endsAt);
  return (
    <DialogContent>
      <DialogTitle>{slot.status === 'BOOKED' ? 'Booked slot' : 'Open slot'}</DialogTitle>
      <DialogDescription>
        {dayLabel(dhakaDay(slot.startsAt))}, {clock(s)} to {clock(e)} Dhaka time ·{' '}
        {slot.mode === 'ONLINE' ? 'Online' : (slot.locationName ?? 'On-site')}
      </DialogDescription>
      {slot.status === 'BOOKED' ? (
        <p className="mt-3 text-body">
          Booked by <strong>{slot.booking?.candidateName}</strong>. To change it, open the interview
          and reschedule or cancel it there.
        </p>
      ) : (
        <p className="mt-3 text-body">Nobody has booked this time yet.</p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        {slot.status === 'OPEN' && slot.seriesId && (
          <Button variant="outline" disabled={busy} onClick={() => cancel('following')}>
            Cancel this and following
          </Button>
        )}
        {slot.status === 'OPEN' && (
          <Button variant="destructive" disabled={busy} onClick={() => cancel('this')}>
            Cancel slot
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}

function AvailabilityContent() {
  const today = dhakaToday();
  const [start, setStart] = useState(weekStart(today));
  const [drawer, setDrawer] = useState<string | null>(null);
  const [open, setOpen] = useState<Slot | null>(null);
  const end = addDays(start, 6);
  const q = useSlots(start, end);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start]);
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => FIRST_HOUR + i);

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Hiring' }, { label: 'My availability' }]}
        title="My availability"
        subtitle="Candidates book from your open slots. Dhaka time."
        actions={
          <Button onClick={() => setDrawer(today)}>
            <Plus className="size-4" /> New slot
          </Button>
        }
      />
      <div className="mb-3 flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous week"
          onClick={() => setStart(addDays(start, -7))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="min-w-44 text-center text-body font-medium">{rangeLabel(start, end)}</span>
        <Button
          variant="outline"
          size="sm"
          aria-label="Next week"
          onClick={() => setStart(addDays(start, 7))}
        >
          <ChevronRight className="size-4" />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setStart(weekStart(today))}>
          This week
        </Button>
      </div>
      {q.isLoading ? (
        <LoadingState rows={6} />
      ) : q.isError ? (
        <ErrorState what="your slots" onRetry={() => q.refetch()} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <div className="grid min-w-[720px] grid-cols-[64px_repeat(7,1fr)]">
            <div className="border-b border-border" />
            {days.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDrawer(d < today ? today : d)}
                className={cn(
                  'border-b border-l border-border py-2 text-center text-body font-medium hover:bg-muted',
                  d === today && 'bg-primary-tint text-primary',
                )}
              >
                {dayLabel(d)}
              </button>
            ))}
            <div>
              {hours.map((h) => (
                <div
                  key={h}
                  style={{ height: HOUR_PX }}
                  className="pr-2 pt-0.5 text-right text-small text-muted-foreground"
                >
                  {clock(h * 60).replace(':00', '')}
                </div>
              ))}
            </div>
            {days.map((d) => (
              <div
                key={d}
                data-testid={`day-${d}`}
                className="relative border-l border-border"
                style={{ height: hours.length * HOUR_PX }}
              >
                {hours.map((h) => (
                  <div key={h} style={{ height: HOUR_PX }} className="border-t border-border" />
                ))}
                {q.data
                  ?.filter((s) => dhakaDay(s.startsAt) === d)
                  .map((s) => (
                    <SlotBlock key={s.id} slot={s} onClick={() => setOpen(s)} />
                  ))}
              </div>
            ))}
          </div>
        </div>
      )}
      <Dialog open={drawer !== null} onOpenChange={(o) => !o && setDrawer(null)}>
        {drawer !== null && <NewSlotDrawer day={drawer} onClose={() => setDrawer(null)} />}
      </Dialog>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <SlotDialog slot={open} onClose={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}

export const AvailabilityPage = () => (
  <RequirePermission anyOf="slot.manage_own">
    <AvailabilityContent />
  </RequirePermission>
);
