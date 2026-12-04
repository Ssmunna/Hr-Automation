import { Fragment, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/saf/PageHeader';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { get } from '@/lib/api';
import { errorMessage, patch } from '@/features/admin/hooks';

type Channel = 'EMAIL' | 'IN_APP' | 'WHATSAPP' | 'TELEGRAM';
interface Ev {
  key: string;
  name: string;
  category: string;
  isEnabled: boolean;
  delayMinMinutes: number | null;
  delayMaxMinutes: number | null;
  respectQuietHours: boolean;
}
interface Rule {
  id: number;
  eventKey: string;
  audience: string;
  channel: Channel;
  isEnabled: boolean;
}
interface Matrix {
  events: Ev[];
  rules: Rule[];
  channels: Record<Channel, boolean>;
}

const CHANNELS: [Channel, string][] = [
  ['EMAIL', 'Email'],
  ['IN_APP', 'In-app'],
  ['WHATSAPP', 'WhatsApp'],
  ['TELEGRAM', 'Telegram'],
];
const CATEGORY: Record<string, string> = {
  RECRUITMENT: 'Recruitment',
  INTERVIEW: 'Interview',
  SELECTION: 'Selection',
  REJECTION: 'Rejection',
  OFFER: 'Offer',
  ONBOARDING: 'Onboarding',
  ID_CARD: 'ID card',
  PAYROLL: 'Payroll',
  DISBURSEMENT: 'Bank & pay slips',
  SYSTEM: 'System',
};
const AUDIENCE: Record<string, string> = {
  CANDIDATE: 'Candidate',
  HR: 'HR',
  CEO: 'CEO',
  SUPERVISOR: 'Supervisor',
  ASSIGNED_SORTERS: 'CV sorters',
  PANEL: 'Interview panel',
  TECH_REVIEWERS: 'Tech reviewers',
  USER: 'The person',
  MARKETING: 'Marketing',
  EMPLOYEE: 'Employee',
  BANK: 'Bank',
  ADMIN: 'Admin',
};

function Delay({ ev, save }: { ev: Ev; save: (b: Partial<Ev>) => void }) {
  const [min, setMin] = useState(String(ev.delayMinMinutes ?? ''));
  const [max, setMax] = useState(String(ev.delayMaxMinutes ?? ''));
  const dirty =
    min !== String(ev.delayMinMinutes ?? '') || max !== String(ev.delayMaxMinutes ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2 text-small">
      <span className="text-muted-foreground">Delay (minutes)</span>
      <Input
        aria-label={`${ev.name} delay minimum`}
        className="h-8 w-20"
        type="number"
        value={min}
        onChange={(e) => setMin(e.target.value)}
        placeholder="none"
      />
      <span>to</span>
      <Input
        aria-label={`${ev.name} delay maximum`}
        className="h-8 w-20"
        type="number"
        value={max}
        onChange={(e) => setMax(e.target.value)}
        placeholder="none"
      />
      <label className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={ev.respectQuietHours}
          onChange={(e) => save({ respectQuietHours: e.target.checked })}
        />
        Respect quiet hours
      </label>
      {dirty && (
        <Button
          size="sm"
          onClick={() =>
            save({
              delayMinMinutes: min === '' ? null : Number(min),
              delayMaxMinutes: max === '' ? null : Number(max),
            })
          }
        >
          Save delay
        </Button>
      )}
    </div>
  );
}

function RulesContent() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['notification-rules'],
    queryFn: () => get<Matrix>('/notification-rules'),
  });
  async function call(path: string, body: unknown, ok: string) {
    try {
      await patch(path, body);
      toast.success(ok);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    await qc.invalidateQueries({ queryKey: ['notification-rules'] });
  }
  if (q.isLoading) return <LoadingState rows={8} />;
  if (q.isError || !q.data)
    return <ErrorState what="the notification rules" onRetry={() => q.refetch()} />;
  const { events, rules, channels } = q.data;
  const cats = [...new Set(events.map((e) => e.category))];
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Notifications' }]}
        title="Notification rules"
        subtitle="Who is told what, and on which channel. A change applies to the next message."
      />
      {cats.map((cat) => (
        <section key={cat} className="mb-6" aria-label={CATEGORY[cat] ?? cat}>
          <h2 className="mb-2 text-lead font-semibold">{CATEGORY[cat] ?? cat}</h2>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[640px] text-body">
              <thead className="bg-muted text-small text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Event · audience</th>
                  {CHANNELS.map(([c, label]) => (
                    <th key={c} className="px-3 py-2 text-center font-medium">
                      {label}
                      {c === 'WHATSAPP' && !channels.WHATSAPP && (
                        <span className="block text-[11px] font-normal text-tone-amber-fg">
                          Off until Meta approves
                        </span>
                      )}
                      {c === 'TELEGRAM' && !channels.TELEGRAM && (
                        <span className="block text-[11px] font-normal text-tone-amber-fg">
                          Not connected
                        </span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {events
                  .filter((e) => e.category === cat)
                  .map((ev) => {
                    const evRules = rules.filter((r) => r.eventKey === ev.key);
                    const audiences = [...new Set(evRules.map((r) => r.audience))];
                    return (
                      <Fragment key={ev.key}>
                        <tr className="border-t border-border bg-background">
                          <td colSpan={5} className="px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-medium">{ev.name}</p>
                                <p className="font-mono text-small text-muted-foreground">
                                  {ev.key}
                                </p>
                              </div>
                              <label className="flex items-center gap-2 text-small">
                                <input
                                  type="checkbox"
                                  role="switch"
                                  aria-label={`${ev.name} enabled`}
                                  checked={ev.isEnabled}
                                  onChange={(e) =>
                                    call(
                                      `/notification-events/${ev.key}`,
                                      { isEnabled: e.target.checked },
                                      'Saved.',
                                    )
                                  }
                                />
                                {ev.isEnabled ? 'On' : 'Off'}
                              </label>
                            </div>
                            {ev.delayMinMinutes != null && (
                              <div className="mt-2">
                                <Delay
                                  ev={ev}
                                  save={(b) => call(`/notification-events/${ev.key}`, b, 'Saved.')}
                                />
                              </div>
                            )}
                          </td>
                        </tr>
                        {audiences.map((aud) => (
                          <tr key={`${ev.key}-${aud}`} className="border-t border-border">
                            <td className="px-3 py-2 pl-8 text-small">{AUDIENCE[aud] ?? aud}</td>
                            {CHANNELS.map(([c]) => {
                              const r = evRules.find((x) => x.audience === aud && x.channel === c);
                              return (
                                <td key={c} className="px-3 py-2 text-center">
                                  {r ? (
                                    <input
                                      type="checkbox"
                                      aria-label={`${ev.name}: ${AUDIENCE[aud] ?? aud} by ${c}`}
                                      checked={r.isEnabled}
                                      onChange={(e) =>
                                        call(
                                          `/notification-rules/${r.id}`,
                                          { isEnabled: e.target.checked },
                                          'Saved.',
                                        )
                                      }
                                    />
                                  ) : (
                                    <span className="text-muted-foreground" aria-hidden>
                                      —
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}

export const RulesPage = () => (
  <RequirePermission anyOf="notification_rule.manage">
    <RulesContent />
  </RequirePermission>
);
