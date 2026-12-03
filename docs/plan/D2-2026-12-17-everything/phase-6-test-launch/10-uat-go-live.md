# D2 · P6 · 10 UAT, Production Setup and Go-Live (T-03)

**When:** Thu 17 Dec. UAT 09:30–12:00 with HR and the CEO on staging; production setup in the afternoon; go-live by 18:00.

## 1. UAT sign-off sheet (staging)

| # | Check | Expected | ✓ / ✗ |
|---|---|---|---|
| 1 | CEO fills an offer; the total adds up; submit | Email at +10 h (or 09:00); Accept/Decline page works on a phone | |
| 2 | Candidate accepts, completes enrollment | HR sees the bank number masked; Reveal is audited | |
| 3 | HR approves enrollment, sends the appointment letter | Department/role template used; print view OK | |
| 4 | Marketing exports ID cards (CSV + ZIP), marks done | Employee gets "ID card ready" | |
| 5 | HR imports the staff Excel | Per-row errors; good rows created | |
| 6 | November parallel run result reviewed | Signed (T-02) | |
| 7 | HR edits a line with a reason; CEO adds Others addition; CEO approves | After approval nothing can change | |
| 8 | Bank sheet preview arrives; the file opens only with the password; Hold stops the send; Thursday move when the 10th is Saturday (shown on the calculator screen) | | |
| 9 | Pay slips 5 h after the bank email; open with `CODE-YEAR`; portal history | | |
| 10 | Festival bonus run and a final settlement run go through the same path | | |
| 11 | Delegate approves on the CEO's behalf; audit shows it | | |

## 2. Production setup (afternoon)

| # | Item |
|---|---|
| 1 | Merge, CI green, tag `d2.0.0`; `deploy.sh` (pre-migration dump → `migrate deploy` adds the onboarding, payroll and disbursement tables) |
| 2 | `seed:base` adds D2 roles/permissions, events, templates, salary components, rule versions |
| 3 | Import the confirmed rules (`rules:import rules-confirmed.json`) |
| 4 | Bank template: Janata layout, bank email, official mailbox, password (set by HR in the UI; given to the bank by phone) |
| 5 | Production staff import (real Excel), then **Invite to portal** after HR's go-ahead |
| 6 | Tax and PF settings per employee (import or screen) |
| 7 | Settings: attendance day 2 / 10:00, bank day 10 / 10:00, preview 2 days, pay slips +300 min, pay-slip password on |
| 8 | Tracker integration (base URL + API key), test connection |
| 9 | Move the candidates selected 9–16 Dec into SAF with "Record an offer already sent" (T-03 "done when") |
| 10 | Remove the D1 offer bridge banner (`hiring.offer_bridge_note` cleared) |

## 3. Production smoke test

1. Create a test employee "SAF Smoke Test" with Munna's email, a dummy Janata account, joining date 1 Jan 2025 (so the bonus service rule passes) and a structure with Fixed salary 1 taka.
2. Create a FESTIVAL_BONUS run "Smoke test bonus" limited to the test employee (`employeeIds`), 100 % → 1 taka, pay date tomorrow.
3. Compute → submit → approve as the CEO.
4. Check: the bank sheet is generated and the preview email arrives at HR + CEO. Then **Hold** it (reason "smoke test"). A held sheet never sends; it simply stays on hold, so nothing reaches the bank.
5. Generate the pay slip and open it with the password.
6. Clean up: separate the test employee. The run stays as an audited record ("Smoke test bonus", bank sheet on hold with the reason "smoke test").

Approved runs can't be deleted (trigger), so the smoke test uses a 1-taka bonus run that is held before sending, not a fake monthly run.

## 4. After go-live: the first real cycle

| Date | What happens | Who watches |
|---|---|---|
| 17 Dec | Offers for 9–16 Dec selections recorded; new offers through SAF | HR, CEO |
| 2 Jan 2027, 10:00 | December run created; KPI pulled; HR asked for attendance | Munna (hypercare), HR |
| 2–5 Jan | HR uploads attendance, computes, reviews; CEO approves | HR, CEO |
| Thu 7 Jan, 09:00 | Bank sheet preview to HR + CEO | HR, CEO |
| Sun 10 Jan, 10:00 | Bank email to Janata Bank | Munna checks the delivery log |
| Sun 10 Jan, 15:00 | Pay slips emailed | Munna, HR |

## 5. Rollback

- App: `deploy.sh --rollback` returns to `d1.x` and hiring keeps working. The D2 tables stay in the database, unused (migrations are forward-only).
- Payroll problems before the 10th: Hold the bank sheet (HR or CEO) and fix forward. Nothing reaches the bank while it is held.
