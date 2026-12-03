# SAF: Decisions Record

Status: agreed with Munna on 3 Dec 2026, question by question (Q1–Q50). Delivery dates and folder structure revised the same day (Q3, Q50).
Sources of truth: "SAF HR Automation – Build Plan for CEO Approval.docx" (28 Nov 2026) and Munna's requirements brief. The HR PDF ("Instructions for Developer") is **not** used as a source, per Munna's instruction. The earlier `DATABASE_DESIGN.md` / `schema.prisma` draft is **not** reused; the database is designed again (Q49).

Every later plan file follows this record. If a decision changes, edit the row here first, then the plan files.

## 1. Team, releases, scope

| Q | Topic | Decision |
|---|---|---|
| 2 | Team | One developer (Munna), implementing with Claude Code (parallel sessions, Munna reviews) |
| 3 | Deliveries | **D1 Wed 9 Dec 2026**: everything hiring needs · **D2 Thu 17 Dec 2026**: everything else (onboarding, payroll, disbursement, pay slips, off-cycle). First real payroll 2 Jan 2027, first bank send 10 Jan 2027. Dates and scope fixed by Munna |
| 4 | Hiring extras | All in D1: form builder with versioning, email template module, in-app + Telegram notifications, application intake from email |
| 28 | Off-cycle pay | In scope in D2: festival bonus, arrears, final settlement, tax/PF |
| 48 | Facebook auto-post | After D2 (backlog). D1 gives a job page + ready-to-paste text |
| 50 | Plan format | `docs/plan/` with one folder per delivery date (D1, D2), each holding that date's scope (`00-scope.md`) split into phase folders |

## 2. Recruitment

| Q | Topic | Decision |
|---|---|---|
| 20 | Circular | Supervisor creates → **HR approves** (or edits) → job page + ready-to-paste text. Daily reminder to HR until approved |
| 21 | Application form | Minimal + appointment-letter fields: name, phone, email, CV, education, experience, expected salary, address, father's name, NID number. No bank/blood group/photo. Admin can add fields |
| 33 | Email intake | Google Workspace mailbox (e.g. `jobs@`), Gmail API poll every 5 min → **lead** (email + CV) → auto-reply with form link → full application on form submit. No AI parsing. Job portals forward to this mailbox |
| 11 | CV sorting | **Only in SAF** (no Google Sheet) by users with the CV-sorter assignment for that circular/department |
| 12 | Shortlist approval | **HR or CEO** (whoever is first) approves the shortlist → interview invitations with booking link go out |
| 13 | Order and assignment | CV shortlist → interview. **Who sorts and who interviews is assigned per circular** (no hardcoded Riad/Shahed) |
| 18 | Interview panel | Slot owned by one interviewer; other assigned interviewers can be added to the panel; each gives separate feedback |
| 17 | Interview mode | On-site (office address + map link) or online (interviewer pastes a meeting link). No Google Calendar sync in v1 |
| 14, 15 | Routing after interview (tech and non-tech, same rule) | All assigned reviewers Like → CEO interview invitation · Some Like → CEO decides whether to interview · **None Like → auto reject** |
| 16 | Rejection emails | Every stage (not shortlisted, interview reject, CEO declines to interview, CEO reject) has its own template, random **20–48 h** delay, each toggleable |
| 19 | Templates / wording | Every email is a template admins can create/edit. Before the CEO interview: "invited to the final interview"; "selected" only after CEO Select |

## 3. Offer, onboarding

| Q | Topic | Decision |
|---|---|---|
| 10 | Offer acceptance | Offer email (sent 10 h after CEO submit) has **Accept / Decline**, 3-day deadline (configurable), daily reminder. Accept → enrollment form. Decline/expiry → HR + CEO notified |
| 9 | Enrollment | SAF enrollment form, prefilled from the application. HR exports CSV for EZ HR until EZ HR offers an API |
| 22 | Appointment letter | **Email built from a template** (per department/role), not a PDF. A print-friendly view is available in SAF |
| 23 | ID card | Pending list for Marketing, bulk select, export CSV + photo ZIP, bulk mark done, email to employee |
| — | Salary structure | Created from the CEO offer when the letter is issued, **effective from the joining date**; first month prorated |

## 4. Payroll and disbursement

| Q | Topic | Decision |
|---|---|---|
| 7 | Attendance | Pulled on the **2nd at 10:00** Asia/Dhaka, configurable. HR file upload until the EZ HR API is known |
| 6 | KPI | SAF **calls the tracker API** (Munna builds it to SAF's contract, see below); manual entry/upload also possible |
| 6 | Revenue share | **Entered manually in SAF** by users holding the `payroll.revenue_share.set` permission |
| 24, 25 | Salary rules | Configurable rule engine. Placeholder defaults until HR sends the real rules (table below) |
| 26 | Missing KPI | Employee flagged; a permitted user enters KPI % with a reason; the CEO cannot approve while flags remain |
| 27 | Existing staff | Excel/CSV bulk import (employee, department, salary components, bank account) with an error report, in D2 (before the November parallel run) |
| 8 | Bank flow | One approval: CEO approves salary sheet → bank sheet generated → HR + CEO preview 2 days before, with **Hold** → sent on the 10th at 10:00. 10th on a weekend/holiday → previous working day. Approved after the send date → no auto send; CEO gets **Send now** |
| 30 | Bank file | `.xlsx` in Janata Bank's layout (column mapping configured by admin), password-protected; password given to the bank once, outside email |
| 29 | No Janata account | Flagged, left out of the bank sheet; HR pays manually and marks "paid manually" |
| 31, 32 | Pay slip | PDF attachment (password = employee code + birth year, e.g. `SS0012-1995`, admin can turn off) + employee portal history. Sent 5 h after the bank email |
| 44 | CEO absent | CEO sets a delegate for a date range; delegate approves "on behalf of CEO", logged in audit |

Placeholder salary rules (replace when HR sends the real ones):

| Rule | Default |
|---|---|
| Per-day rate | (fixed + house rent) / 30 |
| Absence / unpaid leave | 1 × per-day rate per day |
| Late | every 3 lates = 1 day deduction |
| Attendance allowance | full if 0 absences and ≤ 2 lates, else 0 |
| Overtime | hourly = fixed / 208 × level rate, capped by the offer's max hours |
| DPS | fixed monthly deduction |
| Variable salary | variable × KPI % (capped at 100 %) |
| Rounding | nearest whole taka (.5 up) |
| Proration (join/leave mid-month) | calendar days |

Tracker KPI contract (SAF pulls; Munna implements in the tracker):

```http
GET /api/saf/v1/kpi?month=2026-12
X-API-Key: <secret stored encrypted in SAF settings>

200 OK
{
  "month": "2026-12",
  "generatedAt": "2027-01-02T03:00:00Z",
  "items": [
    { "employeeCode": "SS-0012", "kpiPercent": 87.5 }
  ]
}
```
Rules: `employeeCode` must match SAF's employee code; `kpiPercent` is a number ≥ 0 with up to 2 decimals; missing employees are flagged, not assumed 0.

## 5. Channels and integrations

| Q | Topic | Decision |
|---|---|---|
| 34 | Outgoing email | Google Workspace (Gmail API) from `hr@`; SPF/DKIM/DMARC on the domain; bank email from the official mailbox |
| 36 | WhatsApp | Meta Cloud API direct. Built in D1 but **off** until Meta verification + template approval; email covers candidates until then |
| 35 | Telegram | **Staff only** (reminders/approvals), linked via the bot's `/start` deep link |
| — | In-app | Bell + inbox for all logged-in users |

## 6. Platform

| Q | Topic | Decision |
|---|---|---|
| 37 | Tenancy and scale | Single company (Second Source), ~100–500 staff, ~2,000 applications/month. No `companyId` |
| 38 | Login | **Email + password only** (no Google SSO). Candidates have no accounts (signed, expiring links). Employees log in for pay slips/profile |
| 39 | Hosting | **Hostinger VPS, one domain, no Docker**: Nginx (TLS via certbot) → PM2 (`api`, `worker`), PostgreSQL and Redis installed on the host |
| 40 | Files | **MinIO on the same VPS**, private buckets, short-lived signed URLs |
| 41 | Backups | Nightly encrypted DB dump + MinIO mirror **off the VPS**, 30-day retention, monthly restore test |
| 42 | Language | English templates; locale field + Bangla-capable PDF fonts so Bangla can be added later |
| 43 | Reminders | One daily digest per user at 10:00; **weekend days configurable** (default Fri + Sat) + holiday calendar; escalate to HR after 3 ignored days; quiet hours 21:00–09:00 for delayed messages |
| 45 | Encryption | App-level AES-256-GCM for bank account numbers and NID; salary protected by permissions, audit log and encrypted backups |
| 46 | Repo | pnpm monorepo: `apps/api` (Express, JS), `apps/web` (React, TS), `packages/schemas` (Zod in JS + generated `.d.ts`) |
| 47 | Retention | Rejected candidates anonymized after 12 months (configurable) |
| — | UI design | Finished design delivered 3 Dec 2026: 135 PNGs in `SAF HR App Design-png/` + token guide. **Light theme only**, teal primary `#0F766E`, Inter. How it maps onto the stack: [design/00-design-implementation.md](design/00-design-implementation.md) |

## 7. Inputs still missing (blockers)

Any input that is late ships as a placeholder. Payroll placeholders must be corrected before the first real run on 2 Jan 2027.

| Input | From | Needed by | If late |
|---|---|---|---|
| Google Workspace admin access (service account for `hr@` send, `jobs@` read) | Munna | **Thu 3 Dec** | No email in D1; fallback SMTP relay |
| WhatsApp SIM + trade license, start Meta verification | Munna / Admin | **Thu 3 Dec** | Candidates get email only until approved |
| Application and circular form fields confirmed | HR | Sat 5 Dec | Q21 list used |
| Departments, staff users and roles, sorters/interviewers/tech reviewers, office address + map link | HR | Sun 6 Dec | D1 launches with HR and CEO only |
| Telegram bot token | Munna | Mon 7 Dec | Email + in-app only |
| Greeting, invitation, final-interview, rejection wording | HR | Mon 7 Dec | Developer defaults, HR edits later |
| Offer and appointment-letter wording per department/role | HR | Thu 10 Dec | Developer defaults |
| Real salary rules (or current salary Excel with formulas) | HR | Thu 10 Dec | Placeholder rules |
| Existing staff Excel (components + Janata accounts) | HR | Fri 11 Dec | No parallel run |
| EZ HR attendance export sample (November) | HR | Fri 11 Dec | Importer built on a guessed format |
| Tracker KPI API (contract §4) | Munna | Fri 11 Dec | Manual KPI entry |
| Janata Bank template, bank email, password hand-over | HR / Accounts | Sat 12 Dec | Generic xlsx layout; real mapping set before 10 Jan |
| Festival bonus, arrears, settlement rules; TDS amounts, PF % | HR | Mon 14 Dec | Placeholders |
| November manual salary sheet (parallel run) | HR | Tue 15 Dec | Parallel run moves to the January run |
