# D1 · P1 · 11 Development Workflow, Environments, Testing, CI/CD

## 1. Deliveries and phases

| Delivery | Phases | Window | Go-live |
|---|---|---|---|
| **D1 Hiring** | P1 Foundation · P2 Circular & intake · P3 Sorting & interviews · P4 CEO decision & rejections · P5 Admin editors & channels · P6 Test & launch | Thu 3 – Tue 8 Dec | **Wed 9 Dec 2026** |
| **D2 Everything else** | P1 Offer & onboarding · P2 Payroll inputs · P3 Payroll engine & approval · P4 Disbursement & pay slips · P5 Off-cycle pay · P6 Test, parallel run & launch | Thu 10 – Wed 16 Dec | **Thu 17 Dec 2026** |

Day-by-day schedules and task cards are in each delivery's `00-scope.md`. Every phase ends with its task cards' acceptance tests passing in CI. Every delivery ends with a staging demo on sample data, HR walkthrough, production deploy and a release note in `CHANGELOG.md`.

### Building with Claude Code

Implementation is done with Claude Code; Munna reviews and merges.

| Rule | Why |
|---|---|
| One task card = one Claude session = one branch/PR | Small diffs that can be reviewed in minutes |
| Every session starts by reading `CLAUDE.md` (repo conventions, links to `00-decisions.md` and the phase file) and the task card | Same rules every time; no re-deciding |
| Task cards state inputs, files to touch, acceptance tests | Claude writes the tests first and stops when they pass |
| Independent cards run in parallel sessions in separate git worktrees (e.g. a backend module and its screen) | Uses the time a single developer does not have |
| Before merge: CI green + `/code-review` + Munna reads the diff for money, permissions and state transitions | AI-written code still needs human eyes where mistakes cost money |
| Schema changes are made only by the card that owns them, in that delivery's `.prisma` file | Prevents parallel sessions from colliding on migrations |

## 2. Branching and reviews (one developer)

| Rule | Detail |
|---|---|
| Model | Trunk-based. `main` is always deployable and protected (CI must pass) |
| Branches | Short-lived, one task card each: `feat/H-11-booking`, `fix/H-11-slot-race`, `chore/ci-cache` |
| Commits | Conventional Commits (`feat(interviews): prevent double booking`) |
| Review | Every PR: self-review against the checklist below + an automated review (`/code-review` in Claude Code) before merge; squash merge |
| Tags | `d1.0.0-rc.N` (staging), `d1.0.0` (D1 production), `d2.0.0` (D2) …; production deploys only from tags |
| Hotfix | Branch from `main`, PR, tag `dN.x.(y+1)`, deploy |

PR checklist: Zod schema for every new input · permission check + list scoping · audit for sensitive actions · events via outbox (no direct sends) · idempotent job · migration reviewed (no accidental drops of extras) · tests added · no secrets/PII in logs.

## 3. Environments

| Env | Where | Data | Outgoing messages |
|---|---|---|---|
| Local | Developer machine: Node 24, Postgres, Redis, MinIO installed natively (mirrors production; no Docker) | `pnpm seed:demo` | Email to Mailpit/console; WhatsApp/Telegram adapters in **dry-run** (logged, not sent) |
| Staging | Same VPS: `staging.saf.<domain>`, PM2 apps `saf-api-stg`/`saf-worker-stg`, DB `saf_staging`, Redis DB 1 + key prefix `stg:`, MinIO bucket `saf-files-stg` | Demo data + anonymised copies when needed | `MAIL_REDIRECT_TO=qa@<domain>`: **every** email goes to one test inbox; WhatsApp only to allow-listed test numbers; bank email always redirected |
| Production | `saf.<domain>` | Real | Real |

The staging redirect is enforced in the email adapter by environment, not by settings, so a staging setting can never email the bank.

Configuration: `apps/api/src/config/env.js` parses `process.env` with Zod at boot (`DATABASE_URL`, `REDIS_URL`, `MINIO_*`, `SAF_ENC_KEYS`, `SAF_ENC_ACTIVE_KID`, `SESSION_SECRET`, `APP_URL`, `GOOGLE_SA_JSON_PATH`, `MAIL_REDIRECT_TO`, …). An invalid config stops the process with a clear message.

## 4. Testing strategy

| Level | Tool | Scope | Target |
|---|---|---|---|
| Unit | Vitest | Pure logic: form compiler, permission resolver, delay/quiet-hours/working-day math, template rendering, salary rules (D2), bank rounding (D2) | Form compiler and payroll rules: every rule and edge case (100 % of branches) |
| Integration | Vitest + Supertest + real Postgres + Redis (test DB reset per file via `TRUNCATE`) | API routes end-to-end inside the server: auth, scoping, state transitions, audit rows, outbox rows, unique constraints, triggers | Every endpoint: happy path + forbidden + validation |
| Job tests | Vitest with BullMQ against Redis, worker started in-process | Processors: idempotency (run twice → one effect), hold/cancel, reconciler, retries | Every processor |
| Contract | Vitest | Tracker KPI response parser, EZ HR file parser, WhatsApp webhook payloads (recorded fixtures) | Every adapter |
| End-to-end | Playwright on staging-like local stack | Critical flows with seeded data (D1 hiring path; D2 offer and payroll paths) with a fake clock | Each delivery's critical flows |
| Manual UAT | HR on staging | Real-looking sample job and last month's salary data | Sign-off per delivery |

**Time in tests**: all "now" goes through `lib/time.js` (`clock.now()`), so tests can freeze and advance time (e.g. jump 10 h to fire the offer). BullMQ delayed jobs are driven by setting `run_at` to the past and calling the reconciler.

**Sample data** (`prisma/seed/demo/`): 3 departments (Engineering, Marketing, Operations), 8 staff users covering every role (including two tech reviewers), 2 open circulars (one tech, one non-tech), 40 applications in mixed states, 20 employees with salary structures and Janata accounts, November attendance file, KPI fixture, a bank template. `pnpm seed:demo --reset` rebuilds it in seconds.

## 5. CI (GitHub Actions)

```yaml
# .github/workflows/ci.yml (outline)
on: [pull_request, push]
jobs:
  ci:
    runs-on: ubuntu-latest
    services:
      postgres: { image: postgres:17, env: { POSTGRES_PASSWORD: test }, ports: ['5432:5432'] }
      redis:    { image: redis:7, ports: ['6379:6379'] }
    steps:
      - checkout · setup pnpm + Node 24 (cache)
      - pnpm install --frozen-lockfile
      - pnpm lint                      # ESLint api + web, Prettier check
      - pnpm --filter web typecheck    # tsc --noEmit
      - pnpm --filter schemas build    # .d.ts generation must succeed
      - pnpm --filter api prisma validate
      - pnpm --filter api prisma migrate deploy        # on the CI database
      - pnpm --filter api prisma migrate diff --from-migrations prisma/schema/migrations --to-schema-datamodel prisma/schema --shadow-database-url $SHADOW_URL --exit-code
      - pnpm test                      # unit + integration + job tests
      - pnpm --filter web build
      - pnpm audit --prod --audit-level=high
```

(The containers above run only inside GitHub's CI runner. The VPS itself runs without Docker, per Q39.)

## 6. CD (deploy to the VPS)

`scripts/deploy.sh <tag> <env>`, run from CI on a tag (or by hand over SSH):

1. Build on the CI runner: `pnpm install`, `pnpm build` (web), prune dev dependencies → tarball.
2. `rsync` the tarball to `/srv/saf/releases/<sha>/` and unpack it.
3. Link `shared/.env`; `pnpm --filter api prisma migrate deploy` (as `saf_owner`), taking a pre-migration `pg_dump`.
4. Switch the `current` symlink; `pm2 reload ecosystem.config.cjs --only saf-api,saf-worker` (zero-downtime reload for the API; the worker finishes active jobs on SIGTERM, graceful timeout 30 s).
5. Smoke test: `GET /api/v1/health` returns 200 and `version` = tag; otherwise automatic rollback (previous symlink + `pm2 reload`).
6. Keep the last 3 releases. Migrations are forward-only, so a rollback after a migration uses the expand/contract rule ([06](06-database-core.md) §8).

Secrets for CD: an SSH deploy key with access limited to the `saf` user (GitHub environment secret), plus a host key pin.
