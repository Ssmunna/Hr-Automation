# D2 · P1 · 03 Database: Onboarding

Schema: [onboarding.prisma](onboarding.prisma) · extras: [onboarding-extras.sql](onboarding-extras.sql) · card O-01. Back-relations on D1 models (Department, User, File, Candidate, Application) are already added in [core.prisma](../../D1-2026-12-09-hiring/phase-1-foundation/schema/core.prisma) and [hiring.prisma](../../D1-2026-12-09-hiring/phase-2-circular-intake/hiring.prisma), marked "D2 P1". They are Prisma-only and change no D1 table.

**Verified 3 Dec 2026:** the D1 + D2 P1 schema is valid on Prisma 6.19 and applies on PostgreSQL 18 (59 tables). These behaviours were tested and hold:
- overlapping salary structure periods are rejected;
- the employee code format is checked;
- an employee has one active bank account;
- an offer's total must equal earnings − deductions;
- an application has one live offer;
- a sent appointment letter can't change;
- the code sequence gives `SS-0001`.

## 1. ERD

```mermaid
erDiagram
  applications ||--o{ offers : "offers (one live)"
  candidates ||--o{ offers : receives
  departments ||--o{ offers : in
  offers ||--o{ offer_lines : "amounts"
  salary_components ||--o{ offer_lines : of
  offers ||--o| enrollments : "after Accept"
  offers ||--o| employees : "creates"
  candidates |o--o| employees : "became"
  users |o--o| employees : "login"
  files |o--o{ employees : photo
  departments ||--o{ employees : in
  employees ||--o{ employee_bank_accounts : "one active"
  employees ||--o{ salary_structures : "effective-dated, no overlap"
  salary_structures ||--o{ salary_structure_lines : amounts
  salary_components ||--o{ salary_structure_lines : of
  offers ||--o| appointment_letters : "letter"
  employees ||--o{ appointment_letters : receives
  employees ||--o{ id_card_requests : "one open"
```

## 2. Design choices

| Choice | Why |
|---|---|
| Offer and structure amounts as **lines per component** (not columns) | Admin can add components (Q24 "configurable"); the payroll engine iterates lines by role |
| Offer totals stored (`earnings_total`, `deductions_total`, `total_monthly`) with a CHECK | Lists show the total without recomputing; the CHECK stops drift |
| `salary_structures` effective-dated with a GiST exclusion on `daterange(from, to, '[]')` | One structure per day per employee, guaranteed by the database; history for the profile tab and for arrears (D2 P5) |
| Revise salary closes the previous period in the same transaction | The open-ended current period would otherwise overlap and be rejected, which is intended |
| Bank account: `account_number_enc` + HMAC `account_number_hash` + `last4` | Encrypted at rest (Q45); duplicate detection without decrypting; masked display |
| `is_janata` flag on the account | The bank sheet excludes non-Janata or missing accounts (Q29) without guessing from the bank name |
| Employee personal data copied from the candidate at approval | The employee record is the source from then on; the candidate stays as hiring history and can be anonymised independently (employees are never anonymised by the hiring job) |
| `employee_code_seq` Postgres sequence | No race between parallel approvals; staff import moves it past the highest imported number |
| `appointment_letters` stores the rendered HTML, frozen by trigger once sent | The legal record of what the person received, even if the template changes later |

## 3. Queries

```sql
-- Structure valid on a date (payroll, offer → structure checks)
SELECT s.*, l.component_id, l.amount
FROM salary_structures s JOIN salary_structure_lines l ON l.structure_id = s.id
WHERE s.employee_id = $1
  AND s.effective_from <= $date AND (s.effective_to IS NULL OR s.effective_to >= $date);

-- Structures overlapping a payroll month (proration splits on period boundaries)
SELECT * FROM salary_structures
WHERE employee_id = $1 AND daterange(effective_from, effective_to, '[]') && daterange($month_start, $month_end, '[]')
ORDER BY effective_from;

-- Revise salary (inside one transaction)
UPDATE salary_structures SET effective_to = $new_from::date - 1
WHERE employee_id = $1 AND effective_to IS NULL AND effective_from < $new_from;
INSERT INTO salary_structures (…, effective_from, effective_to, source) VALUES (…, $new_from, NULL, 'REVISION');

-- Offers waiting for an answer, for the expiry job
SELECT id FROM offers WHERE status = 'SENT' AND response_deadline < now();   -- ix_offers_waiting_response

-- Employees to activate
SELECT id FROM employees WHERE status = 'PRE_JOINING' AND joining_date <= $today_dhaka;  -- ix_employees_to_activate
```

A revision dated before the current period's start is rejected by the service. Changing history is done through arrears (D2 P5), never by rewriting past structures.

## 4. Sensitive data map

| Data | Stored | Who can read |
|---|---|---|
| Bank account number | `employee_bank_accounts.account_number_enc` | Decrypted only in the bank sheet job (D2 P4) and on Reveal by HR (audited) |
| NID | `employees.nid_enc` (copied ciphertext from `candidates`) | HR Reveal (audited) |
| Salary (offer lines, structures) | plain decimals | `offer.view`, `payroll.view` (HR, CEO); never Admin, Marketing, supervisors |
| Photo, blood group, emergency phone | plain | HR, Marketing (ID card fields only) |
| Date of birth | plain date | HR; used to derive the pay-slip password |
