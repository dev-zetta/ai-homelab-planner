import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { chromium, expect } from "@playwright/test";

const [application] = process.argv.slice(2);
if (process.platform !== "win32" || !application) {
  throw new Error("Pass the installed Windows executable to the desktop smoke test.");
}

const run = promisify(execFile);
const profile = await mkdtemp(join(tmpdir(), "ai-homelab-webview-"));
const portFile = join(profile, "EBWebView", "DevToolsActivePort");
const origin = "https://tauri.localhost";
const routes = [
  ["/", /Plan the machine/],
  ["/planner/", /Design AI infrastructure/],
  ["/compare/", /Compare named plans/],
  ["/catalog/gpus/", /Find the right GPU pool/],
  ["/catalog/models/", /Match models to your memory/],
  ["/tools/system/", /Check the rest of the system/],
  ["/tools/deploy/", /Generate a deployment recipe/],
  ["/resources/", /Build a better local-AI stack/],
];

async function withInstalledApp(check) {
  await rm(portFile, { force: true });
  const app = spawn(application, {
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=0 --remote-debugging-address=127.0.0.1",
    },
    stdio: "ignore",
  });
  let browser;
  let launchError;
  app.once("error", error => { launchError = error; });
  const exited = new Promise(resolve => app.once("close", resolve));
  try {
    let port;
    const deadline = Date.now() + 45_000;
    while (!port && Date.now() < deadline) {
      if (launchError) throw launchError;
      if (app.exitCode !== null) throw new Error(`The installed application exited during startup (${app.exitCode}).`);
      const connection = await readFile(portFile, "utf8").catch(error => {
        if (error.code === "ENOENT") return "";
        throw error;
      });
      port = connection.match(/^(\d+)\r?\n\/devtools\/browser\//)?.[1];
      if (!port) await delay(250);
    }
    if (!port) throw new Error("The installed application's WebView2 did not provide a debugging endpoint.");

    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 15_000, noDefaults: true });
    const [context] = browser.contexts();
    const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout: 15_000 });
    await page.waitForURL(url => url.origin === origin, { timeout: 20_000 });
    await context.route(/^https:\/\/(api\.frankfurter\.dev|huggingface\.co)\//, route => route.abort());
    await page.reload({ waitUntil: "domcontentloaded" });
    await check(page);

    const { stdout } = await run("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
      `(Get-Process -Id ${app.pid} -ErrorAction Stop).CloseMainWindow()`], { timeout: 10_000 });
    if (stdout.trim() !== "True") throw new Error("Could not close the installed application's main window.");
    const exit = await Promise.race([exited, delay(10_000, "timeout", { ref: false })]);
    if (exit !== 0) throw new Error(`The installed application did not quit cleanly (${exit}).`);
  } finally {
    if (app.exitCode === null) app.kill();
    await browser?.close();
  }
}

try {
  await withInstalledApp(async page => {
    for (const [path, heading] of routes) {
      await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
      await expect(page.locator(".appContent")).toHaveAttribute("aria-busy", "false");
    }
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Bundled fallback/).first()).toBeVisible();
    await page.goto(origin + "/planner/", { waitUntil: "domcontentloaded" });
    await page.locator("label").filter({ hasText: "LLM model" }).locator("select").selectOption("qwen3-32b");
    await page.getByTitle("Přepnout do češtiny").click();
    await expect(page.getByRole("link", { name: "Přehled" })).toBeVisible();
    await expect(page.locator(".appHeader .autoSaveBadge")).toContainText("Všechny změny uloženy");
    console.log("The installed Windows app rendered all eight routes with its live data requests blocked.");
  });

  await withInstalledApp(async page => {
    await expect(page.getByRole("link", { name: "Přehled" })).toBeVisible();
    await page.getByRole("link", { name: "Plánovač", exact: true }).click();
    await expect(page.locator("label").filter({ hasText: "LLM model" }).locator("select")).toHaveValue("qwen3-32b");
    console.log("The installed Windows app restored the Czech locale and saved planner model after quit and relaunch.");
  });
} finally {
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
