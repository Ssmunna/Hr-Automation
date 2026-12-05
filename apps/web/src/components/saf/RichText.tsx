import { useEffect, useRef } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { cn } from '@/lib/cn';

const escapeText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Older descriptions are plain text, one item per line: show them as a bullet list. Anything written in the editor
 * is already HTML (the API stores it sanitised).
 */
export function toRichHtml(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (/^\s*</.test(text)) return text;
  const items = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return `<ul>${items.map((l) => `<li>${escapeText(l)}</li>`).join('')}</ul>`;
}

const PROSE =
  'text-body [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_h3]:mt-2 [&_h3]:text-lead [&_h3]:font-semibold [&_h4]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5';

/** Shows formatted text. Only pass HTML that came from the API (sanitised there). */
export function RichHtml({ html, className }: { html: string; className?: string }) {
  return <div className={cn(PROSE, className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Toolbar({ editor }: { editor: Editor }) {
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
  const chain = () => editor.chain().focus();
  return (
    <div className="flex flex-wrap gap-1 border-b border-border p-1">
      {btn('Bold', editor.isActive('bold'), () => chain().toggleBold().run())}
      {btn('Italic', editor.isActive('italic'), () => chain().toggleItalic().run())}
      {btn('Heading', editor.isActive('heading'), () => chain().toggleHeading({ level: 3 }).run())}
      {btn('Bullets', editor.isActive('bulletList'), () => chain().toggleBulletList().run())}
      {btn('Numbers', editor.isActive('orderedList'), () => chain().toggleOrderedList().run())}
      {btn('Link', editor.isActive('link'), () => {
        const url = window.prompt('Link address (https://…)');
        if (url) chain().setLink({ href: url }).run();
        else chain().unsetLink().run();
      })}
    </div>
  );
}

/** A small word-processor box: bold, italic, heading, bullets, numbers, links. Gives '' when nothing is written. */
export function RichTextEditor({
  id,
  label,
  value,
  onChange,
  invalid,
}: {
  id?: string;
  /** What a screen reader calls the box (a label cannot point at an editable div). */
  label?: string;
  value: string | undefined;
  onChange: (html: string) => void;
  invalid?: boolean;
}) {
  // What this editor last handed to the form. A value that merely echoes it back must never rewrite the box:
  // that would undo characters typed while the form was still catching up.
  const emitted = useRef<string | undefined>(value);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [3] } }),
      Link.configure({ openOnClick: false }),
    ],
    content: toRichHtml(value),
    editorProps: {
      attributes: {
        ...(id ? { id } : {}),
        role: 'textbox',
        ...(label ? { 'aria-label': label } : {}),
        'aria-multiline': 'true',
        class: cn('min-h-32 px-3 py-2 outline-none', PROSE),
      },
    },
    onUpdate: ({ editor: e }) => {
      emitted.current = e.isEmpty ? '' : e.getHTML();
      onChange(emitted.current);
    },
  });
  // A form that is reset or loaded later hands a genuinely new value in.
  useEffect(() => {
    // While someone is typing the box is the source of truth; the form value only ever lags behind it.
    if (!editor || editor.isFocused || (value ?? '') === (emitted.current ?? '')) return;
    emitted.current = value;
    editor.commands.setContent(toRichHtml(value), false);
  }, [value, editor]);

  if (!editor) return null;
  return (
    <div
      aria-invalid={invalid || undefined}
      className={cn(
        'rounded-md border border-input bg-background focus-within:outline-2 focus-within:outline-ring',
        invalid && 'border-destructive',
      )}
    >
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
