import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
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
  lastCheckAt: string | null;
  lastCheckOk: boolean | null;
  fields: FieldView[];
}
interface CheckResult {
  ok: boolean;
  message: string;
}

const INTRO: Record<Integration['key'], string> = {
  gmail:
    'SAF sends every email as this mailbox (a Google Workspace service account with domain-wide delegation). While it is off, emails are only written to the server log.',
  telegram:
    'Daily task lists for staff. Create the bot with BotFather, paste its token here, then register the webhook once the site is on its public https address.',
  whatsapp:
    'Messages to candidates who agreed to WhatsApp updates, using approved templates. Keep dry run on until the templates are approved.',
};

function IntegrationCard({ item }: { item: Integration }) {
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
    setValues(initial());
    setEnabled(item.isEnabled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);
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
    <section aria-label={item.label} className="rounded-lg border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lead font-semibold">{item.label}</h2>
        {item.isEnabled ? (
          <StatusBadge label="On" tone="green" />
        ) : (
          <StatusBadge label="Off" tone="grey" />
        )}
      </div>
      <p className="mt-2 text-body text-muted-foreground">{INTRO[item.key]}</p>
      {item.lastCheckAt && (
        <p className="mt-1 text-small text-muted-foreground">
          Last test {formatDateTime(item.lastCheckAt)}: {item.lastCheckOk ? 'worked' : 'failed'}
        </p>
      )}
      <div className="mt-4 grid gap-4">
        {item.fields.map((f) =>
          f.type === 'boolean' ? (
            <label key={f.name} className="flex items-center gap-2 text-body">
              <input
                type="checkbox"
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
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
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
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy !== null}>
          {busy === 'save' ? 'Saving…' : 'Save'}
        </Button>
        <Button variant="outline" onClick={test} disabled={busy !== null}>
          {busy === 'test' ? 'Testing…' : 'Test connection'}
        </Button>
        {item.key === 'telegram' && (
          <Button variant="outline" onClick={webhook} disabled={busy !== null}>
            Register webhook
          </Button>
        )}
      </div>
      <p className="mt-2 text-small text-muted-foreground">
        Test uses what is saved, so press Save first.
      </p>
    </section>
  );
}

/** Admin: connect Gmail, Telegram and WhatsApp. Secrets are write-only (never shown again). */
export function IntegrationsPage() {
  const q = useQuery({
    queryKey: ['admin', 'integrations'],
    queryFn: () => get<Integration[]>('/admin/integrations'),
  });
  if (q.isLoading) return <LoadingState rows={3} />;
  if (q.isError || !q.data)
    return <ErrorState what="the integrations" onRetry={() => q.refetch()} />;
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Integrations' }]}
        title="Integrations"
        subtitle="Connect the services SAF sends messages through"
      />
      <div className="grid max-w-2xl gap-5">
        {q.data.map((item) => (
          <IntegrationCard key={item.key} item={item} />
        ))}
      </div>
    </>
  );
}
