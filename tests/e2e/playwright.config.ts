import { defineConfig, devices } from "@playwright/test";

const REPLIT_DOMAIN = process.env.REPLIT_DEV_DOMAIN;
const DEFAULT_BASE = REPLIT_DOMAIN
  ? `https://${REPLIT_DOMAIN}`
  : `http://localhost:${process.env.WEB_PORT ?? "22333"}`;
const BASE_URL = process.env.E2E_BASE_URL ?? DEFAULT_BASE;

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    ignoreHTTPSErrors: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE
          ? { executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE }
          : undefined,
      },
    },
  ],
});
