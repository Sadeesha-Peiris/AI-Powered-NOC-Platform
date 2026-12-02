import { defineConfig } from "@playwright/test";

// End-to-end UI tests. Uses the installed Google Chrome, so no browser download is needed.
// Run: npm run test:e2e   (reuses a running `npm run dev` on port 3000, or starts one; E2E_PORT overrides the port)
const port = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "chrome",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run dev -- --port ${port}`,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
