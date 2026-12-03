# D2 · P3 · 04 Workflows: Payroll Run

Database: [P2 payroll.prisma](../phase-2-payroll-inputs/payroll.prisma) (all payroll tables) and its [extras](../phase-2-payroll-inputs/payroll-extras.sql) (lock triggers). Phase 3 adds no tables.

## 1. Run state machine (salary sheet)

```mermaid
stateDiagram-v2
  [*] --> DRAFT: monthly job (2nd 10:00) / HR creates
  DRAFT --> COMPUTING: HR compute
  HR_REVIEW --> COMPUTING: HR recompute
  COMPUTING --> HR_REVIEW: compute done
  COMPUTING --> DRAFT: compute failed (first time)
  COMPUTING --> HR_REVIEW: compute failed on recompute (previous lines kept)
  HR_REVIEW --> CEO_REVIEW: submit (0 blocking flags, checks pass)
  CEO_REVIEW --> HR_REVIEW: CEO returns / HR pulls back (reason)
  CEO_REVIEW --> APPROVED: CEO or delegate approves (locked)
  APPROVED --> DISBURSING: bank sheet scheduled (D2 P4)
  DISBURSING --> COMPLETED: bank email sent + pay slips sent (D2 P4)
  DRAFT --> CANCELLED: HR cancel (reason)
  HR_REVIEW --> CANCELLED: HR cancel (reason)
```

| Transition | Actor (permission) | Reminders | Events |
|---|---|---|---|
| create | SYSTEM / HR (`payroll.prepare`) | `payroll.attendance` (P2) | `payroll.attendance_due` |
| compute done | SYSTEM | open `payroll.review` (HR) | `payroll.ready_for_review` |
| submit | HR (`payroll.prepare`) | close `payroll.review`; open `payroll.approve` (CEO + delegates) | `payroll.approval_requested` |
| return / pull back | CEO (`payroll.approve`) / HR | close `payroll.approve`; open `payroll.review` | `payroll.returned` (HR) |
| approve | CEO / delegate (`payroll.approve`) | close `payroll.approve` | `payroll.approved` → disbursement |
| cancel | HR | close all run reminders | — |

All transitions go through `payroll.service.transition()`, which works like `applications.transition()`: an edge table, a conditional update on status + version, a history row and an audit row. The DB triggers add the hard stop after approval.

## 2. Compute (job)

```mermaid
sequenceDiagram
  participant H as HR
  participant A as API
  participant W as Worker (payroll:compute)
  participant DB as Postgres
  H->>A: POST /payroll/runs/:id/compute {useCurrentRules?}
  A->>DB: run DRAFT/HR_REVIEW → COMPUTING (history)
  A->>W: enqueue compute (jobId = run id + computeSeq)
  W->>DB: SELECT run FOR UPDATE; rules (snapshot or current); eligible employees
  Note over W,DB: one transaction for the whole run
  loop batches of 50 (loading)
    W->>DB: load inputs; computeItem() (pure); upsert items; regenerate system lines; flags; totals
  end
  W->>DB: delete ineligible items; run totals + flag counts; computed_at; → HR_REVIEW; reminder payroll.review; outbox
  H->>A: GET /payroll/runs/:id (poll every 3 s while COMPUTING)
```

## 3. Recompute rules (system lines vs manual work)

The rule is deterministic so HR never loses their edits:

1. **Manual lines** (MANUAL_HR, MANUAL_CEO), active or removed, are kept as they are.
2. **System lines** (every other source) are deleted and regenerated from the engine output.
3. **Overrides carry over by `code`:** if the old system line with code X was removed (removed directly or replaced by an edit), the new system line with code X is created **already removed**, with the same reason, remover and time. Any manual line that replaced the old X line gets its `replaces_line_id` pointed at the new X line.
4. If the engine no longer produces code X (e.g. KPI now 0), the override has nothing to attach to. It is dropped, and a run warning says "Override on VARIABLE for SS-0012 no longer applies".
5. Item and run totals are recalculated from the active lines.

```js
// payroll/recompute.js (shape)
export function mergeLines(oldLines, engineLines, actor) {
  const overrides = new Map(oldLines.filter(isSystem).filter((l) => l.removedAt).map((l) => [l.code, l]));
  const manual = oldLines.filter(isManual);
  const fresh = engineLines.map((l) => {
    const o = overrides.get(l.code);
    return o ? { ...l, removedAt: o.removedAt, removedById: o.removedById, removedReason: o.removedReason } : l;
  });
  return { keep: manual, insert: fresh, repoint: manual.filter((m) => m.replacesLineId && overrides.has(codeOf(m.replacesLineId))) };
}
```

## 4. Approval and delegation

```mermaid
sequenceDiagram
  participant C as CEO / delegate
  participant A as API
  participant DB as Postgres
  participant O as Outbox handler (disbursement)
  C->>A: POST /payroll/runs/:id/approve (Idempotency-Key)
  A->>A: can(user, 'payroll.approve') → direct or via active delegation (onBehalfOf = CEO)
  A->>DB: BEGIN; SELECT run FOR UPDATE; status CEO_REVIEW? blocking_flags = 0? reconciliation ok?
  A->>DB: → APPROVED (approved_by, approved_at, on_behalf_of); history; audit; close reminders; outbox payroll.approved
  A->>DB: COMMIT
  O->>DB: create bank sheet + send-date scheduled action (D2 P4)
```

**Reminder cadence:** `payroll.approve` follows the standard daily digest (10:00, working days) from the day the run is submitted and escalates to HR after 3 working days. The scope wording "reminders from the 2nd" is met because the run is created on the 2nd and HR's `payroll.review` reminder starts then; the CEO's starts at submit.
