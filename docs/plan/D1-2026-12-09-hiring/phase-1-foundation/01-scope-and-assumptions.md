# D1 · P1 · 01 Executive Summary, Scope, Assumptions

## Executive summary

SAF replaces HR's manual chasing with a workflow system. Each step that needs a person (approve a circular, sort CVs, approve a shortlist, give interview feedback, decide on a candidate, fill the offer, approve payroll) creates a task for that person, notifies them, and reminds them once a day in a single digest until they act. Steps that need no person (greetings, booking confirmations, delayed rejection and offer emails, attendance and KPI pulls, bank email, pay slips) run on schedules that admins can configure.

SAF is delivered on two dates, built by one developer using Claude Code for implementation, on a single Hostinger VPS:

| Delivery | Date | Contents |
|---|---|---|
| **D1** | **Wed 9 Dec 2026** | Everything hiring needs: platform (this phase) + circular → application (web and email) → CV sorting → shortlist approval → interview booking with panels → feedback and routing → CEO interview and decision → delayed rejections, with email, in-app, Telegram and (when Meta approves) WhatsApp; form, template and notification-rule editors |
| **D2** | **Thu 17 Dec 2026** | Everything else: offer, accept/decline, enrollment, appointment letter, ID card, employee accounts, staff import, attendance, KPI, revenue share, salary rules and sheet, approval, bank sheet, pay slips, employee portal, off-cycle pay (bonus, arrears, settlement, tax/PF) |

The first real payroll is December salary, built in SAF on 2 Jan 2027, checked against HR's manual sheet, then sent to the bank on 10 Jan 2027.

This phase (D1 · Phase 1) is the platform that both deliveries depend on. It is built first, in the opening days of D1.

## This phase's scope (D1 · Phase 1 Foundation)

**In this phase**

| Area | Included |
|---|---|
| Platform | pnpm monorepo, Express 5 API (JS), React + TS web app, shared Zod package, PM2 + Nginx deployment on the VPS, CI |
| Identity | Email + password login, invitations, password reset, sessions, lockout |
| Access | Roles, permissions, department scope, per-circular assignment hook, CEO delegation records |
| Configuration | Departments, settings (typed by Zod), weekend days, holiday calendar, office locations |
| Forms | Form definitions, versions, fields, publish, Zod compiler (shared), renderer, submissions with encrypted sensitive answers |
| Messaging | Event registry, channel rules, templates with versions and preview, email (Gmail API) and in-app delivery, WhatsApp and Telegram adapters (built, switched off) |
| Automation | Outbox, BullMQ queues, scheduled actions, reminder digest, escalation, quiet hours, job admin screen |
| Records | Audit log (append-only), files in MinIO with app-signed links |
| Operations | Backups off the VPS, deploy and rollback script, health checks, logs |

**Not in v1 (neither delivery)**

Google SSO and 2FA (Q38), AI CV parsing, Google Calendar sync, job-portal APIs (Bdjobs/LinkedIn), Google Sheets sync (Q11), multi-company, leave management (EZ HR owns leave), SMS, mobile app, Bangla templates (the structure supports them; Q42). Facebook auto-post comes after D2 (Q48).

## Assumptions

Items marked **[confirm]** come from no document; they are placeholders until the owner in [00-decisions.md §7](../../00-decisions.md#7-inputs-still-missing-blockers) confirms them.

| # | Assumption | Effect if wrong |
|---|---|---|
| A1 | Single company, ~100–500 staff, ~2,000 applications/month, ~300 WhatsApp messages/month | Small data: no partitioning; one VPS is enough |
| A2 | Time zone Asia/Dhaka for all business rules; instants stored as `timestamptz` | — |
| A3 | Weekend default Friday + Saturday, configurable (Q43) | Setting change only |
| A4 | **[confirm]** Hostinger VPS plan with ≥ 2 vCPU, 8 GB RAM, 100 GB NVMe (KVM 2 class) | Headless Chrome (PDF), Postgres, Redis and MinIO share the box; 4 GB would be tight |
| A5 | Google Workspace domain with admin access, so a service account with domain-wide delegation can send as `hr@` and read `jobs@` | Without it: SMTP relay for sending and IMAP for intake (more setup, same design) |
| A6 | **[confirm]** EZ HR offers no usable API at first; HR uploads a monthly attendance export | Parser for the real export format is built in D2 once a sample exists |
| A7 | **[confirm]** Janata Bank accepts an emailed, password-protected `.xlsx` | Column layout is admin-configured; delivery method may change in D2 |
| A8 | Tracker KPI API follows the contract in 00-decisions §4 | Manual KPI entry is always available |
| A9 | Employee codes are unique and stable across SAF, EZ HR and the tracker | Matching on import fails; a code-mapping table would be needed |
| A10 | Candidates have no accounts; they act through single-purpose signed links | — |
| A11 | Salary amounts in BDT only, whole-taka bank amounts | — |

## Glossary

| Term | Meaning in SAF |
|---|---|
| Circular | A job post for one position in one department |
| Lead | An application email received in `jobs@` that has not yet become an application |
| Application | One candidate applying to one circular |
| Assignment | A user given a job on one circular: CV sorter, interviewer or tech reviewer |
| Panel | All interviewers attached to one booked interview |
| Scheduled action | A business action set to run at a future time (e.g. send offer at 23:00 → moved to 09:00) |
| Digest | One daily message listing all of a user's pending actions |
| Payroll run | The salary sheet for one month (or one off-cycle payment in D2) |
