# D1 · P1 · 04 Backend Structure, Conventions, D1 Modules

## 1. Repository

```
saf/
  apps/
    api/                     Express 5, plain JavaScript (ESM)
    web/                     React + TypeScript (see 05)
  packages/
    schemas/                 Zod schemas (JS) + generated .d.ts; form compiler
  scripts/                   deploy.sh, backup.sh, restore.sh
  ecosystem.config.cjs       PM2 apps
  pnpm-workspace.yaml
  .github/workflows/ci.yml
```

## 2. API folder structure

```
apps/api/
  prisma/
    schema/                  base.prisma, core.prisma (D1), hiring.prisma (D1), onboarding.prisma (D2), payroll.prisma (D2), disbursement.prisma (D2)
    schema/migrations/       (Prisma puts them inside the schema folder) generated + hand-written SQL (partial/GIN indexes, triggers)
    seed/                    roles.js, permissions.js, events.js, templates/*.hbs, forms/*.json, settings.js, holidays.js, demo/ (sample data)
  src/
    app.js                   builds the Express app (no listen) — used by tests
    server.js                HTTP entry (PM2 saf-api)
    worker.js                queue entry (PM2 saf-worker)
    config/
      env.js                 process.env parsed with Zod; app exits on invalid config
    lib/
      prisma.js  redis.js  logger.js  errors.js  crypto.js  time.js  money.js  pagination.js  storage.js
    middleware/
      requestId.js  session.js  requirePermission.js  validate.js  rateLimit.js  errorHandler.js  notFound.js
    queue/
      queues.js              queue names + default job options
      registry.js            collects processors from modules; worker.js starts them
      schedules.js           repeatable jobs (cron) built from settings
    integrations/
      gmail/  whatsapp/  telegram/  tracker/
    modules/
      auth/  users/  roles/  departments/  settings/  holidays/  audit/  files/
      forms/  templates/  notifications/  reminders/  scheduler/  outbox/  integrations-admin/  health/
      (D1+) circulars/  applications/  leads/  shortlists/  interviews/  selections/ …
    routes.js                mounts every module router under /api/v1
  test/
    helpers/                 db reset, factories, login helper
```

### Module anatomy

Every module has the same files. Leave out a file only when the module has nothing for it.

| File | Contains | Rules |
|---|---|---|
| `x.routes.js` | Router: path → middleware → controller | No logic |
| `x.controller.js` | Reads `req`, calls one service function, sends the response | No Prisma, no business rules |
| `x.service.js` | Business logic, transactions, audit, outbox, state changes | No `req`/`res`. May call other modules' **services**, never their tables |
| `x.schemas.js` | Re-exports shared Zod schemas from `@saf/schemas`; adds server-only ones (e.g. query filters) | Zod only, no DTO classes |
| `x.policy.js` | Permission and scope helpers for this module | Pure functions where possible |
| `x.events.js` | Event keys this module emits, with their variable schemas | Registered at boot |
| `x.jobs.js` | BullMQ processors for this module | Idempotent; re-load state from DB |
| `x.repo.js` (optional) | Complex reads (reporting SQL, `$queryRaw`) | Only when a query is too large for the service |
| `index.js` | `{ router, jobs, events }` | Read by `routes.js` and `queue/registry.js` |
| `__tests__/` | Unit tests (service with mocked repo) and integration tests (Supertest + test DB) | — |

## 3. Example module skeleton (`departments`)

`packages/schemas/src/departments.js`
```js
import { z } from 'zod';

export const departmentCreateSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,20}$/),
  name: z.string().trim().min(2).max(120),
});
export const departmentUpdateSchema = departmentCreateSchema.partial().extend({
  isActive: z.boolean().optional(),
});
```

`apps/api/src/modules/departments/departments.routes.js`
```js
import { Router } from 'express';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import { departmentCreateSchema, departmentUpdateSchema, idParam } from './departments.schemas.js';
import * as controller from './departments.controller.js';

export const router = Router();

router.get('/', controller.list);
router.post('/', requirePermission('department.manage'), validate({ body: departmentCreateSchema }), controller.create);
router.patch('/:id', requirePermission('department.manage'), validate({ params: idParam, body: departmentUpdateSchema }), controller.update);
router.delete('/:id', requirePermission('department.manage'), validate({ params: idParam }), controller.remove);
```

`departments.controller.js`
```js
import * as service from './departments.service.js';

export async function list(req, res) {
  res.json({ data: await service.list() });
}

export async function create(req, res) {
  res.status(201).json({ data: await service.create(req.ctx, req.valid.body) });
}

export async function update(req, res) {
  res.json({ data: await service.update(req.ctx, req.valid.params.id, req.valid.body) });
}

export async function remove(req, res) {
  await service.softDelete(req.ctx, req.valid.params.id);
  res.status(204).end();
}
```

`departments.service.js`
```js
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

export function list() {
  return prisma.department.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } });
}

export async function create(ctx, input) {
  return prisma.$transaction(async (tx) => {
    const exists = await tx.department.findUnique({ where: { code: input.code } });
    if (exists) throw new AppError('CONFLICT', `Department code ${input.code} already exists`);
    const dept = await tx.department.create({ data: input });
    await audit(tx, ctx, { action: 'department.create', entityType: 'Department', entityId: dept.id, after: dept });
    return dept;
  });
}

export async function update(ctx, id, input) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.department.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new AppError('NOT_FOUND', 'Department not found');
    const after = await tx.department.update({ where: { id }, data: input });
    await audit(tx, ctx, { action: 'department.update', entityType: 'Department', entityId: id, before, after });
    return after;
  });
}

export async function softDelete(ctx, id) {
  // Refuses while open circulars or active employees reference the department (checked from D1 on).
  return update(ctx, id, { isActive: false, deletedAt: new Date() });
}
```

`req.ctx` is set by the session middleware: `{ userId, permissions, deptScopes, onBehalfOfUserId, requestId, ip }`. Services receive it explicitly so audit and policy never read globals.

### Shared middleware

```js
// middleware/validate.js
export const validate = (shapes) => (req, _res, next) => {
  req.valid = {};
  for (const part of ['params', 'query', 'body']) {
    if (!shapes[part]) continue;
    const r = shapes[part].safeParse(req[part]);
    if (!r.success) return next(AppError.fromZod(r.error));
    req.valid[part] = r.data;
  }
  next();
};
```

Express 5 forwards rejected promises from async handlers to `errorHandler`, so controllers need no try/catch.

## 4. REST conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1`; public candidate endpoints under `/api/v1/public/*`; provider webhooks under `/webhooks/*` |
| Resources | Plural nouns, kebab-case: `/circulars/:id/assignments` |
| State changes | Explicit action sub-resources, not PATCHing a status: `POST /shortlists/:id/approve`, `POST /applications/:id/decision` |
| IDs | UUID v7 strings for business records; integers for small config tables |
| Success body | `{ "data": … }`; lists add `"meta": { "page", "pageSize", "total" }` |
| Pagination | `?page=1&pageSize=25` (max 100); keyset (`?after=<id>`) for audit and notification feeds |
| Filtering / sorting | `?status=SHORTLISTED&departmentId=3&sort=-appliedAt` (whitelisted per endpoint) |
| Dates | ISO 8601 with offset in responses; date-only fields as `YYYY-MM-DD` |
| Money | Strings with 2 decimals (`"30000.00"`) to avoid float errors in JS |
| Idempotency | Critical POSTs (decision, approve, release) accept `Idempotency-Key`; repeats return the first result |
| Concurrency | Editable records carry `version`; updates send it and get `409 CONFLICT` if stale |

### Error format

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields are invalid",
    "details": [{ "path": "body.email", "message": "Invalid email" }],
    "requestId": "01J…"
  }
}
```

| Code | HTTP | When |
|---|---|---|
| `VALIDATION_FAILED` | 400 | Zod failure |
| `UNAUTHENTICATED` | 401 | No or expired session |
| `FORBIDDEN` | 403 | Permission or scope check failed |
| `NOT_FOUND` | 404 | Missing or not visible to this user (never reveals existence) |
| `CONFLICT` | 409 | Unique clash, stale `version`, slot already taken |
| `INVALID_STATE` | 409 | Transition not allowed (e.g. approve an already approved run) |
| `TOKEN_INVALID` | 410 | Candidate link expired, used or revoked |
| `RATE_LIMITED` | 429 | Too many requests |
| `INTEGRATION_FAILED` | 502 | Provider error surfaced to an admin "test" action |
| `INTERNAL` | 500 | Anything else (logged with requestId; message is generic) |

## 5. D1 modules

| Module | Purpose | Screens | Main API | Queues / events |
|---|---|---|---|---|
| `auth` | Login, logout, session, invite acceptance, password reset, `me` | Login, Set password, Forgot password | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password/forgot`, `POST /auth/password/reset`, `POST /auth/invite/accept` | events `auth.invited`, `auth.password_reset_requested` |
| `users` | Staff accounts, status, role assignment | Users list, User detail (roles by department) | `GET/POST /users`, `PATCH /users/:id`, `POST /users/:id/roles`, `DELETE /users/:id/roles/:userRoleId`, `POST /users/:id/disable` | invalidates permission cache |
| `roles` | Roles and their permissions | Roles & permissions | `GET /roles`, `PUT /roles/:id/permissions` | — |
| `delegations` | CEO delegation (Q44) | My delegations (CEO) | `GET/POST /delegations`, `POST /delegations/:id/revoke` | event `delegation.created` |
| `departments` | Department list | Departments | as above | — |
| `settings` | Typed key/value settings | Settings (grouped: hiring, delays, reminders, payroll, bank, channels) | `GET /settings`, `PATCH /settings/:key` | reschedules repeatable jobs on change |
| `holidays` | Holiday calendar, weekend days | Holidays | `GET/POST /holidays`, `DELETE /holidays/:date` | — |
| `office-locations` | Addresses + map links for interviews | Office locations | CRUD `/office-locations` | — |
| `audit` | Append-only log, viewer | Audit log (filters by entity, user, action) | `GET /audit?entityType=&entityId=` | — |
| `files` | Upload, signed link, stream | (used inside forms) | `POST /files` (staff), `POST /public/files` (token), `GET /files/:id/link`, `GET /files/download?t=` | — |
| `forms` | Definitions, versions, fields, publish, submissions | Form list, Form editor, Version history, Preview | see [07](07-form-builder.md) | — |
| `templates` | Message templates and versions | Template list, Editor + preview, Versions | `GET/POST /templates`, `POST /templates/:id/versions`, `POST /template-versions/:id/publish`, `POST /template-versions/:id/preview` | — |
| `notifications` | Rules matrix, delivery log, in-app inbox | Notification rules matrix, Delivery log, Bell/Inbox | `GET/PATCH /notification-rules`, `GET /notifications/mine`, `POST /notifications/:id/read`, `GET /notifications` (log) | queue `notifications` |
| `reminders` | Pending-action registry, daily digest | My tasks (home page) | `GET /tasks/mine` | queue `reminders` |
| `scheduler` | Scheduled actions: list, hold, cancel, run now | Scheduled actions (admin/HR) | `GET /scheduled-actions`, `POST /scheduled-actions/:id/hold|resume|cancel|run-now` | queue `scheduled-actions` |
| `outbox` | Relay from DB to queues | — | — | queue `outbox` |
| `integrations-admin` | Credentials, test connection, sync history | Integrations | `GET /integrations`, `PUT /integrations/:key`, `POST /integrations/:key/test` | — |
| `health` | Liveness/readiness | — | `GET /health` (DB, Redis, MinIO, queue lag) | — |
