# D2 · P6 · 09 November Parallel Run (T-02)

**Goal:** prove that SAF computes November 2026 salaries the same way HR's manual sheet did, or explain every difference, before the first real run on 2 Jan 2027.

**When:** Tue 15 Dec on staging, with HR (about 3 hours). Fixes go on Wed 16 Dec (Victory Day buffer). If HR's November sheet arrives late, the parallel run moves to the first real run (2 Jan), with HR checking every line before Submit ([decisions §7](../../00-decisions.md)).

## 1. Inputs

| Input | From | Into SAF |
|---|---|---|
| Existing staff Excel (components, bank accounts, TDS/PF) | HR (Fri 11 Dec) | staff import with `salary_effective_from = 2026-11-01` |
| November attendance (EZ HR export) | HR | attendance import for November |
| November KPI | tracker (or HR file) | KPI pull/upload for November |
| November revenue share | CEO | revenue share screen |
| Real salary rules (or the Excel formulas) | HR (Thu 10 Dec) | rule versions effective 2026-11-01, `is_placeholder = false` |
| November manual salary sheet | HR (Tue 15 Dec) | comparison file |

## 2. Run and compare

1. Create a MONTHLY run for November on staging and compute it.
2. Upload HR's manual sheet to the comparison tool, a staging-only script `pnpm --filter api payroll:compare --run <id> --file nov-manual.xlsx`. It matches employees by code and lines by a mapping file (manual column → SAF line code), and writes `compare-nov.xlsx`:

| Sheet | Content |
|---|---|
| Summary | employees in both / only SAF / only manual; total net SAF vs manual; count of exact matches |
| Per employee | code, name, net SAF, net manual, difference, then per line code SAF vs manual |
| Differences | only rows with a difference ≠ 0, sorted by absolute difference |

3. Go through **Differences** with HR, one by one. Each row gets a category and an action:

| Category | Example | Action |
|---|---|---|
| Rule difference | HR deducts late at 2 lates per day, SAF at 3 | change the rule version (effective 2026-11-01), recompute |
| Data difference | wrong house rent in the import file | correct the structure (staging), recompute |
| Rounding | manual sheet rounds net, not lines; ±1 taka | agree on the rule (document in decisions §4) |
| Manual sheet error | HR's formula skipped someone's allowance | HR confirms; SAF stays |
| Not modelled | one-time adjustment HR did by hand | becomes a MANUAL_HR line with reason in real runs |

4. Repeat until every difference is fixed or explained.
5. **Sign-off:** HR signs the Summary sheet ("November parallel run: n employees, all differences explained, rules confirmed"). The signed file goes into `docs/plan/D2-2026-12-17-everything/phase-6-test-launch/evidence/`.

## 3. What gets carried to production

- The confirmed rule versions, exported from staging with `pnpm --filter api rules:export` and imported on production.
- The template and bank template settings.
- **Not** the staging November run, because staging data is never copied to production. Production gets the real staff import on 17 Dec.
- `decisions §4` (placeholder rules table) is updated with the confirmed rules, and the "Placeholder" banner disappears.
