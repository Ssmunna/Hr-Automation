# D1 · P1 · 07 Dynamic Form Builder

Used by: circular form (D1), application form (D1), interview feedback and tech review (D1), enrollment (D2), CEO offer form (D2, fixed core + extra fields), later any form HR adds.

## 1. Model

```
form_definitions (key, purpose, department?)    one per form, e.g. application.default
  └─ form_versions (version, status, snapshot)  DRAFT → PUBLISHED → ARCHIVED; one PUBLISHED, one DRAFT max
       └─ form_fields (key, type, required, position, config, is_sensitive, system_key)
form_submissions (version_id, subject, answers, answers_enc, revision)
```

- **Editing** always happens on the DRAFT version. "Edit form" creates a draft by copying the published version's fields, if no draft exists.
- **Publishing** validates the draft, compiles `snapshot`, sets the old PUBLISHED version to ARCHIVED and the draft to PUBLISHED, all in one transaction. Triggers freeze it afterwards.
- **Old submissions** keep `version_id`, so they render with the fields and labels the person actually saw.
- **Field keys are stable.** A field renamed in the UI keeps its key, which is what keeps cross-version reports valid. Removing a field and adding a new one with the same key is blocked if the type changes (e.g. NUMBER → TEXT), so `answers->>'key'` always means one thing.
- **System fields** (`system_key`, e.g. `candidate.email`) map to real columns. They can be relabelled and reordered but not removed or made optional, and their type is fixed.
- **Department variants:** `application.engineering` overrides `application.default` when a circular's department matches. A circular can also choose a specific form.

## 2. Field types and config

| Type | Value stored | Config keys |
|---|---|---|
| `SECTION` | — | `text` (heading/help) |
| `TEXT`, `TEXTAREA` | string | `minLength`, `maxLength`, `pattern`, `patternMessage`, `placeholder` |
| `EMAIL` | string (lower-cased) | — |
| `PHONE` | string, E.164 (`+8801…`) | `defaultCountry: "BD"` |
| `NUMBER` | number | `min`, `max`, `integer` |
| `CURRENCY` | string decimal `"30000.00"` | `min`, `max` |
| `DATE` | `YYYY-MM-DD` | `min`, `max` (absolute or `"today"`, `"today+30d"`) |
| `SELECT`, `RADIO` | string (option value) | `options: [{value,label}]` |
| `MULTISELECT` | string[] | `options`, `minItems`, `maxItems` |
| `CHECKBOX` | boolean | `mustBeTrue` (consent boxes) |
| `RATING` | integer | `scale` (default 5), `labels` |
| `FILE`, `IMAGE` | file id(s) (uuid) | `accept` (mime list), `maxSizeMb` (≤ 20), `maxFiles` |
| `URL` | string | `hosts` (optional allow-list) |

Every field also has `label`, `help`, `required`, `isSensitive` and an optional `showIf: { field, equals | in | notEmpty }`. Hidden fields are not validated and are dropped from the stored answers. Only simple conditions are allowed: no expressions and no cross-field arithmetic, which keeps validation predictable.

## 3. One compiler, both sides (`packages/schemas/src/forms/compile.js`)

```js
import { z } from 'zod';

const base = {
  TEXT: (c) => str(c), TEXTAREA: (c) => str(c),
  EMAIL: () => z.string().trim().toLowerCase().email(),
  PHONE: () => z.string().trim().regex(/^\+[1-9]\d{7,14}$/, 'Use international format, e.g. +8801XXXXXXXXX'),
  NUMBER: (c) => num(c),
  CURRENCY: (c) => z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).refine((v) => inRange(Number(v), c)),
  DATE: (c) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => dateInRange(v, c)),
  SELECT: (c) => z.enum(c.options.map((o) => o.value)),
  RADIO: (c) => z.enum(c.options.map((o) => o.value)),
  MULTISELECT: (c) => z.array(z.enum(c.options.map((o) => o.value)))
    .min(c.minItems ?? 0).max(c.maxItems ?? c.options.length),
  CHECKBOX: (c) => (c.mustBeTrue ? z.literal(true) : z.boolean()),
  RATING: (c) => z.number().int().min(1).max(c.scale ?? 5),
  FILE: (c) => z.array(z.uuid()).min(1).max(c.maxFiles ?? 1),
  IMAGE: (c) => z.array(z.uuid()).min(1).max(c.maxFiles ?? 1),
  URL: () => z.url(),
};

/** snapshot = { fields: [{ key, type, required, config, showIf, isSensitive }] } */
export function compileForm(snapshot) {
  const shape = {};
  for (const f of snapshot.fields) {
    if (f.type === 'SECTION') continue;
    const s = base[f.type](f.config ?? {});
    const alwaysRequired = f.required && !f.showIf;   // conditional fields are checked below
    shape[f.key] = alwaysRequired ? s : s.optional().or(z.literal('').transform(() => undefined));
  }
  return z.object(shape).strict()
    .superRefine((data, ctx) => {
      for (const f of snapshot.fields) {
        if (f.required && f.showIf && isVisible(f.showIf, data) && data[f.key] == null) {
          ctx.addIssue({ code: 'custom', path: [f.key], message: 'Required' });
        }
      }
    })
    .transform((data) => {
      const out = { ...data };
      for (const f of snapshot.fields) {
        if (f.showIf && !isVisible(f.showIf, data)) delete out[f.key];   // hidden → not stored
      }
      return out;
    });
}
```

(The shape is illustrative. The real file has `str`, `num`, `inRange`, `dateInRange`, `isVisible`, plus unit tests per type.) Required-if-visible fields are compiled as optional and enforced in `superRefine`, so hidden required fields never block submission.

- **Web:** `useForm({ resolver: zodResolver(compileForm(snapshot)) })` gives instant field errors.
- **API:** `compileForm(version.snapshot).parse(body.answers)`. The server re-validates and is authoritative. The compiled schema is cached in memory per `snapshot_hash`.
- **Server-only checks** run after Zod: that file ids exist, belong to this upload token, and have an allowed MIME type detected from the bytes; and uniqueness of system fields (one application per email per circular).

## 4. Submit and edit flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as api
  participant DB as Postgres
  B->>A: GET form (by token or circular) → snapshot
  B->>A: POST /public/files (each upload) → file ids
  B->>A: POST submission { versionId, answers }
  A->>A: compileForm(snapshot).parse(answers) + server checks
  A->>A: split: sensitive keys → encrypt → answers_enc; rest → answers; system keys → domain columns
  A->>DB: BEGIN insert submission + files links + domain rows + audit + outbox COMMIT
```

Editing ("every form must be fully editable"):
- Staff with the module's edit permission can edit a submission. The edit is validated against **the submission's own version**, `revision` is bumped, and `audit_logs` stores before and after (sensitive values masked).
- Candidates can edit their application through their status link until sorting starts. Employees can edit their enrollment until HR locks it.
- To move an old submission to a newer version, use the explicit "Re-collect" action. It sends the person a new link; the system never silently migrates answers.

## 5. Admin UI (D1 · Phase 5)

| Screen | Does |
|---|---|
| Form list | Forms by purpose and department; published version number; draft indicator |
| Form editor | Field list with **Add / Edit / Move up / Move down / Remove**. Edit drawer per field (type, label, key (auto from label, editable until first publish), required, help, options, limits, sensitive, show-if). System fields show a lock icon |
| Preview | Renders the draft with the real `DynamicForm` component and validates sample input |
| Publish | Change note required; shows a diff against the published version (fields added, removed, changed) |
| Version history | Read-only view of each version; "Restore as draft" |

Drag-and-drop reordering, field duplication and form templates are deferred until after D2.

## 6. Renderer (`components/dynamic-form/`)

- `DynamicForm({ snapshot, defaultValues, onSubmit, mode: 'edit' | 'readonly' })` handles every field type, `showIf`, file uploads with progress, and mapping of server errors.
- `ReadOnlySubmission({ snapshot, answers })` is used in application detail, enrollment review and the audit drawer. It shows the labels of that version, even if those fields were later removed.
- Phone-first layout for candidate pages; values are never shown as raw JSON.

## 7. Tests

See [13](13-test-cases.md) FB-01 … FB-10: every field type valid/invalid, `showIf` hide/require, version pinning, frozen published versions, sensitive split, system field protection, type-change-on-same-key rejection, web/API parity (the same fixtures run against both).
