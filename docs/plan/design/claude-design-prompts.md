# SAF: Prompts for Claude Design

> **Done (3 Dec 2026).** The design was produced from these prompts: PNGs in `SAF HR App Design-png/`, tokens in the token guide. Build from [00-design-implementation.md](00-design-implementation.md), not from this file. Where this file says "light AND dark", that is superseded: the app is **light theme only**, primary teal `#0F766E`. Keep this file to ask Claude Design for extra screens in the same style (see "Prompt 10" at the end).

Paste these into **one** Claude Design project, **in order**, one prompt at a time. Review the result after each one before sending the next. Every prompt builds on the design system created by Prompt 0.

Before you start:
1. Replace the brand placeholders in Prompt 0 (`[LOGO]`, `[BRAND_PRIMARY_HEX]`). If you have no brand colour yet, leave the default (`#1F4FD1`).
2. Attach the Second Source logo (SVG or PNG) to Prompt 0 if you have it.
3. After all prompts are done, export the designs and save them in `docs/design/` so every Claude Code session can see them. Card F-10 and the screen cards read from there.

| # | Prompt | Delivery |
|---|---|---|
| 0 | Context, design system, app shell, role navigation | D1 |
| 1 | Login, My Tasks, Inbox, core admin | D1 |
| 2 | Admin editors: forms, templates, notification rules, scheduled actions, delivery log, audit, integrations, settings | D1 |
| 3 | Hiring: circulars, applications, email leads, CV sorting, shortlist approval | D1 |
| 4 | Interviews: availability, interviews, feedback, CEO choice, CEO decision | D1 |
| 5 | Candidate public pages (mobile-first) | D1 |
| 6 | Email layout + hiring emails | D1 |
| 7 | Offer, onboarding, employees, ID cards | D2 |
| 8 | Payroll: imports, KPI, rules, HR review, CEO review, delegation | D2 |
| 9 | Disbursement, pay slips, employee portal, off-cycle pay | D2 |

---

## Prompt 0: Context, design system, app shell

```text
You are designing the complete UI for "SAF", an internal HR automation web app for Second Source, a software company in Dhaka, Bangladesh. SAF runs hiring, onboarding, payroll, bank salary disbursement and pay slips. Its core idea: whenever a person must decide something, SAF puts it in their task list, notifies them, reminds them once a day, and continues automatically once they act. Nobody chases anybody.

The designs will be implemented by developers in React + TypeScript with Tailwind CSS and shadcn/ui (Radix) components, TanStack Table for tables, react-hook-form for forms, and Tiptap for the rich-text template editor. Design only things that can be built with these: use shadcn/ui component patterns (Button, Input, Select, Combobox, Dialog, Sheet/Drawer, Tabs, Table, Badge, Card, Tooltip, DropdownMenu, Calendar, Toast, Alert, Skeleton, Avatar, Checkbox, Switch, RadioGroup, Textarea, Command palette, Breadcrumb, Pagination). Name the components you use on each screen.

USERS AND DEVICES
- Staff app (desktop-first, 1280–1440 px wide, must still work at 1024 px): HR, CEO, Supervisor, CV sorter, Interviewer, Tech reviewer, Marketing, Admin, Employee.
- Candidate pages (mobile-first, 360 px wide, also desktop): candidates never log in; they open single-purpose links from emails.
- Data-heavy: many tables, filters, side drawers. Prefer calm, dense, professional layouts over marketing-style visuals.

DESIGN SYSTEM (create this first, as a style-guide page)
- Brand: logo [LOGO]; primary colour [BRAND_PRIMARY_HEX] (default #1F4FD1). Everything else neutral (slate/zinc greys). One accent only.
- Tokens must follow shadcn/ui CSS variable names so developers can paste them: --background, --foreground, --card, --card-foreground, --popover, --primary, --primary-foreground, --secondary, --muted, --muted-foreground, --accent, --destructive, --border, --input, --ring, --radius, plus semantic: --success, --warning, --info. Provide light AND dark values.
- Typography: Inter for Latin text; reserve Noto Sans Bengali as the fallback (Bangla content comes later). Scale: 12 / 14 (body, tables) / 16 / 20 / 24 / 30. Tabular numbers for all money and counts.
- Spacing 4-px grid; radius 8 px (cards), 6 px (inputs/buttons); 1-px borders; subtle shadows only on popovers and dialogs.
- Status badges, one consistent colour language used everywhere:
  neutral grey = draft / not started; blue (info) = scheduled / in progress / waiting on the system; amber (warning) = waiting for a person / action needed / on hold; green (success) = approved / sent / selected / done; red (destructive) = rejected / failed / expired / cancelled.
- Formats: money "BDT 44,833" (whole taka) or "BDT 44,833.34" (with paisa) always right-aligned in tables; dates "9 Dec 2026"; date-time "9 Dec 2026, 10:30 AM"; time zone is always Asia/Dhaka (show "Dhaka time" once per screen where times matter); relative times "in 18 h", "3 days ago" with the exact time in a tooltip; phone "+880 1712-345678".
- Accessibility: WCAG AA contrast, visible focus rings, every input has a label, icons always have text or a tooltip.
- Standard states to design for every list or detail screen: loading (skeletons), empty (short explanation + primary action), error (message + retry), no permission ("You don't have access to this"), and a "read-only because locked/approved" variant where it applies.
- Standard patterns:
  * Confirm dialog for destructive or financial actions; when a reason is mandatory, the confirm button stays disabled until the reason textarea has at least 5 characters.
  * "Scheduled" indicator: a small clock badge "Sends 10 Dec, 9:00 AM" with Hold / Cancel actions for HR.
  * "History" drawer (right side Sheet) on every major record: audit timeline of who did what, when, with reason.
  * Masked sensitive values (bank account "•••• 4821") with a "Reveal" button for permitted users.
  * Toasts for success; inline field errors for validation.

APP SHELL (staff)
- Left sidebar (collapsible to icons), top bar with: global search (Command palette, Ctrl+K), "My tasks" counter, notification bell with unread count, user menu (profile, connect Telegram, sign out). When a user is acting as the CEO's delegate, show a persistent amber banner: "You are approving on behalf of the CEO until 12 Dec 2026".
- Breadcrumbs under the top bar; page title + primary action on the right.
- The sidebar menu depends on role. Design the shell once and show the menu for each role:
  * Admin: Home, Inbox, Admin → Users, Roles & permissions, Departments, Office locations, Settings, Holidays & weekend, Integrations, Forms, Templates, Notification rules, Scheduled actions, Delivery log, Audit log, Job monitor.
  * HR: Home, Inbox, Hiring → Circulars, Applications, Email leads, Interviews; People → Offers, Enrollments, Employees, ID cards (view); Payroll → Payroll runs, Attendance, KPI, Salary rules, Staff import; Disbursement → Bank sheets, Pay slips, Bank template; Configuration → Forms, Templates, Notification rules, Scheduled actions, Holidays & weekend, Settings; Audit log.
  * CEO: Home (decisions first), Inbox, Hiring → Circulars, Applications, Interviews, My availability; Decisions → Interview choices, Final decisions, Offers; Payroll → Payroll runs, Revenue share; Disbursement → Bank sheets; Delegations; Audit log.
  * Supervisor: Home, Inbox, Circulars (own department), Applications (own department), Interviews, My availability, Employees (own department, no salary).
  * CV sorter: Home, Inbox, My sorting queue.
  * Interviewer / Tech reviewer: Home, Inbox, My availability, My interviews, Pending feedback.
  * Marketing: Home, Inbox, ID cards.
  * Employee (portal): My profile, My pay slips, Inbox.

SAMPLE DATA (use realistic Bangladeshi data everywhere)
Departments: Engineering, Marketing, Operations. People: Safwana Rahman (Head of HR), Riad Hossain and Shahed Karim (tech reviewers), Karim Uddin (Engineering supervisor), Nusrat Jahan (CV sorter), the CEO. Candidates: Tanvir Ahmed, Farzana Akter, Mehedi Hasan, Sadia Islam, Rakibul Hasan. Circulars: "Backend Engineer (Node.js)" (tech role), "Digital Marketing Executive". Office: "Second Source, House 12, Road 5, Dhanmondi, Dhaka 1205" (placeholder).

DELIVERABLE FOR THIS PROMPT
1) The style-guide page (tokens light/dark, type scale, buttons, inputs, selects, badges for every status colour, table, card, dialog, drawer, toast, empty/error/loading examples).
2) The staff app shell with the sidebar shown for HR, CEO and CV sorter, plus the delegate banner variant.
Keep everything consistent; later prompts will add screens to this same system.
```

---

## Prompt 1: Login, My Tasks, Inbox, core admin

```text
Using the SAF design system and app shell you created, design these screens.

1. Login (email + password only; no Google sign-in): "Forgot password?" link; locked-account message "Too many attempts. Try again in 15 minutes."
2. Set password (from an invite link): password + confirm, rule hint "At least 10 characters"; expired-link state.
3. Forgot password: email field; always shows "If this email exists, we sent a reset link."

4. Home = "My tasks" (the most important staff screen). One list of everything the signed-in person must act on, grouped by type, each row with title, record name, how long it has been waiting, and a primary action button that opens the right screen. Task types and example rows:
   - Approve circular: "Backend Engineer (Node.js)" submitted by Karim Uddin, waiting 1 day
   - Sort CVs: "Digital Marketing Executive", 23 new applications
   - Approve shortlist: 5 candidates from Nusrat Jahan (HR or CEO; first one approves)
   - Give interview feedback: Tanvir Ahmed, interviewed yesterday
   - Choose whether to interview (CEO): Farzana Akter, 1 of 2 reviewers liked
   - Final decision (CEO): Mehedi Hasan, Select or Reject
   - Approve payroll (CEO): December 2026, 42 employees
   Show an "Escalated to HR" amber tag on items waiting 3+ working days. Empty state: "Nothing waiting for you. SAF will tell you when something needs you."
   Also show the CEO variant (decisions first) and the CV sorter variant (only sorting tasks).

5. Inbox: list of in-app notifications (unread bold, date groups Today / Yesterday / Earlier), mark all read, click opens the record. Bell dropdown in the top bar shows the latest 8.

6. Users (Admin): table (name, email, roles as chips with department, status Invited/Active/Disabled, last login), "Invite user" dialog (name, email, phone, roles). User detail: roles grid where each row is a role and a department scope ("Global" or a department), add/remove role, disable user (confirm), resend invite.

7. Roles & permissions (Admin): matrix of roles (columns) × permissions grouped by module (rows) with checkboxes; system roles marked; save bar.

8. Departments and Office locations (Admin): simple tables with add/edit drawers; office location has name, address, Google Maps link, "default" toggle.

9. Delegations (CEO): list of delegations (delegate, permissions such as "Approve payroll", "Release bank sheet", from–to dates, reason, status Active/Upcoming/Ended/Revoked) and a "New delegation" drawer.
```

---

## Prompt 2: Admin editors

```text
Using the SAF design system, design the configuration screens used by Admin and HR.

1. Forms list: forms grouped by purpose (Circular, Application, Interview feedback, Tech review, Enrollment, Offer), with department variant (e.g. "Application – Engineering"), published version number, "Draft in progress" badge.

2. Form editor (key screen). Two panes:
   - Left: ordered field list. Each row: drag handle (visual only), label, type icon, key in monospace (e.g. expected_salary), Required badge, Sensitive (lock) badge, System badge (cannot be removed, e.g. Email, Phone, Full name), Move up / Move down / Edit / Remove buttons. "Add field" button opens a type picker: Section, Text, Long text, Email, Phone, Number, Currency, Date, Dropdown, Multi-select, Radio, Yes/No checkbox, Rating, File, Image, URL.
   - Right: live preview of the form exactly as candidates/staff see it.
   - Field edit drawer: label, key (editable until first publish), help text, required, sensitive (stored encrypted), type-specific settings (options list, min/max, max file size, allowed file types), "Show only if" rule (field + equals value).
   - Top bar: version badge "v3 Published · editing Draft v4", Preview, "Publish" (dialog with mandatory change note and a diff list: 1 field added, 1 label changed, 1 field removed).
   - Version history drawer: versions with date, author, note, "View" and "Restore as draft".

3. Templates list: filter by category (Recruitment, Interview, Selection, Rejection, Offer, Onboarding, ID card, Payroll, Disbursement, System) and channel (Email, In-app, WhatsApp, Telegram); each row shows event (e.g. "Rejection after CEO interview"), channel, department/role variant, enabled switch, active version.

4. Template editor (key screen):
   - Left: subject line + rich-text body (Tiptap toolbar: bold, italic, link, lists, heading, button-link), "Insert variable" menu listing the variables allowed for this event (e.g. {{candidate.firstName}}, {{circular.title}}, {{booking.url}}, {{interview.startsAt}}, {{office.address}}, {{office.mapUrl}}, {{company.name}}), shown as inline chips in the editor.
   - Right: preview pane inside the email layout, with "Preview with: sample data / pick a real record", and "Send test to me".
   - Error state: "Unknown variable {{candidate.salary}} — publishing blocked".
   - WhatsApp variant: read-only approved text from Meta with parameter mapping table ({{1}} → candidate.firstName …) and approval status badge.
   - Version history like forms.

5. Notification rules matrix: rows = events grouped by stage (Hiring, Interviews, CEO, Rejections, Offer, Onboarding, Payroll, Disbursement, System); columns = audiences (Candidate, HR, CEO, Supervisor, Assigned sorters, Panel, Marketing, Employee, Bank) × channels (Email, In-app, WhatsApp, Telegram) as compact toggle cells; a "Delay" column (e.g. "20–48 h random", "10 h", "5 h after bank email", "Immediate") editable in a popover; an event-level enabled switch; a banner "WhatsApp is off until Meta verification is approved".

6. Scheduled actions: table of future automatic actions (type: Send offer, Send rejection, Send bank sheet, Send pay slips, Expire offer), record link, run time ("10 Dec 2026, 9:00 AM · in 18 h"), status (Scheduled, On hold, Running, Done, Cancelled, Failed), actions Hold / Resume / Cancel / Run now; Hold and Cancel require a reason.

7. Delivery log: every message sent, with event, channel icon, recipient, status (Pending, Sent, Delivered, Read, Failed, Skipped with reason like "No WhatsApp consent"), time, attempts; row drawer shows the rendered message and attempt history; "Resend".

8. Audit log: filters (record type, record, person, action, date range), timeline table with before/after diff viewer in a drawer; sensitive values masked.

9. Integrations: cards for Gmail (hr@ sending, jobs@ intake), WhatsApp (Meta Cloud API), Telegram bot, Project tracker (KPI API), EZ HR (file upload for now). Each card: status (Connected / Not configured / Error), last check time, "Test connection", "Configure" drawer (secrets shown as •••• after save), recent sync runs.

10. Settings: tabs Hiring (rejection delay window 20–48 h, offer delay 10 h, offer response deadline 3 days), Reminders (daily digest time 10:00, escalate after 3 working days, quiet hours 21:00–09:00), Calendar (weekend days as day toggles, default Friday + Saturday), Payroll (attendance pull day 2, time 10:00), Bank (send day 10, time 10:00, bank email, preview 2 days before), Retention (anonymise rejected candidates after 12 months), Channels. Plus Holidays & weekend screen: year calendar with holidays marked, list with add/remove.
```

---

## Prompt 3: Hiring (circulars, applications, leads, sorting, shortlist approval)

```text
Using the SAF design system, design the hiring screens for staff. Application statuses (use these exact labels and the badge colour language): Applied, Shortlisted (pending approval), Invited to interview, Interview booked, Interviewed, Awaiting CEO choice, Invited to final interview, Final interview booked, Awaiting CEO decision, Selected, Rejected (with "email scheduled 10 Dec, 9:00 AM" or "email sent"), On hold, Withdrawn.

1. Circulars list: tabs by status (Draft, Pending HR approval, Returned, Published, Closed); columns: position, department, Tech role badge, work mode (On-site/Remote), type (Full-time/Part-time), applications count, deadline, status; "New circular" button. Supervisors see only their department.

2. New/edit circular: the dynamic circular form (Position name, On-site or remote, Full-time or part-time, Salary, Required qualifications, Job responsibilities, plus admin-added fields), department, "This is a tech role" switch (adds tech reviewers to the flow), application deadline, which application form to use. Buttons: Save draft, Submit for HR approval.

3. Circular detail (tabs):
   - Overview: rendered job post; public link with copy button; "Ready-to-paste text" boxes for Facebook, LinkedIn and Bdjobs with copy buttons.
   - Assignments: three sections (CV sorters, Interviewers, Tech reviewers) with people pickers; only eligible people are selectable.
   - Pipeline: count per status as a horizontal funnel, click to filter applications.
   - Activity: history timeline.
   HR approval variant: banner "Submitted by Karim Uddin on 5 Dec", buttons Approve & publish / Edit / Return (comment required).

4. Applications dashboard: left panel tree Department → Circular with counts; main table: candidate (name, email, phone), source (Web form / Email), applied date, expected salary, status badge, assigned sorter; filter chips by status; search; "More filters" built from the application form's fields (e.g. "Can join within 30 days = Yes"); bulk select with actions (Move to on hold, Export CSV); saved views.

5. Application detail: header (name, contact, source, applied date, status, circular), quick actions depending on status and permission; tabs: Application (answers rendered read-only with the form version labels; NID shown masked), CV (inline PDF viewer + download), Interviews, Feedback (side-by-side cards per reviewer: verdict Like/Dislike, ratings, reasoning), Messages (emails/WhatsApp sent with status), History.

6. Email leads (applications that came by email to jobs@): table with sender, subject, received time, CV attachment, status (New, Auto-replied with form link, Converted to application, Ignored), linked circular guess; detail drawer shows the email and attachment; actions: Convert manually, Ignore.

7. CV sorting (for assigned CV sorters; key screen): split view. Left: queue of applications for one circular with progress "12 of 23 sorted". Right: CV preview + key answers + notes box, three big actions: Shortlist, Not shortlisted, Hold (keyboard shortcuts S / N / H shown). Footer: "Submit shortlist (5 shortlisted, 15 not shortlisted, 3 on hold)" with a confirm dialog explaining "HR or the CEO will approve the shortlist. Not-shortlisted candidates will get a polite email 20–48 hours later."

8. Shortlist approval (HR or CEO): list of shortlisted candidates with sorter notes, plus the not-shortlisted count; buttons Approve (sends interview invitations with booking links) and Return to sorter (comment required). Already-handled state: "Approved by the CEO at 10:42 AM."
```

---

## Prompt 4: Interviews, feedback, CEO decisions

```text
Using the SAF design system, design the interview and decision screens.

1. My availability (interviewers, supervisors, tech reviewers, CEO): week calendar view; create slots by dragging or with a form (date, start, end, repeat weekly until date); each slot has a type: On-site (choose office location) or Online (paste meeting link); slot states Open, Booked (shows candidate name), Past. Overlapping slots are blocked with an inline message.

2. Interviews list: tabs Upcoming / Needs feedback / Past; columns: candidate, circular, round (First interview / Final interview with CEO), date-time, on-site/online, panel avatars, status (Booked, Completed, No-show, Cancelled, Rescheduled), feedback progress "1 of 2 submitted".

3. Interview detail: candidate summary, time and location (map link or meeting link), panel members (slot owner + added interviewers, "Add panel member" for HR/supervisor), actions Reschedule, Mark no-show, Cancel (reason), feedback status per panel member.

4. Feedback form (panel member or tech reviewer; key screen): candidate header and CV link; structured questions from the feedback form (e.g. Technical depth 1–5, Communication 1–5, Problem solving 1–5, Culture fit 1–5), verdict as two large toggle cards "Like" / "Don't like", mandatory "Why?" reasoning textarea, Submit. After submit: read-only with time. Show the tech-review variant labelled "Tech review".

5. Routing result banner on the application (system decided): "Both reviewers liked → invited to the final interview", "1 of 2 liked → waiting for the CEO to choose", "No reviewer liked → rejection email scheduled 11 Dec, 2:15 PM".

6. CEO choice (when only some reviewers liked): side-by-side reviewer cards (name, verdict, ratings, reasoning), candidate summary, two actions: "Take the final interview" / "Reject" (rejection email is sent automatically 20–48 h later; show this note).

7. Final interview invite confirmation (what HR/CEO sees after routing): "Invited to the final interview" with office location and the CEO's open slots that the candidate will see.

8. CEO final decision (after the final interview): all feedback and history on one page, two large actions "Select" and "Reject"; Select confirmation says "HR will be notified. You'll fill in the offer next."; reminder note "You'll get a daily reminder until you decide." Show the decided state.
```

---

## Prompt 5: Candidate public pages (mobile-first)

```text
Using the SAF design system, design the public pages candidates use. Mobile-first at 360 px, plus desktop layouts. No login, no app sidebar: a simple header with the Second Source logo, and a footer with the company address. Friendly, clear, trustworthy tone.

1. Jobs list: open circulars as cards (position, department, on-site/remote, full-time/part-time, deadline), search box.
2. Job page: full job post, key facts, "Apply now" sticky button on mobile; closed state "This position is no longer accepting applications."
3. Apply form: sections (Personal information: full name, father's name, phone, email, address, NID number; Education; Experience; Expected salary; CV upload PDF/DOC up to 20 MB with progress; consent checkbox "Send me updates on WhatsApp" unchecked by default); inline validation; error summary at top on submit; duplicate state "You have already applied for this position" with a link to the status page.
4. Application submitted: thank-you message, what happens next (timeline: Review → Interview → Final interview → Decision), link to the status page.
5. Application status page (from a link in their email): current stage shown as a simple step indicator, without revealing internal notes; rejected stage shows only a polite generic message.
6. Interview booking (key page): position and round ("Interview" or "Final interview with the CEO"), location (on-site address with "Open in Google Maps" button, or "Online — link will be in your confirmation"); available slots grouped by day as tappable chips; selected slot summary and "Confirm booking"; slot-taken state "Someone just booked this time. Please pick another." with refreshed slots.
7. Booking confirmed: date, time (Dhaka time), location/map or meeting link, "Add to calendar" (.ics), "Reschedule or cancel" link (allowed until 12 hours before).
8. Reschedule / cancel page with reason select.
9. Link expired or already used page with a contact email.
10. Apply-from-email page (for people who emailed a CV): short form prefilled with their email, CV already attached shown as a file chip.
```

---

## Prompt 6: Email layout + hiring emails

```text
Using the SAF design system, design the HTML email layout (600 px wide, works in Gmail and Outlook, also on mobile) and render these example emails in it. Header: logo. Footer: company name, address, "This is an automated message from Second Source HR." Use one primary button style for links. Keep copy warm and short.

1. Application received (greeting) with a link to the application status page.
2. Email-lead auto-reply: "Thanks for your email. Please complete your application here:" + button.
3. Interview invitation with a booking button and booking deadline.
4. Booking confirmation (date, time Dhaka, location with map button or meeting link, add-to-calendar link).
5. Interview reminder (24 h before).
6. Invitation to the final interview with the CEO: wording "Congratulations — you're invited to the final interview", office address and map button, booking button. Do NOT use the word "selected" here.
7. Polite generic rejection (no reasons given).
8. Staff daily digest: "You have 4 things waiting" with each item as a row with a button; escalated items marked.
9. Staff notification example: "Shortlist ready for approval".
Also show the same greeting as a WhatsApp message bubble and the digest as a Telegram message, plain text.
```

---

## Prompt 7: Offer, onboarding, employees, ID cards (D2)

```text
Using the SAF design system, design the offer and onboarding screens. Offer statuses: Draft, Scheduled (sends at a shown time), On hold, Sent, Accepted, Declined, Expired, Cancelled.

1. Offer form (CEO; key screen), opened after "Select": employment type (Contractual / Probationary / Internship), Full-time or Part-time, designation, training Yes/No with from–to dates, joining date; salary components as rows: Fixed salary, Variable salary (paid by KPI %), House rent, Attendance allowance, Overtime Yes/No with level or max hours, DPS (deduction), Other components (add row: name, earning/deduction, amount); a sticky summary panel on the right that auto-calculates "Total monthly salary" and shows earnings vs deductions; admin-added fields below. Submit dialog: "The offer email will be sent in 10 hours (10 Dec, 9:00 AM Dhaka time). You can hold or edit it until then."
2. Offer detail: status timeline (Created → Scheduled → Sent → Accepted), scheduled-send badge with Hold/Cancel, response deadline countdown, reminders sent.
3. Candidate offer page (mobile-first, public): offer summary (position, type, joining date, salary breakdown), "Accept offer" / "Decline" (optional reason), deadline note, expired state.
4. Candidate enrollment form (mobile-first, public): prefilled personal fields from the application; profile photo upload with square crop preview; blood group select; Janata Bank details (account name, account number, branch) with a note "Stored securely"; emergency contact; other admin fields; review step; done page.
5. Enrollment review (HR): data read-only with masked bank number + Reveal, "Request changes" (sends link back), "Lock enrollment", "Export for EZ HR (CSV)".
6. Appointment letter: choose template (auto-picked by department and role, can override), full preview of the email letter with merged data, "Print view", "Send to candidate" with optional attachment.
7. Employees directory: table (photo, code e.g. SS-0042, name, department, designation, employment type, joining date, status Pre-joining / Active / Separated); employee profile with tabs: Profile, Job, Salary structure (only for payroll roles; effective-dated history), Bank (masked), Documents, Pay slips, History.
8. ID cards (Marketing; key screen): queue table with photo thumbnail, name, employee code, designation, department, blood group, joining date, emergency phone, status Pending/Done; bulk select; "Export CSV + photos (ZIP)"; "Mark as done" (sends "Your ID card is ready" email). Marketing must not see any salary or bank data.
```

---

## Prompt 8: Payroll (D2)

```text
Using the SAF design system, design the payroll screens. Payroll run statuses: Draft, Computing, In HR review, Waiting for CEO, Approved (locked), Disbursing, Completed, Cancelled. Run types: Monthly, Festival bonus, Arrears, Final settlement.

1. Staff import wizard (HR): Step 1 download template / upload Excel; Step 2 column mapping; Step 3 validation report (rows OK vs rows with errors, each error explained, e.g. "Row 14: bank account missing"); Step 4 confirm import.
2. Attendance (HR): month selector; upload EZ HR export; column-mapping step (saved for next month); per-employee summary table (present days, late days, paid leave, unpaid leave, absent days, overtime hours) with a "Correct" action that requires a reason; import history.
3. KPI: month selector, "Pull from tracker" button with last-pull status, table (employee, KPI %, source Tracker / Manual / Upload), flagged rows "Missing from tracker" with "Enter manually" (reason required). Revenue share (CEO or permitted users): table with amount per employee and note.
4. Salary rules (HR): list of rule types (Per-day rate, Absence deduction, Late rule "every 3 lates = 1 day", Attendance allowance, Overtime levels, DPS, Variable salary by KPI with 100% cap, Rounding, Proration, Festival bonus, PF, Tax), each with a structured settings form, version history and "effective from" date; banner "Placeholder rules — confirm with HR before 2 Jan".
5. Payroll runs list: cards or table per month and type with status pipeline, headcount, total net, flags count, next step owner.
6. HR review (key screen): summary bar (employees, gross, deductions, net, flags); register table (employee, present, late, leave, absent, gross, deductions, net, flags); expand a row to see line items with source tags (Structure, Attendance, KPI, Revenue share, Overtime, Manual HR, Manual CEO) and rule explanation tooltips; actions Edit line / Add line / Remove line, each needing a reason (removed lines stay visible struck-through); flags panel (missing KPI, no bank account, joined mid-month); "Submit to CEO" disabled while blocking flags remain.
7. CEO review (key screen): top summary cards (total net payable, headcount, change vs last month with arrows, number of manual changes); register; per employee "Others addition" and "Others deduction" inputs, each with a required reason; "Approve payroll" confirm dialog: "After approval nothing can be changed. The bank sheet will be prepared and previewed 2 days before the 10th." Locked state after approval (read-only, lock icon, approved by/at). Delegate variant with the amber "on behalf of the CEO" banner.
```

---

## Prompt 9: Disbursement, pay slips, employee portal, off-cycle (D2)

```text
Using the SAF design system, design these screens. Bank sheet statuses: Generated, Preview sent, On hold, Scheduled, Sent, Failed, Needs "Send now". Pay slip statuses: Generated, Scheduled, Sent, Failed.

1. Bank template (HR): map SAF fields (employee name, account number, branch, amount rounded) to the bank's columns in order, sheet name, file password setting, bank email address; preview with sample rows.
2. Bank sheet (key screen): status timeline (Approved → Generated → Preview sent to HR + CEO → Scheduled → Sent → Pay slips scheduled); send date card "Sends Thu 10 Dec 2026, 10:00 AM to bank@…" with the rule hint "moved to the previous working day if the 10th is a weekend or holiday"; table of included employees with rounded amounts and total; "Excluded (no Janata account)" list with "Mark paid manually"; actions Hold (reason) / Resume / Download file / "Send now" (only when approval came after the send date, confirm dialog).
3. Pay slips (HR): list per run with status, sent time ("5 h after the bank email"), resend; preview.
4. Pay slip PDF (A4 portrait): company header, employee details (code, name, designation, department, month), earnings table, deductions table, attendance summary, KPI %, net payable in figures and words ("Taka Forty Four Thousand Eight Hundred Thirty Three only"), footer "Computer-generated, no signature required"; note that the PDF is password-protected (employee code + birth year).
5. Employee portal (mobile-friendly): My profile (personal info, masked bank, ID card status), My pay slips (list by month with download), Inbox.
6. Off-cycle run wizard: choose type (Festival bonus, Arrears, Final settlement); Festival bonus: eligibility (minimum service months) and amount rule (% of fixed salary), preview list; Arrears: add lines per employee with the period they correct and a reason; Final settlement: separation date, prorated salary, items (notice pay, leave encashment, deductions) with amounts; then the same review → CEO approval → bank sheet → pay slip path.
7. Tax and PF settings per employee: monthly TDS amount (set by HR), PF employee % and employer %; shown on the register and pay slip (employer PF shown but not deducted).
```

---

## Prompt 10: fill the gaps (optional)

```
Using the existing SAF design system (light theme, teal #0F766E, Inter, shadcn/ui components, the same AppShell and status badges), add these screens in exactly the same style. Use the same sample people and Dhaka formats.

1. Salary rules: one form per rule type, using the same Panel + Field layout as the Late rule. Rule types: Per-day rate, Absence / unpaid leave, Attendance allowance, Overtime, DPS, Variable salary (KPI), Rounding, Proration, Festival bonus, TDS, PF. Each form shows version, effective-from date, a "What changes" preview with one worked example, and Save as new version (reason required).
2. Off-cycle run wizard steps 3 and 4: step 3 = the HR review screen for that run type, step 4 = the CEO approval screen, both inside the wizard header.
3. Bank sheet file preview: a read-only grid of the xlsx columns as mapped in the bank template, with total row and "Download preview".
4. Upload states for staff import and attendance: drag-and-drop zone idle, dragging, uploading with progress, failed (wrong type / too big).
5. Loading skeletons for Applications, HR review, Bank sheet.
```
