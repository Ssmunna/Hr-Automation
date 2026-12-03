# D1 · P1 · 12 Phase 1 Task Cards and Programme Risks

Window: **Thu 3 Dec – Fri 4 Dec 2026**. The overall day plan for D1 is in [../00-scope.md](../00-scope.md).

## 1. Task cards (Phase 1 Foundation)

Each card = one Claude Code session = one PR. "Done when" = tests that must pass in CI. Cards on the same line of "Parallel group" can run at the same time in separate worktrees.

| Card | Title | Parallel group | Depends on | Effort (h) | Done when |
|---|---|---|---|---|---|
| F-01 | VPS setup: Node 24, Postgres 17, Redis (AOF, noeviction), MinIO (systemd), Nginx + certbot (prod + staging), PM2, ufw, fail2ban, `saf` user | A | — | 3 | `curl https://saf.<domain>/` serves a placeholder; services bound to 127.0.0.1 only (checked with `ss -tlnp`) |
| F-02 | Monorepo scaffold: pnpm workspace, ESLint/Prettier, Vitest, Vite React TS, `packages/schemas` with `.d.ts` build, `CLAUDE.md` (links the decisions, the current phase folder and `design/00-design-implementation.md`), CI workflow | A | — | 2 | CI green on an empty PR; web imports a schema type from `@saf/schemas` |
| F-03 | Prisma core schema ([schema/](schema/)) + extras migration + seeds (roles, permissions, settings, holidays, events, rules, templates, forms) | B | F-02 | 3 | `migrate deploy` + seed on an empty DB; tests SE-01, FB-06 |
| F-04 | API base: env (Zod), logger with redaction, errors + error format, validate, request id, health, files module (MinIO upload/stream/signed link) | B | F-02 | 3 | SE-02, SE-03, SE-05; `/health` reports DB/Redis/MinIO |
| F-05 | Auth: login/logout/session, invite accept, password reset, lockout, rate limits, CSRF header + Origin check | C | F-03, F-04 | 4 | AU-01 … AU-06 |
| F-06 | RBAC: permission resolver + Redis cache, `requirePermission`, scope helpers, delegation; Users/Roles/Departments/Locations API | C | F-05 | 4 | AC-01 … AC-07 |
| F-07 | Automation core: outbox + relay, queue registry, scheduled actions (schedule/hold/resume/cancel/run-now/reconcile), reminders + daily digest + escalation, bull-board | C | F-03, F-04 | 5 | SA-01 … SA-07, RM-01 … RM-05 |
| F-08 | Notification engine: dispatch, audiences, template lookup + Handlebars, Gmail adapter, in-app inbox + bell API, WhatsApp adapter (dry-run until approval) | D | F-07 | 5 | NT-01 … NT-11 |
| F-09 | Form engine: definitions, drafts, publish (snapshot + diff), submissions with sensitive split; `compileForm` in `@saf/schemas` | D | F-03 | 4 | FB-01 … FB-11 |
| F-10 | Web shell per the design: `globals.css` tokens + SAF components ([design §3–4](../../design/00-design-implementation.md)), `AppShell` with role sidebar, router, `api.ts`, auth pages, `useMe`, guards, `<Can>`, `DynamicForm` + `ReadOnlySubmission`, inbox + bell, admin screens for users/roles/departments/locations/settings/holidays/delegations | D | F-05, F-06, F-09 | 6 | Playwright: admin invites a user, user sets password, sees only permitted menu |
| F-11 | Encryption helpers (AES-256-GCM key ring, blind index) + idempotency middleware | B | F-04 | 2 | SE-04, SE-06 |
| F-12 | Ops: deploy script with rollback, backup script (restic + rclone) + cron, staging deploy | A | F-01 | 2 | Tagged deploy reaches staging; backup snapshot visible off-site; restore to scratch DB works |
| | **Total** | | | **43 h of build work, done as parallel Claude sessions** | |

Admin editors (form editor, template editor, notification-rules matrix, audit viewer) and the Telegram adapter are hiring-related, so they ship in D1 too, as **Phase 5**. See [../00-scope.md](../00-scope.md).

## 2. Day plan for Phase 1

| Day | Morning | Afternoon / evening |
|---|---|---|
| Thu 3 Dec | F-01, F-02 (parallel) | F-03, F-04, F-11 (parallel) · F-12 |
| Fri 4 Dec | F-05 → F-06 · F-07 (parallel) | F-08 · F-09 (parallel) → F-10 |

Exit check on Fri 4 Dec night: staging has login, roles, an email received through the outbox → queue → Gmail path, a published form rendered by `DynamicForm`, and a scheduled action that fired after its delay.

## 3. Programme risks and mitigations

The dates (9 Dec, 17 Dec) and the full scope are fixed by Munna. Planned effort is roughly three times what one developer could write by hand in the window. The plan relies on Claude Code doing most implementation in parallel sessions, with Munna reviewing. The risks below are managed with that in mind.

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| P1 | Review becomes the bottleneck (many parallel PRs, one reviewer) | High | High | Small cards; tests define "done"; human review focused on money, permissions and state transitions; low-risk UI PRs merged on green CI + `/code-review` |
| P2 | AI-written code is subtly wrong in payroll or permissions | Medium | Very high | Table-driven tests written from the decisions before code; November parallel run against HR's manual sheet; reconciliation queries before every bank sheet |
| P3 | Real salary rules, EZ HR sample, Janata template, staff Excel, tax rules arrive after 11 Dec | High | High | Rule engine and column mappings are configuration; D2 ships on placeholders if needed; values corrected before the first real run on 2 Jan (see [00-decisions §7](../../00-decisions.md#7-inputs-still-missing-blockers)) |
| P4 | Google Workspace access missing on Thu 3 Dec | Medium | High (no email) | Ask today; fallback: SMTP relay with an app password for `hr@` |
| P5 | Meta WhatsApp verification not done by 9 Dec | High | Low | Email covers all candidate messages; WhatsApp switched on later (Q36) |
| P6 | One developer: illness or interruption | Medium | High | Everything scripted and documented here; manual fallbacks for hiring; payroll can fall back to the manual sheet for one month |
| P7 | Scope changes during the build | High | Medium | Fields and wording through forms/templates need no code; new steps go to a post-17 Dec backlog unless they replace something |
| P8 | Hiring go-live issues on 9 Dec take time from D2 | Medium | High | Half-days of hypercare budgeted on 9 Dec; D2 Phase 6 has a buffer (16 Dec, Victory Day) |
| P9 | VPS too small (Chrome + Postgres + MinIO) | Low | Medium | 8 GB plan; `documents` queue concurrency 2 |
| P10 | Data loss on the single VPS | Low | Very high | Nightly encrypted off-site backups, pre-payroll dumps, monthly restore test |
| P11 | Wrong money sent to the bank | Low | Very high | Parallel run, CEO approval, HR+CEO preview with Hold, password-protected file, audit |
