# D1 · P1 · 03 System Architecture

## 1. Overview

```mermaid
flowchart LR
  subgraph Users
    staff[Staff browser<br/>HR, CEO, supervisors, marketing]
    cand[Candidate browser<br/>signed links]
    emp[Employee browser]
  end

  subgraph VPS[Hostinger VPS · Ubuntu · no Docker]
    nginx[Nginx :443<br/>TLS, static SPA, /api proxy]
    subgraph PM2
      api[api ×2<br/>Express 5]
      worker[worker ×1<br/>BullMQ workers + schedulers]
    end
    pg[(PostgreSQL 17<br/>127.0.0.1)]
    redis[(Redis 7<br/>AOF, noeviction)]
    minio[(MinIO<br/>127.0.0.1)]
    chrome[Headless Chrome<br/>PDF rendering]
  end

  subgraph External
    gmail[Google Workspace<br/>Gmail API: send hr@, read jobs@]
    wa[Meta WhatsApp<br/>Cloud API]
    tg[Telegram Bot API]
    tracker[Project tracker<br/>KPI API]
    bank[Janata Bank<br/>email inbox]
    backup[Off-site backup<br/>encrypted]
  end

  staff & cand & emp --> nginx
  nginx -->|/| spa[apps/web/dist]
  nginx -->|/api| api
  api --> pg & redis & minio
  worker --> pg & redis & minio & chrome
  worker --> gmail & wa & tg & tracker
  gmail --> bank
  wa -->|status webhook| nginx
  tg -->|/start webhook| nginx
  pg & minio -.nightly.-> backup
```

## 2. Component responsibilities

| Component | Responsibility | Must not |
|---|---|---|
| **Nginx** | TLS (certbot), HTTP→HTTPS, serves the built SPA, proxies `/api/*` and `/webhooks/*`, gzip, request size limit (20 MB), basic rate limit for `/api/v1/auth/*` and public endpoints | Expose Postgres, Redis or MinIO |
| **api** (PM2 cluster, 2 instances) | HTTP API: authentication, validation (Zod), permission checks, business services, writes domain rows + audit + outbox in one transaction, streams files | Call external providers inline (except file streaming); run long jobs |
| **worker** (PM2 fork, 1 instance) | Runs every BullMQ processor: outbox relay, notifications, scheduled actions, reminder digest, integrations (Gmail poll, KPI pull), document generation (PDF, xlsx), maintenance. Registers repeatable schedules | Serve HTTP (except a localhost health port) |
| **PostgreSQL** | Source of truth for all state, including scheduled actions and reminders | — |
| **Redis** | BullMQ queues, permission cache, rate-limit counters | Hold anything that cannot be rebuilt from Postgres |
| **MinIO** | CVs, photos, generated PDFs and bank files; private buckets | Be reachable from the internet; the API streams files after checking a signed link |
| **Headless Chrome** (Puppeteer, in worker) | HTML→PDF for pay slips (D2) and print views; renders Bangla correctly when Bangla is added | — |
| **packages/schemas** | Zod schemas shared by web and api; dynamic-form compiler | Import server-only code |

### Why this shape

| Choice | Alternative | Reason |
|---|---|---|
| Modular monolith (one API + one worker) | Microservices | One developer, one VPS. Modules are separated by folder and by rules (services call other modules' services, never their tables) so a split stays possible |
| Transactional **outbox** → queue | Enqueue to BullMQ inside the request | If Redis is down or the process dies after the DB commit, a direct enqueue loses the notification. The outbox row commits with the business change; the relay retries until it is queued |
| **Scheduled actions** in Postgres + BullMQ delayed job | BullMQ delayed job only | Offers, rejections and bank sends must be holdable, cancellable and visible to HR. The DB row is the truth; the BullMQ job (jobId = row id) gives exact timing and retries. A reconciler re-enqueues rows if Redis loses them ([09](09-queues-scheduler.md)) |
| App-signed file links streamed by the API | MinIO presigned URLs | MinIO stays on localhost; one domain (Q39); presigned signatures break behind an Nginx path prefix. Volume is small, so streaming cost is negligible |
| Cookie session (opaque token, hashed in DB) | JWT access + refresh | Same-origin SPA; sessions can be revoked instantly; less code |

## 3. Request and event flow

```mermaid
sequenceDiagram
  participant U as CV sorter (browser)
  participant A as api
  participant DB as PostgreSQL
  participant R as Redis/BullMQ
  participant W as worker
  participant G as Gmail API

  U->>A: POST /api/v1/circulars/:id/shortlist (Zod-validated)
  A->>A: can(user, 'application.sort', {circularId})
  A->>DB: BEGIN · update applications · insert shortlist · insert audit_log · insert outbox_event('shortlist.submitted') · upsert reminders · COMMIT
  A-->>U: 201 { data: shortlist }
  W->>DB: outbox relay: SELECT … WHERE dispatched_at IS NULL FOR UPDATE SKIP LOCKED
  W->>R: add job notifications:dispatch (jobId = outbox id)
  W->>DB: mark outbox dispatched
  R->>W: notifications:dispatch
  W->>DB: resolve rules (event × audience × channel) · insert notifications (dedupe_key unique)
  W->>R: add notifications:send per notification (jobId = notification id)
  R->>W: notifications:send
  W->>G: send email as hr@
  W->>DB: notification SENT + attempt row
```

## 4. Integration mechanism

Every external system has one **adapter** in `apps/api/src/integrations/<name>/` with the same shape: `send()` or `pull()`, a `check()` used by the admin "Test connection" button, errors mapped to `RetryableError` / `PermanentError`. Credentials are in `integration_credentials`, encrypted. Details of each integration are written in the phase that first uses it.

| Integration | Direction | Method | Release | Status |
|---|---|---|---|---|
| Gmail send (`hr@`) | out | Gmail API, service account with domain-wide delegation, scope `gmail.send` | D1 | Needs Workspace admin (A5) |
| Gmail intake (`jobs@`) | in | Gmail API `history.list` every 5 min, label `SAF/Imported` after import | D1 | Same |
| In-app | out | DB rows; web polls unread count every 30 s | D1 | — |
| WhatsApp | out + status in | Meta Cloud API `/messages` with approved templates; status webhook verified with `X-Hub-Signature-256` | D1 adapter, enabled after Meta approval | Blocked on SIM + trade license |
| Telegram | out + link in | Bot API `sendMessage`; webhook receives `/start <token>` to link a staff user | D1 | Bot token needed |
| Project tracker | in | `GET /api/saf/v1/kpi?month=` with API key | D2 | Munna builds |
| EZ HR attendance | in | File upload (xlsx/csv) parsed by a configurable column map; API later | D2 | Sample needed |
| EZ HR employees | out | CSV export for HR to import | D2 | — |
| Janata Bank | out | Password-protected `.xlsx` attached to an email from the official mailbox | D2 | Template needed |

## 5. Deployment on the VPS (no Docker, Q39)

```
/srv/saf/
  releases/<git-sha>/          built app (api, worker, web/dist, node_modules)
  current -> releases/<sha>    symlink switched on deploy
  shared/.env                  0600, owner saf
  shared/logs/
/etc/nginx/sites-available/saf
/etc/systemd/system/minio.service
ecosystem.config.cjs           PM2: saf-api (cluster, 2), saf-worker (fork, 1); staging uses saf-*-stg
```

| Service | Install | Bind | Notes |
|---|---|---|---|
| Node.js 24 LTS | NodeSource apt | — | `pnpm` via corepack |
| PostgreSQL 17 | PGDG apt | 127.0.0.1:5432 | Databases `saf`, `saf_staging`; app role without DDL in production (migrations use an owner role) |
| Redis 7 | apt | 127.0.0.1:6379 | `requirepass`, `appendonly yes`, `appendfsync everysec`, **`maxmemory-policy noeviction`** (required by BullMQ) |
| MinIO | binary + systemd | 127.0.0.1:9000 | Buckets `saf-files`, `saf-files-stg`; console not exposed (SSH tunnel when needed) |
| Nginx + certbot | apt | :80/:443 | `saf.<domain>` and `staging.saf.<domain>` (same domain, Q39) |
| PM2 | npm global | — | `pm2 startup systemd`, `pm2-logrotate` |
| Chrome for Puppeteer | Puppeteer-managed Chrome + Bangla/Latin fonts (`fonts-noto`, `fonts-noto-core`) | — | Used by the worker only |

Firewall (ufw): allow 22 (keys only), 80, 443. Everything else is localhost.

## 6. Technology choices

Pin exact versions in `package.json` at setup (latest stable on that day); upgrade deliberately.

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js 24 LTS | Current LTS through the project's life |
| HTTP | Express 5 | Mandated; v5 forwards rejected promises to the error handler (no `asyncHandler` wrapper) |
| ORM | Prisma (multi-file schema in `prisma/schema/`) | Mandated; one `.prisma` file per business area (core, hiring, onboarding, payroll, disbursement) keeps the schema readable |
| Validation | Zod 4 in `packages/schemas` | Mandated; same schemas in web and api |
| Queue | BullMQ 5 + ioredis | Mandated |
| Logging | pino + pino-http (request id) | JSON logs, redaction of secrets/PII paths |
| Password hashing | argon2 (argon2id) | Current recommendation |
| Templates | Handlebars, strict mode | Simple `{{variable}}` syntax HR can edit; helpers for dates and money |
| Email | googleapis (Gmail API) | Workspace sending without SMTP passwords |
| PDF | Puppeteer + `qpdf` (password) | Correct complex-script rendering; qpdf adds the open password (Q32) |
| Excel | ExcelJS (build) + xlsx-populate (password encryption) | ExcelJS cannot set an open password (Q30) |
| Uploads | multer (stream) + file-type (magic-byte check) | Size and type enforcement |
| Admin queue UI | bull-board (Express adapter) behind `job.monitor` | Inspect, retry failed jobs |
| Web | React 19, Vite, TypeScript, React Router, TanStack Query, TanStack Table, react-hook-form, Tailwind v4 + shadcn/ui (light theme, SAF tokens from the design), Tiptap (template editor) | One developer: well-documented defaults, accessible components; design tokens map 1:1 onto shadcn variables |
| Tests | Vitest, Supertest, Playwright | One runner for api and web |
