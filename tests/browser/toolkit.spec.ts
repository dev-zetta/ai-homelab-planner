import { expect, test, type Dialog } from "@playwright/test";
import { readFile } from "node:fs/promises";

const expectedReleaseSha = process.env.AI_HOMELAB_EXPECTED_RELEASE_SHA;
if (expectedReleaseSha) {
  test("the Worker serves the exact release revision with caching disabled", async ({ context, playwright, baseURL }) => {
    expect(expectedReleaseSha).toMatch(/^[0-9a-f]{40}$/);
    if (process.env.AI_HOMELAB_BROWSER_STORAGE_STATE) {
      const anonymous = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
      try {
        for (const path of ["/", "/release.json"]) {
          const response = await anonymous.get(path, { maxRedirects: 0 });
          const status = response.status();
          expect([301, 302, 303, 307, 308, 401, 403], `Signed-out status for ${path}`).toContain(status);
          if (status < 400) {
            const redirect = new URL(response.headers().location ?? "", response.url());
            expect(redirect.pathname, `Signed-out redirect for ${path}`).toMatch(/^\/cdn-cgi\/access\/login(?:\/|$)/);
          }
        }
      } finally {
        await anonymous.dispose();
      }
    }
    const release = await context.request.get("/release.json", { maxRedirects: 0 });
    expect(release.status()).toBe(200);
    expect(release.headers()["cache-control"]).toMatch(/\bno-store\b/);
    const { version } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
    expect(await release.json()).toEqual({ version, sourceSha: expectedReleaseSha });
  });
}

const routes = [
  ["/", /Plan the machine|Naplánujte stroj/],
  ["/planner", /Design AI infrastructure|Navrhni AI infrastrukturu/],
  ["/compare", /Compare named plans|Porovnejte pojmenované plány/],
  ["/catalog/gpus", /Find the right GPU pool|Najděte vhodnou GPU sestavu/],
  ["/catalog/models", /Match models to your memory|Přiřaďte modely k paměti/],
  ["/tools/system", /Check the rest of the system|Zkontrolujte zbytek systému/],
  ["/tools/deploy", /Generate a deployment recipe|Vytvořte recept nasazení/],
  ["/resources", /Build a better local-AI stack|Sestavte lepší lokální AI stack/],
] as const;

test("every static route loads inside the shared shell with offline fallbacks", async ({ page, context }) => {
  await context.route("https://api.frankfurter.dev/**", route => route.abort());
  await context.route("https://huggingface.co/api/**", route => route.abort());
  for (const [route, heading] of routes) {
    await page.goto(route);
    await expect(page.getByRole("link", { name: /AI Homelab Toolkit/ })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
    await expect(page.locator(".appHeader .autoSaveBadge")).toContainText(/All changes saved|Všechny změny uloženy/);
  }
  await page.goto("/");
  await expect(page.getByText(/Bundled fallback|Přibalená záloha/).first()).toBeVisible();
  const notice = await page.request.get("/licenses/rightnow-gpu-database.txt");
  expect(notice.ok()).toBe(true);
  expect(await notice.text()).toContain("Copyright 2026 RightNow AI");
});

test("persisted controls wait for workspace hydration on a slow first load", async ({ page, context }) => {
  let resumeScripts = () => {};
  const blockedScripts = new Promise<void>(resolve => { resumeScripts = resolve; });
  await context.route(/\/(?:_next\/static|assets)\/.*\.js(?:\?|$)/, async route => {
    await blockedScripts;
    await route.continue();
  });
  try {
    await page.goto("/catalog/gpus", { waitUntil: "commit" });
    await expect(page.locator(".appContent")).toHaveAttribute("inert", "");
    await expect(page.getByRole("button", { name: "Data" })).toBeDisabled();
  } finally {
    resumeScripts();
  }
  const search = page.getByPlaceholder("RTX 3090, RDNA, HBM…");
  await expect(page.locator(".appContent")).toHaveAttribute("aria-busy", "false");
  await search.fill("RTX 3090");
  await expect(page.locator(".catalogCard")).toHaveCount(2);
  await page.reload();
  await expect(search).toHaveValue("RTX 3090");
});

test("planner settings, named plans, comparison selection, and locale survive navigation and reload", async ({ page, context }) => {
  await context.route("https://api.frankfurter.dev/**", route => route.abort());
  await context.route("https://huggingface.co/api/**", route => route.abort());
  await page.goto("/planner");
  const modelSelect = page.locator("label").filter({ hasText: "LLM model" }).locator("select");
  await modelSelect.selectOption("qwen3-32b");
  await page.getByRole("button", { name: /GeForce RTX 3090/ }).first().click();
  await expect(page.locator(".appHeader .autoSaveBadge")).toContainText("All changes saved");
  await page.reload();
  await expect(modelSelect).toHaveValue("qwen3-32b");

  await page.getByRole("button", { name: "Add one GeForce RTX 3090", exact: true }).click();
  const rtxQuantity = page.getByRole("list", { name: "Selected GPU quantities" }).getByRole("status");
  await expect(rtxQuantity).toHaveText("2");
  await page.reload();
  await expect(rtxQuantity).toHaveText("2");

  await page.getByRole("button", { name: /^Plans/ }).click();
  await page.getByRole("button", { name: /Save draft/ }).click();
  await expect(page.locator(".shellOverlay .planItem")).toHaveCount(1);
  await page.locator(".shellOverlay .planClose").click();
  await page.goto("/compare");
  await expect(page.locator(".planSelectorGrid label")).toHaveCount(1);
  await page.locator(".planSelectorGrid label").click();
  await page.reload();
  await expect(page.locator(".planSelectorGrid input")).toBeChecked();

  await page.getByTitle("Přepnout do češtiny").click();
  await expect(page.getByRole("link", { name: "Přehled" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "Přehled" })).toBeVisible();
});

test("catalog filters and resource favorites persist", async ({ page, context }) => {
  await context.route("https://api.frankfurter.dev/**", route => route.abort());
  await context.route("https://huggingface.co/api/**", route => route.abort());
  await page.goto("/catalog/gpus");
  await page.getByPlaceholder("RTX 3090, RDNA, HBM…").fill("RTX 3090");
  await expect(page.locator(".catalogCard")).toHaveCount(2);
  await page.reload();
  await expect(page.getByPlaceholder("RTX 3090, RDNA, HBM…")).toHaveValue("RTX 3090");

  await page.goto("/resources");
  await page.getByPlaceholder(/Search by app/).fill("llama.cpp");
  await page.getByRole("button", { name: /Add to favorites: llama.cpp/ }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /Remove from favorites: llama.cpp/ })).toBeVisible();
});

test("mobile navigation drawer exposes every sub-application", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.click();
  await expect(page.getByRole("navigation", { name: "Toolkit navigation" })).toBeVisible();
  for (const name of ["Planner", "Compare", "GPUs", "Models", "System", "Deploy", "Resources"]) {
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  }
});

test("plan CRUD, v1 import, v2 export, and atomic full-backup restore work end to end", async ({ page, context }) => {
  await context.route("https://api.frankfurter.dev/**", route => route.abort());
  await context.route("https://huggingface.co/api/**", route => route.abort());
  await page.goto("/planner");
  const modelSelect = page.locator("label").filter({ hasText: "LLM model" }).locator("select");
  await modelSelect.selectOption("qwen3-32b");
  await page.getByRole("button", { name: /GeForce RTX 3090/ }).first().click();

  await page.getByRole("button", { name: /^Plans/ }).click();
  await page.getByRole("button", { name: /Save draft/ }).click();
  const firstPlan = page.locator(".shellOverlay .planItem").first();
  page.once("dialog", dialog => dialog.accept("Main workstation"));
  await firstPlan.getByRole("button", { name: "Rename" }).click();
  await expect(firstPlan).toContainText("Main workstation");
  await firstPlan.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator(".shellOverlay .planItem")).toHaveCount(2);

  const singleDownloadPromise = page.waitForEvent("download");
  await firstPlan.getByRole("button", { name: "Export" }).click();
  const singleDownload = await singleDownloadPromise;
  const singlePath = await singleDownload.path();
  expect(singlePath).not.toBeNull();
  const singleExport = JSON.parse(await readFile(singlePath!, "utf8"));
  expect(singleExport).toMatchObject({ kind: "ai-homelab-plan", schemaVersion: 2 });
  await page.locator(".shellOverlay .planClose").click();

  await page.getByRole("button", { name: "Data", exact: true }).click();
  const backupDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export full backup" }).click();
  const backupPath = await (await backupDownloadPromise).path();
  const backupText = await readFile(backupPath!, "utf8");
  expect(JSON.parse(backupText)).toMatchObject({ kind: "ai-homelab-backup", schemaVersion: 1 });

  await page.getByRole("button", { name: "Data", exact: true }).click();
  const importChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import plan" }).click();
  const importChooser = await importChooserPromise;
  await importChooser.setFiles({
    name: "legacy-v1.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, plan: { modelId: "phi-4", selected: ["3090"] } })),
  });
  await expect(modelSelect).toHaveValue("phi-4");

  await page.getByRole("button", { name: "Data", exact: true }).click();
  const restoreChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore full backup" }).click();
  const restoreChooser = await restoreChooserPromise;
  page.once("dialog", dialog => dialog.accept());
  await restoreChooser.setFiles({ name: "workspace-backup.json", mimeType: "application/json", buffer: Buffer.from(backupText) });
  await expect(modelSelect).toHaveValue("qwen3-32b");

  let unexpectedConfirmation = 0;
  const rejectUnexpectedConfirmation = async (dialog: Dialog) => {
    unexpectedConfirmation += 1;
    await dialog.dismiss();
  };
  page.on("dialog", rejectUnexpectedConfirmation);
  await page.getByRole("button", { name: "Data", exact: true }).click();
  const malformedChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore full backup" }).click();
  const malformedChooser = await malformedChooserPromise;
  await malformedChooser.setFiles({
    name: "malformed.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ kind: "ai-homelab-backup", schemaVersion: 1, exportedAt: new Date().toISOString(), workspace: {}, plans: [], preferences: {} })),
  });
  await expect(page.getByText(/not a complete valid backup/)).toBeVisible();
  expect(unexpectedConfirmation).toBe(0);
  await expect(modelSelect).toHaveValue("qwen3-32b");
  page.off("dialog", rejectUnexpectedConfirmation);

  await page.getByRole("button", { name: /^Plans/ }).click();
  await expect(page.locator(".shellOverlay .planItem")).toHaveCount(2);
  page.once("dialog", dialog => dialog.accept());
  await page.locator(".shellOverlay .planItem").first().getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".shellOverlay .planItem")).toHaveCount(1);
});

test("System Check inputs and safe deployment recipes follow the current draft", async ({ page, context }) => {
  await context.route("https://api.frankfurter.dev/**", route => route.abort());
  await context.route("https://huggingface.co/api/**", route => route.abort());
  await page.goto("/catalog/gpus");
  await page.getByPlaceholder("RTX 3090, RDNA, HBM…").fill("GeForce RTX 3090");
  const gpuCard = page.getByRole("heading", { name: "GeForce RTX 3090", exact: true }).locator("..");
  await gpuCard.getByRole("button", { name: "Add to planner" }).click();
  await page.goto("/tools/system");
  await page.getByRole("spinbutton", { name: "Installed RAM" }).fill("64");
  await page.getByRole("spinbutton", { name: "Free model storage" }).fill("100");
  await page.getByRole("spinbutton", { name: "PSU rating" }).fill("850");
  await page.getByRole("spinbutton", { name: "Non-GPU host peak" }).fill("200");
  await page.getByRole("spinbutton", { name: "Full-length GPU slots" }).fill("1");
  await expect(page.locator(".requirementCard").first()).toContainText("700 W");
  await expect(page.locator(".requirementCard.pass")).toHaveCount(4);

  await page.goto("/tools/deploy");
  await page.getByRole("textbox", { name: "Absolute GGUF path" }).fill("/srv/models/qwen3-q4.gguf");
  await expect(page.locator(".codePanel").first()).toContainText("docker run");
  await page.getByRole("checkbox", { name: /Allow LAN access/ }).check();
  await expect(page.getByText(/authentication, firewall rules, and TLS/).first()).toBeVisible();
  const composeDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Compose" }).click();
  const composePath = await (await composeDownloadPromise).path();
  expect(await readFile(composePath!, "utf8")).toContain("services:");

  await page.goto("/planner");
  await page.locator("label").filter({ hasText: "LLM model" }).locator("select").selectOption("together-moa-qwen3-4b-x3");
  await page.goto("/tools/deploy");
  await expect(page.getByText(/Mixture-of-Agents presets need several model servers/)).toBeVisible();
  await expect(page.getByText(/cannot be generated yet/)).toBeVisible();
});
