# D1 · P1 · 05 Frontend Structure and Data Approach

**Look and feel:** the finished design is the source for every screen. Tokens, components, the final route table, sidebar per role and status labels are in [../../design/00-design-implementation.md](../../design/00-design-implementation.md); screen PNGs are in `SAF HR App Design-png/` at the repo root. Light theme only.

## 1. Two apps in one build

| Area | Path | Users | Auth |
|---|---|---|---|
| Staff and employee app | `/app/*` | HR, CEO, supervisors, sorters, interviewers, marketing, admin, employees | Session cookie |
| Public pages | `/jobs`, `/jobs/:slug`, `/apply/:slug`, `/a/:token` (apply via email-lead link), `/status/:token`, `/book/:token`, `/offer/:token`, `/enroll/:token` | Candidates | Signed token in the URL; no account |
| Employee portal | `/me`, `/me/payslips`, `/me/inbox` (D2) | Employees | Session cookie; mobile layout with bottom tabs |

Both live in `apps/web` and share components. Public routes are lazy-loaded so candidates do not download the staff app.

## 2. Folder structure

```
apps/web/src/
  main.tsx                     router + QueryClient + providers
  app/
    router.tsx                 route tree (lazy routes, guards)
    layouts/                   AppShell (sidebar, search, My tasks, bell, user menu), PublicLayout, PortalLayout
    guards.tsx                 <RequireAuth>, <RequirePermission perm="…">
  lib/
    api.ts                     fetch wrapper: credentials, JSON, ApiError mapping, Idempotency-Key helper
    queryKeys.ts               key factory per module
    format.ts                  dates (Asia/Dhaka), BDT money, relative time, taka in words, masked numbers
    status.ts                  enum code → label + tone (design §6)
    permissions.ts             can(perms, key, scope?)
  components/
    ui/                        shadcn/ui primitives (button, dialog, sheet, table, form, sidebar, …)
    saf/                       StatusBadge, ScheduledChip, Banner, Panel, KeyValueGrid, StatCard, Pipeline, Timeline, Wizard, MaskedValue, RelativeTime (design §4)
    data-table/                TanStack Table wrapper: server pagination, sorting, filters, bulk select
    dynamic-form/              DynamicForm, FieldRenderer, ReadOnlySubmission (see 07)
    feedback/                  Toasts, States (loading/empty/error/no permission/locked), ConfirmDialog (with mandatory reason input), HistoryDrawer
  features/
    auth/                      LoginPage, SetPasswordPage, useMe
    admin/                     users, roles, departments, settings, holidays, integrations, jobs (bull-board link)
    forms/                     FormListPage, FormEditorPage, VersionHistory
    templates/                 TemplateListPage, TemplateEditorPage (Tiptap + variable picker + preview)
    notifications/             Bell, InboxPage, RulesMatrixPage, DeliveryLogPage
    tasks/                     MyTasksPage (home)
    audit/                     AuditLogPage, EntityHistoryDrawer
    (D1+) circulars/ applications/ interviews/ selection/ offers/ employees/ idcards/ payroll/ bank/ payslips/
    public/                    JobListPage, ApplyPage, BookingPage, OfferResponsePage, EnrollPage
  styles/globals.css           tokens (design §3), the only place colours are defined
```

Each `features/<x>/` contains `api.ts` (typed calls), `hooks.ts` (TanStack Query hooks), `pages/`, `components/`. Types come from `@saf/schemas` via `z.infer`, so the web and the API cannot drift.

## 3. Data fetching and state

| Kind of state | Tool | Rule |
|---|---|---|
| Server data | TanStack Query | All reads go through hooks; `staleTime` 30 s for lists, 5 min for config (departments, settings, roles) |
| Mutations | `useMutation` + `invalidateQueries` on the keys returned by the mutation helper | Optimistic updates only for harmless toggles (mark notification read) |
| Form state | react-hook-form + `zodResolver(sharedSchema)` | Server `VALIDATION_FAILED` details are mapped back onto fields by `path` |
| URL state | Search params (filters, page, sort, open tab) | Lists can be shared and bookmarked |
| Session | `useMe()` query (`GET /auth/me`) | Holds user, roles, permissions, delegations; 401 anywhere → clear cache → `/login` |
| UI-only state | Component state; a tiny Zustand store only for the sidebar (collapsed, open groups) | No global store for server data |
| Live updates | Poll unread count and task count every 30 s while the tab is visible | Enough at this scale; SSE can replace it later without changing the hooks |

```ts
// lib/queryKeys.ts
export const qk = {
  me: ['me'] as const,
  departments: ['departments'] as const,
  forms: { all: ['forms'] as const, one: (id: number) => ['forms', id] as const },
  notifications: { unread: ['notifications', 'unread'] as const },
  tasks: { mine: ['tasks', 'mine'] as const },
};
```

```ts
// lib/api.ts (shape)
export async function api<T>(path: string, init?: RequestInit & { idempotencyKey?: string }): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'saf-web',             // CSRF header check (see 10)
      ...(init?.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
      ...init?.headers,
    },
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json();
  if (!res.ok) throw new ApiError(res.status, body.error);
  return body.data as T;
}
```

## 4. Permission-aware UI

- `<RequirePermission perm="payroll.approve">` guards routes; the sidebar is built from the same list.
- `<Can perm="shortlist.approve">` hides buttons. The API remains the enforcement point.
- Destructive or financial actions always use `ConfirmDialog`; where the API requires a reason (manual payroll lines, reject, hold), the dialog requires text before enabling the button.

## 5. Screens in D1

| Screen | Route | Permission |
|---|---|---|
| Login / Set password / Forgot password | `/login`, `/set-password/:token`, `/forgot` | public |
| My tasks (home) | `/app` | any staff |
| Inbox | `/app/inbox` | any |
| Users, User detail | `/app/admin/users` | `user.manage` |
| Roles & permissions | `/app/admin/roles` | `role.manage` |
| Departments, Office locations | `/app/admin/departments`, `/app/admin/locations` | `department.manage` |
| Settings | `/app/admin/settings` | `setting.manage` |
| Holidays & weekend | `/app/admin/holidays` | `holiday.manage` |
| Integrations | `/app/admin/integrations` | `integration.manage` |
| Forms, Form editor | `/app/admin/forms`, `/app/admin/forms/:id` | `form.manage` |
| Templates, Template editor | `/app/admin/templates`, `/app/admin/templates/:id` | `template.manage` |
| Notification rules matrix, Delivery log | `/app/admin/notifications`, `/app/admin/deliveries` | `notification_rule.manage` |
| Scheduled actions | `/app/admin/scheduled` | `job.monitor` |
| Audit log | `/app/audit` | `audit.view` |
| Delegations | `/app/me/delegations` | CEO |

Hiring screens (D1 P2–P4) and all D2 screens: see the route table in [design §5](../../design/00-design-implementation.md).

## 6. Build and quality

- Vite build → `apps/web/dist`, served by Nginx with long-cache hashed assets and `index.html` no-cache.
- `tsc --noEmit` and ESLint in CI; Vitest + Testing Library for components with logic (DynamicForm, money inputs, permission guards); Playwright for end-to-end flows (see [11](11-dev-workflow-ci.md)).
- Accessibility baseline: shadcn/ui (Radix) components, labels on every input, keyboard-usable tables and dialogs, status by dot + word (never colour alone), focus kept in open dialogs and returned on close. Candidate pages and the portal must work on a phone first (40 px buttons).
- Visual check: each UI PR attaches a Playwright screenshot (1440 × 900 staff, 360 × 800 public/portal) next to the matching design PNG.
