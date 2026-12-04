import { defineConfig } from '@playwright/test';

const PORT = 4010;
const DB = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;

// One worker: every test shares the server's fake clock and mail recorder.
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.js',
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  outputDir: './test-results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },
    // Locally the machine's Chrome is used; CI installs Playwright's own Chromium.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
  },
  webServer: {
    command: 'node ../api/e2e/server.js',
    url: `http://127.0.0.1:${PORT}/__test/state`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: { ...process.env, DATABASE_URL: DB, E2E_PORT: String(PORT) },
  },
});
