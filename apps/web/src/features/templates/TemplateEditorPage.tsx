import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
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
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { errorMessage, patch, post, useDepartments } from '@/features/admin/hooks';
import { useMe } from '@/features/auth/useMe';
import type { TemplateRow } from './TemplatesPage';

interface Version {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  subject: string | null;
  bodyHtml: string | null;
  bodyText: string | null;
  waTemplateName: string | null;
  waLanguage: string | null;
  waParams: string[] | null;
}
interface EventInfo {
  key: string;
  variables: { path: string; example: string }[];
  secret: string[];
}
interface Check {
  ok: boolean;
  errors: { message: string }[];
}
interface Rendered {
  subject: string | null;
  html: string | null;
  text: string;
}

type Mode = 'visual' | 'html' | 'text';

function Toolbar({ editor }: { editor: Editor | null }) {
  if (!editor) return null;
  const btn = (label: string, active: boolean, run: () => void) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={run}
      className={cn(
        'rounded px-2 py-1 text-small hover:bg-muted',
        active && 'bg-primary-tint font-medium text-primary',
      )}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-1 border-b border-border p-1">
      {btn('Bold', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
      {btn('Italic', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
      {btn('List', editor.isActive('bulletList'), () =>
        editor.chain().focus().toggleBulletList().run(),
      )}
      {btn('Link', editor.isActive('link'), () => {
        const url = window.prompt('Link address (https://… or a {{variable}} like {{book.url}})');
        if (url) editor.chain().focus().setLink({ href: url }).run();
        else editor.chain().focus().unsetLink().run();
      })}
    </div>
  );
}

function EditorContentView({
  v,
  template,
  event,
}: {
  v: Version;
  template: TemplateRow;
  event?: EventInfo;
}) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const isAdmin = me?.roles.some((r) => r.key === 'ADMIN');
  const email = template.channel === 'EMAIL';
  const [mode, setMode] = useState<Mode>(email ? 'visual' : 'text');
  const [subject, setSubject] = useState(v.subject ?? '');
  const [html, setHtml] = useState(v.bodyHtml ?? '');
  const [text, setText] = useState(v.bodyText ?? '');
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [check, setCheck] = useState<Check | null>(null);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const firstRun = useRef(true);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Where the cursor was when the writer left the box; the variable menu steals focus, so remember it.
  const caret = useRef<{ start: number; end: number } | null>(null);
  const remember = (el: HTMLTextAreaElement) => {
    caret.current = { start: el.selectionStart, end: el.selectionEnd };
  };
  const subjectRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: [StarterKit, Link.configure({ openOnClick: false })],
    content: v.bodyHtml ?? '',
    onUpdate: ({ editor: e }) => setHtml(e.getHTML()),
  });

  // Save a moment after the last keystroke, then re-check and re-render.
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    setSaved('saving');
    const t = setTimeout(async () => {
      try {
        await patch(`/template-versions/${v.id}`, {
          subject: email ? subject : null,
          bodyHtml: email ? html : null,
          bodyText: text || null,
        });
        setSaved('saved');
        await refreshChecks();
      } catch (e) {
        setSaved('error');
        toast.error(errorMessage(e));
      }
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, html, text]);

  const refreshChecks = useCallback(async () => {
    const c = await post<Check>(`/template-versions/${v.id}/validate`, {});
    setCheck(c);
    if (c.ok) setRendered(await post<Rendered>(`/template-versions/${v.id}/preview`, {}));
    else setRendered(null);
    qc.invalidateQueries({ queryKey: ['templates'] });
  }, [v.id, qc]);
  useEffect(() => {
    void refreshChecks();
  }, [refreshChecks]);

  function insert(path: string) {
    const token = `{{${path}}}`;
    if (mode === 'visual' && editor) editor.chain().focus().insertContent(token).run();
    else if (document.activeElement === subjectRef.current && subjectRef.current) {
      const el = subjectRef.current;
      const s = el.selectionStart ?? subject.length;
      setSubject(subject.slice(0, s) + token + subject.slice(el.selectionEnd ?? s));
    } else if (mode === 'html') setHtml(`${html}${token}`);
    else {
      const at = caret.current ?? { start: text.length, end: text.length };
      setText(text.slice(0, at.start) + token + text.slice(at.end));
      caret.current = { start: at.start + token.length, end: at.start + token.length };
    }
  }

  const secret = new Set(event?.secret ?? []);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="grid h-fit gap-3">
        <div className="flex items-center justify-between">
          <p className="text-small text-muted-foreground" aria-live="polite">
            {saved === 'saving'
              ? 'Saving…'
              : saved === 'saved'
                ? 'Draft saved'
                : saved === 'error'
                  ? 'Not saved'
                  : 'Draft'}
          </p>
          <Select
            aria-label="Insert variable"
            className="w-56"
            value=""
            onChange={(e) => e.target.value && insert(e.target.value)}
          >
            <option value="">Insert variable…</option>
            {(event?.variables ?? []).map((x) => (
              <option key={x.path} value={x.path}>
                {x.path}
                {secret.has(x.path) ? ' (private link)' : ''}
              </option>
            ))}
          </Select>
        </div>
        {email && (
          <div className="grid gap-1.5">
            <label htmlFor="subject" className="text-small font-medium">
              Subject
            </label>
            <Input
              id="subject"
              ref={subjectRef}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
        )}
        {email && (
          <div role="tablist" className="flex gap-1 border-b border-border">
            {(
              [
                ['visual', 'Visual'],
                ...(isAdmin ? [['html', 'HTML']] : []),
                ['text', 'Plain text'],
              ] as [Mode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  if (m === 'visual' && editor && mode === 'html') editor.commands.setContent(html);
                  setMode(m);
                }}
                className={cn(
                  '-mb-px border-b-2 px-3 py-1.5 text-body',
                  mode === m
                    ? 'border-primary font-medium text-primary'
                    : 'border-transparent text-muted-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {email && mode === 'visual' && (
          <div className="rounded-md border border-input bg-background">
            <Toolbar editor={editor} />
            <EditorContent
              editor={editor}
              className="min-h-48 p-3 text-body [&_.ProseMirror]:min-h-40 [&_.ProseMirror]:outline-none [&_a]:text-primary [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5"
            />
          </div>
        )}
        {email && mode === 'html' && (
          <Textarea
            aria-label="HTML body"
            className="font-mono text-small"
            rows={14}
            value={html}
            onChange={(e) => setHtml(e.target.value)}
          />
        )}
        {(!email || mode === 'text') && (
          <div className="grid gap-1.5">
            <label htmlFor="text" className="text-small font-medium">
              {email ? 'Plain text version (made from the email if empty)' : 'Message'}
            </label>
            <Textarea
              id="text"
              ref={textRef}
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={(e) => remember(e.target)}
              onSelect={(e) => remember(e.currentTarget)}
            />
          </div>
        )}
        {check && !check.ok && (
          <Banner kind="red" title="This cannot be published yet">
            {check.errors.map((e, i) => (
              <span key={i} className="block">
                {e.message}
              </span>
            ))}
          </Banner>
        )}
        {check?.ok && (
          <p className="text-small text-tone-green-fg">
            Checked: every variable exists for this event.
          </p>
        )}
      </div>
      <div
        className="h-fit rounded-lg border border-border bg-card"
        aria-label="Preview"
        role="region"
      >
        <p className="border-b border-border p-3 text-body font-semibold">Preview · sample data</p>
        {rendered ? (
          <div className="p-3">
            {rendered.subject && <p className="mb-2 text-body font-medium">{rendered.subject}</p>}
            {rendered.html ? (
              <iframe
                title="Email preview"
                sandbox=""
                srcDoc={rendered.html}
                className="h-96 w-full rounded border border-border bg-white"
              />
            ) : (
              <pre className="whitespace-pre-wrap text-body">{rendered.text}</pre>
            )}
          </div>
        ) : (
          <p className="p-3 text-body text-muted-foreground">
            Fix the problems on the left to see the preview.
          </p>
        )}
      </div>
      <span hidden data-valid={check?.ok ? 'yes' : 'no'} data-testid="valid" />
    </div>
  );
}

function WhatsAppView({ v }: { v: Version }) {
  return (
    <div className="max-w-xl rounded-lg border border-border bg-card p-5">
      <Banner kind="info" title="Approved by Meta">
        The words of a WhatsApp message live at Meta. SAF stores the approved name and fills the
        numbered slots.
      </Banner>
      <dl className="mt-4 grid gap-2 text-body">
        <div>
          <dt className="text-small text-muted-foreground">Approved template name</dt>
          <dd className="font-mono">{v.waTemplateName}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">Language</dt>
          <dd>{v.waLanguage}</dd>
        </div>
      </dl>
      <table className="mt-4 w-full text-body">
        <thead>
          <tr className="text-left text-small text-muted-foreground">
            <th className="py-1">Slot</th>
            <th className="py-1">Filled with</th>
          </tr>
        </thead>
        <tbody>
          {(v.waParams ?? []).map((p, i) => (
            <tr key={p} className="border-t border-border">
              <td className="py-1.5 font-mono">{`{{${i + 1}}}`}</td>
              <td className="py-1.5 font-mono">{p}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VariantDialog({
  t,
  source,
  onClose,
}: {
  t: TemplateRow;
  source: Version;
  onClose: () => void;
}) {
  const depts = useDepartments();
  const nav = useNavigate();
  const [dept, setDept] = useState('');
  const [busy, setBusy] = useState(false);
  const d = depts.data?.find((x) => String(x.id) === dept);
  return (
    <DialogContent>
      <DialogTitle>Add a department variant</DialogTitle>
      <DialogDescription>
        A copy of this template that only that department&apos;s candidates get. The most specific
        one wins.
      </DialogDescription>
      <div className="mt-3 grid gap-1.5">
        <label htmlFor="dept" className="text-small font-medium">
          Department
        </label>
        <Select id="dept" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">Choose a department</option>
          {depts.data
            ?.filter((x) => x.isActive)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </Select>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!d || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const created = await post<{ id: number }>('/templates', {
                key: `${t.key}.${d!.code.toLowerCase()}`,
                name: `${t.name} (${d!.name})`,
                category: t.category,
                eventKey: t.eventKey,
                channel: t.channel,
                locale: t.locale,
                departmentId: d!.id,
                subject: source.subject,
                bodyHtml: source.bodyHtml,
                bodyText: source.bodyText,
              });
              toast.success('Variant created as a draft.');
              onClose();
              nav(`/app/admin/templates/${created.id}`);
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Create variant
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function Content() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const t = useQuery({
    queryKey: ['templates', id],
    queryFn: () => get<TemplateRow>(`/templates/${id}`),
  });
  const events = useQuery({
    queryKey: ['events'],
    queryFn: () => get<EventInfo[]>('/events'),
    staleTime: 5 * 60_000,
  });
  const [note, setNote] = useState('');
  const [dialog, setDialog] = useState<'publish' | 'variant' | null>(null);
  const [busy, setBusy] = useState(false);
  const [valid, setValid] = useState(false);

  const tpl = t.data;
  const draft = tpl?.versions.find((v) => v.status === 'DRAFT');
  const pub = tpl?.versions.find((v) => v.status === 'PUBLISHED');
  const shown = draft ?? pub ?? tpl?.versions[0];
  const ver = useQuery({
    queryKey: ['templates', 'version', shown?.id],
    queryFn: () => get<Version>(`/template-versions/${shown!.id}`),
    enabled: Boolean(shown),
  });

  if (t.isLoading || ver.isLoading) return <LoadingState rows={6} />;
  if (t.isError || !tpl || !ver.data)
    return <ErrorState what="the template" onRetry={() => t.refetch()} />;
  const refresh = () => qc.invalidateQueries({ queryKey: ['templates'] });
  const event = events.data?.find((e) => e.key === tpl.eventKey);

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Configuration' },
          { label: 'Templates', to: '/app/admin/templates' },
          { label: tpl.name },
        ]}
        title={tpl.name}
        subtitle={`${tpl.eventKey ?? tpl.key} · ${tpl.channel} · ${tpl.locale.toUpperCase()}${draft ? ` · editing Draft v${draft.version}` : pub ? ` · Published v${pub.version}` : ''}`}
        actions={
          <>
            {tpl.channel === 'EMAIL' && draft && (
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    const r = await post<{ sentTo: string }>(
                      `/template-versions/${draft.id}/test-send`,
                      {},
                    );
                    toast.success(`Test sent to ${r.sentTo}.`);
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
              >
                Send test to me
              </Button>
            )}
            {tpl.channel !== 'WHATSAPP' && !draft && tpl.eventKey && (
              <Button variant="outline" onClick={() => setDialog('variant')}>
                Add department variant
              </Button>
            )}
            {draft ? (
              <Button disabled={!valid} onClick={() => setDialog('publish')}>
                Publish
              </Button>
            ) : (
              tpl.channel !== 'WHATSAPP' && (
                <Button
                  onClick={async () => {
                    try {
                      await post(`/templates/${tpl.id}/versions`, {});
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                    await refresh();
                  }}
                >
                  Start editing
                </Button>
              )
            )}
          </>
        }
      />
      {tpl.channel === 'WHATSAPP' ? (
        <WhatsAppView v={ver.data} />
      ) : !draft ? (
        <>
          <Banner kind="info" className="mb-4">
            This is the published wording. Start a draft to change it: nothing changes until you
            publish.
          </Banner>
          <div className="rounded-lg border border-border bg-card p-4">
            {ver.data.subject && <p className="mb-2 text-body font-medium">{ver.data.subject}</p>}
            {ver.data.bodyHtml ? (
              <iframe
                title="Published email"
                sandbox=""
                srcDoc={ver.data.bodyHtml}
                className="h-72 w-full rounded border border-border bg-white"
              />
            ) : (
              <pre className="whitespace-pre-wrap text-body">{ver.data.bodyText}</pre>
            )}
          </div>
        </>
      ) : (
        <ValidityBridge onValid={setValid}>
          <EditorContentView key={draft.id} v={ver.data} template={tpl} event={event} />
        </ValidityBridge>
      )}

      <section aria-label="Versions" className="mt-6">
        <h2 className="mb-2 text-lead font-semibold">Versions</h2>
        <ul className="overflow-hidden rounded-lg border border-border bg-card">
          {tpl.versions.map((v) => (
            <li
              key={v.id}
              className="flex items-center justify-between border-b border-border p-3 text-body last:border-b-0"
            >
              <span>v{v.version}</span>
              <span className="flex items-center gap-3 text-small text-muted-foreground">
                {v.publishedAt && formatDateTime(v.publishedAt)}
                {v.changeNote}
                <StatusBadge
                  label={
                    v.status === 'PUBLISHED'
                      ? 'Published'
                      : v.status === 'DRAFT'
                        ? 'Draft'
                        : 'Archived'
                  }
                  tone={
                    v.status === 'PUBLISHED' ? 'green' : v.status === 'DRAFT' ? 'amber' : 'grey'
                  }
                />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <Dialog open={dialog === 'publish'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogTitle>Publish version {draft?.version}?</DialogTitle>
          <DialogDescription>
            New messages use this wording. Messages already sent keep theirs.
          </DialogDescription>
          <div className="mt-3 grid gap-1.5">
            <label htmlFor="note" className="text-small font-medium">
              What changed? (required)
            </label>
            <Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Go back
            </Button>
            <Button
              disabled={busy || note.trim().length < 3}
              onClick={async () => {
                setBusy(true);
                try {
                  await post(`/template-versions/${draft!.id}/publish`, {
                    changeNote: note.trim(),
                  });
                  toast.success('Published.');
                  setDialog(null);
                  setNote('');
                } catch (e) {
                  toast.error(errorMessage(e));
                } finally {
                  setBusy(false);
                }
                await refresh();
              }}
            >
              Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === 'variant'} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === 'variant' && (
          <VariantDialog t={tpl} source={ver.data} onClose={() => setDialog(null)} />
        )}
      </Dialog>
    </>
  );
}

/** Lifts the editor's "is it valid" flag (a hidden marker) up to the Publish button. */
function ValidityBridge({
  children,
  onValid,
}: {
  children: React.ReactNode;
  onValid: (v: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () =>
      onValid(el.querySelector('[data-testid="valid"]')?.getAttribute('data-valid') === 'yes');
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, subtree: true, childList: true });
    return () => mo.disconnect();
  }, [onValid]);
  return <div ref={ref}>{children}</div>;
}

export const TemplateEditorPage = () => (
  <RequirePermission anyOf="template.manage">
    <Content />
  </RequirePermission>
);
