import { defineConfig, devices } from "@playwright/test";

/** End-to-end tests against the LOCAL stack (npx supabase start + npm run dev).
 *  They change local data, so reset with `npx supabase db reset` between full runs. */
export default defineConfig({
  testDir: "./e2e",
  // shots.spec.ts captures screens for design review; run with SHOTS=1
  testIgnore: process.env.SHOTS ? [] : ["**/shots.spec.ts"],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    ...devices["Pixel 7"],
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --port 3000",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
