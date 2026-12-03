# D1 · P4 · 08 Test Cases: CEO Decision & Rejections

## CEO choice and decision (H-14 … H-16)

| ID | Type | Case | Expected |
|---|---|---|---|
| CE-01 | I | CEO takes the final interview on a CEO_CHOICE_PENDING application | FINAL_INVITED; FINAL invitation + token; `final_interview.invited`; `ceo.choice` reminders closed; decision row |
| CE-02 | I | CEO rejects without a note / with a note | 400 / REJECTED (CEO_DECLINED_INTERVIEW) with a scheduled rejection |
| CE-03 | I | Double click with the same Idempotency-Key | Same response, one decision |
| CE-04 | I | CEO and delegate decide at the same moment | One 200, one `INVALID_STATE` naming the first decider |
| CE-05 | I | Delegate with `selection.decide` during the delegation / after it ended | 200 with `on_behalf_of_user_id` = CEO / 403 |
| CE-06 | I | HR calls `/decisions/:id/final` | 403 |
| CE-07 | I | Final interview `interview.complete` | CEO_DECISION_PENDING; `ceo.decide` reminder for CEO + delegate |
| CE-08 | I | CEO selects | SELECTED; `selection.selected` to HR and CEO; **no** candidate notification |
| CE-09 | I | Decide on an application in the wrong status | `INVALID_STATE` |
| CE-10 | I | CEO has no FINAL slots in the window when the invitation goes out | `slots.needed` to CEO + HR; candidate page shows the empty state |
| CE-11 | I | Final-interview email rendered | Contains "final interview" and the map link; contains neither "selected" nor "congratulations" |
| CE-12 | E | CEO flow on desktop: choice → candidate books CEO slot (fake clock) → decision → select confirm | Matches the CEO PNGs |
| CE-13 | E | Delegate logs in | Amber "Acting on behalf of the CEO" banner; same actions available |

## Rejection pipeline (H-17)

| ID | Type | Case | Expected |
|---|---|---|---|
| RE-01 | U | `pickRunAt` table in [04 §4](04-workflows.md) | All rows pass |
| RE-02 | U | 10,000 draws for a 20–48 h window from random start times | Every result within the window and outside 21:00–09:00 Dhaka |
| RE-03 | I | Each of the four stages raises a rejection | Correct stage, template event, action with key `rejection.send:<id>:<stage>` |
| RE-04 | I | Stage event switched off | REJECTED, `rejection_action_id` null, UI state OFF |
| RE-05 | I | Action runs (fake clock) | `rejection.<stage>` email SENT; status page now shows the polite message |
| RE-06 | I | Hold, then time passes, then resume | Nothing sent while held; resume after `run_at` → sent at the next allowed minute |
| RE-07 | I | Cancel email | Action CANCELLED; never sent; application stays REJECTED |
| RE-08 | I | Reopen before sending | Action CANCELLED; application ON_HOLD; rejection fields cleared; CEO decisions superseded; audit with reason |
| RE-09 | I | Reopen after the email was SENT | `INVALID_STATE` "already told" |
| RE-10 | I | Reopen → re-invite final → CEO decides again | New live decision allowed; old one superseded; new rejection key gets the `:r1` suffix if rejected again |
| RE-11 | I | Reject an application with a BOOKED interview (e.g. withdrawn path) | Interview CANCELLED, slot OPEN, `interview.complete` cancelled, invitations revoked, reminders closed |
| RE-12 | I | Rejection template that uses `{{rejectionReason}}` | Publish blocked (unknown variable) |
| RE-13 | I | Processor runs after the application was reopened (race) | No email; action DONE as a no-op with a note |
| RE-14 | I | "Run now" on a rejection at 22:00 Dhaka | Refused (quiet hours) |
