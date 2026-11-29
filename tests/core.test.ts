import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { gpuDatabase } from "../app/gpu-database";
import { modelProfiles } from "../app/planner-data";
import { resources } from "../app/resources/resource-data";
import {
  calculatePlanComparisonTotals,
  calculatePlanMetrics,
  calculateSystemRequirements,
  estimatedGpuWatts,
  requirementCheck,
} from "../lib/calculations";
import { generateDeploymentRecipe } from "../lib/deployment-recipes";
import {
  createAppBackup,
  createDefaultPlanState,
  createDefaultPreferences,
  createPlanExport,
  loadPersistedToolkitState,
  normalizeAppBackup,
  normalizePlanExport,
  savePersistedToolkitState,
  STORAGE_KEYS,
  validateRecipeInput,
} from "../lib/storage";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("planning calculations", () => {
  it("calculates model memory, realistic/max power, energy, and cost", () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090"], hours: 8, electricity: 5 };
    const metrics = calculatePlanMetrics(plan);
    expect(metrics.modelWeightGb).toBeCloseTo(8.2 * 0.56 * 1.08, 5);
    expect(metrics.requiredVramGb).toBeGreaterThan(metrics.modelWeightGb);
    expect(metrics.estimatedGpuWatts).toBeLessThanOrEqual(metrics.maxGpuWatts);
    expect(metrics.maxGpuWatts).toBe(350);
    expect(metrics.annualEnergyKwh).toBeCloseTo(metrics.estimatedGpuWatts / 1000 * 8 * 365, 5);
    expect(metrics.annualEnergyCostCzk).toBeCloseTo(metrics.annualEnergyKwh * 5, 5);
  });

  it("keeps unknown prices separate from the known subtotal", () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090", "nvidia-geforce-rtx-3090-ti"] };
    const totals = calculatePlanComparisonTotals(plan);
    expect(totals.purchaseCzk).toBe(19_000);
    expect(totals.unknownPriceCount).toBe(1);
  });

  it("counts each physical card of the same model across planning and persistence", () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090", "3090"] };
    const storedPlan = normalizePlanExport(createPlanExport(plan))?.plan;
    expect(storedPlan?.selected).toEqual(["3090", "3090"]);
    const metrics = calculatePlanMetrics(plan);
    expect(metrics).toMatchObject({ selectedGpuCount: 2, totalVramGb: 48, maxGpuWatts: 700, purchaseCzk: 38_000 });
    expect(metrics.systemRequirements.fullLengthGpuSlots.required).toBe(2);
  });

  it("uses a realistic LLM estimate capped by maximum board power", () => {
    const gpu = gpuDatabase.find(item => item.id === "3090")!;
    const estimate = estimatedGpuWatts(gpu, "llmInference", 1, 8, 16);
    expect(estimate).toBe(gpu.llmWatts);
    expect(estimate).toBeLessThan(gpu.maxWatts);
  });
});

describe("System Check", () => {
  it("applies the PSU, RAM, storage, and slot formulas with required rounding", () => {
    const result = calculateSystemRequirements({
      ramGb: 64, freeStorageGb: 100, psuWatts: 850, hostPeakWatts: 200,
      fullLengthGpuSlots: 2, psuHeadroomPct: 20,
    }, { maxGpuWatts: 350, selectedGpuCount: 1, requiredVramGb: 40, usableVramGb: 20, modelWeightGb: 30 });
    expect(result.psuWatts.required).toBe(700);
    expect(result.ramGb.required).toBe(40);
    expect(result.storageGb.required).toBe(50);
    expect(result.fullLengthGpuSlots.required).toBe(1);
    expect(Object.values(result).every(check => check.status === "pass")).toBe(true);
  });

  it("reports unknown whenever a measured input is missing", () => {
    expect(requirementCheck(64, null).status).toBe("unknown");
    const plan = createDefaultPlanState();
    const checks = calculatePlanMetrics(plan).systemRequirements;
    expect(Object.values(checks).every(check => check.status === "unknown")).toBe(true);
  });
});

describe("versioned persistence and migration", () => {
  it("migrates the unversioned workspace, v1 library, and legacy locale without deleting legacy keys", () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEYS.workspace, JSON.stringify({ selected: ["3090", "missing"], modelId: "qwen3-8b", quant: 0.56, contextK: 16, softwareId: "llamaCpp", optimizationId: "none", hostEnvironmentId: "windowsDesktop", currency: "EUR", hours: 4, electricity: 6, budget: 25000, workload: "LLM inference", onlyFits: true }));
    storage.setItem(STORAGE_KEYS.legacyPlanLibrary, JSON.stringify({ schemaVersion: 1, plans: [{ id: "legacy-1", name: "Legacy", createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-02T00:00:00.000Z", plan: { selected: ["3090"], modelId: "qwen3-8b", quant: 0.56, contextK: 16, softwareId: "llamaCpp", optimizationId: "none", hostEnvironmentId: "headlessLinux", currency: "CZK", hours: 6, electricity: 6, budget: 30000, workload: "llmInference", onlyFits: false } }] }));
    storage.setItem(STORAGE_KEYS.legacyLocale, "cs");
    const state = loadPersistedToolkitState(storage);
    expect(state.workspace.schemaVersion).toBe(2);
    expect(state.workspace.plan.selected).toEqual(["3090"]);
    expect(state.workspace.plan.systemProfile.psuHeadroomPct).toBe(20);
    expect(state.plans).toHaveLength(1);
    expect(state.preferences.locale).toBe("cs");
    expect(savePersistedToolkitState(storage, state)).toBe(true);
    expect(storage.getItem(STORAGE_KEYS.snapshot)).toContain('"schemaVersion":1');
    expect(loadPersistedToolkitState(storage)).toEqual(state);
    expect(storage.getItem(STORAGE_KEYS.legacyPlanLibrary)).not.toBeNull();
  });

  it("keeps the previous workspace, plans, and preferences together if a snapshot write fails", () => {
    const storage = new MemoryStorage();
    const previous = loadPersistedToolkitState(storage);
    expect(savePersistedToolkitState(storage, previous)).toBe(true);
    const incoming = {
      ...previous,
      workspace: { ...previous.workspace, plan: { ...previous.workspace.plan, modelId: "phi-4" } },
      preferences: { ...previous.preferences, locale: "cs" as const },
    };
    const unavailable = {
      getItem: storage.getItem.bind(storage),
      setItem() { throw new DOMException("Storage is full", "QuotaExceededError"); },
    };
    expect(savePersistedToolkitState(unavailable, incoming)).toBe(false);
    expect(loadPersistedToolkitState(storage)).toEqual(previous);
    expect(savePersistedToolkitState(storage, incoming)).toBe(true);
    expect(loadPersistedToolkitState(storage)).toEqual(incoming);
  });

  it("preserves selections and model size from the original hosted planner", () => {
    const storage = new MemoryStorage();
    const draft = {
      selected: ["pro4000", "3090"],
      model: 32,
      quant: 0.69,
      hours: 9,
      electricity: 7.5,
      budget: 46000,
      workload: "Trénování / LoRA",
    };
    const exported = {
      exportedAt: "2026-09-03T12:00:00.000Z",
      model: "32B",
      quantization: "Q5",
      inputs: { hoursPerDay: 9, electricityCzkPerKwh: 7.5, budgetCzk: 46000 },
      selectedGpus: [{ id: "pro4000", name: "RTX PRO 4000 SFF", vram: 24 }, { id: "3090" }],
      workload: draft.workload,
      totals: { totalVram: 48 },
    };
    const expected = {
      selected: ["nvidia-rtx-pro-4000-blackwell-sff", "3090"],
      modelId: "qwen3-32b",
      quant: 0.69,
      currency: "CZK",
      hours: 9,
      electricity: 7.5,
      budget: 46000,
      workload: "training",
    };
    storage.setItem(STORAGE_KEYS.workspace, JSON.stringify(draft));
    expect(normalizePlanExport(exported)?.plan).toMatchObject(expected);
    expect(loadPersistedToolkitState(storage).workspace.plan).toMatchObject(expected);
    expect(storage.getItem(STORAGE_KEYS.workspace)).toBe(JSON.stringify(draft));

    const current = createPlanExport({ ...createDefaultPlanState(), selected: ["pro4000"] });
    expect(normalizePlanExport(current)?.plan.selected).toEqual(["pro4000"]);
  });

  it("migrates legacy favorites only when no preferences exist", () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEYS.legacyFavorites, '["llama-cpp"]');
    const migrated = loadPersistedToolkitState(storage);
    expect(migrated.preferences.favoriteResourceIds).toEqual(["llama-cpp"]);
    storage.setItem(STORAGE_KEYS.preferences, JSON.stringify(createDefaultPreferences()));
    const explicitlyCleared = loadPersistedToolkitState(storage);
    expect(explicitlyCleared.preferences.favoriteResourceIds).toEqual([]);
    expect(savePersistedToolkitState(storage, explicitlyCleared)).toBe(true);
    expect(loadPersistedToolkitState(storage).preferences.favoriteResourceIds).toEqual([]);
  });

  it("round-trips v2 exports/backups and rejects malformed complete backups", () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090"] };
    const file = createPlanExport(plan);
    expect(normalizePlanExport(file)?.plan.selected).toEqual(["3090"]);
    expect(normalizePlanExport({ ...file, kind: "other-product" })).toBeNull();
    expect(normalizePlanExport({ ...file, schemaVersion: 9000 })).toBeNull();
    expect(normalizePlanExport({ ...file, plan: { ...plan, modelId: "missing" } })).toBeNull();
    expect(normalizePlanExport({ ...file, plan: { selected: [] } })).toBeNull();
    // Legacy/v1 envelopes remain importable.
    expect(normalizePlanExport({ schemaVersion: 1, plan: { ...plan, systemProfile: undefined } })?.schemaVersion).toBe(2);
    const workspace = { schemaVersion: 2 as const, plan, filters: { gpuQuery: "", gpuVendor: "all" as const, gpuSegment: "all" as const, gpuMinVram: 0 }, activePlanId: null };
    const backup = createAppBackup({ workspace, plans: [], preferences: createDefaultPreferences() });
    expect(normalizeAppBackup(backup)).toEqual(backup);
    expect(normalizeAppBackup({ ...backup, workspace: null })).toBeNull();
    expect(normalizeAppBackup({ ...backup, plans: "not-an-array" })).toBeNull();
    expect(normalizeAppBackup({ ...backup, preferences: { ...backup.preferences, locale: "de" } })).toBeNull();
    expect(normalizeAppBackup({ ...backup, workspace: { ...backup.workspace, plan: { ...plan, hours: 999 } } })).toBeNull();
  });
});

describe("deployment recipe safety", () => {
  const basePlan = { ...createDefaultPlanState(), selected: ["3090"], optimizationId: "none" as const };

  it("generates parseable Compose without executing or interpolating user input", () => {
    const result = generateDeploymentRecipe(basePlan, {
      runtime: "llamaCpp", bindHost: "127.0.0.1", modelId: basePlan.modelId,
      contextK: 16, gpuCount: 1, tensorParallel: 1, ggufPath: "/srv/models/qwen 3-q4.gguf",
    }, "en");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const compose = YAML.parse(result.recipe.compose);
    expect(compose.services["llama-cpp"].image).toBe(result.recipe.image);
    expect(compose.services["llama-cpp"]).not.toHaveProperty("container_name");
    expect(result.recipe.cli).toContain("docker run");
    expect(result.recipe.image).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(result.recipe.endpoint).toBe("http://127.0.0.1:8080");
  });

  it.each(["vllm", "sglang"] as const)("%s uses the public checkpoint revision and rejects gated or oversized weights", runtime => {
    const input = { runtime, bindHost: "127.0.0.1", contextK: 4, gpuCount: 1, tensorParallel: 1 };
    const supported = generateDeploymentRecipe(basePlan, { ...input, modelId: basePlan.modelId }, "en");
    expect(supported.ok).toBe(true);
    if (!supported.ok) return;
    expect(supported.recipe.checkpoint).toMatchObject({ precision: "BF16", usableGpuGiB: 23 });
    expect(supported.recipe.cli).toContain(supported.recipe.checkpoint?.revision);

    for (const [modelId, code] of [
      ["gemma-3-27b-it", "gated_checkpoint"],
      ["qwen3-32b", "checkpoint_weights_exceed_gpu_memory"],
    ] as const) {
      const result = generateDeploymentRecipe({ ...basePlan, modelId }, { ...input, modelId }, "en");
      expect(result.ok).toBe(false);
      expect(result.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code })]));
    }
  });

  it("gives vLLM XPU startup headroom in the generated CLI and Compose", () => {
    const gpu = gpuDatabase.find(card => card.id === "intel-arc-pro-b70")!;
    expect(gpu).toMatchObject({ name: "Arc Pro B70", vendor: "Intel", vram: 32, price: null });
    const plan = { ...basePlan, selected: [gpu.id], modelId: "qwen3-4b-2507" };
    const result = generateDeploymentRecipe(plan, {
      runtime: "vllm", bindHost: "127.0.0.1", modelId: plan.modelId, contextK: 4, gpuCount: 1, tensorParallel: 1,
    }, "en");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recipe.checkpoint).toMatchObject({ usableGpuGiB: 31 });
    const command: string[] = YAML.parse(result.recipe.compose).services.vllm.command;
    const flag = command.indexOf("--gpu-memory-utilization");
    expect(flag).toBeGreaterThanOrEqual(0);
    expect(command[flag + 1]).toBe("0.85");
    expect(result.recipe.cli).toMatch(/--gpu-memory-utilization\s+(?:\\\n\s+)?0\.85/);
  });

  it("rejects unsafe paths, mixed/Windows pools, and MoA presets", () => {
    expect(validateRecipeInput({ runtime: "llamaCpp", bindHost: "127.0.0.1", modelId: "qwen3-8b;rm", contextK: 16, gpuCount: 1, tensorParallel: 1, ggufPath: "/tmp/../bad.gguf" }).valid).toBe(false);
    const windows = generateDeploymentRecipe({ ...basePlan, hostEnvironmentId: "windowsDesktop" }, { runtime: "vllm", bindHost: "127.0.0.1", modelId: "qwen3-8b", contextK: 16, gpuCount: 1, tensorParallel: 1 }, "en");
    expect(windows.ok).toBe(false);
    const moaId = modelProfiles.find(model => model.architecture === "MoA")!.id;
    const moa = generateDeploymentRecipe({ ...basePlan, modelId: moaId }, { runtime: "vllm", bindHost: "127.0.0.1", modelId: moaId, contextK: 16, gpuCount: 1, tensorParallel: 1 }, "en");
    expect(moa.ok).toBe(false);
    if (!moa.ok) expect(moa.issues.some(issue => issue.code.includes("moa"))).toBe(true);
  });
});

describe("resource snapshot integrity", () => {
  it("has stable unique IDs, safe URLs, bilingual copy, and the pinned verification date", () => {
    expect(resources.length).toBeGreaterThanOrEqual(28);
    expect(resources.some(resource => resource.id === "rightnow-gpu-database")).toBe(true);
    expect(new Set(resources.map(resource => resource.id)).size).toBe(resources.length);
    for (const resource of resources) {
      expect(new URL(resource.url).protocol).toBe("https:");
      expect(resource.description.en.length).toBeGreaterThan(10);
      expect(resource.description.cs.length).toBeGreaterThan(10);
      expect(resource.lastVerifiedAt).toBe("2026-09-03");
    }
  });
});
