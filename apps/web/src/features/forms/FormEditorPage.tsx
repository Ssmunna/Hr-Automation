import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { DynamicForm } from '@/components/dynamic-form/DynamicForm';
import type { FieldType, FormSnapshot } from '@/components/dynamic-form/types';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { del, errorMessage, post } from '@/features/admin/hooks';
import { FieldDrawer, TYPE_LABEL, type EditorField } from './FieldDrawer';

interface VersionSummary {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  publishedAt: string | null;
  changeNote: string | null;
}
interface VersionFull extends VersionSummary {
  fields: EditorField[];
}
interface FormDetail {
  id: number;
  key: string;
  name: string;
  purpose: string;
  versions: VersionSummary[];
  published: VersionFull | null;
  draft: VersionFull | null;
}
interface Preflight {
  problems: string[];
  diff: { added: string[]; removed: string[]; changed: { key: string; fields: string[] }[] };
}

const TYPES = Object.keys(TYPE_LABEL) as FieldType[];
const sorted = (v: VersionFull | null) =>
  [...(v?.fields ?? [])].sort((a, b) => a.position - b.position);
const toSnapshot = (fields: EditorField[]): FormSnapshot => ({
  fields: fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    required: f.required,
    config: f.config,
    isSensitive: f.isSensitive,
    systemKey: f.systemKey,
  })),
});
const diffText = (d: Preflight['diff']) => {
  const parts = [
    d.added.length && `${d.added.length} field${d.added.length === 1 ? '' : 's'} added`,
    d.changed.length && `${d.changed.length} changed`,
    d.removed.length && `${d.removed.length} removed`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Only the order or nothing changed';
};

function FieldRow({
  f,
  first,
  last,
  editable,
  onMove,
  onEdit,
  onRemove,
}: {
  f: EditorField;
  first: boolean;
  last: boolean;
  editable: boolean;
  onMove: (dir: -1 | 1) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-3 border-b border-border p-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-medium">{f.label}</p>
        <p className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
          <span>{TYPE_LABEL[f.type]}</span>
          <span className="font-mono">{f.key}</span>
          {f.required && <StatusBadge label="Required" tone="blue" />}
          {f.isSensitive && <StatusBadge label="Sensitive" tone="amber" />}
          {f.systemKey && (
            <span className="inline-flex items-center gap-1" title={f.systemKey}>
              <Lock className="size-3.5" aria-hidden /> System
            </span>
          )}
        </p>
      </div>
      {editable && (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Move ${f.label} up`}
            disabled={first}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Move ${f.label} down`}
            disabled={last}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="size-4" />
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Edit ${f.label}`} onClick={onEdit}>
            <Pencil className="size-4" />
          </Button>
          {!f.systemKey && (
            <Button variant="ghost" size="sm" aria-label={`Remove ${f.label}`} onClick={onRemove}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function PublishDialog({
  draft,
  onClose,
  onDone,
}: {
  draft: VersionFull;
  onClose: () => void;
  onDone: () => void;
}) {
  const pre = useQuery({
    queryKey: ['forms', 'preflight', draft.id],
    queryFn: () => get<Preflight>(`/form-versions/${draft.id}/preflight`),
    gcTime: 0,
  });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const blocked = (pre.data?.problems.length ?? 0) > 0;
  return (
    <DialogContent>
      <DialogTitle>Publish version {draft.version}?</DialogTitle>
      <DialogDescription>
        New answers use the new version. Earlier answers keep the questions they were given.
      </DialogDescription>
      <div className="mt-3 grid gap-3">
        {pre.isLoading && <p className="text-body text-muted-foreground">Checking the draft…</p>}
        {pre.data && (
          <>
            <p className="text-body font-medium">{diffText(pre.data.diff)}</p>
            <ul className="text-small text-muted-foreground">
              {pre.data.diff.added.map((k) => (
                <li key={`a-${k}`}>+ {k}</li>
              ))}
              {pre.data.diff.changed.map((c) => (
                <li key={`c-${c.key}`}>
                  ~ {c.key} ({c.fields.join(', ')})
                </li>
              ))}
              {pre.data.diff.removed.map((k) => (
                <li key={`r-${k}`}>− {k}</li>
              ))}
            </ul>
            {blocked && (
              <Banner kind="red" title="This draft cannot be published yet">
                {pre.data.problems.map((p) => (
                  <span key={p} className="block">
                    {p}
                  </span>
                ))}
              </Banner>
            )}
          </>
        )}
        <div className="grid gap-1.5">
          <label htmlFor="note" className="text-small font-medium">
            What changed? (required)
          </label>
          <Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Go back
        </Button>
        <Button
          disabled={busy || blocked || note.trim().length < 3 || !pre.data}
          onClick={async () => {
            setBusy(true);
            try {
              await post(`/form-versions/${draft.id}/publish`, { changeNote: note.trim() });
              toast.success('Published.');
              onDone();
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Publish
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function HistoryPanel({ form, onRestore }: { form: FormDetail; onRestore: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const v = useQuery({
    queryKey: ['forms', 'version', open],
    queryFn: () => get<{ snapshot: FormSnapshot }>(`/form-versions/${open}`),
    enabled: Boolean(open),
  });
  return (
    <section aria-label="Version history" className="mt-6">
      <h2 className="mb-2 text-lead font-semibold">Version history</h2>
      <ul className="overflow-hidden rounded-lg border border-border bg-card">
        {form.versions
          .filter((x) => x.status !== 'DRAFT')
          .map((x) => (
            <li key={x.id} className="border-b border-border p-3 last:border-b-0">
              <div className="flex items-center justify-between gap-3">
                <p className="text-body">
                  <span className="font-medium">v{x.version}</span>{' '}
                  <span className="text-muted-foreground">
                    {x.publishedAt ? formatDateTime(x.publishedAt) : ''} · {x.changeNote}
                  </span>
                </p>
                <span className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setOpen(open === x.id ? null : x.id)}
                  >
                    {open === x.id ? 'Hide' : 'View'}
                  </Button>
                  {!form.draft && (
                    <Button variant="outline" size="sm" onClick={() => onRestore(x.id)}>
                      Restore as draft
                    </Button>
                  )}
                </span>
              </div>
              {open === x.id && v.data && (
                <ol className="mt-2 list-decimal pl-6 text-small text-muted-foreground">
                  {v.data.snapshot.fields.map((f) => (
                    <li key={f.key}>
                      {f.label}{' '}
                      <span className="font-mono">
                        ({f.key}, {TYPE_LABEL[f.type]})
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}

function EditorContent() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['forms', id], queryFn: () => get<FormDetail>(`/forms/${id}`) });
  const [picker, setPicker] = useState(false);
  const [drawer, setDrawer] = useState<{
    field: EditorField | null;
    type: FieldType | null;
  } | null>(null);
  const [removing, setRemoving] = useState<EditorField | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['forms'] });

  if (q.isLoading) return <LoadingState rows={6} />;
  if (q.isError || !q.data) return <ErrorState what="the form" onRetry={() => q.refetch()} />;
  const f = q.data;
  const draft = f.draft;
  const fields = sorted(draft ?? f.published);
  const publishedKeys = new Set((f.published?.fields ?? []).map((x) => x.key));

  async function act(fn: () => Promise<unknown>, success?: string) {
    try {
      await fn();
      if (success) toast.success(success);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    await refresh();
  }
  const move = (index: number, dir: -1 | 1) => {
    const ids = fields.map((x) => x.id);
    [ids[index], ids[index + dir]] = [ids[index + dir]!, ids[index]!];
    return act(() => post(`/form-versions/${draft!.id}/reorder`, { fieldIds: ids }));
  };

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Configuration' },
          { label: 'Forms', to: '/app/admin/forms' },
          { label: f.name },
        ]}
        title={f.name}
        subtitle={`${f.published ? `v${f.published.version} Published` : 'Not published'}${draft ? ` · editing Draft v${draft.version}` : ''}`}
        actions={
          <>
            <Button
              variant="outline"
              disabled={fields.length === 0}
              onClick={() => setPreviewing(true)}
            >
              Preview
            </Button>
            {draft ? (
              <Button onClick={() => setPublishing(true)}>Publish</Button>
            ) : (
              <Button onClick={() => act(() => post(`/forms/${f.id}/draft`, {}), 'Draft created.')}>
                Start editing
              </Button>
            )}
          </>
        }
      />
      {!draft && (
        <Banner kind="info" className="mb-4">
          This is the published version. Start a draft to change it: nothing changes for candidates
          until you publish.
        </Banner>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <ul>
          {fields.map((x, i) => (
            <FieldRow
              key={x.id}
              f={x}
              first={i === 0}
              last={i === fields.length - 1}
              editable={Boolean(draft)}
              onMove={(d) => move(i, d)}
              onEdit={() => setDrawer({ field: x, type: null })}
              onRemove={() => setRemoving(x)}
            />
          ))}
          {fields.length === 0 && (
            <li className="p-6 text-center text-muted-foreground">No fields yet.</li>
          )}
        </ul>
        {draft && (
          <div className="border-t border-border p-3">
            <Button variant="outline" onClick={() => setPicker(true)}>
              <Plus className="size-4" /> Add field
            </Button>
          </div>
        )}
      </div>
      <HistoryPanel
        form={f}
        onRestore={(vid) =>
          act(
            () => post(`/forms/${f.id}/draft`, { fromVersionId: vid }),
            'Draft created from that version.',
          )
        }
      />

      <Dialog open={picker} onOpenChange={setPicker}>
        <DialogContent>
          <DialogTitle>Add a field</DialogTitle>
          <DialogDescription>Pick what kind of answer you need.</DialogDescription>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setPicker(false);
                  setDrawer({ field: null, type: t });
                }}
                className={cn(
                  'rounded-md border border-input p-3 text-left text-body hover:bg-muted',
                )}
              >
                {TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={drawer !== null} onOpenChange={(o) => !o && setDrawer(null)}>
        {drawer && draft && (
          <FieldDrawer
            key={drawer.field?.id ?? drawer.type}
            versionId={draft.id}
            field={drawer.field}
            newType={drawer.type}
            others={fields}
            keyLocked={Boolean(drawer.field && publishedKeys.has(drawer.field.key))}
            onClose={() => setDrawer(null)}
            onSaved={async () => {
              setDrawer(null);
              toast.success('Field saved.');
              await refresh();
            }}
          />
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        danger
        title={`Remove "${removing?.label}"?`}
        description="It leaves the draft. Answers already given keep it."
        confirmLabel="Remove field"
        onConfirm={() =>
          act(() => del(`/form-fields/${removing!.id}`), 'Field removed.').then(() =>
            setRemoving(null),
          )
        }
      />
      <Dialog open={publishing} onOpenChange={setPublishing}>
        {publishing && draft && (
          <PublishDialog
            draft={draft}
            onClose={() => setPublishing(false)}
            onDone={async () => {
              setPublishing(false);
              await refresh();
            }}
          />
        )}
      </Dialog>
      <Dialog open={previewing} onOpenChange={setPreviewing}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogTitle>Preview</DialogTitle>
          <DialogDescription>How people will see this form. Nothing is saved.</DialogDescription>
          <div className="mt-3">
            <DynamicForm
              snapshot={toSnapshot(fields)}
              hideSubmit
              onSubmit={async () => undefined}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export const FormEditorPage = () => (
  <RequirePermission anyOf="form.manage">
    <EditorContent />
  </RequirePermission>
);
