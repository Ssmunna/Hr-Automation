import { useMemo, useState } from 'react';
import { Controller, useForm, type FieldValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { compileForm, isVisible } from '@saf/schemas';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/saf/Field';
import { Banner } from '@/components/saf/Banner';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { FormSnapshot, SnapshotField } from './types';

type Answers = Record<string, unknown>;

/** Upload one file; the API returns its id. Public pages pass their own uploader (token based). */
export type Uploader = (file: File) => Promise<{ id: string; name: string }>;

function FileInput({
  field,
  value,
  onChange,
  upload,
  error,
}: {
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
          aria-label={field.label}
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
}: {
  snapshot: FormSnapshot;
  defaultValues?: Answers;
  onSubmit: (answers: Answers) => Promise<unknown>;
  submitLabel?: string;
  upload?: Uploader;
  disabled?: boolean;
}) {
  const schema = useMemo(() => compileForm(snapshot), [snapshot]);
  const form = useForm<FieldValues>({
    resolver: zodResolver(schema as unknown as z.ZodType<FieldValues, FieldValues>),
    defaultValues: defaultValues ?? {},
    shouldUnregister: true,
  });
  const values = form.watch();

  const submit = form.handleSubmit(async (data) => {
    try {
      await onSubmit(data);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_FAILED' && e.body.details?.length) {
        for (const [path, message] of Object.entries(e.fieldErrors()))
          form.setError(path, { message });
      } else {
        form.setError('root', {
          message: e instanceof ApiError ? e.message : 'Something went wrong. Try again.',
        });
      }
    }
  });

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {snapshot.fields.map((field) => {
        if (!isVisible(field.config.showIf, values)) return null;
        if (field.type === 'SECTION') {
          return (
            <div key={field.key} className="border-t border-border pt-4 first:border-0 first:pt-0">
              <h2 className="text-lead font-semibold">{field.label}</h2>
              {field.config.text && (
                <p className="text-body text-muted-foreground">{field.config.text}</p>
              )}
            </div>
          );
        }
        const error = form.formState.errors[field.key]?.message as string | undefined;
        const label =
          field.required || field.type === 'CHECKBOX' ? field.label : `${field.label} (optional)`;
        const register = () =>
          form.register(
            field.key,
            field.type === 'NUMBER'
              ? { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) }
              : { setValueAs: (v) => (v === '' ? undefined : v) },
          );
        return (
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
          </Field>
        );
      })}
      {form.formState.errors.root && (
        <Banner kind="red">{form.formState.errors.root.message}</Banner>
      )}
      <Button type="submit" disabled={disabled || form.formState.isSubmitting}>
        {submitLabel}
      </Button>
    </form>
  );
}
