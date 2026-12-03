# D1 · P2 · 06 API: Circular & Intake

Conventions, error format and codes: [P1/04 §4](../phase-1-foundation/04-backend-structure.md). All staff routes are under `/api/v1`, need a session, and check the permission shown. "D" = department-scoped and "A" = assignment-scoped, as in [P1/02](../phase-1-foundation/02-roles-permissions.md). Zod schemas live in `packages/schemas/src/hiring/` and are shared with the web app.

## 1. Circulars (`circulars` module)

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /circulars` | `circular.view` (D) | `status, departmentId, q, page, pageSize, sort` | list: id, code, title, department, isTechRole, workMode, employmentType, applicationsCount, deadline, status | — |
| `POST /circulars` | `circular.create` (D) | `{ versionId, answers }` (circular form) | 201 circular (DRAFT) | `VALIDATION_FAILED`, `FORBIDDEN` (dept) |
| `GET /circulars/:id` | `circular.view` (D) | — | circular + snapshot + answers + counts by status + allowed actions | `NOT_FOUND` |
| `PATCH /circulars/:id` | creator (DRAFT/RETURNED) · HR (any but CLOSED) | `{ answers, version }` | circular | `CONFLICT` (version), `INVALID_STATE`, `FIELD_LOCKED` (dept/form/tech after first application, as `INVALID_STATE` details) |
| `DELETE /circulars/:id` | creator, DRAFT never submitted | — | 204 | `INVALID_STATE` |
| `POST /circulars/:id/submit` | creator · HR | — | circular | `INVALID_STATE` |
| `POST /circulars/:id/approve` | `circular.approve` | `{ version }` (Idempotency-Key) | circular (PUBLISHED) | `INVALID_STATE` |
| `POST /circulars/:id/return` | `circular.approve` | `{ comment (5–1000) }` | circular | `INVALID_STATE` |
| `POST /circulars/:id/close` | `circular.close` (HR all, supervisor D) | `{ reason? }` | circular | `INVALID_STATE` |
| `POST /circulars/:id/reopen` | HR | `{ deadline, reason }` | circular | `INVALID_STATE`, `VALIDATION_FAILED` (deadline ≤ today) |
| `GET /circulars/:id/share-text` | `circular.view` | `channel=facebook\|linkedin\|bdjobs` | `{ text, url }` | `INVALID_STATE` (not published) |
| `GET /circulars/:id/pipeline` | `application.view` (D) | — | `[{ status, count }]` | — |

## 2. Public (no session, rate-limited, `/api/v1/public`)

| Method · path | Body / query | Returns | Errors |
|---|---|---|---|
| `GET /public/jobs` | `q, departmentId` | open circulars: slug, title, department, workMode, employmentType, deadline | — |
| `GET /public/jobs/:slug` | — | job page data: columns + rendered answers (qualifications/responsibilities as arrays) + `isOpen` | `NOT_FOUND` |
| `GET /public/jobs/:slug/application-form` | — | `{ versionId, snapshot, uploadToken }` | `INVALID_STATE` (closed) |
| `POST /public/files` | multipart `file`, header `X-Upload-Token` | `{ fileId, name, size, mimeType }` | `VALIDATION_FAILED` (type/size), `TOKEN_INVALID` |
| `POST /public/jobs/:slug/applications` | `{ versionId, answers }` + `X-Upload-Token` | 201 `{ statusUrl }` | `VALIDATION_FAILED`, `INVALID_STATE` (closed), `CONFLICT` + `reason: ALREADY_APPLIED`, `RATE_LIMITED` |
| `GET /public/apply/:token` | — | lead apply data: prefill (name, email), CV file, circular or open-circular list, form snapshot, uploadToken | `TOKEN_INVALID` |
| `POST /public/apply/:token` | `{ circularSlug?, versionId, answers }` | 201 `{ statusUrl }` | as above + `TOKEN_INVALID` |
| `GET /public/status/:token` | — | `{ circularTitle, step, stepLabel, canEdit, message }` (no internal data) | `TOKEN_INVALID` |
| `GET /public/status/:token/application` | — | snapshot + answers (sensitive values masked) when `canEdit` | `TOKEN_INVALID`, `INVALID_STATE` |
| `PUT /public/status/:token/application` | `{ answers, revision }` | 200 | `INVALID_STATE` (editing closed), `CONFLICT` (revision) |

`step` values: `APPLIED → REVIEW → INTERVIEW → FINAL_INTERVIEW → DECISION`. They map from the status, except that REJECTED shows `REVIEW` with no message until the rejection notification is SENT.

## 3. Applications (`applications` module)

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /applications/tree` | `application.view` (D/A) | — | departments → circulars → count (visible rows only) |
| `GET /applications` | `application.view` (D/A) | `circularId, status[], q, source, sorterId, a.<fieldKey>=<v>` (equality), `a.<fieldKey>.gte/.lte` (number/date), `page, pageSize, sort` | list rows + `meta` + `counts` by status for the current filter minus status |
| `GET /applications/filters?circularId=` | `application.view` | — | filterable fields of that circular's form: key, label, type, options |
| `GET /applications/:id` | `application.view` (D/A) | — | header, candidate (NID masked), answers + snapshot, CV link, flags (same NID), allowed actions |
| `GET /applications/:id/history` | `application.view` | — | status history + audit entries (keyset) |
| `GET /applications/:id/messages` | `application.view` (HR, CEO) | — | notifications for this candidate + application |
| `POST /applications/:id/nid/reveal` | HR | `{ reason }` | `{ nid }` (audited) |
| `POST /applications/hold` | HR; supervisor (D) | `{ ids[] (≤100), reason }` | `{ updated[], skipped[{id, reason}] }` (bulk; per-row state check) |
| `POST /applications/:id/release-hold` | HR; supervisor (D) | `{ reason? }` | application |
| `POST /applications/:id/withdraw` | HR | `{ reason }` | application (open reminders/actions cancelled, invitation revoked) |
| `POST /applications/export` | HR, CEO | same filters as list | 202 `{ exportId }` → `export.ready` notification |

**Field-filter whitelist:** keys must exist in the circular's current published version, be non-sensitive, and have a filterable type. Anything else → `VALIDATION_FAILED`. This keeps arbitrary JSON paths out of SQL.

## 4. Leads (`leads` module)

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /leads` | `lead.view` | `status, circularId, q, page` | rows: from, subject, received, hasCv, circular, status |
| `GET /leads/:id` | `lead.view` | — | lead + snippet + attachment links + linked application |
| `PATCH /leads/:id` | HR | `{ circularId }` | lead |
| `POST /leads/:id/send-apply-link` | HR | `{ email, name? }` | lead (AUTO_REPLIED) |
| `POST /leads/:id/ignore` | HR | `{ reason }` | lead |

## 5. Saved views (`saved-views` module)

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `GET /saved-views?page=applications` | any staff | — | own views |
| `POST /saved-views` | any staff | `{ pageKey, name, filters, isDefault? }` | view (`CONFLICT` on duplicate name) |
| `PATCH /saved-views/:id` | owner | `{ name?, filters?, isDefault? }` | view |
| `DELETE /saved-views/:id` | owner | — | 204 |

## 6. Shared Zod (excerpt)

```js
// packages/schemas/src/hiring/applications.js
export const ApplicationStatus = z.enum(['APPLIED','ON_HOLD','SHORTLIST_PENDING','INTERVIEW_INVITED','INTERVIEW_BOOKED',
  'INTERVIEWED','CEO_CHOICE_PENDING','FINAL_INVITED','FINAL_BOOKED','CEO_DECISION_PENDING','SELECTED','REJECTED','WITHDRAWN']);

export const Reason = z.string().trim().min(5, 'At least 5 characters').max(1000);

export const ListApplicationsQuery = z.object({
  circularId: z.uuid().optional(),
  status: z.union([ApplicationStatus, z.array(ApplicationStatus)]).optional(),
  q: z.string().trim().min(2).max(100).optional(),
  source: z.enum(['WEB_FORM', 'EMAIL']).optional(),
  sorterId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().refine((n) => [10, 25, 50].includes(n)).default(10),
  sort: z.enum(['-appliedAt', 'appliedAt', '-expectedSalary', 'expectedSalary', 'name']).default('-appliedAt'),
}).catchall(z.string());   // a.<key> filters, validated against the form in the service

export const HoldBody = z.object({ ids: z.array(z.uuid()).min(1).max(100), reason: Reason });
```
