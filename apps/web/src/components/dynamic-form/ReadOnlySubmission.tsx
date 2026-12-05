import { KeyValueGrid } from '@/components/saf/Panel';
import { MaskedValue } from '@/components/saf/MaskedValue';
import { OpenLink, safeHref } from '@/components/saf/OpenLink';
import { RichHtml, toRichHtml } from '@/components/saf/RichText';
import { formatDate } from '@/lib/format';

export interface SubmissionItem {
  key: string;
  label: string;
  type: string;
  sensitive: boolean;
  value: unknown;
}

const show = (item: SubmissionItem) => {
  const v = item.value;
  if (item.type === 'URL' && safeHref(v)) return <OpenLink href={safeHref(v)!} />;
  if (item.type === 'RICH_TEXT') return v ? <RichHtml html={toRichHtml(v)} /> : '—';
  if (Array.isArray(v))
    return item.type === 'FILE' || item.type === 'IMAGE'
      ? `${v.length} file${v.length === 1 ? '' : 's'}`
      : v.join(', ');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (item.type === 'DATE' && typeof v === 'string') return formatDate(v);
  return String(v ?? '—');
};

/** Answers with the labels of the version the person saw, never raw JSON. Sensitive values arrive masked from the API. */
export function ReadOnlySubmission({
  items,
  onReveal,
}: {
  items: SubmissionItem[];
  onReveal?: (key: string) => Promise<string>;
}) {
  return (
    <KeyValueGrid
      items={items.map((i) => ({
        label: i.label,
        value: i.sensitive ? (
          <MaskedValue
            masked={String(i.value)}
            onReveal={onReveal ? () => onReveal(i.key) : undefined}
          />
        ) : (
          show(i)
        ),
      }))}
    />
  );
}
