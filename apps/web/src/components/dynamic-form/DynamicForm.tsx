import { useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Controller, useForm, type FieldValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { compileForm, isVisible } from '@saf/schemas';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/saf/Field';
import { Banner } from '@/components/saf/Banner';
import { RichTextEditor } from '@/components/saf/RichText';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { FormSnapshot, SnapshotField } from './types';

type Answers = Record<string, unknown>;

const plainLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, '');
/** "Required" reads better as a sentence on candidate pages. */
const friendly = (field: SnapshotField, message: string) =>
  message !== 'Required'
    ? message
    : field.type === 'FILE' || field.type === 'IMAGE'
      ? `Upload your ${plainLabel(field.label)}.`
      : `${plainLabel(field.label)} is required.`;

/** Upload one file; the API returns its id. Public pages pass their own uploader (token based). */
export type Uploader = (file: File) => Promise<{ id: string; name: string }>;

function FileInput({
  id,
  field,
  value,
  onChange,
  upload,
  error,
}: {
  id: string;
  field: SnapshotField;
  value: string[] | undefined;
  onChange: (v: string[] | undefined) => void;
  upload?: Uploader;
  error?: string;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const max = field.config.maxFiles ?? 1;
  return (
    <div className="flex flex-col gap-2">
      <label
        className={cn(
          'flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed border-input px-4 py-5 text-center text-small text-muted-foreground hover:bg-muted',
          error && 'border-destructive',
        )}
      >
        <span>
          {busy
            ? 'Uploading…'
            : value?.length
              ? 'Replace file'
              : `Choose ${field.type === 'IMAGE' ? 'an image' : 'a file'}`}
        </span>
        <input
          type="file"
          className="sr-only"
          id={id}
          accept={field.config.accept?.join(',')}
          multiple={max > 1}
          disabled={busy || !upload}
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])].slice(0, max);
            if (!files.length || !upload) return;
            setBusy(true);
            setFailed(undefined);
            try {
              const done = await Promise.all(files.map(upload));
              setNames(done.map((d) => d.name));
              onChange(done.map((d) => d.id));
            } catch (err) {
              setFailed(err instanceof ApiError ? err.message : 'Upload failed. Try again.');
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {names.map((n) => (
        <span key={n} className="text-small">
          {n}
        </span>
      ))}
      {failed && (
        <span role="alert" className="text-caption text-destructive-text">
          {failed}
        </span>
      )}
    </div>
  );
}

function Control({
  field,
  value,
  onChange,
  register,
  upload,
  error,
  id,
}: {
  field: SnapshotField;
  value: unknown;
  onChange: (v: unknown) => void;
  register: () => object;
  upload?: Uploader;
  error?: string;
  id: string;
}) {
  const c = field.config;
  const a11y = { id, 'aria-invalid': Boolean(error) || undefined };
  switch (field.type) {
    case 'TEXTAREA':
      return <Textarea placeholder={c.placeholder} {...a11y} {...register()} />;
    case 'RICH_TEXT':
      return (
        <RichTextEditor
          id={id}
          label={field.label}
          value={value as string | undefined}
          onChange={onChange}
          invalid={Boolean(error)}
        />
      );
    case 'SELECT':
      return (
        <Select {...a11y} {...register()}>
          <option value="">Choose…</option>
          {c.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
    case 'RADIO':
      return (
        <div role="radiogroup" aria-label={field.label} className="flex flex-wrap gap-4">
          {c.options?.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-body">
              <input
                type="radio"
                className="size-4 accent-primary"
                checked={value === o.value}
                onChange={() => onChange(o.value)}
              />
              {o.label}
            </label>
          ))}
        </div>
      );
    case 'MULTISELECT': {
      const picked = (value as string[] | undefined) ?? [];
      return (
        <div className="flex flex-wrap gap-2">
          {c.options?.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={picked.includes(o.value)}
              onClick={() =>
                onChange(
                  picked.includes(o.value)
                    ? picked.filter((x) => x !== o.value)
                    : [...picked, o.value],
                )
              }
              className={cn(
                'h-8 rounded-full border px-3 text-small',
                picked.includes(o.value)
                  ? 'border-primary bg-accent text-accent-foreground'
                  : 'border-input bg-background hover:bg-muted',
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      );
    }
    case 'CHECKBOX':
      return (
        <label className="flex items-start gap-2 text-body">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-primary"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span>{c.help ?? field.label}</span>
        </label>
      );
    case 'RATING': {
      const scale = c.scale ?? 5;
      return (
        <div role="radiogroup" aria-label={field.label} className="flex gap-1.5">
          {Array.from({ length: scale }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              onClick={() => onChange(n)}
              className={cn(
                'size-9 rounded-md border text-body',
                value === n
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-background hover:bg-muted',
              )}
            >
              {n}
            </button>
          ))}
        </div>
      );
    }
    case 'FILE':
    case 'IMAGE':
      return (
        <FileInput
          id={id}
          field={field}
          value={value as string[] | undefined}
          onChange={onChange}
          upload={upload}
          error={error}
        />
      );
    case 'NUMBER':
      return (
        <Input
          type="number"
          inputMode="decimal"
          placeholder={c.placeholder}
          {...a11y}
          {...register()}
        />
      );
    case 'DATE':
      return <Input type="date" {...a11y} {...register()} />;
    case 'EMAIL':
      return (
        <Input
          type="email"
          autoComplete="email"
          placeholder={c.placeholder}
          {...a11y}
          {...register()}
        />
      );
    case 'PHONE':
      return (
        <Input
          type="tel"
          autoComplete="tel"
          placeholder={c.placeholder ?? '+8801XXXXXXXXX'}
          {...a11y}
          {...register()}
        />
      );
    case 'URL':
      return (
        <Input type="url" placeholder={c.placeholder ?? 'https://'} {...a11y} {...register()} />
      );
    case 'CURRENCY':
      return (
        <Input
          inputMode="decimal"
          placeholder={c.placeholder ?? '0.00'}
          {...a11y}
          {...register()}
        />
      );
    default:
      return <Input placeholder={c.placeholder} {...a11y} {...register()} />;
  }
}

/** The most steps the candidate ever sees. A longer form keeps all its sections, shared between the steps. */
export const MAX_STEPS = 4;

interface StepPart {
  key: string;
  title?: string;
  text?: string;
  nodes: React.ReactNode[];
  keys: string[];
}
interface Step extends StepPart {
  parts: StepPart[];
}

/** Sections in order → at most MAX_STEPS steps, as even as possible (6 sections → 2, 2, 1, 1). */
export function groupSteps(sections: StepPart[], max = MAX_STEPS): Step[] {
  const n = sections.length;
  const count = Math.min(n, max);
  const steps: Step[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const size = Math.floor(n / count) + (i < n % count ? 1 : 0);
    const parts = sections.slice(at, at + size);
    at += size;
    steps.push({
      key: parts.map((p) => p.key).join('+'),
      title: parts
        .map((p) => p.title)
        .filter(Boolean)
        .join(' & '),
      text: parts.length === 1 ? parts[0].text : undefined,
      nodes: parts.flatMap((p) => p.nodes),
      keys: parts.flatMap((p) => p.keys),
      parts,
    });
  }
  return steps;
}

/** Numbered progress: a row of steps on wide screens, "Step 2 of 5" with a bar on phones. */
function Stepper({ titles, current }: { titles: string[]; current: number }) {
  if (titles.length < 2) return null;
  return (
    <nav aria-label="Progress" className="mb-5">
      <p className="text-small font-medium text-muted-foreground sm:hidden">
        Step {current + 1} of {titles.length} ·{' '}
        <span className="text-foreground">{titles[current]}</span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted sm:hidden" aria-hidden>
        <div
          className="h-full rounded-full bg-primary transition-all duration-500"
          style={{ width: `${((current + 1) / titles.length) * 100}%` }}
        />
      </div>
      <ol className="hidden sm:flex">
        {titles.map((t, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li
              key={t + i}
              className="relative flex flex-1 flex-col items-center gap-2 px-1 text-center"
              aria-current={active ? 'step' : undefined}
            >
              {i < titles.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    'absolute left-1/2 top-[17px] h-0.5 w-full rounded-full transition-colors duration-500',
                    done ? 'bg-primary' : 'bg-border',
                  )}
                />
              )}
              <span
                className={cn(
                  'relative z-10 grid size-9 place-items-center rounded-full border-2 text-small font-semibold transition-colors',
                  done && 'border-primary bg-primary text-primary-foreground',
                  active &&
                    'border-primary bg-primary text-primary-foreground ring-4 ring-primary/15',
                  !done && !active && 'border-border bg-background text-muted-foreground',
                )}
              >
                {done ? <Check className="size-4" aria-label="Done" /> : i + 1}
              </span>
              <span
                className={cn(
                  'text-small leading-tight',
                  active ? 'font-semibold' : 'text-muted-foreground',
                )}
              >
                {t}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Renders any published form snapshot. Validation is the shared compiler (the API re-checks), `showIf` fields appear
 * and disappear live, and server `VALIDATION_FAILED` details are mapped back onto the fields.
 */
export function DynamicForm({
  snapshot,
  defaultValues,
  onSubmit,
  submitLabel = 'Submit',
  upload,
  disabled,
  cards,
  errorSummary,
  hideSubmit,
  steps,
}: {
  snapshot: FormSnapshot;
  defaultValues?: Answers;
  onSubmit: (answers: Answers) => Promise<unknown>;
  submitLabel?: string;
  upload?: Uploader;
  disabled?: boolean;
  /** Group the fields into one card per section (candidate pages) and mark required fields with * instead of marking optional ones. */
  cards?: boolean;
  /** After a failed submit, list every problem at the top ("Please fix 3 things before you send"). */
  errorSummary?: boolean;
  hideSubmit?: boolean;
  /** One step per section, with a progress bar and Back / Next (the candidate apply page). Needs `cards`. */
  steps?: boolean;
}) {
  const schema = useMemo(() => compileForm(snapshot), [snapshot]);
  const form = useForm<FieldValues>({
    resolver: zodResolver(schema as unknown as z.ZodType<FieldValues, FieldValues>),
    defaultValues: defaultValues ?? {},
    shouldUnregister: true,
  });
  const values = form.watch();
  const [step, setStep] = useState(0);
  const [attempted, setAttempted] = useState(false); // sending was tried from the last step
  const top = useRef<HTMLDivElement>(null);

  const submit = form.handleSubmit(async (data) => {
    try {
      await onSubmit(data);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_FAILED' && e.body.details?.length) {
        for (const [path, message] of Object.entries(e.fieldErrors()))
          form.setError(path, { message });
        goToFirstError();
      } else {
        form.setError('root', {
          message: e instanceof ApiError ? e.message : 'Something went wrong. Try again.',
        });
      }
    }
  });

  const problems =
    errorSummary && (form.formState.isSubmitted || attempted)
      ? snapshot.fields
          .filter((f) => f.type !== 'SECTION' && form.formState.errors[f.key]?.message)
          .map((f) => ({
            key: f.key,
            text: friendly(f, String(form.formState.errors[f.key]?.message)),
          }))
      : [];

  type Block = {
    key: string;
    title?: string;
    text?: string;
    nodes: React.ReactNode[];
    keys: string[];
  };
  const blocks: Block[] = [{ key: 'start', nodes: [], keys: [] }];
  for (const field of snapshot.fields) {
    if (!isVisible(field.config.showIf, values)) continue;
    if (field.type === 'SECTION') {
      blocks.push({
        key: field.key,
        title: field.label,
        text: field.config.text,
        nodes: [],
        keys: [],
      });
      continue;
    }
    const rawError = form.formState.errors[field.key]?.message as string | undefined;
    const error = rawError && cards ? friendly(field, rawError) : rawError;
    const optional =
      field.required || field.type === 'CHECKBOX' ? field.label : `${field.label} (optional)`;
    const label = cards ? (field.required ? `${field.label} *` : field.label) : optional;
    const register = () =>
      form.register(
        field.key,
        field.type === 'NUMBER'
          ? { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) }
          : { setValueAs: (v) => (v === '' ? undefined : v) },
      );
    blocks.at(-1)!.keys.push(field.key);
    blocks.at(-1)!.nodes.push(
      <Field
        key={field.key}
        inject={false}
        htmlFor={`f-${field.key}`}
        label={field.type === 'CHECKBOX' ? '' : label}
        hint={field.type === 'CHECKBOX' ? undefined : (field.config.help as string | undefined)}
        error={error}
      >
        <Controller
          name={field.key}
          control={form.control}
          render={({ field: f }) => (
            <Control
              id={`f-${field.key}`}
              field={field}
              value={f.value}
              onChange={f.onChange}
              register={register}
              upload={upload}
              error={error}
            />
          )}
        />
      </Field>,
    );
  }

  // ---- steps: one per section that has something to show --------------------------------------------------
  const stepBlocks = steps ? groupSteps(blocks.filter((b) => b.nodes.length)) : [];
  const last = Math.max(stepBlocks.length - 1, 0);
  const current = Math.min(step, last);
  const scrollTop = () => top.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  const next = async () => {
    if (!(await form.trigger(stepBlocks[current].keys))) return;
    setStep(current + 1);
    scrollTop();
  };
  function goToFirstError(errors: Record<string, unknown> = form.formState.errors) {
    const at = stepBlocks.findIndex((b) => b.keys.some((k) => errors[k]));
    if (at >= 0) {
      setStep(at);
      scrollTop();
    }
  }
  const onFormSubmit = (e: React.FormEvent) => {
    if (steps && current < last) {
      e.preventDefault();
      void next(); // Enter in a field moves on; it never sends half an application
      return;
    }
    setAttempted(true);
    return form.handleSubmit(
      async (data) => {
        try {
          await onSubmit(data);
        } catch (err) {
          if (
            err instanceof ApiError &&
            err.code === 'VALIDATION_FAILED' &&
            err.body.details?.length
          ) {
            const fieldErrors = err.fieldErrors();
            for (const [path, message] of Object.entries(fieldErrors))
              form.setError(path, { message });
            goToFirstError(fieldErrors);
          } else {
            form.setError('root', {
              message: err instanceof ApiError ? err.message : 'Something went wrong. Try again.',
            });
          }
        }
      },
      (errors) => goToFirstError(errors),
    )(e);
  };

  if (steps) {
    return (
      <form onSubmit={onFormSubmit} noValidate>
        <div ref={top} className="scroll-mt-4" />
        <Stepper titles={stepBlocks.map((b) => b.title ?? 'Details')} current={current} />
        {problems.length > 0 && (
          <Banner
            kind="red"
            className="mb-4"
            title={`Please fix ${problems.length} thing${problems.length === 1 ? '' : 's'} before you send`}
          >
            <ul className="mt-1 list-disc pl-5">
              {problems.map((p) => (
                <li key={p.key}>{p.text}</li>
              ))}
            </ul>
          </Banner>
        )}
        {stepBlocks.map((b, i) => (
          <section
            key={b.key}
            hidden={i !== current}
            data-step={b.key}
            className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm duration-300 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-3 sm:p-8"
          >
            {b.parts.length === 1 ? (
              <>
                {b.title && (
                  <header>
                    <h2 className="text-h2 font-semibold">{b.title}</h2>
                    {b.text && <p className="mt-1 text-body text-muted-foreground">{b.text}</p>}
                  </header>
                )}
                {b.nodes}
              </>
            ) : (
              // several sections share this step: each keeps its own heading
              b.parts.map((part, n) => (
                <div
                  key={part.key}
                  className={cn('flex flex-col gap-5', n > 0 && 'border-t border-border pt-5')}
                >
                  {part.title && (
                    <header>
                      <h2 className="text-lead font-semibold">{part.title}</h2>
                      {part.text && (
                        <p className="mt-1 text-body text-muted-foreground">{part.text}</p>
                      )}
                    </header>
                  )}
                  {part.nodes}
                </div>
              ))
            )}
          </section>
        ))}
        {form.formState.errors.root && (
          <Banner kind="red" className="mt-4">
            {form.formState.errors.root.message}
          </Banner>
        )}
        <div className="mt-5 flex items-center justify-between gap-3">
          {current > 0 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStep(current - 1);
                scrollTop();
              }}
            >
              Back
            </Button>
          ) : (
            <span />
          )}
          {current < last ? (
            <Button type="button" onClick={() => void next()}>
              Next
            </Button>
          ) : (
            !hideSubmit && (
              <Button type="submit" disabled={disabled || form.formState.isSubmitting}>
                {submitLabel}
              </Button>
            )
          )}
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {problems.length > 0 && (
        <Banner
          kind="red"
          title={`Please fix ${problems.length} thing${problems.length === 1 ? '' : 's'} before you send`}
        >
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p) => (
              <li key={p.key}>{p.text}</li>
            ))}
          </ul>
        </Banner>
      )}
      {blocks.map((b) => {
        const heading = b.title && (
          <>
            <h2 className={cards ? 'text-lead font-semibold' : 'text-lead font-semibold'}>
              {b.title}
            </h2>
            {b.text && <p className="text-body text-muted-foreground">{b.text}</p>}
          </>
        );
        if (!b.nodes.length && !b.title) return null;
        return cards ? (
          <section
            key={b.key}
            className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5"
          >
            {heading}
            {b.nodes}
          </section>
        ) : (
          <div key={b.key} className="flex flex-col gap-4">
            {b.title && (
              <div className="border-t border-border pt-4 first:border-0 first:pt-0">{heading}</div>
            )}
            {b.nodes}
          </div>
        );
      })}
      {form.formState.errors.root && (
        <Banner kind="red">{form.formState.errors.root.message}</Banner>
      )}
      {!hideSubmit && (
        <Button
          type="submit"
          size={cards ? 'mobile' : 'default'}
          disabled={disabled || form.formState.isSubmitting}
        >
          {submitLabel}
        </Button>
      )}
    </form>
  );
}
