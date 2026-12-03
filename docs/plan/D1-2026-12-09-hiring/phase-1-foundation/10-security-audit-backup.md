# D1 · P1 · 10 Security, Audit, Privacy, Backup

## 1. What we protect, from whom

| Asset | Threat | Main controls |
|---|---|---|
| Salary, payroll, bank sheet | Staff seeing others' pay; tampering after approval | Permission checks + list filters, approval locks (DB triggers in D2), audit, Admin excluded |
| Bank account numbers, NID | Database or backup leak | AES-256-GCM app-level encryption, masked display, never in logs or exports by default |
| Candidate data (CVs, phone, address) | Over-collection, links forwarded, retention | Minimal application form (Q21), single-purpose expiring links, 12-month anonymisation |
| Staff accounts | Password guessing, session theft | argon2id, lockout, rate limits, HttpOnly cookies, session revocation |
| Outgoing messages | Sending wrong data to the bank or employees | Preview + Hold, password-protected files, scheduled actions visible to HR |
| The server | Internet exposure | Only 22/80/443 open; services on localhost; SSH keys only; automatic security updates |

## 2. Authentication (Q38: email + password)

| Item | Rule |
|---|---|
| Hashing | argon2id (memory 19 MiB, iterations 2, parallelism 1); rehash on login if parameters change |
| Password policy | ≥ 10 characters, checked against a common-password list; no forced rotation |
| Accounts | Created by Admin as INVITED; invite link (24 h, single use) sets the password |
| Lockout | 5 failures → 15 min lock; counter reset on success; `auth.locked` audit |
| Rate limits | `/auth/login` 10/min per IP and 5/min per email (Redis); `/auth/password/forgot` 3/hour per email; forgot always returns 200 |
| Session | 32-byte random token in cookie `saf_sid`: `HttpOnly; Secure; SameSite=Lax; Path=/`. DB stores sha256 only. Idle timeout 8 h, absolute 7 days. Rotated on login and on password change. Logout and disable revoke all sessions |
| CSRF | SameSite=Lax + every state-changing request must carry `X-Requested-With: saf-web` (not sendable cross-site without CORS) + `Origin` check against the app domain |
| Candidate links | 32-byte random token, sha256 stored, purpose-bound, expiry per purpose (booking: until the slot window closes; offer: deadline; enrollment: 14 days), use limits; rate-limited public endpoints |

2FA is deliberately not in v1 (Q38). The session design allows adding TOTP for CEO/HR later without schema changes beyond one column.

## 3. Authorization

Enforced in the API for every request ([02](02-roles-permissions.md)): permission + department scope + assignment, with list endpoints filtering at the query. `NOT_FOUND` is returned instead of `FORBIDDEN` for records outside a user's scope, so existence is not leaked. Admin has no payroll or bank permissions (separation of duties). Delegated actions record `on_behalf_of_user_id`.

## 4. Encryption

| Data | At rest | Display |
|---|---|---|
| Bank account number, NID number (Q45) | App-level AES-256-GCM. Ciphertext format `v1:<kid>:<iv>:<tag>:<data>` (base64). Plus an HMAC-SHA256 blind index for duplicate detection (same account on two employees) | Last 4 digits; full value only to `payroll.view` users on explicit "Reveal" (audited) |
| Integration secrets | Same AES-256-GCM into `integration_credentials.config_enc` | Never returned by the API after saving |
| Salary amounts | Not field-encrypted (Q45); protected by permissions, audit, encrypted disk/backups | Only to permitted roles |
| Backups | Encrypted before leaving the VPS (restic, AES-256) | — |
| Transport | TLS 1.2+ (certbot); HSTS | — |
| Generated files | Bank sheet `.xlsx` with open password (Q30); pay slip PDF with password `EMPCODE-BIRTHYEAR` (Q32) | — |

Keys: `SAF_ENC_KEYS` holds a key ring (`kid:base64key,…`), and `SAF_ENC_ACTIVE_KID` selects the key for new writes. Rotation: add a key, switch the active kid, then a maintenance job re-encrypts old rows. Keys live only in `/srv/saf/shared/.env` (mode 0600) **and in a password manager**. Without the key, backups of encrypted columns are unreadable.

## 5. Input, files, output

- Zod validation on every route (body, params, query); `.strict()` objects reject unknown keys.
- Prisma parameterises queries. Raw SQL goes only through `$queryRaw` tagged templates, never string concatenation.
- **Uploads**: streamed through multer with a 20 MB limit and a per-field `accept` list. The type is detected from magic bytes (`file-type`), not the client header. Files are stored under random object keys. Downloads use `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and short-lived (5 min) app-signed links checked against the user's permission or the candidate's token.
- **HTML from templates**: Handlebars escapes variables by default. The template body itself is admin-authored and sanitised on save (allow-list of tags/attributes, no scripts or event handlers).
- **Headers** (helmet): CSP `default-src 'self'` (+ `img-src data:`), `frame-ancestors 'none'`, HSTS, Referrer-Policy `same-origin`.
- **Webhooks**: WhatsApp verified with `X-Hub-Signature-256` (app secret), Telegram with the `secret_token` header. Both are rate-limited and idempotent on the provider message id.
- **Logs**: pino redaction for `password`, `token`, `authorization`, `cookie`, `*.accountNumber`, `*.nid`, `answers_enc`. No request bodies on payroll routes.

## 6. Audit log

Written in the same transaction as the change (`audit(tx, ctx, {...})`). Append-only (trigger + DB grants).

Always audited: login success/failure/lockout, role and permission changes, delegation create/revoke, settings and integration changes, form/template publish, application status changes (sort, shortlist approve, reject), CEO decisions, offer create/edit/cancel/send, letter send, enrollment edits, ID card status, every payroll line change (with reason), payroll approval, bank sheet hold/resume/release/send, pay slip send, "Reveal" of encrypted values, data exports, candidate anonymisation.

Viewer: filter by entity, actor, action and date; an "History" drawer on every major record. Sensitive before/after values are masked in the viewer.

## 7. Privacy

| Topic | Rule |
|---|---|
| Collection | Application form collects only what hiring and the letter need (Q21); bank/blood group/photo only at enrollment |
| Consent | WhatsApp consent checkbox (unchecked by default) on the application form; stored with timestamp and form version |
| Access | Department scope + assignment; Marketing sees only ID-card fields |
| Retention | Rejected/withdrawn candidates anonymised after 12 months: name → "Anonymised", email/phone hashed, CV and answers deleted, files removed from MinIO; counts remain (Q47) |
| Export | CSV exports are permission-gated, audited, and exclude encrypted fields unless explicitly requested by `payroll.view` users |
| Requests | A candidate can ask HR to delete their data; HR uses "Anonymise now" (audited) |

## 8. Server hardening (Hostinger VPS)

- Ubuntu LTS, `unattended-upgrades` on, a non-root `saf` user for the app, SSH keys only (`PasswordAuthentication no`, `PermitRootLogin no`), fail2ban for sshd.
- ufw allows only 22/80/443. Postgres, Redis and MinIO bind to 127.0.0.1. Redis has `requirepass` and dangerous commands renamed. MinIO uses strong root credentials stored only in `.env`.
- Postgres: separate `saf_owner` (migrations) and `saf_app` (runtime) roles; `scram-sha-256`; `log_min_duration_statement = 500ms` to catch slow queries.
- Nginx: TLS from certbot with auto-renew, `client_max_body_size 20m`, rate limiting zones for `/api/v1/auth/` and `/api/v1/public/`, server tokens off.

## 9. Backups and recovery (Q41)

| What | How | When | Retention |
|---|---|---|---|
| PostgreSQL | `pg_dump -Fc saf` → restic repository | 02:00 daily | 30 daily + 12 monthly |
| MinIO objects | `mc mirror` to a local staging dir → restic | 02:15 daily | Same |
| `.env` + Nginx/PM2 config | Copied to the password manager on change (not to the backup repo) | On change | — |
| Off-site target | restic repo on **Google Drive (Workspace) via rclone** or **Cloudflare D2**, encrypted by restic before upload | — | — |

- Targets: RPO ≤ 24 h, RTO ≤ 4 h. Before each payroll approval and bank send, an extra on-demand dump is taken (`backup.sh --tag payroll-YYYY-MM`). This narrows the RPO exactly when it matters.
- **Monthly restore test** (first working day): restore the latest snapshot to `saf_restore_test` on the VPS, run the integrity queries (row counts, payroll reconciliation), record the result in `docs/ops/restore-log.md`.
- Backup failure → email to Admin (the script exits non-zero and a cron wrapper sends mail through the app's mail command).
- Recovery runbook (`docs/ops/restore.md`): provision a VPS → install the stack (same script as setup) → restore `.env` from the password manager → `restic restore` → `pg_restore` → `mc mirror` back → start PM2 → the reconciler re-queues pending scheduled actions.
