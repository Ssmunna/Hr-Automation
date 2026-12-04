import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel } from '@/components/saf/Panel';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { qk } from '@/lib/queryKeys';
import { patch, useAction, useSettings, type SettingRow } from './hooks';

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const minutesText = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${m} min`);

export function SettingControl({
  setting,
  value,
  onChange,
  invalid,
}: {
  setting: SettingRow;
  value: unknown;
  onChange: (v: unknown) => void;
  invalid?: boolean;
}) {
  const common = { 'aria-label': setting.label, 'aria-invalid': invalid || undefined };
  switch (setting.type) {
    case 'text':
      return (
        <Input
          {...common}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          className="max-w-xs"
        />
      );
    case 'number':
      return (
        <Input
          {...common}
          type="number"
          value={Number(value ?? 0)}
          onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
          className="w-28"
        />
      );
    case 'numbers':
      return (
        <Input
          {...common}
          value={(value as number[]).join(', ')}
          onChange={(e) =>
            onChange(
              e.target.value
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean)
                .map(Number),
            )
          }
          className="w-40"
        />
      );
    case 'time':
      return (
        <Input
          {...common}
          type="time"
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          className="w-32"
        />
      );
    case 'range': {
      const v = value as { minMinutes: number; maxMinutes: number };
      return (
        <span className="flex items-center gap-2">
          <Input
            aria-label={`${setting.label} minimum`}
            type="number"
            value={v.minMinutes}
            onChange={(e) => onChange({ ...v, minMinutes: Number(e.target.value) })}
            className="w-28"
          />
          <span>to</span>
          <Input
            aria-label={`${setting.label} maximum`}
            type="number"
            value={v.maxMinutes}
            onChange={(e) => onChange({ ...v, maxMinutes: Number(e.target.value) })}
            className="w-28"
          />
          <span className="text-small text-muted-foreground">
            ({minutesText(v.minMinutes)} – {minutesText(v.maxMinutes)})
          </span>
        </span>
      );
    }
    case 'quiet': {
      const v = value as { from: string; to: string };
      return (
        <span className="flex items-center gap-2">
          <Input
            aria-label="Quiet from"
            type="time"
            value={v.from}
            onChange={(e) => onChange({ ...v, from: e.target.value })}
            className="w-32"
          />
          <span>to</span>
          <Input
            aria-label="Quiet until"
            type="time"
            value={v.to}
            onChange={(e) => onChange({ ...v, to: e.target.value })}
            className="w-32"
          />
        </span>
      );
    }
    case 'weekdays': {
      const days = value as number[];
      return (
        <span className="flex gap-1.5" role="group" aria-label={setting.label}>
          {WEEKDAYS.map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(i)}
              onClick={() =>
                onChange(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())
              }
              className={cn(
                'h-8 w-12 rounded-md border text-small',
                days.includes(i)
                  ? 'border-primary bg-accent text-accent-foreground'
                  : 'border-input bg-background hover:bg-muted',
              )}
            >
              {d}
            </button>
          ))}
        </span>
      );
    }
    default:
      return <span className="text-body">{String(value)}</span>;
  }
}

/** One row: label and hint on the left, control and its own Save on the right. */
export function SettingRowEditor({ setting }: { setting: SettingRow }) {
  const [draft, setDraft] = useState<unknown>(setting.value);
  const save = useAction((v: unknown) => patch(`/settings/${setting.key}`, { value: v }), {
    success: `${setting.label} saved.`,
    invalidate: [qk.settings],
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(setting.value);
  return (
    <div className="flex items-start justify-between gap-6 border-t border-border py-3 first:border-t-0">
      <div className="max-w-sm">
        <p className="text-body font-medium">{setting.label}</p>
        {setting.hint && <p className="text-small text-muted-foreground">{setting.hint}</p>}
      </div>
      <div className="flex items-center gap-3">
        <SettingControl
          setting={setting}
          value={draft}
          onChange={setDraft}
          invalid={save.isError}
        />
        {setting.type !== 'readonly' && (
          <Button size="sm" disabled={!dirty || save.isPending} onClick={() => save.mutate(draft)}>
            Save
          </Button>
        )}
      </div>
    </div>
  );
}

function SettingsContent() {
  const settings = useSettings();
  const groups = new Map<string, SettingRow[]>();
  for (const s of settings.data ?? [])
    if (s.screen !== 'holidays') groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Settings' }]}
        title="Settings"
        subtitle="Delays, schedules and retention. Changes apply straight away."
        showTimezone
      />
      {settings.isLoading && <LoadingState />}
      {settings.isError && <ErrorState what="settings" onRetry={() => settings.refetch()} />}
      <div className="flex flex-col gap-4">
        {[...groups.entries()].map(([group, rows]) => (
          <Panel key={group} title={group}>
            {rows.map((s) => (
              <SettingRowEditor key={`${s.key}:${JSON.stringify(s.value)}`} setting={s} />
            ))}
          </Panel>
        ))}
      </div>
    </>
  );
}

export const SettingsPage = () => (
  <RequirePermission perm="setting.manage">
    <SettingsContent />
  </RequirePermission>
);
