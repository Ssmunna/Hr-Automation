# SAF HR Automation: conventions for Claude Code

Second Source, Dhaka. Hiring → offer → onboarding → payroll → Janata Bank sheet → pay slips.
Delivery dates are fixed: **D1 Wed 9 Dec 2026** (hiring), **D2 Thu 17 Dec 2026** (everything else).

## Start of every session
1. Read this file, then [docs/plan/00-decisions.md](docs/plan/00-decisions.md) (locked decisions).
2. Read the task card you were given (D1: `docs/plan/D1-2026-12-09-hiring/phase-1-foundation/12-tasks-timeline.md` and the phase folder; D2: `docs/plan/D2-2026-12-17-everything/00-scope.md`).
3. UI work: [docs/plan/design/00-design-implementation.md](docs/plan/design/00-design-implementation.md) and the PNGs in `SAF HR App Design-png/`.
4. One task card = one branch (`feat/H-11-booking`) = one PR. Write tests first; stop when the card's acceptance tests pass. Conventional Commits.

## Stack (no substitutions)
- `apps/api`: Node + Express 5, **plain JavaScript (ESM), no TypeScript**. Module folders under `src/modules/<x>/` (routes → controller → service; Zod in `@saf/schemas`). BullMQ + Redis, PostgreSQL + Prisma.
- `apps/web`: React + TypeScript (Vite), TanStack Query, shadcn/ui, Tailwind v4. Light theme only.
- `packages/schemas`: shared Zod schemas (JS) with generated `.d.ts`. Web types come from `z.infer`.

## Rules that matter
- Controllers have no Prisma and no business rules; services have no `req`/`res` and never touch another module's tables.
- Application status changes only through `applications.transition()`.
- Emails/messages go through the outbox, never sent directly. Jobs are idempotent.
- All "now" goes through `lib/time.js` (`clock.now()`).
- Money in whole taka, rounded per line (half up). Payroll rules are pure functions.
- Never log secrets or PII. Bank account and NID are encrypted (AES-256-GCM + HMAC blind index).
- Schema changes only in the owning card's `.prisma` file.

## Commands
`pnpm install` · `pnpm dev` (API + worker + web; needs Postgres, Redis and MinIO running, and `apps/api/.env`) · `pnpm lint` · `pnpm test` · `pnpm --filter @saf/schemas build` · `pnpm --filter @saf/web typecheck` · `pnpm --filter @saf/web build`
