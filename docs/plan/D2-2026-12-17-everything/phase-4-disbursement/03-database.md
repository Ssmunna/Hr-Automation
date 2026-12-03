# D2 · P4 · 03 Database: Disbursement

Schema: [disbursement.prisma](disbursement.prisma) · extras: [disbursement-extras.sql](disbursement-extras.sql) · card B-01.

**Verified 3 Dec 2026:** D1 + D2 P1–P4 is valid on Prisma 6.19 and applies on PostgreSQL 18 (76 tables). These behaviours were tested and hold:
- one bank sheet per run;
- an included row can't have an exclude reason;
- Hold needs a reason;
- after SENT, row amounts can't change, but the "paid manually" mark still can.

## 1. ERD

```mermaid
erDiagram
  payroll_runs ||--o| bank_sheets : "one per approved run"
  bank_sheets ||--o{ bank_sheet_rows : "included + excluded"
  payroll_items ||--o| bank_sheet_rows : "amount = net"
  payroll_items ||--o| payslips : "one pay slip"
  files |o--o| bank_sheets : "encrypted .xlsx"
  files |o--o| payslips : "protected PDF"
  bank_templates }o..o{ bank_sheets : "snapshot in template_snapshot"
```

## 2. Design choices

| Choice | Why |
|---|---|
| No account numbers in `bank_sheet_rows` (only `account_last4`) | The full number exists only encrypted in `employee_bank_accounts` and inside the password-protected file |
| `template_snapshot` on the sheet | The template can change later without altering what was sent |
| Rows final after SENT (trigger), except paid-manually fields | The sent sheet is a financial record; manual payment of excluded people happens after the send |
| One sheet per run (`run_id` unique), file regenerated in place before sending | Simple "one live sheet per run" rule (B-01); history of file versions is kept by `files` rows + audit |
| `payslips` keyed by `payroll_item_id` | One slip per person per run; off-cycle runs produce their own slips |

## 3. Queries

```sql
-- Bank sheet totals check (B-02 "done when")
SELECT s.total_amount = coalesce(sum(r.amount) FILTER (WHERE r.included), 0) AS ok
FROM bank_sheets s JOIN bank_sheet_rows r ON r.sheet_id = s.id
WHERE s.id = $1 GROUP BY s.total_amount;

-- Sheet rows vs run items (no one lost)
SELECT i.id FROM payroll_items i
LEFT JOIN bank_sheet_rows r ON r.payroll_item_id = i.id AND r.sheet_id = $sheet
WHERE i.run_id = $run AND r.id IS NULL;                     -- must be empty

-- Employee's pay slips (portal)
SELECT p.id, r.title, r.month, i.net, p.status, p.sent_at
FROM payslips p JOIN payroll_items i ON i.id = p.payroll_item_id JOIN payroll_runs r ON r.id = p.run_id
WHERE p.employee_id = $me_employee AND p.file_id IS NOT NULL
ORDER BY r.month DESC, r.created_at DESC;
```
