# D1 · P6 · 10 Production Setup and Go-Live (H-25)

**When:** Tue 8 Dec evening → Wed 9 Dec morning. **Who:** Munna. HR is on call for data questions.

## 1. Before the evening (checked by 18:00 Tue 8 Dec)

| # | Item | Done |
|---|---|---|
| 1 | All H-cards merged; CI green on `main`; E2E-01 … 12 green | ☐ |
| 2 | UAT sign-off sheet signed; all "must fix" items closed | ☐ |
| 3 | DNS `saf.<domain>` → VPS; certbot certificate issued; Nginx config from `scripts/nginx/saf.conf` | ☐ |
| 4 | Google Workspace: service account with domain-wide delegation for `hr@` (send) and `jobs@` (read/modify); SPF, DKIM, DMARC pass (check with a mail-tester score ≥ 9/10) | ☐ |
| 5 | Production `.env` in `/srv/saf/shared/.env`: `SAF_ENC_KEYS` (new keys, **not** staging's), `SESSION_SECRET`, `MAIL_REDIRECT_TO` empty, `APP_URL=https://saf.<domain>` | ☐ |
| 6 | Backups: `/etc/cron.d/saf-backup` installed; one manual run uploaded off-site; restore tested into a scratch DB | ☐ |
| 7 | Uptime monitor on `/api/v1/health`; alert email to Munna | ☐ |

## 2. Deploy (Tue evening)

```bash
git tag d1.0.0 && git push origin d1.0.0           # CI builds and runs scripts/deploy.sh d1.0.0 production
# deploy.sh: release dir → pnpm install --frozen-lockfile → build web → pg_dump → prisma migrate deploy → pm2 reload saf-api, saf-worker
ssh saf@vps 'cd /srv/saf/current && pnpm --filter api seed:base'    # roles, permissions, events, rules, settings, holidays (idempotent upserts)
```

Then import the configuration HR prepared:

| Data | Source | Command / screen |
|---|---|---|
| Departments | HR list | Admin → Departments (or `seed:import departments.csv`) |
| Office location + map link | HR | Admin → Office locations; set as default |
| Staff users + roles (+ department scope) | HR list | `seed:import users.csv` sends invitations; HR, CEO and supervisors first |
| Sorters / interviewers / tech reviewers | HR list | Roles at import; per-circular assignment happens when circulars are created |
| Templates (UAT wording) | staging export | `templates:import templates-d1.json` (creates published versions with the note "UAT wording 8 Dec") |
| Forms (circular, application, feedback, tech review) | staging export | `forms:import forms-d1.json` |
| Weekend days (Fri, Sat) + 2026–2027 holidays | HR / gov. calendar | Admin → Holidays & weekend |
| Integrations: Gmail (test), Telegram bot token (test), WhatsApp **off** | Munna | Admin → Integrations |
| Settings review: delays 20–48 h, quiet hours 21:00–09:00, digest 10:00, booking window 7 days, cutoff 12 h | — | Admin → Settings |

## 3. Smoke test on production (Tue night)

1. Admin creates a test circular "SAF smoke test, do not apply" with a deadline of tomorrow, approves it, and confirms the job page loads.
2. Apply with Munna's email from a phone. The greeting arrives from `hr@` and lands in the inbox, not spam.
3. Email `jobs@` with a PDF. The auto-reply arrives within 10 minutes.
4. Mark the application not-shortlisted and approve. Scheduled actions shows the rejection due in 20–48 h. **Cancel it** (reason "smoke test").
5. Check that the Telegram digest preview works for Munna's linked account.
6. Clean up: close the circular, withdraw the test applications, and ignore the test lead. The audit keeps the trail. The test circular stays CLOSED; it is not deleted.
7. Check `/api/v1/health`: everything green, no failed jobs in 24 h.

## 4. Go-live (Wed 9 Dec)

| Time | Action |
|---|---|
| 09:00 | Munna checks health, overnight jobs (backup, maintenance) and the queue dashboard |
| 09:30 | HR logs in, links Telegram, and publishes the first real circular(s) |
| 10:00 | First digest goes out; Munna checks the delivery log |
| 10:00–13:00 | Hypercare: Munna watches the logs (`pm2 logs`), the delivery log and Scheduled actions; HR reports issues in one WhatsApp thread |
| 13:00 | Go/no-go note to HR + CEO: what works, known issues, workarounds |
| afternoon | D2 work starts (O-cards) |

## 5. Rollback

- **App only:** `scripts/deploy.sh --rollback` switches `current` to the previous release and reloads PM2 (less than 1 minute). D1 is the first release, so there is no previous version: the fallback is to put the job page in maintenance mode (`MAINTENANCE=1`, Nginx serves a "back soon" page) and fix forward.
- **Database:** migrations are forward-only. The pre-migration dump from `deploy.sh` is the restore point (`scripts/restore.sh <dump>`). A restore loses applications received since then, so it is a last resort and requires Munna + HR agreement.
- **Email trouble** (deliverability, wrong wording): turn off the affected event in Notification rules. Already scheduled rejections can be bulk-held in Scheduled actions while the fix goes out.

## 6. Known limits at go-live (communicated to HR)

- WhatsApp is off until Meta approves; candidates get email only.
- Selected candidates get their offer outside SAF until 17 Dec. On 17 Dec HR records those offers in SAF (D2).
- There is no Facebook auto-post: use "Copy for Facebook".
- Job portals that forward CVs show up as leads with no auto-reply. HR uses "Send apply link to …".
