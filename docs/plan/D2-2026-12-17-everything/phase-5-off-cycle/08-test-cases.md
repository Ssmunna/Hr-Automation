# D2 · P5 · 08 Test Cases: Off-cycle Pay, Tax and PF

| ID | Type | Case | Expected |
|---|---|---|---|
| OC-01 | I | Create a festival bonus run in December while the December monthly run exists | Allowed (X-01) |
| OC-02 | I | Second bonus run with the same title in 2027 | 409 |
| OC-03 | U | Bonus B1 (Riad, Fixed 50,000, ≥ 6 months) | 50,000 |
| OC-04 | U | Bonus B2 (2 months' service) with EXCLUDE / PRORATE | excluded with reason / 8,333 (X-02 "done when") |
| OC-05 | U | Separated before the cutoff | not included |
| OC-06 | I | Bonus run end to end (fake clock): compute → HR review → CEO approve → bank sheet on pay date (previous working day) → pay slips | Same pipeline; bank sheet title "Eid-ul-Fitr bonus 2027"; slip shows a BONUS line only |
| OC-07 | U | Arrears calculator A1 / A2 | 8,760 / 4,521 (lines 2,581 · 1,032 · 908) |
| OC-08 | I | Arrears line without reason | 400 |
| OC-09 | I | Arrears run pay slip | Lines show "Arrears: Fixed salary, Jan 2027" with the period (X-03) |
| OC-10 | I | Salary revision dated inside an approved month | `INVALID_STATE` "Use an arrears run" |
| OC-11 | I | Record separation on 20 Jan; January monthly run | Paid 1–20 Jan, LEFT_MID_MONTH |
| OC-12 | U | Settlement S1 (leave 5 days, recovery 3,000) | net 6,333 |
| OC-13 | I | Second live settlement for the same employee | 409 |
| OC-14 | I | February monthly run after a 20 Jan separation | Employee not included (X-04) |
| OC-15 | I | Login of a separated employee after 90 days | Disabled; sessions revoked |
| OC-16 | U | TDS 1,500 + PF 5 %/5 % on Fixed 50,000 (engine example H) | deductions 4,000; employer PF INFO 2,500, not in net (X-05) |
| OC-17 | I | Change TDS for an approved month | `INVALID_STATE` |
| OC-18 | I | Change TDS for the month in review | Run shows "Inputs changed" |
| OC-19 | E | Wizard: choose type → details for each of the three types | Matches the four "New run" PNGs; steps 3–4 open the review screens |
