import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Brings the end-to-end database up to date: migrations and the reference data (roles, forms, templates). */
export default function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url)
    throw new Error('Set E2E_DATABASE_URL (or DATABASE_URL) to a database the tests may fill.');
  const cwd = fileURLToPath(new URL('../api', import.meta.url));
  const env = { ...process.env, DATABASE_URL: url, SEED_ADMIN_EMAIL: 'admin@e2e.test' };
  execSync('npx prisma migrate deploy', { cwd, env, stdio: 'inherit' });
  execSync('node prisma/seed/index.js', { cwd, env, stdio: 'inherit' });
}
