import { execFile, spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium, expect } from "@playwright/test";

const [application] = process.argv.slice(2);
if (process.platform !== "win32" || !application) {
  throw new Error("Pass the installed Windows executable to the desktop smoke test.");
}

const run = promisify(execFile);
const profile = await realpath(await mkdtemp(join(tmpdir(), "ai-homelab-webview-")));
const fileDialog = fileURLToPath(new URL("./select-windows-smoke-file.ps1", import.meta.url));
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

async function selectFile(appProcessID, button, mode, path) {
  const automation = run("pwsh", [
    "-NoProfile", "-NonInteractive", "-File", fileDialog,
    "-ApplicationProcessId", String(appProcessID), "-Mode", mode, "-SelectedPath", path,
  ], { timeout: 35_000, windowsHide: true });
  const [{ stdout }] = await Promise.all([automation, button.click()]);
  console.log(stdout.trim());
}

async function readTestFile(path) {
  return readFile(path, "utf8").catch(error => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
}

async function webViewTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(1_000),
  }).catch(() => null);
  return response?.ok ? response.json() : [];
}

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
    let targetTypes = [];
    const deadline = Date.now() + 60_000;
    while (!port && Date.now() < deadline) {
      if (launchError) throw launchError;
      if (app.exitCode !== null) throw new Error(`The installed application exited during startup (${app.exitCode}).`);
      const connection = await readTestFile(portFile).catch(error => {
        if (error.code === "EBUSY") return "";
        throw error;
      });
      const publishedPort = connection.match(/^(\d+)\r?\n\/devtools\/browser\//)?.[1];
      if (publishedPort) {
        const targets = await webViewTargets(publishedPort);
        targetTypes = targets.map(target => target.type);
        if (targets.some(target => target.type === "page" && target.url.startsWith(origin + "/"))) {
          port = publishedPort;
        }
      }
      if (!port) await delay(250);
    }
    if (!port) {
      throw new Error(`WebView2 did not expose the installed app's page. Target types: ${targetTypes.join(", ") || "none"}.`);
    }

    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 15_000, noDefaults: true });
    const [context] = browser.contexts();
    const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout: 15_000 });
    page.on("pageerror", error => console.error(`Windows WebView error: ${error.message}`));
    page.on("console", message => {
      if (message.type() === "error" && /write|backup|dialog|scope|permission/i.test(message.text())) {
        console.error(`Windows WebView document error: ${message.text()}`);
      }
    });
    await page.waitForURL(url => url.origin === origin, { timeout: 20_000 });
    await context.route(/^https:\/\/(api\.frankfurter\.dev|huggingface\.co)\//, route => route.abort());
    await page.reload({ waitUntil: "domcontentloaded" });
    await check(page, app.pid);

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
  await withInstalledApp(async (page, appProcessID) => {
    for (const [path, heading] of routes) {
      await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
      await expect(page.locator(".appContent")).toHaveAttribute("aria-busy", "false");
    }
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Bundled fallback/).first()).toBeVisible();
    await page.goto(origin + "/planner/", { waitUntil: "domcontentloaded" });
    const model = page.locator("label").filter({ hasText: "LLM model" }).locator("select");
    await model.selectOption("qwen3-32b");
    await page.getByRole("button", { name: /GeForce RTX 3090/ }).first().click();

    const backupPath = join(profile, "test-backup.json");
    const data = page.getByRole("button", { name: "Data", exact: true });
    await data.click();
    await selectFile(appProcessID, page.getByRole("button", { name: "Export full backup" }), "Save", backupPath);
    try {
      await expect.poll(() => readTestFile(backupPath), { timeout: 12_000 }).toContain('"ai-homelab-backup"');
    } catch (error) {
      console.error("JSON files in the isolated test folder:", (await readdir(profile)).filter(name => name.endsWith(".json")));
      throw error;
    }
    expect(JSON.parse(await readFile(backupPath, "utf8"))).toMatchObject({
      kind: "ai-homelab-backup",
      workspace: { plan: { modelId: "qwen3-32b" } },
    });

    await model.selectOption("qwen3-8b");
    await expect(model).toHaveValue("qwen3-8b");
    await data.click();
    const confirmation = page.waitForEvent("dialog", { timeout: 40_000 }).then(async dialog => {
      if (dialog.type() !== "confirm" || !dialog.message().includes("with the validated backup")) {
        await dialog.dismiss();
        throw new Error("Expected the app's backup restore confirmation.");
      }
      await dialog.accept();
    });
    await Promise.all([
      confirmation,
      selectFile(appProcessID, page.getByRole("button", { name: "Restore full backup" }), "Open", backupPath),
    ]);
    await expect(model).toHaveValue("qwen3-32b");
    console.log("The installed Windows app saved and restored a backup through native file dialogs.");

    await page.goto(origin + "/tools/deploy/", { waitUntil: "domcontentloaded" });
    const ggufPath = "/srv/models/qwen3-q4.gguf";
    await page.getByRole("textbox", { name: "Absolute GGUF path" }).fill(ggufPath);
    const composePath = join(profile, "test-compose.yml");
    await selectFile(appProcessID, page.getByRole("button", { name: "Download Compose" }), "Save", composePath);
    await expect.poll(() => readTestFile(composePath)).toContain(ggufPath);
    expect(await readFile(composePath, "utf8")).toContain("services:");
    console.log("The installed Windows app saved the generated Compose file through its native dialog.");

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
