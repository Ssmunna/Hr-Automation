# Deploying to the VPS

Live at **https://sshr.peopleplusbd.com** (Ubuntu 22.04 VPS `69.62.75.146`, shared with other apps). Everything of SAF lives under
`/opt/SAFHRAutomation` and runs as its own user `saf`; nothing here touches the other apps on the server.

## Deploy a new version
```bash
git checkout main && git pull
scripts/deploy-vps.sh            # builds on the server, backs up, migrates, switches, checks health
scripts/deploy-vps.sh --rollback # back to the previous release (the database is NOT rolled back)
```
Only committed work is deployed. If the health check fails after the switch, the script goes back to the old release by itself.

## What runs where
| Part | How | Port (localhost only) |
|---|---|---|
| Web app | built files served by Nginx from `current/apps/web/dist` | 443 |
| API | systemd `saf-api` (`node src/server.js`) | 13010 |
| Worker | systemd `saf-worker` (sends every email: if it is stopped nothing is sent) | none |
| PostgreSQL 14 | own cluster `14/saf`, systemd `postgresql@14-saf` | 15433 |
| Redis 7.2 | own binary `/opt/SAFHRAutomation/redis`, systemd `saf-redis` | 16381 |
| MinIO | systemd `saf-minio` (uploaded CVs and files) | 19100 |

Nginx site: `/etc/nginx/sites-enabled/sshr.peopleplusbd.com` (HTTPS by certbot, auto-renewed). Rate limit on login. The old address `saf.69-62-75-146.nip.io` only redirects to it.
`APP_URL` in `shared/.env` must always be the public address (cookies, links in emails and the CSRF check use it). To move to another domain: point DNS at the server, copy the nginx site, run `certbot --nginx -d <domain> --redirect`, set `APP_URL`, restart `saf-api saf-worker`.

## Folders
```
/opt/SAFHRAutomation/
  releases/<sha>/   built releases (the 4 newest are kept)
  current -> releases/<sha>
  shared/.env       ALL secrets (root:saf, mode 640). Back this file up somewhere safe.
  data/             pg, redis, minio
  backups/          nightly dumps (02:30) kept 14 days
  deploy.sh  backup.sh  node/ (Node 22)  redis/ (Redis 7)
```

## Day to day
```bash
ssh root@69.62.75.146
systemctl status saf-api saf-worker saf-redis saf-minio postgresql@14-saf
journalctl -u saf-api -f            # API log (also saf-worker)
curl -s localhost:13010/api/v1/health   # "worker":"ok" and "status":"ok"
/opt/SAFHRAutomation/backup.sh      # a backup right now
```
`/api/v1/health` shows `"worker":"stalled"` when queued messages wait over a minute (the worker is not running).

## The encryption keys
`SAF_ENC_KEYS` and `SAF_BLIND_INDEX_KEY` in `shared/.env` encrypt NID and bank numbers. **Without them those columns in a backup cannot be read.**
Keep a copy of `shared/.env` in a password manager. Never put it in git.

## Restore from a backup
```bash
# database (stop the app first)
systemctl stop saf-api saf-worker
su postgres -c "pg_restore -p 15433 -d saf --clean --if-exists /opt/SAFHRAutomation/backups/saf-db-<stamp>.dump"
systemctl start saf-api saf-worker
# files
tar -xzf backups/saf-files-<stamp>.tgz -C /opt/SAFHRAutomation/data   # with saf-minio stopped
```

## First-time setup (already done)
Own Postgres cluster, Redis 7 (built from source because the system Redis is 6.0), MinIO, Node 22 in `/opt/SAFHRAutomation/node`,
systemd units, Nginx site + certbot, nightly backup, seed (`db:seed` creates roles, settings, templates, forms and the first admin).
Email is connected from the app: Configuration → Integrations → Email.
