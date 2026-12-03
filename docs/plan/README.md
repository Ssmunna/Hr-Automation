# SAF Implementation Plan

SAF automates Second Source's HR work: hiring, offer and onboarding, payroll, bank disbursement and pay slips. When a person must decide something, SAF asks them, reminds them daily, and continues on its own.

Read [00-decisions.md](00-decisions.md) first. Every file here follows it.

## Deliveries

One folder per delivery date. Each folder holds exactly the scope due on that date (`00-scope.md`: features, task cards, day plan, acceptance checks, inputs needed), split into phase folders.

| Folder | Delivery | Go-live | Phases |
|---|---|---|---|
| [D1-2026-12-09-hiring](D1-2026-12-09-hiring/00-scope.md) | Everything hiring needs | **Wed 9 Dec 2026** | P1 Foundation · P2 Circular & intake · P3 Sorting & interviews · P4 CEO decision & rejections · P5 Admin editors & channels · P6 Test & launch |
| [D2-2026-12-17-everything](D2-2026-12-17-everything/00-scope.md) | Everything else | **Thu 17 Dec 2026** | P1 Offer & onboarding · P2 Payroll inputs · P3 Payroll engine & approval · P4 Disbursement & pay slips · P5 Off-cycle pay · P6 Test, parallel run & launch |

```
docs/plan/
  00-decisions.md
  design/00-design-implementation.md  ✅ UI rules: tokens, components, routes, status labels, PNG → card map
  design/claude-design-prompts.md     prompts used to create the design (done; kept for adding screens)
  D1-2026-12-09-hiring/
    00-scope.md
    phase-1-foundation/        ✅ architecture, roles, structure, core DB, forms, notifications, queues, security, workflow, tests
    phase-2-circular-intake/   ✅ + hiring.prisma, hiring-extras.sql, full application state machine
    phase-3-sorting-interviews/ ✅ + interviews.prisma, interviews-extras.sql, routing engine
    phase-4-ceo-rejections/    ✅ + selection.prisma, selection-extras.sql, rejection timing
    phase-5-admin-channels/    ✅ editors, Telegram/WhatsApp, My Tasks, search, anonymisation
    phase-6-test-launch/       ✅ 08-e2e-tests, 09-uat, 10-go-live
  D2-2026-12-17-everything/
    00-scope.md
    phase-1-offer-onboarding/  ✅ + onboarding.prisma, onboarding-extras.sql
    phase-2-payroll-inputs/    ✅ + payroll.prisma (all payroll tables), payroll-extras.sql (lock triggers)
    phase-3-payroll-engine/    ✅ + 07-salary-engine.md (rules, 12 worked examples, edge cases)
    phase-4-disbursement/      ✅ + disbursement.prisma, disbursement-extras.sql
    phase-5-off-cycle/         ✅ bonus, arrears, final settlement, TDS/PF (no new tables)
    phase-6-test-launch/       ✅ 08-e2e-tests, 09-parallel-run, 10-uat-go-live
```

Each phase folder (from D1 P2 on) uses the same files, leaving out what a phase does not need (P6 folders hold E2E, UAT and go-live instead): `02-modules.md` (features, screens) · `03-database.md` + `.prisma` · `04-workflows.md` (state machines) · `05-notifications.md` (events, variables, jobs) · `06-api.md` · `08-test-cases.md`. Task cards for every phase are in the delivery's `00-scope.md`.

## Design

The UI design is finished: screen PNGs in `SAF HR App Design-png/` and the token guide at the repo root. [design/00-design-implementation.md](design/00-design-implementation.md) explains how they map onto our stack and lists the PNGs for every task card. Light theme only.

## How to build with Claude Code

1. Put `CLAUDE.md` at the repo root: stack rules, folder conventions, and links to `00-decisions.md`, the current phase folder and `design/00-design-implementation.md` (card F-02 creates it).
2. One task card = one Claude session = one branch/PR. Start the session with: the card id, its phase folder, and "write the acceptance tests first".
3. Run independent cards in parallel worktrees (cards on the same line of a day plan joined by `·`).
4. Merge on: CI green + `/code-review` + your own read of anything touching money, permissions or status changes.

## Where each of the 19 deliverables lives

| # | Deliverable | Location |
|---|---|---|
| 1 | Executive summary, scope, assumptions | [D1/P1/01](D1-2026-12-09-hiring/phase-1-foundation/01-scope-and-assumptions.md) + each `00-scope.md` |
| 2 | Roles and permission matrix | [D1/P1/02](D1-2026-12-09-hiring/phase-1-foundation/02-roles-permissions.md) |
| 3 | Module breakdown | Platform modules in [D1/P1/04](D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md); business modules in each phase's `02-modules.md` |
| 4 | Architecture | [D1/P1/03](D1-2026-12-09-hiring/phase-1-foundation/03-architecture.md) |
| 5 | Backend structure + module skeleton | [D1/P1/04](D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md) |
| 6 | Frontend structure, state, data fetching | [D1/P1/05](D1-2026-12-09-hiring/phase-1-foundation/05-frontend-structure.md) + [design](design/00-design-implementation.md) |
| 7 | Database: ERD, Prisma, indexes, reporting | Core: [D1/P1/06](D1-2026-12-09-hiring/phase-1-foundation/06-database-core.md) + `schema/`; each phase's `03-database.md` adds its tables |
| 8 | Workflow state machines | Application (full): [D1/P2/04](D1-2026-12-09-hiring/phase-2-circular-intake/04-workflows.md); shortlist, invitation, interview, routing: D1 P3; CEO decisions, rejection emails: D1 P4 · Offer, enrollment, ID card: [D2/P1/04](D2-2026-12-17-everything/phase-1-offer-onboarding/04-workflows.md) · Salary sheet: [D2/P3/04](D2-2026-12-17-everything/phase-3-payroll-engine/04-workflows.md) · Bank disbursement, pay slips: [D2/P4/04](D2-2026-12-17-everything/phase-4-disbursement/04-workflows.md) |
| 9 | Queues and scheduler | [D1/P1/09](D1-2026-12-09-hiring/phase-1-foundation/09-queues-scheduler.md) + each phase's `05-notifications.md` |
| 10 | Notification and template engine | [D1/P1/08](D1-2026-12-09-hiring/phase-1-foundation/08-notifications-templates.md) |
| 11 | Dynamic form builder | [D1/P1/07](D1-2026-12-09-hiring/phase-1-foundation/07-form-builder.md) |
| 12 | Salary engine with worked examples | [D2/P3/07](D2-2026-12-17-everything/phase-3-payroll-engine/07-salary-engine.md) (+ off-cycle examples in [D2/P5/02](D2-2026-12-17-everything/phase-5-off-cycle/02-modules.md)) |
| 13 | Integrations | Mechanism in [D1/P1/03](D1-2026-12-09-hiring/phase-1-foundation/03-architecture.md); Gmail intake D1 P2; Telegram D1 P5; tracker/EZ HR D2 P2; bank D2 P4 |
| 14 | API list and error format | Conventions in [D1/P1/04](D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md); endpoints in each phase's `06-api.md` |
| 15 | Security, audit, privacy, backup | [D1/P1/10](D1-2026-12-09-hiring/phase-1-foundation/10-security-audit-backup.md) |
| 16 | Dev workflow, environments, testing, CI/CD | [D1/P1/11](D1-2026-12-09-hiring/phase-1-foundation/11-dev-workflow-ci.md) |
| 17 | Timeline and realism | Each `00-scope.md` (day plan + effort) and [D1/P1/12](D1-2026-12-09-hiring/phase-1-foundation/12-tasks-timeline.md) |
| 18 | Risks and mitigations | [D1/P1/12 §3](D1-2026-12-09-hiring/phase-1-foundation/12-tasks-timeline.md) + phase-specific risks |
| 19 | Test cases | [D1/P1/13](D1-2026-12-09-hiring/phase-1-foundation/13-test-cases.md) + each phase's `08-test-cases.md` (payroll in D2 P3/P4) |
