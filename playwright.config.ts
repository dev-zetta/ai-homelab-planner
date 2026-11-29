import { defineConfig, devices } from "@playwright/test";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const target = process.env.AI_HOMELAB_BROWSER_TARGET ?? "dev";
const servers = {
  dev: { port: 3000, command: "next dev --hostname 127.0.0.1" },
  worker: { port: 3101, command: "wrangler dev --local --config dist/server/wrangler.json --ip 127.0.0.1 --port 3101 --inspector-port 0" },
  desktop: { port: 3102, command: "node scripts/serve-static.mjs" },
} as const;
if (target !== "dev" && target !== "worker" && target !== "desktop") {
  throw new Error(`Unknown AI_HOMELAB_BROWSER_TARGET: ${target}`);
}
const server = servers[target];
const externalUrl = process.env.AI_HOMELAB_BROWSER_URL;
const storageState = process.env.AI_HOMELAB_BROWSER_STORAGE_STATE;
if (storageState && !externalUrl) {
  throw new Error("AI_HOMELAB_BROWSER_STORAGE_STATE requires an explicit external test URL.");
}
const baseURL = externalUrl ?? `http://127.0.0.1:${server.port}`;

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 120_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  maxFailures: process.env.AI_HOMELAB_EXPECTED_RELEASE_SHA ? 1 : undefined,
  reporter: "list",
  use: {
    baseURL,
    storageState,
    trace: storageState ? "off" : "retain-on-failure",
    screenshot: storageState ? "off" : "only-on-failure",
    ...devices["Desktop Chrome"],
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  webServer: externalUrl ? undefined : {
    command: server.command,
    url: baseURL,
    reuseExistingServer: !process.env.CI && target === "dev",
    timeout: 180_000,
  },
});
