import { defineConfig } from "@playwright/test";
import { ORIGIN } from "./src/site";

export default defineConfig({
  testDir: "tests",
  // One browser profile and one seeded site: tests share both.
  workers: 1,
  timeout: 90_000,
  globalSetup: "./tests/setup.ts",
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  webServer: {
    command: "bun src/serve.ts",
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 120_000,
    // The dev server's errors still show: Playwright pipes stderr by default.
    stdout: "ignore",
  },
});
