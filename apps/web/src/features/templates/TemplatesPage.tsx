import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Mail, MessageCircle, Bell, Send } from 'lucide-react';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { get } from '@/lib/api';
import { errorMessage, patch } from '@/features/admin/hooks';

export interface TemplateRow {
  id: number;
  key: string;
  name: string;
  category: string;
  eventKey: string | null;
  channel: 'EMAIL' | 'IN_APP' | 'WHATSAPP' | 'TELEGRAM';
  locale: string;
  departmentId: number | null;
  designationKey: string | null;
  isEnabled: boolean;
  versions: {
    id: string;
    version: number;
    status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
    publishedAt?: string | null;
    changeNote?: string | null;
  }[];
}

const CATEGORIES: [string, string][] = [
  ['RECRUITMENT', 'Recruitment'],
  ['INTERVIEW', 'Interview'],
  ['SELECTION', 'Selection'],
  ['REJECTION', 'Rejection'],
  ['OFFER', 'Offer'],
  ['ONBOARDING', 'Onboarding'],
  ['ID_CARD', 'ID card'],
  ['PAYROLL', 'Payroll'],
  ['DISBURSEMENT', 'Bank & pay slips'],
  ['SYSTEM', 'System'],
];
const ICON = { EMAIL: Mail, IN_APP: Bell, WHATSAPP: MessageCircle, TELEGRAM: Send };
const CHANNEL = { EMAIL: 'Email', IN_APP: 'In-app', WHATSAPP: 'WhatsApp', TELEGRAM: 'Telegram' };

function TemplatesContent() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['templates'], queryFn: () => get<TemplateRow[]>('/templates') });
  async function toggle(t: TemplateRow) {
    try {
      await patch(`/templates/${t.id}`, { isEnabled: !t.isEnabled });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    await qc.invalidateQueries({ queryKey: ['templates'] });
  }
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Templates' }]}
        title="Templates"
        subtitle="The wording of every email, message and notification"
      />
      {q.isLoading ? (
        <LoadingState rows={6} />
      ) : q.isError ? (
        <ErrorState what="the templates" onRetry={() => q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState title="No templates" />
      ) : (
        CATEGORIES.map(([cat, label]) => {
          const rows = (q.data ?? []).filter((t) => t.category === cat);
          if (!rows.length) return null;
          return (
            <section key={cat} className="mb-6" aria-label={label}>
              <h2 className="mb-2 text-lead font-semibold">{label}</h2>
              <ul className="overflow-hidden rounded-lg border border-border bg-card">
                {rows.map((t) => {
                  const Icon = ICON[t.channel];
                  const pub = t.versions.find((v) => v.status === 'PUBLISHED');
                  const draft = t.versions.find((v) => v.status === 'DRAFT');
                  return (
                    <li
                      key={t.id}
                      className="flex flex-wrap items-center gap-3 border-b border-border p-3 last:border-b-0"
                    >
                      <Icon
                        className="size-4 text-muted-foreground"
                        aria-label={CHANNEL[t.channel]}
                      />
                      <Link
                        to={`/app/admin/templates/${t.id}`}
                        className="min-w-0 flex-1 hover:underline"
                      >
                        <span className="block truncate text-body font-medium">{t.name}</span>
                        <span className="block truncate font-mono text-small text-muted-foreground">
                          {t.eventKey ?? t.key}
                          {t.departmentId ? ' · department variant' : ''}
                        </span>
                      </Link>
                      <span className="text-small text-muted-foreground">
                        {t.locale.toUpperCase()}
                      </span>
                      {draft && <StatusBadge label={`Draft v${draft.version}`} tone="amber" />}
                      <span className="w-24 text-small text-muted-foreground">
                        {pub ? `Published v${pub.version}` : 'Not published'}
                      </span>
                      <label className="flex items-center gap-2 text-small">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={`${t.name} enabled`}
                          checked={t.isEnabled}
                          onChange={() => toggle(t)}
                        />
                        {t.isEnabled ? 'On' : 'Off'}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}

export const TemplatesPage = () => (
  <RequirePermission anyOf="template.manage">
    <TemplatesContent />
  </RequirePermission>
);
