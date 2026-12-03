# D1 · P1 · 02 Roles and Permissions

## 1. Access model: three layers

| Layer | Stored in | Example | Checked by |
|---|---|---|---|
| **Global role** | `user_roles` with `department_id = NULL` | Maria is HR | `can(user, 'payroll.view')` |
| **Department role** | `user_roles` with a department | Karim is Supervisor of Engineering | `can(user, 'circular.create', { departmentId })` |
| **Circular assignment** (D1) | `circular_assignments` | Riad is tech reviewer on circular "Backend Engineer" | `isAssigned(user, circularId, 'TECH_REVIEWER')` |

Rules:
1. Permissions belong to roles; users get roles. No permission is granted to a user directly, except through delegation.
2. A department role only covers records of that department. A global role covers all departments.
3. CV sorter, interviewer and tech reviewer are **roles that make a user eligible**; the actual right to act on a circular comes from the assignment (Q13). HR or the department supervisor assigns.
4. **Delegation** (Q44): the CEO can give a named user a list of permission keys (e.g. `payroll.approve`, `bank_sheet.release`) for a date range. Actions taken that way are audited with `on_behalf_of_user_id` = CEO.
5. **Separation of duties:** Admin configures the system but cannot see salary amounts, bank numbers or approve anything financial. The CEO approves payroll but cannot edit the rule engine.
6. Candidates never log in. Each signed link carries one purpose (apply, book, respond to offer, enroll) and one subject (Q38, A10).

## 2. Roles

| Key | Scope | Who | Notes |
|---|---|---|---|
| `ADMIN` | Global | Munna / IT | Users, roles, settings, integrations, forms, templates. No salary access |
| `HR` | Global | Head of HR and team | Runs the process; approves circulars and shortlists; prepares payroll |
| `CEO` | Global | CEO | Final interview, selection, offer, payroll approval, bank release |
| `SUPERVISOR` | Department | Hiring managers | Creates circulars, assigns sorters/interviewers, sees department staff (no salary) |
| `CV_SORTER` | Department | Chosen staff | Eligible to be assigned to sort CVs |
| `INTERVIEWER` | Department or global | Supervisors, team leads, CEO | Owns slots; eligible for panels |
| `TECH_REVIEWER` | Global | Riad, Shahed (configurable) | Eligible to be assigned as reviewer on tech circulars |
| `MARKETING` | Global | Marketing team | ID card queue only |
| `EMPLOYEE` | Self | Every employee with a login | Own profile and pay slips |

A person can hold several roles. The CEO normally also holds `INTERVIEWER` so they can own CEO-interview slots.

## 3. Permission keys

Format: `module.action`. The seed creates these; the matrix below assigns them.

| Module | Keys |
|---|---|
| Admin | `user.manage`, `role.manage`, `department.manage`, `setting.manage`, `holiday.manage`, `integration.manage`, `job.monitor`, `audit.view` |
| Forms & templates | `form.manage`, `template.manage`, `notification_rule.manage` |
| Circular (D1) | `circular.create`, `circular.approve`, `circular.assign`, `circular.close`, `circular.view` |
| Application (D1) | `application.view`, `application.sort`, `shortlist.approve`, `application.reject`, `lead.view` |
| Interview (D1) | `slot.manage_own`, `interview.view`, `interview.feedback`, `interview.reschedule` |
| Selection (D1–D2) | `selection.decide`, `offer.create`, `offer.view`, `offer.cancel` |
| Onboarding (D2) | `enrollment.view`, `enrollment.export`, `letter.send`, `idcard.manage`, `employee.view`, `employee.manage` |
| Payroll (D2) | `payroll.view`, `payroll.prepare`, `attendance.import`, `kpi.manage`, `payroll.revenue_share.set`, `payroll.line.edit`, `payroll.ceo_adjust`, `payroll.approve`, `salary_rule.manage` |
| Disbursement (D2) | `bank_sheet.view`, `bank_sheet.hold`, `bank_sheet.release`, `bank_template.manage`, `payslip.view_all` |
| Self service | `self.profile`, `self.payslip` |

## 4. Permission matrix

✓ = all records · **D** = own department only · **A** = only where assigned · **O** = own records only · — = none

| Capability (keys) | ADMIN | HR | CEO | SUPERVISOR | CV_SORTER | INTERVIEWER | TECH_REV. | MARKETING | EMPLOYEE |
|---|---|---|---|---|---|---|---|---|---|
| Users, roles, departments, integrations | ✓ | — | — | — | — | — | — | — | — |
| Settings, holidays | ✓ | ✓ | — | — | — | — | — | — | — |
| Form builder, templates, notification rules | ✓ | ✓ | — | — | — | — | — | — | — |
| Job monitor, audit log | ✓ | ✓ | ✓ | — | — | — | — | — | — |
| Create circular | — | ✓ | — | D | — | — | — | — | — |
| Approve / close circular | — | ✓ | ✓ | close: D | — | — | — | — | — |
| Assign sorters, interviewers, reviewers | — | ✓ | — | D | — | — | — | — | — |
| View applications and leads | — | ✓ | ✓ | D | A | A¹ | A | — | — |
| Sort CVs (shortlist / not shortlist) | — | ✓ | — | — | A | — | — | — | — |
| Approve shortlist | — | ✓ | ✓ | — | — | — | — | — | — |
| Manage own interview slots | — | — | ✓ | ✓ | — | ✓ | ✓ | — | — |
| Give interview feedback / verdict | — | — | — | A | — | A | A | — | — |
| Reschedule / mark no-show | — | ✓ | ✓ | A | — | A | — | — | — |
| CEO decision (take interview, select, reject) | — | — | ✓ | — | — | — | — | — | — |
| Offer form (salary) | — | view | ✓ | — | — | — | — | — | — |
| Send appointment letter, view enrollment | — | ✓ | ✓ | — | — | — | — | — | — |
| ID card queue | — | view | — | — | — | — | — | ✓² | — |
| Employee directory (no salary) | — | ✓ | ✓ | D | — | — | — | — | — |
| Import attendance, manage KPI, prepare payroll | — | ✓ | — | — | — | — | — | — | — |
| Set revenue share | — | — | ✓ | — | — | — | — | — | — |
| Edit payroll lines (with reason) | — | ✓ | ✓ | — | — | — | — | — | — |
| Others addition / deduction | — | — | ✓ | — | — | — | — | — | — |
| Approve payroll, release bank sheet | — | — | ✓³ | — | — | — | — | — | — |
| Hold bank sheet | — | ✓ | ✓ | — | — | — | — | — | — |
| Salary rules, bank template | — | ✓ | — | — | — | — | — | — | — |
| All pay slips | — | ✓ | ✓ | — | — | — | — | — | — |
| Own profile and pay slips | — | O | O | O | O | O | O | O | O |

¹ Interviewers see an application only from the interview stage onward and only for interviews where they are on the panel.
² Marketing sees only ID-card fields: name, photo, designation, department, employee code, blood group, joining date, emergency phone.
³ Or a delegate during an active delegation.

## 5. How checks run

```js
// apps/api/src/modules/auth/policy.js (shape, not final code)
can(user, 'application.view', { departmentId, circularId })
// 1. any global role of the user grants the key → true
// 2. a department role grants the key and departmentId matches → true
// 3. key is assignment-based (application.sort, interview.feedback) → check circular_assignments
// 4. an active delegation for the key → true, and the request is marked onBehalfOf
```

- The user's roles, permission keys and active delegations are loaded once per request from a 60-second Redis cache, invalidated on any role or delegation change.
- List endpoints apply the same rules as **query filters** (e.g. `where: { circular: { departmentId: { in: user.deptIdsFor('application.view') } } }`), so users never receive rows they cannot open.
- The web app receives the permission list from `GET /auth/me` and hides what the user cannot do. The API is still the only enforcement point.
