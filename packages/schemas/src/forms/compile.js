import { z } from 'zod';

/**
 * One compiler for both sides: the web uses it for instant field errors, the API re-validates and is authoritative.
 * snapshot = { fields: [{ key, type, required, config, isSensitive, systemKey }] }
 * `showIf` lives in `config`: { field, equals | in | notEmpty }. Hidden fields are not validated and not stored.
 */

const TODAY_RE = /^today([+-]\d+)d$/;

/** 'YYYY-MM-DD' of today in Dhaka (UTC+6, no daylight saving). */
export const dhakaToday = (now = new Date()) =>
  new Date(now.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);

const resolveDate = (v, today) => {
  if (v === 'today') return today;
  const m = TODAY_RE.exec(v ?? '');
  if (!m) return v;
  return new Date(Date.parse(`${today}T00:00:00Z`) + Number(m[1]) * 86400000)
    .toISOString()
    .slice(0, 10);
};

const isRealDate = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const str = (c) => {
  let s = z.string().trim();
  if (c.minLength) s = s.min(c.minLength, `Use at least ${c.minLength} characters`);
  if (c.maxLength) s = s.max(c.maxLength, `Use at most ${c.maxLength} characters`);
  if (c.pattern) s = s.regex(new RegExp(c.pattern), c.patternMessage ?? 'Invalid format');
  return s;
};

/** Visible text of a formatted answer: an editor that was cleared still holds `<p></p>`, which is not an answer. */
export const richText = (html) =>
  String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Formatted text: the length limits count what a reader sees, not the markup. The API sanitises before storing. */
const rich = (c) =>
  z
    .string()
    .trim()
    .refine(
      (v) => !c.minLength || richText(v).length >= c.minLength,
      `Use at least ${c.minLength} characters`,
    )
    .refine(
      (v) => !c.maxLength || richText(v).length <= c.maxLength,
      `Use at most ${c.maxLength} characters`,
    );

const num = (c) => {
  let n = z.number({ error: 'Enter a number' });
  if (c.integer) n = n.int('Enter a whole number');
  if (c.min != null) n = n.min(c.min, `Must be at least ${c.min}`);
  if (c.max != null) n = n.max(c.max, `Must be at most ${c.max}`);
  return n;
};

const options = (c) => {
  const values = (c.options ?? []).map((o) => o.value);
  if (values.length === 0) throw new Error('A select field needs options');
  return z.enum(values, { error: 'Choose one of the options' });
};

const builders = {
  TEXT: str,
  TEXTAREA: str,
  RICH_TEXT: rich,
  EMAIL: () => z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  PHONE: () =>
    z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s-]/g, ''))
      .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use international format, e.g. +8801XXXXXXXXX')),
  NUMBER: num,
  CURRENCY: (c) =>
    z
      .string()
      .trim()
      .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount like 30000 or 30000.50')
      .refine(
        (v) => (c.min == null || Number(v) >= c.min) && (c.max == null || Number(v) <= c.max),
        'Amount is out of range',
      ),
  DATE: (c, today) =>
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
      .refine(isRealDate, 'Enter a real date')
      .refine(
        (v) => c.min == null || v >= resolveDate(c.min, today),
        `Date must be on or after ${c.min}`,
      )
      .refine(
        (v) => c.max == null || v <= resolveDate(c.max, today),
        `Date must be on or before ${c.max}`,
      ),
  SELECT: options,
  RADIO: options,
  MULTISELECT: (c) => {
    const values = z.array(options(c), { error: 'Choose from the options' });
    return values
      .min(c.minItems ?? 0, `Choose at least ${c.minItems}`)
      .max(
        c.maxItems ?? (c.options ?? []).length,
        `Choose at most ${c.maxItems ?? (c.options ?? []).length}`,
      );
  },
  CHECKBOX: (c) =>
    c.mustBeTrue
      ? z.literal(true, { error: 'You must tick this box' })
      : z.boolean({ error: 'Tick or untick' }),
  RATING: (c) =>
    z
      .number({ error: 'Give a rating' })
      .int()
      .min(1, 'Give a rating')
      .max(c.scale ?? 5, `Rating is 1 to ${c.scale ?? 5}`),
  FILE: (c) =>
    z
      .array(z.uuid('Upload the file again'), { error: 'Upload a file' })
      .min(1, 'Upload a file')
      .max(c.maxFiles ?? 1, `At most ${c.maxFiles ?? 1} file(s)`),
  IMAGE: (c) =>
    z
      .array(z.uuid('Upload the image again'), { error: 'Upload an image' })
      .min(1, 'Upload an image')
      .max(c.maxFiles ?? 1, `At most ${c.maxFiles ?? 1} image(s)`),
  URL: (c) =>
    z
      .url('Enter a full web address (https://…)')
      .refine(
        (v) => !c.hosts?.length || c.hosts.includes(new URL(v).hostname),
        `Address must be on: ${(c.hosts ?? []).join(', ')}`,
      ),
};

export const FIELD_TYPES = ['SECTION', ...Object.keys(builders)];

/** Zod schema for one field's value (throws on a broken config, e.g. SELECT without options). */
export function fieldSchema(field, today = dhakaToday()) {
  const build = builders[field.type];
  if (!build) throw new Error(`Unknown field type ${field.type}`);
  return build(field.config ?? {}, today);
}

const isEmpty = (v) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export function isVisible(showIf, data) {
  if (!showIf) return true;
  const v = data[showIf.field];
  if ('equals' in showIf) return v === showIf.equals;
  if ('in' in showIf) return showIf.in.includes(v);
  if (showIf.notEmpty) return !isEmpty(v);
  return true;
}

/** Fields that take a value (everything except SECTION). */
export const inputFields = (snapshot) => snapshot.fields.filter((f) => f.type !== 'SECTION');

/**
 * compileForm(snapshot) → a Zod schema over the answers object. Output contains only visible, normalised values.
 * `options.today` fixes "today" for date limits (tests, or the server's clock).
 */
export function compileForm(snapshot, { today = dhakaToday() } = {}) {
  const fields = inputFields(snapshot);
  const schemas = new Map(fields.map((f) => [f.key, fieldSchema(f, today)]));

  return z.record(z.string(), z.unknown()).transform((data, ctx) => {
    const out = {};
    const issue = (key, message) =>
      ctx.issues.push({ code: 'custom', message, input: data[key], path: [key] });

    for (const key of Object.keys(data)) if (!schemas.has(key)) issue(key, 'Unknown field');

    for (const f of fields) {
      if (!isVisible(f.config?.showIf, data)) continue; // hidden: not validated, not stored
      const raw = f.type === 'RICH_TEXT' && !richText(data[f.key]) ? '' : data[f.key];
      if (isEmpty(raw)) {
        if (f.required) issue(f.key, 'Required');
        continue;
      }
      const parsed = schemas.get(f.key).safeParse(raw);
      if (parsed.success) out[f.key] = parsed.data;
      else issue(f.key, parsed.error.issues[0].message);
    }
    return ctx.issues.length ? z.NEVER : out;
  });
}
