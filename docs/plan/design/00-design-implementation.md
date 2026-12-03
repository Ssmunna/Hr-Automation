# SAF Design: Implementation Rules for Claude Code

Status: the finished design (3 Dec 2026). The UI must match the PNGs. Every UI task card reads this file first.

## 1. Sources and which one wins

| Source | Path (repo root) | Use it for |
|---|---|---|
| Screen PNGs (135 files) | `SAF HR App Design-png/` | Layout, copy, columns, buttons, states: **what the screen looks like** |
| Token guide | `SAF HR App Design Tokens and Implementation Guide.md` | Colour, type, spacing values; component list; format rules |
| This file | `docs/plan/design/00-design-implementation.md` | How the design maps onto our stack, routes and task cards; resolved conflicts |
| Plan + decisions | `docs/plan/00-decisions.md`, phase files | Business rules, permissions, data, API |

When sources disagree:
- **Look and copy:** the PNG wins, then this file, then the token guide.
- **Behaviour, permissions and data:** the plan wins. If a PNG shows something the plan does not have, build it only if §7 lists it. Otherwise leave it out and raise it in the PR.

Canvas sizes: staff screens are 1440 × 900 (PNGs exported at 2×, 2880 px wide), mobile screens are 360 wide (720 px PNG), emails are 600 wide (1400 px PNG including the frame), and the pay slip is A4 (794 × 1123).

## 2. Conflicts between the token guide and our plan, resolved

| # | Token guide says | We do | Why |
|---|---|---|---|
| 1 | "Laravel API", "React (or Next.js)" | **Express (plain JS) API + React 19 / Vite / TS**, as decided | The stack is fixed (decisions §6). The guide's stack line is generic text |
| 2 | Build order: People → Payroll → Disbursement → Hiring | **Hiring first (D1, 9 Dec), everything else D2 (17 Dec)** | The delivery dates are fixed |
| 3 | Light theme only | **Light theme only.** Dark-mode tokens are dropped from the plan | The design has no dark mode. This replaces "light/dark" in the Claude Design prompts |
| 4 | Own token names (`ink`, `muted` = text colour, `page`) | **shadcn/ui variable names** (as on *Style guide foundations.png*) + a few SAF extras (§3) | Our components are shadcn. In shadcn, `--muted` is a **background**; in the guide, `muted` is **text**. Using shadcn names avoids that clash |
| 5 | Tailwind v3 `tailwind.config.js` | **Tailwind v4** CSS-first `@theme inline` (§3) | Current shadcn + Vite setup; same values |
| 6 | Page title 30 px (foundations sheet) vs 24 px (guide, screens) | **24 px** page title; 30 px only as `text-display` (not used on app screens) | Measured from the screens |
| 7 | `danger` #B91C1C vs `--destructive` #DC2626 | `--destructive` #DC2626 for **filled** destructive buttons and error borders; `--destructive-text` #B91C1C for **red text** on white (Remove, Cancel links, negative money) | Both appear in the PNGs; the darker red reads better as text |
| 8 | Font fallback Arial | `Inter, "Noto Sans Bengali", Arial, sans-serif` | Bangla names and later Bangla templates (decision Q42) |
| 9 | Suggested routes (`/circulars`, `/careers/*`) | Route table in §5 | Staff app stays under `/app`; public links already used in emails keep the plan's paths |
| 10 | "Pagination, not page scroll" | Server pagination, 10 rows per page on staff tables by default (user can pick 25/50); the page itself may scroll on small laptops | Real data is longer than samples |

## 3. Tokens (copy into `apps/web/src/styles/globals.css`)

```css
@import 'tailwindcss';
@import 'tw-animate-css';

/* SAF light theme. Values from "Style guide foundations.png" + token guide. Never write a hex colour in a component. */
:root {
  --radius: 0.5rem;                 /* 8 px cards, panels, dialogs; rounded-md = 6 px controls */

  --background: #ffffff;            /* staff content area, public cards */
  --foreground: #0f172a;            /* main text (guide: ink) */
  --card: #ffffff;
  --card-foreground: #0f172a;
  --popover: #ffffff;
  --popover-foreground: #0f172a;
  --primary: #0f766e;               /* teal: primary buttons, active menu, links, focus */
  --primary-foreground: #ffffff;
  --secondary: #f1f5f9;             /* secondary button, chips; also portal/email page bg */
  --secondary-foreground: #0f172a;
  --muted: #f8fafc;                 /* table header, read-only fields, public page bg (guide: page-2) */
  --muted-foreground: #5a6a7e;      /* captions, labels, sub-lines (guide: muted-2) */
  --accent: #e6f4f2;                /* selected row, active menu bg, bulk bar (guide: primary-soft) */
  --accent-foreground: #0f766e;
  --destructive: #dc2626;
  --border: #e2e8f0;
  --input: #cbd5e1;                 /* input + outline-button border (guide: border-strong) */
  --ring: #0f766e;

  /* SAF extras */
  --foreground-2: #334155;          /* sidebar text (guide: ink-2) */
  --foreground-3: #475569;          /* secondary text (guide: muted) */
  --faint: #94a3b8;                 /* disabled text, placeholders */
  --primary-tint: #f0faf9;          /* expanded row, highlighted card */
  --destructive-text: #b91c1c;
  --success: #15803d;
  --warning: #b45309;
  --info: #1d4ed8;
  --scrim: rgb(15 23 42 / 0.45);
  --shadow-dialog: 0 20px 50px rgb(15 23 42 / 0.3);

  /* Status tones: always dot + word, never colour alone */
  --tone-grey-bg: #f1f5f9;  --tone-grey-fg: #475569;  --tone-grey-dot: #64748b;
  --tone-blue-bg: #dbeafe;  --tone-blue-fg: #1e40af;  --tone-blue-dot: #2563eb;
  --tone-amber-bg: #fef3c7; --tone-amber-fg: #92400e; --tone-amber-dot: #d97706;
  --tone-green-bg: #dcfce7; --tone-green-fg: #166534; --tone-green-dot: #16a34a;
  --tone-red-bg: #fee2e2;   --tone-red-fg: #991b1b;   --tone-red-dot: #dc2626;

  /* Banners (lighter fill + border) */
  --banner-amber-bg: #fffbeb; --banner-amber-border: #fcd34d; --banner-amber-fg: #78350f;
  --banner-red-bg: #fef2f2;   --banner-red-border: #fca5a5;   --banner-red-fg: #991b1b;
  --banner-green-bg: #f0fdf4; --banner-green-border: #86efac; --banner-green-fg: #166534;

  /* shadcn sidebar block */
  --sidebar: #f8fafc;
  --sidebar-foreground: #334155;
  --sidebar-primary: #0f766e;
  --sidebar-primary-foreground: #ffffff;
  --sidebar-accent: #e6f4f2;
  --sidebar-accent-foreground: #0f766e;
  --sidebar-border: #e2e8f0;
  --sidebar-ring: #0f766e;
}

@theme inline {
  --font-sans: 'Inter', 'Noto Sans Bengali', Arial, Helvetica, sans-serif;

  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-foreground-2: var(--foreground-2);
  --color-foreground-3: var(--foreground-3);
  --color-faint: var(--faint);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary-tint: var(--primary-tint);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-text: var(--destructive-text);
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-info: var(--info);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);

  --color-tone-grey-bg: var(--tone-grey-bg);   --color-tone-grey-fg: var(--tone-grey-fg);   --color-tone-grey-dot: var(--tone-grey-dot);
  --color-tone-blue-bg: var(--tone-blue-bg);   --color-tone-blue-fg: var(--tone-blue-fg);   --color-tone-blue-dot: var(--tone-blue-dot);
  --color-tone-amber-bg: var(--tone-amber-bg); --color-tone-amber-fg: var(--tone-amber-fg); --color-tone-amber-dot: var(--tone-amber-dot);
  --color-tone-green-bg: var(--tone-green-bg); --color-tone-green-fg: var(--tone-green-fg); --color-tone-green-dot: var(--tone-green-dot);
  --color-tone-red-bg: var(--tone-red-bg);     --color-tone-red-fg: var(--tone-red-fg);     --color-tone-red-dot: var(--tone-red-dot);
  --color-banner-amber-bg: var(--banner-amber-bg); --color-banner-amber-border: var(--banner-amber-border); --color-banner-amber-fg: var(--banner-amber-fg);
  --color-banner-red-bg: var(--banner-red-bg);     --color-banner-red-border: var(--banner-red-border);     --color-banner-red-fg: var(--banner-red-fg);
  --color-banner-green-bg: var(--banner-green-bg); --color-banner-green-border: var(--banner-green-border); --color-banner-green-fg: var(--banner-green-fg);

  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);   /* 6 px: inputs, buttons */
  --radius-lg: var(--radius);               /* 8 px: cards, panels, dialogs */
  --radius-xl: calc(var(--radius) + 4px);

  --shadow-dialog: var(--shadow-dialog);

  --text-caption: 12px;  --text-caption--line-height: 16px;   /* labels, badges, column headers (500) */
  --text-small: 13px;    --text-small--line-height: 20px;     /* table buttons, sub-lines */
  --text-body: 14px;     --text-body--line-height: 22px;      /* default, table cells */
  --text-lead: 16px;     --text-lead--line-height: 24px;      /* card titles, banners (600) */
  --text-h2: 20px;       --text-h2--line-height: 28px;        /* dialog titles, section heads (600) */
  --text-title: 24px;    --text-title--line-height: 32px;     /* page title, big numbers (600) */
  --text-display: 30px;  --text-display--line-height: 36px;
}

@layer base {
  * { @apply border-border outline-ring/50; }
  body { @apply bg-background text-body text-foreground font-sans antialiased; font-variant-numeric: tabular-nums; }
}
```

Sizes:

| Item | Value |
|---|---|
| Control height | 36 px (`h-9`); small table button 30 px; field in dense forms 32 px; **mobile button 40 px** |
| Spacing | 4 px grid: 4, 6, 8, 10, 12, 14, 16, 20, 24 |
| Card padding / panel gap | 12–16 px / 16 px |
| Sidebar width | 240 px expanded (collapsible to icons with the toggle at top right of the sidebar) |
| Header height | 56 px |
| Dialog width | 460–500 px (`sm:max-w-[480px]`); drawer (Sheet) 480 px |
| Badge | 22 px tall, `rounded-full`, caption 500, 6 px dot |
| Shadow | Dialog only (`shadow-dialog`) |
| Weights | Inter 400 / 500 / 600 only |

## 4. Components (shadcn primitives → SAF components)

All in `apps/web/src/components/`. Build them in card F-10 before any screen. Components use token classes only.

| SAF component | Built on | Shown in | Rules |
|---|---|---|---|
| `AppShell` | shadcn `Sidebar` + custom header | every staff PNG | Sidebar: logo "S" tile + "SAF / Second Source", collapse toggle; items Home, Inbox (count badge), accordion groups with sub-items, Audit log at the bottom. Header: global search with `Ctrl K` hint (§7), **My tasks** button with amber count, bell with count, user avatar (initials) + name + job title + menu. Content: breadcrumb (13 px muted) → title (24/600) → subtitle (muted) → up to 3 header actions on the right; "Dhaka time" caption on the right of screens that show times |
| `StatusBadge` | `Badge` | everywhere | `tone` from the status map (§6), dot + word. Optional sub-line under the badge in caption muted ("sends 10 Dec, 9:00 AM", "held by Safwana Rahman") |
| `ScheduledChip` | `Badge` blue + clock icon | Style guide, scheduled actions | "Sends 10 Dec, 9:00 AM" + Hold / Cancel buttons beside it |
| `DataTable` | TanStack Table + shadcn `Table` | lists | Header row `bg-muted` caption 500; cell kinds: text + sub-line, badge, checkbox, avatars, button, pipeline dots, money (right-aligned, tabular). Filter chips with counts above (active chip = filled primary). Search input + "More filters" + active filter pills. **Bulk bar** (accent bg, "3 selected", actions on right) appears only after a row is checked. Footer "1–10 of 23" + Previous / Next. Expandable rows (HR review). Optional left tree panel (Applications: department → circular with counts) |
| `FilterChips` | `ToggleGroup` | lists | "All 23", "Applied 8"… counts come from the API |
| `Pipeline` | custom | Payroll runs | 7 dots for run progress; grey when cancelled |
| `Timeline` | custom | Bank sheet, off-cycle wizard | Numbered steps: done / current / warning / failed / idle |
| `Wizard` | custom | Staff import, New run | Step header 1–4, Back / Next |
| `Panel` | `Card` | detail pages | Title + rows: label/value, label/field, text/button |
| `KeyValueGrid` | custom | Application detail, profile | Label (caption muted) above value, 3 columns desktop, 1 mobile |
| `StatCard` / `StatStrip` | `Card` | HR review, CEO review | Label small muted, value 24/600; money red for deductions, teal for net, amber for flags |
| `Banner` | `Alert` | routing, delegate, warnings | Teal, amber, red, green; bold line + hint |
| `ConfirmDialog` | `AlertDialog` | every destructive or money action | Title, text, optional **required reason** (min 5 characters, helper "At least 5 characters to continue"), Go back / Keep it + confirm; confirm disabled until valid; danger variant |
| `Drawer` | `Sheet` (right) | history, edit field, message, configure | Title + close; History drawer = vertical timeline with actor bold, action, time, optional reason box |
| `Field` | `Label` + `Input`/`Textarea`/`Select` + RHF | forms | Label above, red border + red message under on error |
| `MaskedValue` | custom | bank, NID | "•••• 4821" + **Reveal** button (permission-checked, audited) |
| `RelativeTime` | `Tooltip` | lists, reminders | "in 18 h", tooltip "9 Dec 2026, 10:30 AM · Dhaka time" |
| `States` | `Skeleton` + custom | every list/detail | Loading (skeleton), Empty (title + text + one action), Error ("Couldn't load …" + Try again), No permission (lock + "Ask an admin…"), Locked (green lock line + read-only fields) |
| `Toast` | `sonner` | after actions | Green check + message, e.g. "Shortlist approved. Invitations are on their way." |
| `PublicLayout` | custom | candidate pages | Header: logo tile + "Second Source", "All jobs" link right. Body `bg-muted`, white cards. 360 narrow / 960 wide. Primary action as a **sticky bottom button** (40 px+, full width) on mobile |
| `PortalLayout` | custom | employee portal | Teal top bar "SAF" + name; content `bg-secondary`; **bottom tab bar**: My profile / My pay slips / Inbox (active = teal text + teal top line) |
| `EmailLayout` | Handlebars partial (server) | email PNGs | 600 px card on `#F1F5F9`, SAF header, body, footer. Inline styles, values from §3 |

## 5. Routes (final)

Staff app under `/app`. Breadcrumbs follow the sidebar group ("Hiring / Applications / Farzana Akter").

| Sidebar group | Screen | Route | Card |
|---|---|---|---|
| — | Sign in, set password, forgot | `/login`, `/set-password/:token`, `/forgot` | F-10 |
| Home | My tasks | `/app` | H-22 |
| Inbox | Inbox | `/app/inbox` | F-10 |
| Hiring | Circulars, new/edit, detail (pipeline · assignments · HR approval tabs) | `/app/circulars`, `/app/circulars/new`, `/app/circulars/:id` | H-02, H-07 |
| Hiring | Applications, detail (Application · CV · Interviews · Feedback · Messages · History tabs) | `/app/applications`, `/app/applications/:id` | H-06 |
| Hiring | CV sorting, shortlist approval | `/app/circulars/:id/sort`, `/app/circulars/:id/shortlist` | H-08, H-09 |
| Hiring | Email leads | `/app/leads` | H-05 |
| Hiring | Interviews list, detail, availability, feedback | `/app/interviews`, `/app/interviews/:id`, `/app/availability`, `/app/interviews/:id/feedback` | H-10–H-12 |
| Hiring (CEO: Decisions) | CEO choice, final invitation, final decision | `/app/decisions`, `/app/decisions/:applicationId` | H-14–H-16 |
| People | Offers, offer form, offer detail | `/app/offers`, `/app/offers/new?application=`, `/app/offers/:id` | O-02 |
| People | Enrollments, review | `/app/enrollments`, `/app/enrollments/:id` | O-04 |
| People | Employees, profile (salary structure tab), appointment letter | `/app/employees`, `/app/employees/:id`, `/app/employees/:id/letter` | O-05, O-06 |
| People | ID cards | `/app/id-cards` | O-07 |
| Payroll | Payroll runs, run review (HR / CEO by status), new off-cycle run | `/app/payroll/runs`, `/app/payroll/runs/:id`, `/app/payroll/runs/new` | P-06–P-08, X-01–X-04 |
| Payroll | Attendance, KPI, Revenue share, Salary rules, Tax and PF, Staff import | `/app/payroll/attendance`, `/app/payroll/kpi`, `/app/payroll/revenue-share`, `/app/payroll/rules`, `/app/payroll/tax-pf`, `/app/payroll/import` | P-02–P-05, X-05 |
| Disbursement | Bank sheets, bank sheet, bank template, pay slips | `/app/bank`, `/app/bank/:runId`, `/app/bank/template`, `/app/payslips` | B-02–B-04 |
| Configuration | Users, user detail, roles, departments, office locations, settings, holidays & weekend, integrations | `/app/admin/users[/:id]`, `/app/admin/roles`, `/app/admin/departments`, `/app/admin/locations`, `/app/admin/settings`, `/app/admin/holidays`, `/app/admin/integrations` | F-10, H-21 |
| Configuration | Forms, form editor, templates, template editor, notification rules, delivery log, scheduled actions | `/app/admin/forms[/:id]`, `/app/admin/templates[/:id]`, `/app/admin/notifications`, `/app/admin/deliveries`, `/app/admin/scheduled` | H-18–H-20 |
| Audit log | Audit log | `/app/audit` | H-22 |
| User menu | CEO delegations | `/app/me/delegations` | F-10 |
| Portal | My profile, my pay slips, inbox | `/me`, `/me/payslips`, `/me/inbox` | B-05 |
| Public | Jobs, job page, apply, apply from email, submitted, status page | `/jobs`, `/jobs/:slug`, `/apply/:slug`, `/a/:token`, `/apply/:slug/done`, `/status/:token` | H-03–H-05 |
| Public | Book interview, reschedule/cancel | `/book/:token`, `/book/:token/manage` | H-11, H-15 |
| Public | Offer, enrollment | `/offer/:token`, `/enroll/:token` | O-03, O-04 |
| Public | Link expired or used | shown on any token route when the API returns 410 `TOKEN_INVALID` | H-04 |

Sidebar by role (only the groups and items the user's permissions allow; the API still enforces):

| Role | Sidebar |
|---|---|
| HR | Home, Inbox, Hiring, People, Payroll, Disbursement, Configuration, Audit log |
| CEO / delegate | Home, Inbox, Hiring (incl. Decisions), People (offers), Payroll (runs, revenue share), Disbursement (bank sheets), Audit log. Delegate sees the amber "Acting on behalf of the CEO" banner |
| Supervisor | Home, Inbox, Hiring (own department's circulars, applications) |
| CV sorter | Home, Inbox, Hiring (applications + CV sorting of assigned circulars) |
| Interviewer / Tech reviewer | Home, Inbox, Hiring (Interviews, availability, feedback) |
| Marketing | Home, Inbox, People → ID cards only |
| Admin | Home, Inbox, Configuration, Audit log (no payroll, no salary) |
| Employee | Portal only (`/me`) |

## 6. Status labels and tones (exact copy)

The `StatusBadge` map lives in `apps/web/src/lib/status.ts` and uses these labels and tones. The API returns enum codes; the UI turns them into labels.

| Entity | Label → tone |
|---|---|
| Application | Applied → grey · Shortlisted (pending approval) → amber · On hold → grey · Invited to interview → blue · Interview booked → blue · Interviewed → blue · Awaiting CEO choice → amber · Invited to final interview → blue · Final interview booked → blue · Awaiting CEO decision → amber · Selected → green · Rejected → red (sub-line "email scheduled 10 Dec, 9:00 AM" or "email sent") · Withdrawn → grey |
| Circular | Draft → grey · Pending HR approval → amber · Returned → amber · Published → green · Closed → grey |
| Email lead | New → grey · Auto-replied → blue · Converted to application → green · Ignored → grey |
| Interview | Booked → blue · Completed → green · No-show → red · Cancelled → grey · Rescheduled → blue; feedback progress "1 of 2 submitted" as text |
| Offer (8) | Draft → grey · Scheduled → blue · Sent → amber · Accepted → green · Declined → red · On hold → amber · Expired → grey · Cancelled → grey |
| Enrollment | Waiting for candidate → amber · Submitted → blue · Approved → green · Returned → amber |
| Employee | Pre-joining → blue · Active → green · Separated → grey |
| ID card | Pending → amber · Done → green (the employee portal shows Done as "Ready") |
| User | Invited → amber · Active → green · Disabled → grey |
| Delegation | Upcoming → blue · Active → green · Ended → grey · Revoked → grey |
| Payroll run | Draft → grey · Computing → blue · In HR review → amber · Waiting for CEO → amber · Approved (locked) → green · Disbursing → blue · Completed → green · Cancelled → grey |
| Bank sheet | Generated → grey · Preview sent → blue · On hold → amber · Scheduled → blue · Sent → green · Failed → red · Needs "Send now" → amber |
| Pay slip | Generated → grey · Scheduled → blue · Sent → green · Failed → red |
| Scheduled action | Scheduled → blue · On hold → amber · Running → blue · Done → green · Cancelled → grey · Failed → red |
| Notification delivery | Pending → blue · Sent → green · Delivered → green · Read → green · Failed → red · Skipped → grey (with reason, e.g. "No WhatsApp consent") |
| Integration | Connected → green · Not configured → grey · Error → red |
| Flag | Blocking (Missing KPI, No bank account) → red · Info (Joined mid-month) → amber |
| Pay line source tag | Structure → grey · Attendance → blue · KPI → green · Overtime → blue · Revenue share → amber · Manual HR → red · Manual CEO → red |

Enum codes in the database stay as designed in the phase files (e.g. `SHORTLIST_PENDING`); only the labels above are shown.

## 7. Things the design adds to the plan (build them)

| Item | Seen in | Card | Extra effort |
|---|---|---|---|
| Global search (`Ctrl K`): candidates, circulars, employees, results filtered by permission; `GET /api/v1/search?q=` using trigram indexes | header of every staff PNG | H-22 | +2 h |
| Saved views on Applications ("Saved view: My sorting queue"): per-user named filter sets; table `saved_views (id, user_id, page_key, name, filters jsonb)` | Applications dashboard | H-01 (table), H-06 (UI) | +1 h |
| Application detail **Messages** tab: notifications sent to this candidate (from `notifications` by entity) | Application detail | H-06 | in card |
| Department → circular tree with counts on Applications | Applications dashboard | H-06 | in card |
| Offer statuses **On hold** and **Cancelled** (HR/CEO can hold the scheduled offer email or cancel it with a reason) | Offers list | O-02, O-03 | in card |
| Employee portal **Inbox** tab and ID-card status on profile | Portal PNGs | B-05 | +1 h |
| CEO **Revenue share** screen | Revenue share (CEO) | P-04 | in card |
| Booking page "slot taken" state and online/on-site label per slot | Booking slot taken | H-11 | in card |

D1 grows by about 3 h and D2 by about 1 h. Both fit inside the buffer.

## 8. Known gaps in the design (build with the same components, no new design needed)

| Gap | Do this |
|---|---|
| Salary rules: only the Late rule has a form | Other rule types use the same `Panel` + `Field` layout; fields come from each rule's Zod config (P-05) |
| Off-cycle wizard shows steps 1–2 only | Steps 3–4 reuse HR review and CEO review screens (X-01) |
| Bank sheet has no file preview | Show the included and excluded tables and a "Download preview" button (B-02) |
| Drag-and-drop upload states, skeletons per screen | Use the `States` component and a shadcn-style dropzone (`Field` + dashed border `border-input`) |
| Some PNGs are canvas artefacts: *Offers list* has a stray wizard row under the table; *Email.png* is identical to *1 Application received.png* | Ignore the stray row; treat Email.png as a duplicate |
| Not every screen has every state drawn | Use the standard states from *Style guide components.png* |

## 9. Screen map: every PNG → card → route

Open the PNG(s) for your card before writing UI code. Paths are relative to `SAF HR App Design-png/`.

135 PNGs: 88 for D1, 47 for D2.

| Delivery | Card | Area | PNG | Route / where |
|---|---|---|---|---|
| D1 | F-08 | Email | 8 Staff daily digest.png | template `digest.daily` |
| D1 | F-10 | User menu | CEO delegations with new delegation drawer.png | /app/me/delegations |
| D1 | F-10 | Configuration | Departments.png | /app/admin/departments |
| D1 | F-10 | Configuration | Holidays and weekend.png | /app/admin/holidays |
| D1 | F-10 | Shell | Inbox with bell dropdown.png | /app/inbox + header bell |
| D1 | F-10 | Auth | Login, set password, forgot password.png | /login, /set-password/:token, /forgot |
| D1 | F-10 | Configuration | Office locations with edit drawer.png | /app/admin/locations |
| D1 | F-10 | Configuration | Roles and permissions.png | /app/admin/roles |
| D1 | F-10 | Configuration | Settings.png | /app/admin/settings |
| D1 | F-10 | Design system | Style guide components.png | tokens + components (§3, §4) |
| D1 | F-10 | Design system | Style guide foundations.png | tokens + components (§3, §4) |
| D1 | F-10 | Configuration | User detail.png | /app/admin/users[/:id] |
| D1 | F-10 | Configuration | Users with invite dialog.png | /app/admin/users[/:id] |
| D1 | H-02 | Hiring | Circular detail HR approval.png | /app/circulars/:id |
| D1 | H-02 | Hiring | Circular detail pipeline.png | /app/circulars/:id |
| D1 | H-02 | Hiring | Circulars.png | /app/circulars |
| D1 | H-02 | Hiring | New or edit circular.png | /app/circulars/new, /app/circulars/:id/edit |
| D1 | H-03 | Public | Job page.png | /jobs, /jobs/:slug (Public.png = mobile jobs list) |
| D1 | H-03 | Public | Job page (desktop).png | /jobs, /jobs/:slug (Public.png = mobile jobs list) |
| D1 | H-03 | Public | Job page closed.png | /jobs, /jobs/:slug (Public.png = mobile jobs list) |
| D1 | H-03 | Public | Jobs list.png | /jobs, /jobs/:slug (Public.png = mobile jobs list) |
| D1 | H-03 | Public | Jobs list (desktop).png | /jobs, /jobs/:slug (Public.png = mobile jobs list) |
| D1 | H-03 | Public | Public.png | /jobs, /jobs/:slug (Public.png = mobile jobs list) |
| D1 | H-04 | Email | 1 Application received.png | template `application.received` (Email.png = duplicate) |
| D1 | H-04 | Public | Application submitted.png | /apply/:slug, /apply/:slug/done |
| D1 | H-04 | Public | Apply already applied.png | /apply/:slug, /apply/:slug/done |
| D1 | H-04 | Public | Apply form.png | /apply/:slug, /apply/:slug/done |
| D1 | H-04 | Public | Apply form errors.png | /apply/:slug, /apply/:slug/done |
| D1 | H-04 | Email | Email.png | template `application.received` (Email.png = duplicate) |
| D1 | H-04 | Public | Link expired or used.png | any token route on 410 |
| D1 | H-04 | Public | Status page.png | /status/:token |
| D1 | H-04 | Public | Status page polite rejection.png | /status/:token |
| D1 | H-05 | Email | 2 Email lead auto-reply.png | template `lead.auto_reply` |
| D1 | H-05 | Public | Apply from email.png | /a/:token |
| D1 | H-05 | Hiring | Email leads with email drawer.png | /app/leads |
| D1 | H-06 | Hiring | Application detail.png | /app/applications/:id |
| D1 | H-06 | Hiring | Applications dashboard.png | /app/applications |
| D1 | H-07 | Hiring | Circular detail assignments.png | /app/circulars/:id (Assignments tab) |
| D1 | H-08 | Email | 9 Staff notification shortlist ready.png | template `shortlist.ready` |
| D1 | H-08 | Hiring | CV sorting.png | /app/circulars/:id/sort |
| D1 | H-08 | Hiring | CV sorting submit confirm.png | /app/circulars/:id/sort |
| D1 | H-09 | Email | 3 Interview invitation.png | template `interview.invitation` (+ mobile render) |
| D1 | H-09 | Email | Mobile view interview invitation.png | template `interview.invitation` (+ mobile render) |
| D1 | H-09 | Hiring | Shortlist approval.png | /app/circulars/:id/shortlist |
| D1 | H-09 | Hiring | Shortlist approval already handled.png | /app/circulars/:id/shortlist |
| D1 | H-10 | Interviews | Availability.png | /app/availability |
| D1 | H-10 | Interviews | Availability with new slot (overlap blocked).png | /app/availability |
| D1 | H-11 | Email | 4 Booking confirmation.png | template `interview.booked` (+ .ics) |
| D1 | H-11 | Public | Booking confirmed.png | /book/:token, /book/:token/manage |
| D1 | H-11 | Public | Interview booking.png | /book/:token, /book/:token/manage |
| D1 | H-11 | Public | Interview booking (desktop).png | /book/:token, /book/:token/manage |
| D1 | H-11 | Interviews | Interview detail.png | /app/interviews[/:id] |
| D1 | H-11 | Interviews | Interviews list.png | /app/interviews[/:id] |
| D1 | H-11 | Public | Reschedule or cancel.png | /book/:token, /book/:token/manage |
| D1 | H-12 | Hiring | Application detail feedback.png | /app/applications/:id (Feedback tab) |
| D1 | H-12 | Interviews | Feedback form.png | /app/interviews/:id/feedback |
| D1 | H-12 | Interviews | Routing result banners.png | banners on application + interview detail |
| D1 | H-12 | Interviews | Tech review (submitted).png | /app/interviews/:id/feedback |
| D1 | H-13 | Email | 5 Interview reminder (24 h before).png | template `interview.reminder_24h` |
| D1 | H-14 | Decisions | CEO choice take the final interview.png | /app/decisions/:applicationId |
| D1 | H-15 | Email | 6 Final interview invitation (CEO).png | template `final_interview.invitation` |
| D1 | H-15 | Public | Booking slot taken (final interview, online).png | /book/:token (final round) |
| D1 | H-15 | Decisions | Final interview invitation.png | /app/decisions/:applicationId (after invite) |
| D1 | H-16 | Decisions | CEO final decision.png | /app/decisions/:applicationId |
| D1 | H-16 | Decisions | CEO final decision decided.png | /app/decisions/:applicationId |
| D1 | H-16 | Decisions | CEO final decision select confirm.png | /app/decisions/:applicationId |
| D1 | H-17 | Email | 7 Polite rejection.png | templates `rejection.*` (4 stages share the layout) |
| D1 | H-18 | Configuration | Form editor.png | /app/admin/forms[/:id] |
| D1 | H-18 | Configuration | Form editor with field drawer.png | /app/admin/forms[/:id] |
| D1 | H-18 | Configuration | Form editor with publish dialog.png | /app/admin/forms[/:id] |
| D1 | H-18 | Configuration | Form editor with version history.png | /app/admin/forms[/:id] |
| D1 | H-18 | Configuration | Forms.png | /app/admin/forms[/:id] |
| D1 | H-19 | Configuration | Template editor.png | /app/admin/templates[/:id] |
| D1 | H-19 | Configuration | Template editor with error.png | /app/admin/templates[/:id] |
| D1 | H-19 | Configuration | Templates.png | /app/admin/templates[/:id] |
| D1 | H-19 | Configuration | WhatsApp template.png | template editor, WhatsApp variant |
| D1 | H-20 | Configuration | Delivery log with message drawer.png | /app/admin/deliveries |
| D1 | H-20 | Configuration | Notification rules.png | /app/admin/notifications |
| D1 | H-20 | Configuration | Scheduled actions.png | /app/admin/scheduled |
| D1 | H-21 | Configuration | Integrations with configure drawer.png | /app/admin/integrations |
| D1 | H-21 | Channels | Telegram digest (plain text).png | Telegram message text |
| D1 | H-21 | Channels | WhatsApp greeting.png | WhatsApp message (off until Meta approves) |
| D1 | H-22 | Audit | Audit log with change drawer.png | /app/audit |
| D1 | H-22 | Home | My tasks CEO.png | /app |
| D1 | H-22 | Home | My tasks CV sorter.png | /app |
| D1 | H-22 | Home | My tasks HR.png | /app |
| D1 | H-22 | Home | My tasks acting for the CEO.png | /app |
| D1 | H-22 | Home | My tasks empty state.png | /app |
| D2 | O-02 | People | Offer detail.png | /app/offers, /app/offers/new, /app/offers/:id |
| D2 | O-02 | People | Offer form (CEO).png | /app/offers, /app/offers/new, /app/offers/:id |
| D2 | O-02 | People | Offer form submit dialog.png | /app/offers, /app/offers/new, /app/offers/:id |
| D2 | O-02 | People | Offers list (all 8 statuses).png | /app/offers, /app/offers/new, /app/offers/:id |
| D2 | O-03 | Public | Candidate offer page.png | /offer/:token |
| D2 | O-03 | Public | Offer expired.png | /offer/:token |
| D2 | O-04 | Public | Enrollment done.png | /enroll/:token |
| D2 | O-04 | Public | Enrollment form.png | /enroll/:token |
| D2 | O-04 | People | Enrollment review (HR).png | /app/enrollments/:id |
| D2 | O-04 | Public | Enrollment review step.png | /enroll/:token |
| D2 | O-05 | People | Appointment letter.png | /app/employees/:id/letter |
| D2 | O-06 | People | Employee profile salary structure.png | /app/employees[/:id] |
| D2 | O-06 | People | Employees directory.png | /app/employees[/:id] |
| D2 | O-07 | People | ID cards (Marketing).png | /app/id-cards |
| D2 | P-02 | Payroll | Staff import confirm.png | /app/payroll/import |
| D2 | P-02 | Payroll | Staff import errors.png | /app/payroll/import |
| D2 | P-02 | Payroll | Staff import match columns.png | /app/payroll/import |
| D2 | P-02 | Payroll | Staff import upload.png | /app/payroll/import |
| D2 | P-03 | Payroll | Attendance.png | /app/payroll/attendance |
| D2 | P-03 | Payroll | Attendance correct.png | /app/payroll/attendance |
| D2 | P-04 | Payroll | KPI.png | /app/payroll/kpi |
| D2 | P-04 | Payroll | Revenue share (CEO).png | /app/payroll/revenue-share |
| D2 | P-05 | Payroll | Salary rules.png | /app/payroll/rules |
| D2 | P-06 | Payroll | Payroll runs.png | /app/payroll/runs |
| D2 | P-07 | Payroll | HR review.png | /app/payroll/runs/:id (In HR review) |
| D2 | P-08 | Payroll | CEO approve dialog.png | /app/payroll/runs/:id (Waiting for CEO) |
| D2 | P-08 | Payroll | CEO review.png | /app/payroll/runs/:id (Waiting for CEO) |
| D2 | P-08 | Payroll | CEO review (delegate).png | /app/payroll/runs/:id (Waiting for CEO) |
| D2 | P-09 | Payroll | CEO locked.png | /app/payroll/runs/:id (Approved) |
| D2 | B-02 | Disbursement | Bank template.png | /app/bank/template |
| D2 | B-03 | Disbursement | Bank sheet (CEO view).png | /app/bank/:runId |
| D2 | B-03 | Disbursement | Bank sheet failed.png | /app/bank/:runId |
| D2 | B-03 | Disbursement | Bank sheet hold dialog.png | /app/bank/:runId |
| D2 | B-03 | Disbursement | Bank sheet on hold.png | /app/bank/:runId |
| D2 | B-03 | Disbursement | Bank sheet scheduled.png | /app/bank/:runId |
| D2 | B-03 | Disbursement | Bank sheet send now.png | /app/bank/:runId |
| D2 | B-04 | Documents | Pay slip PDF (A4).png | server PDF (Puppeteer, A4 794 × 1123) |
| D2 | B-04 | Disbursement | Pay slips.png | /app/payslips |
| D2 | B-05 | Portal | Portal.png | /me, /me/payslips, /me/inbox |
| D2 | B-05 | Portal | Portal inbox.png | /me, /me/payslips, /me/inbox |
| D2 | B-05 | Portal | Portal my pay slips.png | /me, /me/payslips, /me/inbox |
| D2 | B-05 | Portal | Portal my profile.png | /me, /me/payslips, /me/inbox |
| D2 | X-01 | Payroll | New run choose type.png | /app/payroll/runs/new |
| D2 | X-02 | Payroll | New run festival bonus.png | /app/payroll/runs/new (Festival bonus) |
| D2 | X-03 | Payroll | New run arrears.png | /app/payroll/runs/new (Arrears) |
| D2 | X-04 | Payroll | New run final settlement.png | /app/payroll/runs/new (Final settlement) |
| D2 | X-05 | Payroll | Tax and PF.png | /app/payroll/tax-pf |

## 10. Rules for UI task cards (Claude Code)

1. Start the session with: card id + "read `docs/plan/design/00-design-implementation.md` §9 rows for this card and open those PNGs".
2. Match the PNG for layout, copy, column order, button labels and position. Use sample data only in Storybook-free dev seeds, never hard-coded.
3. Use only token classes (`bg-primary`, `text-muted-foreground`, `bg-tone-amber-bg`…). A hex colour or arbitrary value in a component fails review.
4. Every list and detail screen implements the five standard states.
5. Money via `formatBDT` (right-aligned, tabular), dates via `formatDate` / `formatDateTime` (Asia/Dhaka), all in `lib/format.ts`.
6. Playwright screenshot of the main state at 1440 × 900 (staff) or 360 × 800 (public/portal) goes into the PR so Munna can compare it with the PNG side by side.
