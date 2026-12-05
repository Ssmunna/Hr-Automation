import { useState } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Banner } from '@/components/saf/Banner';
import { Field } from '@/components/saf/Field';
import { ApiError } from '@/lib/api';
import { errorMessage, patch, post } from '@/features/admin/hooks';
import type { FieldType } from '@/components/dynamic-form/types';

export interface EditorField {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  isSensitive: boolean;
  systemKey: string | null;
  position: number;
  config: Record<string, unknown> & {
    help?: string;
    options?: { value: string; label: string }[];
    showIf?: { field: string; equals?: unknown; in?: unknown[]; notEmpty?: boolean };
  };
}

export const TYPE_LABEL: Record<FieldType, string> = {
  SECTION: 'Section heading',
  TEXT: 'Short text',
  TEXTAREA: 'Long text',
  RICH_TEXT: 'Formatted text (bold, lists, links)',
  EMAIL: 'Email',
  PHONE: 'Phone',
  NUMBER: 'Number',
  CURRENCY: 'Amount (BDT)',
  DATE: 'Date',
  SELECT: 'Dropdown',
  MULTISELECT: 'Multiple choice',
  RADIO: 'Choose one',
  CHECKBOX: 'Checkbox',
  RATING: 'Rating',
  FILE: 'File upload',
  IMAGE: 'Image upload',
  URL: 'Link',
};
const WITH_OPTIONS: FieldType[] = ['SELECT', 'MULTISELECT', 'RADIO'];
const HAS_PLACEHOLDER: FieldType[] = [
  'TEXT',
  'TEXTAREA',
  'EMAIL',
  'PHONE',
  'NUMBER',
  'CURRENCY',
  'URL',
];
/** What a field can be turned into: everything a person types or picks (a section heading and a system field stay as they are). */
const CHANGEABLE = (Object.keys(TYPE_LABEL) as FieldType[]).filter((t) => t !== 'SECTION');
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 59);

/** Edit one field of the draft, or add a new one of the chosen type (design: Form editor with field drawer). */
export function FieldDrawer({
  versionId,
  field,
  newType,
  others,
  keyLocked,
  onClose,
  onSaved,
}: {
  versionId: string;
  field: EditorField | null;
  newType: FieldType | null;
  others: EditorField[];
  /** The key was published before: reports depend on it, so it cannot change. */
  keyLocked: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const system = Boolean(field?.systemKey);
  const [type, setType] = useState<FieldType>((field?.type ?? newType)!);
  // A key that went out in a published version keeps its type (reports would mix two meanings); a new field can pick freely.
  const typeLocked = system || (Boolean(field) && keyLocked);
  const [label, setLabel] = useState(field?.label ?? '');
  const [key, setKey] = useState(field?.key ?? '');
  const [keyTouched, setKeyTouched] = useState(Boolean(field));
  const [required, setRequired] = useState(field?.required ?? false);
  const [sensitive, setSensitive] = useState(field?.isSensitive ?? false);
  const [help, setHelp] = useState(field?.config.help ?? '');
  const [text, setText] = useState(String(field?.config.text ?? ''));
  const [optionsText, setOptionsText] = useState(
    (field?.config.options ?? [])
      .map((o) => (o.value === slug(o.label) ? o.label : `${o.value} | ${o.label}`))
      .join('\n'),
  );
  const [min, setMin] = useState(String(field?.config.min ?? ''));
  const [max, setMax] = useState(String(field?.config.max ?? ''));
  const [maxLength, setMaxLength] = useState(String(field?.config.maxLength ?? ''));
  const [minLength, setMinLength] = useState(String(field?.config.minLength ?? ''));
  const [placeholder, setPlaceholder] = useState(String(field?.config.placeholder ?? ''));
  const [scale, setScale] = useState(String(field?.config.scale ?? 5));
  const [accept, setAccept] = useState(((field?.config.accept as string[]) ?? []).join(', '));
  const [maxFiles, setMaxFiles] = useState(String(field?.config.maxFiles ?? 1));
  const cond = field?.config.showIf;
  const [condField, setCondField] = useState(cond?.field ?? '');
  const [condMode, setCondMode] = useState<'equals' | 'in' | 'notEmpty'>(
    cond ? ('equals' in cond ? 'equals' : 'in' in cond ? 'in' : 'notEmpty') : 'equals',
  );
  const [condValue, setCondValue] = useState(
    cond
      ? 'equals' in cond
        ? String(cond.equals)
        : 'in' in cond
          ? (cond.in ?? []).join(', ')
          : ''
      : '',
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const effectiveKey = keyTouched ? key : slug(label);

  function parseOptions() {
    return optionsText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [a, b] = l.includes('|') ? l.split('|').map((x) => x.trim()) : [slug(l), l];
        return { value: a || slug(b ?? ''), label: b || a };
      });
  }

  function buildConfig() {
    // Settings of the old type (options, limits…) must not follow the field to its new type.
    const kept = field && type === field.type ? field.config : { help: field?.config.help };
    const c: Record<string, unknown> = { ...kept };
    const set = (k: string, v: unknown) => (v === '' || v == null ? delete c[k] : (c[k] = v));
    set('help', help.trim());
    if (HAS_PLACEHOLDER.includes(type)) set('placeholder', placeholder.trim());
    if (type === 'SECTION') set('text', text.trim());
    if (WITH_OPTIONS.includes(type)) c.options = parseOptions();
    if (['NUMBER', 'CURRENCY'].includes(type)) {
      set('min', min === '' ? '' : Number(min));
      set('max', max === '' ? '' : Number(max));
    }
    if (['TEXT', 'TEXTAREA', 'RICH_TEXT'].includes(type)) {
      set('minLength', minLength === '' ? '' : Number(minLength));
      set('maxLength', maxLength === '' ? '' : Number(maxLength));
    }
    if (type === 'RATING') c.scale = Number(scale) || 5;
    if (['FILE', 'IMAGE'].includes(type)) {
      const list = accept
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      set('accept', list.length ? list : '');
      set('maxFiles', Number(maxFiles) || 1);
    }
    if (condField) {
      c.showIf =
        condMode === 'notEmpty'
          ? { field: condField, notEmpty: true }
          : condMode === 'in'
            ? {
                field: condField,
                in: condValue
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              }
            : { field: condField, equals: condValue };
    } else delete c.showIf;
    return c;
  }

  async function save() {
    setError('');
    if (!label.trim()) return setError('Give the field a label.');
    if (!effectiveKey || !/^[a-z][a-z0-9_]{1,59}$/.test(effectiveKey))
      return setError(
        'The key needs lower-case letters, digits and underscores, starting with a letter.',
      );
    if (WITH_OPTIONS.includes(type) && parseOptions().length < 1)
      return setError('Add at least one option.');
    setBusy(true);
    try {
      const body = {
        label: label.trim(),
        required: system ? true : required,
        isSensitive: sensitive,
        config: buildConfig(),
      };
      if (field)
        await patch(`/form-fields/${field.id}`, {
          ...body,
          ...(keyLocked || system ? {} : { key: effectiveKey }),
          ...(type !== field.type ? { type } : {}),
        });
      else await post(`/form-versions/${versionId}/fields`, { ...body, key: effectiveKey, type });
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const sources = others.filter((o) => o.id !== field?.id && o.type !== 'SECTION');
  return (
    <SheetContent aria-describedby={undefined}>
      <div>
        <DialogTitle>{field ? 'Edit field' : 'New field'}</DialogTitle>
        <DialogDescription>
          {system ? (
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3.5" aria-hidden /> System field {field?.systemKey}: it can be
              renamed and moved, not removed.
            </span>
          ) : (
            TYPE_LABEL[type]
          )}
        </DialogDescription>
      </div>
      {error && <Banner kind="red">{error}</Banner>}
      <div className="flex flex-1 flex-col gap-4">
        {type !== 'SECTION' && (
          <Field
            label="Input type"
            hint={
              typeLocked && field
                ? system
                  ? 'The type of a system field cannot change.'
                  : 'This field was published, so its type is fixed. To collect it differently, add a new field.'
                : 'How the person answers: a short line, a long box, a number, a dropdown, a file…'
            }
          >
            <Select
              value={type}
              disabled={typeLocked && Boolean(field)}
              onChange={(e) => setType(e.target.value as FieldType)}
            >
              {CHANGEABLE.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Label">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field
          label="Key"
          hint={
            keyLocked || system
              ? 'Published keys cannot change: reports depend on them.'
              : 'Made from the label. Fixed after the first publish.'
          }
        >
          <Input
            className="font-mono"
            value={effectiveKey}
            disabled={keyLocked || system}
            onChange={(e) => {
              setKey(e.target.value);
              setKeyTouched(true);
            }}
          />
        </Field>
        <Field label="Help text">
          <Input value={help} onChange={(e) => setHelp(e.target.value)} />
        </Field>
        {type === 'SECTION' && (
          <Field label="Text under the heading">
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        )}
        {type !== 'SECTION' && (
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-body">
              <input
                type="checkbox"
                checked={system ? true : required}
                disabled={system}
                onChange={(e) => setRequired(e.target.checked)}
              />
              Required
            </label>
            <label className="flex items-center gap-2 text-body">
              <input
                type="checkbox"
                checked={sensitive}
                onChange={(e) => setSensitive(e.target.checked)}
              />
              Sensitive
            </label>
          </div>
        )}
        {WITH_OPTIONS.includes(type) && (
          <Field label="Options" hint="One per line. Use value | label to set the stored value.">
            <Textarea
              rows={5}
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
            />
          </Field>
        )}
        {['NUMBER', 'CURRENCY'].includes(type) && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Minimum">
              <Input type="number" value={min} onChange={(e) => setMin(e.target.value)} />
            </Field>
            <Field label="Maximum">
              <Input type="number" value={max} onChange={(e) => setMax(e.target.value)} />
            </Field>
          </div>
        )}
        {HAS_PLACEHOLDER.includes(type) && (
          <Field label="Placeholder" hint="Faint example text shown inside the empty box.">
            <Input value={placeholder} onChange={(e) => setPlaceholder(e.target.value)} />
          </Field>
        )}
        {['TEXT', 'TEXTAREA', 'RICH_TEXT'].includes(type) && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shortest answer (characters)">
              <Input
                type="number"
                value={minLength}
                onChange={(e) => setMinLength(e.target.value)}
              />
            </Field>
            <Field label="Longest answer (characters)">
              <Input
                type="number"
                value={maxLength}
                onChange={(e) => setMaxLength(e.target.value)}
              />
            </Field>
          </div>
        )}
        {type === 'RATING' && (
          <Field label="Scale (1 to …)">
            <Input
              type="number"
              min={2}
              max={10}
              value={scale}
              onChange={(e) => setScale(e.target.value)}
            />
          </Field>
        )}
        {['FILE', 'IMAGE'].includes(type) && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Allowed types" hint="e.g. application/pdf, image/png">
              <Input value={accept} onChange={(e) => setAccept(e.target.value)} />
            </Field>
            <Field label="Most files">
              <Input
                type="number"
                min={1}
                value={maxFiles}
                onChange={(e) => setMaxFiles(e.target.value)}
              />
            </Field>
          </div>
        )}
        {type !== 'SECTION' && !system && (
          <fieldset className="grid gap-2 rounded-md border border-border p-3">
            <legend className="px-1 text-small font-medium">Show only if</legend>
            <Select
              aria-label="Show only if field"
              value={condField}
              onChange={(e) => setCondField(e.target.value)}
            >
              <option value="">Always show</option>
              {sources.map((o) => (
                <option key={o.id} value={o.key}>
                  {o.label}
                </option>
              ))}
            </Select>
            {condField && (
              <div className="grid grid-cols-2 gap-2">
                <Select
                  aria-label="Condition"
                  value={condMode}
                  onChange={(e) => setCondMode(e.target.value as typeof condMode)}
                >
                  <option value="equals">equals</option>
                  <option value="in">is one of</option>
                  <option value="notEmpty">is not empty</option>
                </Select>
                {condMode !== 'notEmpty' && (
                  <Input
                    aria-label="Condition value"
                    value={condValue}
                    onChange={(e) => setCondValue(e.target.value)}
                    placeholder={condMode === 'in' ? 'a, b, c' : 'value'}
                  />
                )}
              </div>
            )}
          </fieldset>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy} onClick={save}>
          Save field
        </Button>
      </div>
    </SheetContent>
  );
}
