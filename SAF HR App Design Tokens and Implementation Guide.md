# SAF HR App: Design Tokens and Implementation Guide

Dec 3, 2026 · @Munna

## Overview

SAF is a light-theme, teal-led HR app for Second Source (Dhaka): hiring, offers, enrollment, payroll, bank sheets and pay slips. This guide turns the "SAF HR App Design" canvas into tokens, components and a build order.

- **One staff shell, many screens.** Every staff screen uses the same sidebar, header and content area. Build one `AppShell` and let the route decide the sidebar highlight, title and header buttons.
- **Separate surfaces.** Candidate pages (`Public*`) are mobile-first with no sidebar. Emails and the employee portal are their own small layouts. The pay slip is an A4 PDF.
- **No-scroll rule.** Screens are designed to fit one 1440 x 900 view: accordion sidebar, card grids, short tables. Long lists should paginate, not scroll the page.
- **Light theme only.** No dark mode tokens are needed.

Suggested stack for your setup: React (or Next.js) front end with Tailwind using the tokens below, and a Laravel API behind it. Roles are enforced on the API, the UI only hides what a role cannot use.

Canvas map: Prompts 0-2 foundation and shell, 3-4 hiring and interviews, 5-6 candidate pages and emails, 7 offers and employees, 8 payroll, 9 disbursement and portal.

## Design tokens

These values are taken from the built screens. Font is Inter (400, 500, 600) with Arial as fallback. Sizes are in px, and the base text is 14 to 15 px.

**Brand and neutrals**

| Token | Value | Use |
| --- | --- | --- |
| `primary` | #0F766E | Primary buttons, active menu, links, focus |
| `primary-soft` | #E6F4F2 | Selected row, active menu background, earnings header |
| `primary-tint` | #F0FAF9 | Expanded row, highlighted cards |
| `ink` | #0F172A | Main text |
| `ink-2` | #334155 | Menu text |
| `muted` | #475569 | Secondary text |
| `muted-2` | #5A6A7E | Captions, labels, table sub-lines |
| `faint` | #94A3B8 | Disabled text, placeholders |
| `border` | #E2E8F0 | Cards, table rows, panels |
| `border-strong` | #CBD5E1 | Inputs, outline buttons |
| `surface` | #FFFFFF | Cards, tables, dialogs |
| `page` | #F1F5F9 | App and email background |
| `page-2` | #F8FAFC | Table header, read-only fields |
| `danger` | #B91C1C | Delete, remove, destructive text |
| `scrim` | rgba(15,23,42,0.45) | Dialog backdrop |

**Status colours.** One language everywhere, always shown with a dot and a word, never colour alone.

| Status | Meaning | Background | Text | Dot |
| --- | --- | --- | --- | --- |
| grey | Draft, idle, replaced, cancelled | #F1F5F9 | #475569 | #64748B |
| blue | Scheduled, in progress, computing | #DBEAFE | #1E40AF | #2563EB |
| amber | Waiting on a person, warning | #FEF3C7 | #92400E | #D97706 |
| green | Done, sent, approved | #DCFCE7 | #166534 | #16A34A |
| red | Failed, blocking, rejected | #FEE2E2 | #991B1B | #DC2626 |

Banner variants use the same pairs with a lighter fill: amber #FFFBEB with border #FCD34D and text #78350F, red #FEF2F2 with border #FCA5A5 and text #991B1B, green #F0FDF4 with border #86EFAC.

**Type scale**

| Token | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `title` | 24 / 32 | 600 | Page title, big numbers |
| `h2` | 20 / 28 | 600 | Dialog titles, section heads |
| `h3` | 16 / 24 | 600 | Card titles, banners |
| `body` | 14 / 22 | 400 | Default text, table cells |
| `small` | 13 / 20 | 400-500 | Buttons in tables, sub-lines |
| `caption` | 12 / 16 | 500 | Labels, badges, column headers |

**Shape, size and spacing**

| Token | Value |
| --- | --- |
| Radius: input, button | 6 px |
| Radius: card, panel, dialog | 8 px |
| Radius: badge, pill | 11 px |
| Control height | 36 px (small button 30 px, field 32 px, mobile button 40 px) |
| Spacing steps | 4, 6, 8, 10, 12, 14, 16, 20, 24 px |
| Card padding | 12 to 16 px, panel gap 16 px |
| Sidebar width | 236 to 260 px |
| Dialog width | 460 to 500 px |
| Canvas sizes | Staff app 1440 x 900, mobile 360 wide, A4 794 x 1123 |
| Shadow | Dialog only: 0 20px 50px rgba(15,23,42,0.3) |

## Token code

Put the variables in one global file, then point Tailwind at them so classes like `bg-primary` and `text-muted` match the design.

`src/styles/tokens.css`

```css
/* Colours are RGB channels so Tailwind can add opacity: bg-primary/10 */
:root {
  --primary: 15 118 110;        /* #0F766E */
  --primary-soft: 230 244 242;  /* #E6F4F2 */
  --primary-tint: 240 250 249;  /* #F0FAF9 */
  --ink: 15 23 42;              /* #0F172A */
  --ink-2: 51 65 85;            /* #334155 */
  --muted: 71 85 105;           /* #475569 */
  --muted-2: 90 106 126;        /* #5A6A7E */
  --faint: 148 163 184;         /* #94A3B8 */
  --border: 226 232 240;        /* #E2E8F0 */
  --border-strong: 203 213 225; /* #CBD5E1 */
  --surface: 255 255 255;       /* #FFFFFF */
  --page: 241 245 249;          /* #F1F5F9 */
  --page-2: 248 250 252;        /* #F8FAFC */
  --danger: 185 28 28;          /* #B91C1C */

  --grey-bg: 241 245 249;  --grey-fg: 71 85 105;   --grey-dot: 100 116 139;
  --blue-bg: 219 234 254;  --blue-fg: 30 64 175;   --blue-dot: 37 99 235;
  --amber-bg: 254 243 199; --amber-fg: 146 64 14;  --amber-dot: 217 119 6;
  --green-bg: 220 252 231; --green-fg: 22 101 52;  --green-dot: 22 163 74;
  --red-bg: 254 226 226;   --red-fg: 153 27 27;    --red-dot: 220 38 38;

  --radius-control: 6px;
  --radius-card: 8px;
  --radius-pill: 11px;
  --control-h: 36px;
  --shadow-dialog: 0 20px 50px rgba(15, 23, 42, 0.3);
  --font: 'Inter', Arial, Helvetica, sans-serif;
}

body { margin: 0; font-family: var(--font); font-size: 14px; line-height: 22px; color: rgb(var(--ink)); background: rgb(var(--page)); }
```

`tailwind.config.js`

```js
const c = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const tone = (t) => ({ bg: c(`${t}-bg`), fg: c(`${t}-fg`), dot: c(`${t}-dot`) });

module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: c('primary'), soft: c('primary-soft'), tint: c('primary-tint') },
        ink: { DEFAULT: c('ink'), 2: c('ink-2') },
        muted: { DEFAULT: c('muted'), 2: c('muted-2'), faint: c('faint') },
        line: { DEFAULT: c('border'), strong: c('border-strong') },
        surface: c('surface'),
        page: { DEFAULT: c('page'), 2: c('page-2') },
        danger: c('danger'),
        tone: { grey: tone('grey'), blue: tone('blue'), amber: tone('amber'), green: tone('green'), red: tone('red') },
      },
      borderRadius: { control: 'var(--radius-control)', card: 'var(--radius-card)', pill: 'var(--radius-pill)' },
      height: { control: 'var(--control-h)' },
      boxShadow: { dialog: 'var(--shadow-dialog)' },
      fontFamily: { sans: ['Inter', 'Arial', 'Helvetica', 'sans-serif'] },
      fontSize: {
        caption: ['12px', '16px'],
        small: ['13px', '20px'],
        body: ['14px', '22px'],
        h3: ['16px', '24px'],
        h2: ['20px', '28px'],
        title: ['24px', '32px'],
      },
    },
  },
};
```

Status badge helper, so every status uses the same five tones:

```jsx
// Full class names, so Tailwind keeps them in the build
const TONE = {
  grey: 'bg-tone-grey-bg text-tone-grey-fg',
  blue: 'bg-tone-blue-bg text-tone-blue-fg',
  amber: 'bg-tone-amber-bg text-tone-amber-fg',
  green: 'bg-tone-green-bg text-tone-green-fg',
  red: 'bg-tone-red-bg text-tone-red-fg',
};
const DOT = {
  grey: 'bg-tone-grey-dot', blue: 'bg-tone-blue-dot', amber: 'bg-tone-amber-dot',
  green: 'bg-tone-green-dot', red: 'bg-tone-red-dot',
};

export function Badge({ tone = 'grey', children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-pill px-2 text-caption font-medium ${TONE[tone]}`}>
      <i className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} />
      {children}
    </span>
  );
}
```

### Tailwind components that use the tokens

Components use only token classes, never a hex value. Class names are written out in full so Tailwind can find them.

```jsx
export const Button = ({ kind = 'outline', ...p }) => {
  const K = {
    primary: 'bg-primary text-white border-primary hover:opacity-90',
    outline: 'bg-surface text-ink border-line-strong hover:bg-page-2',
    danger: 'bg-surface text-danger border-line-strong',
    disabled: 'bg-page text-muted-faint border-line cursor-not-allowed',
  };
  return <button {...p} className={`h-control px-4 rounded-control border text-small font-medium ${K[kind]}`} />;
};

export const Card = (p) => <section {...p} className="bg-surface border border-line rounded-card p-4" />;

export const Input = (p) => (
  <input {...p} className="h-control w-full px-3 rounded-control border border-line-strong bg-surface text-body text-ink focus:outline-none focus:ring-2 focus:ring-primary/40" />
);
```

### Change the colour theme in one place

All colours live in `tokens.css` as variables, so a new theme is a new set of values and no component changes. Colours are stored as space-separated RGB numbers, which lets Tailwind opacity classes such as `bg-primary/10` and `ring-primary/40` still work.

1. To rebrand, edit the `:root` values in `tokens.css` (for example `--primary`, `--primary-soft`, `--primary-tint`).
2. To offer a second theme, add a block with `data-theme` and set it on `<html>`.
3. Never write a hex colour inside a component. If a colour is missing, add a token first.

```css
/* Example: a blue theme. Only the primary family changes. */
[data-theme='ocean'] {
  --primary: 29 78 216;
  --primary-soft: 219 234 254;
  --primary-tint: 239 246 255;
}
```

```js
// Switch theme at runtime and remember it
document.documentElement.dataset.theme = 'ocean';
localStorage.setItem('saf-theme', 'ocean');
```

If you use Tailwind v4, keep the same variables and map them in CSS instead of `tailwind.config.js`:

```css
@import 'tailwindcss';
@theme inline {
  --color-primary: rgb(var(--primary));
  --color-primary-soft: rgb(var(--primary-soft));
  --color-ink: rgb(var(--ink));
  --color-muted: rgb(var(--muted));
  --color-line: rgb(var(--border));
  --color-surface: rgb(var(--surface));
  --color-page: rgb(var(--page));
}
```

## Components

The canvas reuses a small set of parts. Build these once and every screen is mostly composition.

| Component | What it does | Props to expose |
| --- | --- | --- |
| `AppShell` | Sidebar, header, content area. Accordion groups, active item highlighted, header shows crumb, title, subtitle and up to 3 actions | `persona`, `active`, `crumb`, `title`, `subtitle`, `actions[]` |
| `ActionButton` | Header and form buttons in four kinds: primary (teal fill), outline, danger, disabled | `kind`, `label`, `onClick` |
| `DataTable` | Header row, cell kinds (text with sub-line, badge, checkbox, avatars, button, pipeline dots), optional chips, toolbar, bulk bar, month bar, footer notes, tree panel | `columns`, `rows`, `chips`, `bulkActions`, `topBar`, `footer` |
| `Badge` | Status pill with dot and word | `tone`, `children` |
| `Pipeline` | 7 dots showing how far a payroll run has moved; grey when cancelled | `step`, `cancelled` |
| `Timeline` | Numbered steps with done, current, warning, failed and idle states (bank sheet, off-cycle wizard) | `steps[{label, sub, state}]` |
| `Wizard` | Step header (1 to 4) with Back and Next | `steps`, `current` |
| `Panel` | Card with a title and rows; rows can be label + value, label + field, or text + button | `title`, `rows[]` |
| `StatCard` | Small label and large value, with an optional note coloured green or amber | `label`, `value`, `note`, `tone` |
| `Banner` | Full-width message in teal, amber, red or green with a bold line and a hint | `tone`, `text`, `hint` |
| `Dialog` | Centered dialog over a scrim, title, text, optional required reason box, Go back and confirm buttons | `title`, `text`, `reasonLabel`, `confirmLabel`, `danger` |
| `Drawer` | Right-side drawer for slots, notes and details | `title`, `children` |
| `Field` | Label above input or textarea, error text under it in red | `label`, `error`, `required` |
| `EmptyState` | Short message and one action when a list has no rows | `title`, `action` |
| `PublicPage` | Candidate layout: header, one card, no sidebar; narrow (360) and wide (960) | `wide`, `children` |
| `EmailLayout` | 600 px email card with SAF header, body and footer | `subject`, `children` |

**Behaviour rules the designs follow**

- A reason is required wherever the app changes data by hand: correcting attendance, entering KPI manually, putting a bank sheet on hold, removing a pay line. Disable the confirm button until the reason has text.
- Approved payroll is locked. Show a lock line ("Approved by CEO on 5 Dec 2026, 4:10 PM"), make every input read-only and disable the approve button.
- Blocking flags (missing KPI, no bank account) disable "Submit to CEO". Info flags (joined mid-month) do not.
- Every list has a status filter in chips with counts, and bulk actions appear in a bar only after a row is checked.
- Delegate view for the CEO persona shows an amber "acting on behalf of the CEO" banner at the top and keeps every action available.
- Mobile pages use 40 px tall buttons and a bottom tab bar (portal) or a single card (candidate pages).

## Roles and screens

The design has eight personas. Build them as roles with permissions. The sidebar is the same shell for all of them, only the groups change.

| Persona | Who in the samples | Sees |
| --- | --- | --- |
| HR | Safwana Rahman, Head of HR | Hiring, People, Payroll, Disbursement, Configuration |
| CEO | CEO | Hiring, Decisions, Payroll runs, Revenue share, Bank sheets |
| Delegate | Acts for the CEO | Same as CEO, with an "on behalf of the CEO" banner |
| CV reviewer | Shortlisting | Applications and CV sorting |
| Interviewer | Riad Hossain | My interviews and feedback |
| Tech reviewer | Imtiaz Ahmed | Technical feedback |
| Marketing | Farhana Yasmin | People, ID cards only |
| Admin | System admin | Organisation, Configuration |
| Employee | Any employee | Portal only: profile, pay slips, inbox |

**Screens by module, with suggested routes**

| Module | Screens | Route |
| --- | --- | --- |
| Auth | Sign in, reset, error states | `/login` |
| Hiring | Circulars, form, detail, assign, pipeline | `/circulars`, `/circulars/:id` |
| Hiring | Applications, detail, feedback, email leads, CV sort, shortlist | `/applications`, `/leads`, `/cv-sort` |
| Interviews | Availability, slots, list, detail, feedback, routing | `/interviews`, `/availability` |
| Decisions | CEO choice, final invite, final decision | `/decisions` |
| Candidate pages | Jobs, job, apply, submitted, status, book, reschedule, offer, enrollment | `/careers/*`, `/offer/:token`, `/enroll/:token` |
| Emails and chat | 11 email layouts plus WhatsApp and Telegram | Server templates |
| People | Offers, enrollments, appointment, employees, profile, ID cards | `/offers`, `/employees`, `/id-cards` |
| Payroll | Staff import, attendance, KPI, revenue share, salary rules, tax and PF | `/payroll/import`, `/payroll/attendance`, `/payroll/kpi`, `/payroll/rules`, `/payroll/tax-pf` |
| Payroll runs | Runs list, HR review, CEO review and approve, locked, new off-cycle run | `/payroll/runs`, `/payroll/runs/:id` |
| Disbursement | Bank template, bank sheet, pay slips | `/bank/template`, `/bank/:run`, `/payslips` |
| Documents | Pay slip PDF (A4) | Server-rendered PDF |
| Employee portal | My profile, my pay slips, inbox | `/me`, `/me/payslips`, `/me/inbox` |

Candidate and offer links should carry a signed one-time token, and expired tokens show the "expired" page from the canvas.

## Data formats and rules

The UI assumes these formats. Keep them in one `format.js` helper so every screen agrees.

| Item | Format | Example |
| --- | --- | --- |
| Money | `BDT` + thousands separator, no decimals on screens | BDT 44,833 |
| Date | Day, short month, year | 9 Dec 2026 |
| Date and time | Date, comma, 12-hour time | 5 Dec 2026, 4:10 PM |
| Time zone | Asia/Dhaka (UTC+6), show "Dhaka time" on schedules | 10 Dec 2026, 10:00 AM |
| Net in words | "Taka" + words + "only" | Taka Forty Four Thousand Eight Hundred Thirty Three only |
| Percent | Whole number | KPI 82% |
| Employee code | `SS-` + 4 digits | SS-0114 |
| Masked bank | Last 4 digits only | •••• •••• 8901 |

**Payroll and disbursement rules the screens show**

1. A run has a month and a type: Monthly, Festival bonus, Arrears or Final settlement. Statuses are Draft, Computing, In HR review, Waiting for CEO, Approved (locked), Disbursing, Completed, Cancelled.
2. Pay line sources are tagged on every line: Structure, Attendance, KPI, Revenue share, Overtime, Manual HR, Manual CEO.
3. Variable salary = KPI % of the variable amount, capped at 100%.
4. Late rule (placeholder): every 3 lates = 1 day, with grace minutes. Rules keep versions and an effective-from date. Confirm the real values with HR before 2 Jan.
5. TDS is a monthly amount set by HR. PF has an employee % and an employer %. Employer PF shows on the pay slip but is not deducted.
6. Bank sheet amounts are rounded to whole taka. People without a Janata account are excluded and can be marked paid manually.
7. Bank sheet states: Generated, Preview sent, On hold, Scheduled, Sent, Failed, Needs "Send now". The file is previewed to HR and the CEO 2 days before the 10th and sent on the 10th at 10:00 AM, or the previous working day if the 10th is a weekend or holiday.
8. "Send now" appears only when approval came after the send date, and needs a confirm dialog.
9. Pay slips go out 5 hours after the bank email. The PDF is password-protected with employee code + birth year.
10. Candidate booking links: one slot per link, a taken slot shows the "taken" page, and links expire.

Every manual change needs a reason and should write an audit row with who, when, old value, new value and reason.

## Build order, accessibility and gaps

Build in this order so each step can be used before the next one exists.

1. Tokens, `AppShell`, `ActionButton`, `Badge`, `DataTable`, `Dialog`, `Field`. Add sign-in and the roles table.
2. People: employees, enrollments, ID cards. Payroll needs this data first.
3. Payroll inputs: staff import, attendance, KPI, salary rules, tax and PF.
4. Payroll runs: compute, HR review, CEO approve and lock, with the audit log.
5. Disbursement: bank template, bank sheet scheduler, pay slip PDF and email, then the employee portal.
6. Hiring: circulars, applications, interviews, decisions, and the candidate pages and emails.
7. Off-cycle runs (festival bonus, arrears, final settlement) on top of the same run pipeline.

**Accessibility the designs already follow**

- Status is shown by dot and word, not colour alone.
- Every input has a visible label, dialogs have a title and `role="dialog"`, and icon-only buttons need an `aria-label`.
- Teal #0F766E on white passes AA for text. Amber and red text use the dark pairs in the status table.
- Keep focus inside an open dialog, return focus to the button that opened it, and close it with Esc.

**Known gaps to settle before or during the build**

- The canvas was not render-checked in a browser, so check spacing and wrapping on the first real build.
- Salary rules show a form only for the Late rule. The other 11 rule types need their own forms.
- Off-cycle wizard shows steps 1 and 2 only. Steps 3 and 4 reuse the HR review and CEO approval screens.
- Bank sheet has no file preview, only the included and excluded lists.
- Real drag-and-drop upload states and loading skeletons are not drawn.
- Placeholder salary rules and sample names are samples. Replace them with real data before launch.
