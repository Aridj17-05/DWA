import { defineConfig, devices } from "@playwright/test";

/*
 * End-to-end tests (npm run test:e2e). Playwright builds the site and starts
 * the production server itself, so no backend or database is needed for the
 * smoke test. Outside CI an already running server on port 3000 is reused.
 *
 * The stock tests (e2e/stock.spec.ts) also need the API: they run only when
 * E2E_API_URL is set, see that file. The site is served on "localhost"
 * because that is the origin the API allows by default (FRONTEND_URL) and the
 * host its session cookie belongs to.
 */
const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;
const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  workers: CI ? 1 : undefined,
  reporter: CI ? [["list"], ["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    headless: true,
    // The home page skips its intro animation for reduced motion, so the page
    // is in the same state on every run.
    reducedMotion: "reduce",
    locale: "en-GB",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // runs in apps/frontend (the folder of this file)
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !CI,
    // first build in CI downloads the Google fonts and compiles everything
    timeout: 300_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      // Baked into the build. The smoke test makes no API call; the stock tests use this API.
      NEXT_PUBLIC_API_URL: process.env.E2E_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
    },
  },
});
