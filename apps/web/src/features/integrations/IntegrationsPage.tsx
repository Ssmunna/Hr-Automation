import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Mail, MessageCircle, Send, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/input';
import { Banner } from '@/components/saf/Banner';
import { Field } from '@/components/saf/Field';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { errorMessage, post, put } from '@/features/admin/hooks';
import { useMe } from '@/features/auth/useMe';

interface FieldView {
  name: string;
  label: string;
  type: 'text' | 'email' | 'json' | 'boolean';
  secret: boolean;
  required: boolean;
  isSet?: boolean;
  value?: string | boolean | null;
}
interface Integration {
  key: 'gmail' | 'telegram' | 'whatsapp';
  label: string;
  isEnabled: boolean;
  isConfigured: boolean;
  lastCheckAt: string | null;
  lastCheckOk: boolean | null;
  fields: FieldView[];
}
interface CheckResult {
  ok: boolean;
  message: string;
}

const META: Record<Integration['key'], { icon: LucideIcon; blurb: string; intro: string }> = {
  gmail: {
    icon: Mail,
    blurb: 'Sends every SAF email: offers, interview invitations, rejections.',
    intro:
      'SAF sends every email as this mailbox (a Google Workspace service account with domain-wide delegation). While it is off, emails are only written to the server log.',
  },
  telegram: {
    icon: Send,
    blurb: 'Daily task lists and reminders for staff.',
    intro:
      'Create the bot with BotFather, paste its token here, then register the webhook once the site is on its public https address.',
  },
  whatsapp: {
    icon: MessageCircle,
    blurb: 'Updates to candidates who agreed to WhatsApp messages.',
    intro: 'Uses approved message templates. Keep dry run on until the templates are approved.',
  },
};

function statusOf(item: Integration) {
  if (!item.isEnabled || !item.isConfigured)
    return { label: 'Not connected', tone: 'grey' as const, action: 'Connect' };
  if (item.lastCheckOk === false)
    return { label: 'Needs attention', tone: 'red' as const, action: 'Manage' };
  return { label: 'Connected', tone: 'green' as const, action: 'Manage' };
}

function IntegrationCard({ item, onOpen }: { item: Integration; onOpen: () => void }) {
  const { icon: Icon, blurb } = META[item.key];
  const status = statusOf(item);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={item.label}
      className="flex h-full flex-col rounded-lg border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-10 place-items-center rounded-md bg-primary-tint text-primary">
          <Icon className="size-5" aria-hidden />
        </span>
        <StatusBadge label={status.label} tone={status.tone} />
      </div>
      <h2 className="mt-4 text-lead font-semibold">{item.label}</h2>
      <p className="mt-1 text-body text-muted-foreground">{blurb}</p>
      <p className="mt-3 text-small text-muted-foreground">
        {item.lastCheckAt
          ? `Last test ${formatDateTime(item.lastCheckAt)}: ${item.lastCheckOk ? 'worked' : 'failed'}`
          : 'Never tested'}
      </p>
      <span className="mt-auto pt-4 text-body font-medium text-primary">{status.action} →</span>
    </button>
  );
}

function ConnectDialog({ item, onClose }: { item: Integration; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const initial = (): Record<string, string | boolean> =>
    Object.fromEntries(
      item.fields.map((f) => [
        f.name,
        f.secret ? '' : (f.value ?? (f.type === 'boolean' ? true : '')),
      ]),
    );
  const [values, setValues] = useState(initial);
  const [enabled, setEnabled] = useState(item.isEnabled);
  const [to, setTo] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState<'save' | 'test' | 'webhook' | null>(null);

  useEffect(() => {
    if (!to && me?.user.email) setTo(me.user.email);
  }, [me, to]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'integrations'] });
  const run = async (kind: 'save' | 'test' | 'webhook', fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    run('save', async () => {
      await put(`/admin/integrations/${item.key}`, { isEnabled: enabled, fields: values });
      toast.success(`${item.label} saved.`);
      await refresh();
      onClose();
    });
  const test = () =>
    run('test', async () => {
      setResult(
        await post<CheckResult>(`/admin/integrations/${item.key}/test`, { to: to || undefined }),
      );
      await refresh();
    });
  const webhook = () =>
    run('webhook', async () => {
      setResult(await post<CheckResult>('/admin/integrations/telegram/webhook'));
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto">
        <DialogTitle>{item.label}</DialogTitle>
        <DialogDescription className="mt-1">{META[item.key].intro}</DialogDescription>
        <div className="mt-4 grid gap-4">
          {item.fields.map((f) =>
            f.type === 'boolean' ? (
              <label key={f.name} className="flex items-center gap-2 text-body">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={Boolean(values[f.name])}
                  onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })}
                />
                {f.label}
              </label>
            ) : (
              <Field
                key={f.name}
                label={f.label}
                hint={f.secret && f.isSet ? 'Saved. Leave empty to keep it.' : undefined}
              >
                {f.type === 'json' ? (
                  <Textarea
                    rows={4}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={f.isSet ? '••••••••  (saved)' : '{ "type": "service_account", … }'}
                    value={String(values[f.name] ?? '')}
                    onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
                  />
                ) : (
                  <Input
                    type={f.secret ? 'password' : f.type === 'email' ? 'email' : 'text'}
                    autoComplete="off"
                    placeholder={f.isSet ? '••••••••  (saved)' : undefined}
                    value={String(values[f.name] ?? '')}
                    onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
                  />
                )}
              </Field>
            ),
          )}
          <label className="flex items-center gap-2 text-body font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            Turn {item.label} on
          </label>
          {item.key === 'gmail' && (
            <Field label="Send the test email to">
              <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          )}
        </div>
        {result && (
          <Banner
            kind={result.ok ? 'green' : 'red'}
            className="mt-4"
            title={result.ok ? 'It works' : 'It did not work'}
          >
            {result.message}
          </Banner>
        )}
        <p className="mt-4 text-small text-muted-foreground">
          Test uses what is saved, so press Save first.
        </p>
        <DialogFooter className="mt-2 flex-wrap">
          <Button variant="outline" onClick={test} disabled={busy !== null}>
            {busy === 'test' ? 'Testing…' : 'Test connection'}
          </Button>
          {item.key === 'telegram' && (
            <Button variant="outline" onClick={webhook} disabled={busy !== null}>
              Register webhook
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy !== null}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Admin: one card per service with its status; a card opens a dialog to connect it. Secrets are write-only. */
export function IntegrationsPage() {
  const [openKey, setOpenKey] = useState<Integration['key'] | null>(null);
  const q = useQuery({
    queryKey: ['admin', 'integrations'],
    queryFn: () => get<Integration[]>('/admin/integrations'),
  });
  if (q.isLoading) return <LoadingState rows={3} />;
  if (q.isError || !q.data)
    return <ErrorState what="the integrations" onRetry={() => q.refetch()} />;
  const open = q.data.find((i) => i.key === openKey);
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Integrations' }]}
        title="Integrations"
        subtitle="Connect the services SAF sends messages through"
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {q.data.map((item) => (
          <IntegrationCard key={item.key} item={item} onOpen={() => setOpenKey(item.key)} />
        ))}
      </div>
      {open && <ConnectDialog key={open.key} item={open} onClose={() => setOpenKey(null)} />}
    </>
  );
}
