# D2 · P2 · 03 Database: Payroll Schema

Schema: [payroll.prisma](payroll.prisma) · extras: [payroll-extras.sql](payroll-extras.sql) · card P-01 (the lock triggers belong to P-09 but ship in the same migration).

All payroll tables are in one file. The engine (P3), off-cycle runs (P5) and pay slips (P4) all read and write the same run → item → line structure. Landing it once on Wed 9 Dec lets those cards run in parallel without migration conflicts.

**Verified 3 Dec 2026:** D1 + D2 P1–P2 is valid on Prisma 6.19 and applies on PostgreSQL 18 (72 tables). These behaviours were tested and hold:
- one live monthly run per month, while a bonus run in the same month is allowed;
- months must be the 1st;
- a manual KPI needs a reason;
- line amounts are whole taka;
- a manual line needs a reason;
- an item's net = gross − deductions;
- after approval every insert, update or delete on items, lines and flags fails, the run's totals can't change, it can't go back to review and it can't be deleted;
- APPROVED → DISBURSING → COMPLETED is still allowed;
- there is one published rule version per type and month.

## 1. ERD

```mermaid
erDiagram
  files ||--o{ data_imports : uploaded
  data_imports ||--o{ attendance_days : "daily log rows"
  data_imports ||--o{ attendance_summaries : "summary rows"
  employees ||--o{ attendance_summaries : "one per month"
  employees ||--o{ attendance_days : "one per day"
  employees ||--o{ kpi_entries : "one per month"
  employees ||--o{ revenue_share_entries : "one per month"
  employees ||--o{ employee_tax_settings : "effective-dated"
  salary_rule_versions }o..o{ payroll_runs : "snapshotted in rules_snapshot"
  payroll_runs ||--o{ payroll_items : "one per employee"
  payroll_runs ||--o{ payroll_run_history : "status changes"
  employees ||--o{ payroll_items : paid
  payroll_items ||--o{ payroll_lines : "amounts (removed kept)"
  payroll_lines |o--o| payroll_lines : "edit replaces"
  payroll_items ||--o{ payroll_flags : "blocking / info"
```

## 2. Design choices

| Choice | Why |
|---|---|
| One summary row per employee per month (`attendance_summaries`) | The engine needs counts, not punches. The daily table exists only for daily-log imports and audit |
| Inputs are **snapshotted** into `payroll_items` at compute time | Approved runs never move when attendance or KPI is corrected later; corrections after approval go through arrears |
| Lines carry `source`, `calc` JSON and `code` | The source tag (design), the tooltip explanation and the pay-slip grouping all come from the line. `calc` stores the inputs and the rule version used |
| Lines are whole taka (CHECK `amount = round(amount)`) | The rounding rule is applied per line, so net, bank sheet and pay slip agree to the taka with no rounding line |
| Edit = new line + old line removed (`replaces_line_id`) | Everything stays visible on the review screen ("Removed lines stay on the list, crossed out") and in the audit |
| `rules_snapshot` on the run | "Older payrolls keep the rule they were made with" (design); recompute uses the snapshot unless HR chooses "Recompute with current rules" before submit |
| Flags as rows with `severity` and resolution | Blocking flags stop Submit/Approve by a simple count (`blocking_flags` cache, recalculated in the same transaction) |
| Lock by triggers, not only service checks | The guarantee holds even for a bug or a manual SQL session (P-09) |
| `pay_manually` on the item | No-account and non-Janata employees are excluded from the bank sheet; set by the engine (non-Janata) or by HR resolving NO_BANK_ACCOUNT |

## 3. Queries

```sql
-- Inputs for one employee and month (engine)
SELECT a.*, k.kpi_percent, r.amount AS revenue_share
FROM employees e
LEFT JOIN attendance_summaries a ON a.employee_id = e.id AND a.month = $m
LEFT JOIN kpi_entries k          ON k.employee_id = e.id AND k.month = $m
LEFT JOIN revenue_share_entries r ON r.employee_id = e.id AND r.month = $m
WHERE e.id = $1;

-- Rule version in force for a month
SELECT DISTINCT ON (rule_type) rule_type, id, version, config
FROM salary_rule_versions
WHERE status IN ('PUBLISHED', 'ARCHIVED') AND effective_from <= $m
ORDER BY rule_type, effective_from DESC, version DESC;

-- Employees in a monthly run: a structure overlaps the month and they are active in it
SELECT DISTINCT e.id FROM employees e
JOIN salary_structures s ON s.employee_id = e.id
WHERE daterange(s.effective_from, s.effective_to, '[]') && daterange($m, ($m + interval '1 month' - interval '1 day')::date, '[]')
  AND e.status IN ('ACTIVE', 'SEPARATED')
  AND e.joining_date <= ($m + interval '1 month' - interval '1 day')::date
  AND (e.separation_date IS NULL OR e.separation_date >= $m);

-- Reconciliation (P-09): cached totals equal the lines
SELECT i.id FROM payroll_items i
JOIN LATERAL (
  SELECT coalesce(sum(amount) FILTER (WHERE kind='EARNING'),0) AS g,
         coalesce(sum(amount) FILTER (WHERE kind='DEDUCTION'),0) AS d
  FROM payroll_lines WHERE item_id = i.id AND removed_at IS NULL) l ON true
WHERE i.run_id = $1 AND (i.gross <> l.g OR i.deductions <> l.d);      -- must return 0 rows
```

**Rule lookup note:** a version that was replaced (ARCHIVED) still applies to the months it covered. `ux_rule_versions_published` keeps one published version per effective month. Publishing a new version for the same month archives the old one.
