# D2 · P4 · 04 Workflows: Bank Disbursement and Pay Slips

## 1. Bank sheet state machine

```mermaid
stateDiagram-v2
  [*] --> GENERATED: payroll.approved → rows + encrypted file
  GENERATED --> PREVIEW_SENT: preview_at reached (or immediately if already past)
  PREVIEW_SENT --> SCHEDULED: preview done, waiting for send_at
  GENERATED --> SEND_NOW_REQUIRED: approved after send_at
  GENERATED --> ON_HOLD: hold (reason)
  PREVIEW_SENT --> ON_HOLD: hold
  SCHEDULED --> ON_HOLD: hold
  SEND_NOW_REQUIRED --> ON_HOLD: hold
  ON_HOLD --> SCHEDULED: resume (CEO) before send_at
  ON_HOLD --> SEND_NOW_REQUIRED: resume after send_at
  SCHEDULED --> SENT: send_at reached → bank email accepted
  SEND_NOW_REQUIRED --> SENT: CEO Send now (confirm)
  SCHEDULED --> FAILED: 5 attempts failed
  SEND_NOW_REQUIRED --> FAILED
  FAILED --> SENT: retry succeeds
  SENT --> [*]
```

The design's timeline shows PREVIEW_SENT → SCHEDULED as two steps. SCHEDULED is set right after the preview email is accepted, so both steps tick at the preview time.

| Transition | Scheduled action / job | Notifications |
|---|---|---|
| generate | outbox handler `payroll.approved` → `documents:bank_sheet.xlsx`; schedule `bank_sheet.preview` (key `bank_sheet.preview:<sheetId>`) and `bank_sheet.send` (key `bank_sheet.send:<sheetId>`) | HR in-app "Bank sheet generated" |
| preview | `bank_sheet.preview` | `bank_sheet.preview` → HR, CEO (email + in-app; file attached, password not included) |
| hold / resume | scheduler hold/resume on both actions | `bank_sheet.held` / `bank_sheet.resumed` → HR, CEO in-app |
| send | `bank_sheet.send` or Send now | `bank_sheet.sent` → BANK (email + file); HR, CEO in-app |
| late approval | — | `bank_sheet.send_now_required` → CEO (+ reminder `bank_sheet.send_now`) |
| failure | after retries | `bank_sheet.failed` → HR, CEO, Admin |

Guards are registered with the scheduler (`scheduler.registerGuards('bank_sheet.send', …)`):
- Hold and Resume on the Scheduled actions screen run the same bank-sheet service.
- **Run now** on `bank_sheet.send` is refused unless the sheet is SEND_NOW_REQUIRED; that is what the "Send now" button is for.

## 2. Send (sequence)

```mermaid
sequenceDiagram
  participant S as Scheduler (bank_sheet.send)
  participant B as bank-sheets.service
  participant DB as Postgres
  participant N as notifications (email adapter)
  participant G as Gmail (official mailbox)
  S->>B: execute(sheetId)
  B->>DB: BEGIN; SELECT bank_sheets FOR UPDATE; sent_at null? status SCHEDULED/SEND_NOW_REQUIRED?
  B->>DB: create notification bank_sheet.sent (dedupe bank_sheet.sent:<sheetId>) with file attachment
  B->>DB: COMMIT
  N->>G: users.messages.send (from official mailbox, to bank email, cc)
  G-->>N: 200 id
  N->>DB: notification SENT → hook: sheet SENT, sent_at, notification_id; schedule payslips.send (+300 min)
  Note over N,DB: on final failure: sheet FAILED + failed_reason; alerts
```

The bank email's sent state is decided by the notification row (dedupe key), and the sheet update runs in the notification's success hook. So a retry after a provider timeout re-reads the notification and never sends twice, unless the provider accepted the email but timed out, as noted in P1/09. For the bank email the handler additionally checks Gmail's `Sent` label by our `Message-ID` header before retrying.

## 3. Pay slips

```mermaid
stateDiagram-v2
  [*] --> GENERATED: PDF built + protected (on bank sheet generation)
  [*] --> FAILED: birth date missing / render error
  GENERATED --> SCHEDULED: bank email SENT → payslips.send at +5 h
  SCHEDULED --> SENT: email accepted
  SCHEDULED --> FAILED: send failed after retries
  FAILED --> GENERATED: HR regenerates (after fixing data)
  FAILED --> SCHEDULED: HR resend
  SENT --> SENT: HR resend (new notification resend:n)
```

The run becomes COMPLETED when the bank sheet is SENT and the `payslips.send` action is DONE (every slip SENT or FAILED). Remaining failures stay visible on the Pay slips screen with Resend.

## 4. Portal access

```mermaid
flowchart LR
  L[Employee logs in] --> M{user has employee link?}
  M -- no --> X[403 / staff home]
  M -- yes --> P[/me: profile, pay slips, inbox/]
  P --> D[Download pay slip: GET /me/payslips/:id/file]
  D --> C{payslip.employee_id = session employee?}
  C -- no --> NF[404]
  C -- yes --> F[stream protected PDF, Content-Disposition attachment, audit download]
```
