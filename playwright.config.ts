import { defineConfig, devices } from '@playwright/test';
import { E2E_BINDINGS } from './tests/fixtures/e2e-env.ts';

// T-50: e2e runs against `wrangler pages dev dist`, the real Pages runtime, so
// _redirects, _headers and the Functions are exercised, not only the static files.
// Build first (`npm run build`).
const PORT = 4321;
const STATE = '.wrangler/e2e-state';

const bindings = Object.entries(E2E_BINDINGS)
  .map(([k, v]) => `--binding ${k}=${v}`)
  .join(' ');

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  // The local Pages runtime answers each request in about 0.3 s on its single
  // workerd process, so a few workers and longer expects keep runs steady.
  workers: 3,
  expect: { timeout: 10_000 },
  reporter: process.env['CI'] ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // A fresh local KV store each run, so rate-limit counters never carry over.
    command:
      `node -e "require('node:fs').rmSync('${STATE}',{recursive:true,force:true})" && ` +
      `npx wrangler pages dev dist --port ${PORT} --persist-to ${STATE} ${bindings}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
    env: {
      // Never load a local .env (it may hold real secrets): only E2E_BINDINGS apply.
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      WRANGLER_SEND_METRICS: 'false',
    },
  },
});
