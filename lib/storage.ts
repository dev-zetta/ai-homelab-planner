import { gpuDatabase } from "../app/gpu-database";
import {
  currencies,
  hostEnvironmentOptions,
  modelProfiles,
  optimizationOptions,
  softwareOptions,
} from "../app/planner-data";
import {
  APP_PREFERENCES_SCHEMA_VERSION,
  BACKUP_SCHEMA_VERSION,
  DEFAULT_APP_PREFERENCES_V1,
  DEFAULT_PLANNER_FILTERS_V1,
  DEFAULT_PLAN_STATE_V2,
  DEFAULT_SYSTEM_PROFILE,
  PLAN_SCHEMA_VERSION,
  type AppBackupV1,
  type AppPreferencesV1,
  type CompatibilityStatus,
  type ContextK,
  type DeploymentDraftV1,
  type GpuCatalogFiltersV1,
  type ModelCatalogFiltersV1,
  type PlanComparisonTotals,
  type PlanExportV2,
  type PlannerFiltersV1,
  type PlanStateV2,
  type QuantBytes,
  type RecipeInput,
  type RecipeInputField,
  type RecipeRuntime,
  type RecipeValidationIssue,
  type RecipeValidationResult,
  type ResourceFiltersV1,
  type SavedPlanV2,
  type SystemProfile,
  type WorkspaceV2,
} from "./toolkit-types";

export const STORAGE_KEYS = {
  snapshot: "ai-homelab-workspace-v1",
  workspace: "ai-homelab-plan",
  planLibrary: "ai-homelab-plans-v2",
  preferences: "ai-homelab-preferences-v1",
  legacyPlanLibrary: "ai-homelab-plans-v1",
  legacyLocale: "ai-homelab-locale",
  legacyFavorites: "ai-homelab-resource-favorites-v1",
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PersistedToolkitState {
  workspace: WorkspaceV2;
  plans: SavedPlanV2[];
  preferences: AppPreferencesV1;
}

const workspaceStorageVersion = 1;
const maxStorageLength = 5_000_000;

const quantValues: readonly QuantBytes[] = [0.56, 0.69, 1.06, 2];
const contextValues: readonly ContextK[] = [4, 16, 32, 128, 256, 1024];
const gpuMinVramValues = [0, 8, 12, 16, 24, 32, 48, 80] as const;
const recipeRuntimes: readonly RecipeRuntime[] = ["llamaCpp", "ollama", "vllm", "sglang"];
const compatibilityStatuses: readonly CompatibilityStatus[] = ["official", "community", "experimental", "unsupported", "unknown"];
const gpuIds = new Set(gpuDatabase.map(gpu => gpu.id));
const modelIds = new Set(modelProfiles.map(model => model.id));
const softwareIds = new Set(softwareOptions.map(software => software.id));
const optimizationIds = new Set(optimizationOptions.map(optimization => optimization.id));
const hostEnvironmentIds = new Set(hostEnvironmentOptions.map(environment => environment.id));
const currencyIds = new Set<string>(currencies);
const workloadIds = new Set(["llmInference", "training", "imageGeneration", "development"]);
const architectureIds = new Set(["all", "Dense", "MoE", "MoA"]);

const legacyWorkloads: Record<string, PlanStateV2["workload"]> = {
  "LLM inference": "llmInference",
  "Training / LoRA": "training",
  "Trénování / LoRA": "training",
  "Image generation": "imageGeneration",
  "Development and experiments": "development",
  "Vývoj a experimenty": "development",
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function safeIdentifier(value: unknown, maxLength = 160): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= maxLength
    && /^[A-Za-z0-9][A-Za-z0-9._:@/+\-]*$/.test(value);
}

function uniqueIdentifiers(value: unknown, limit: number, allowed?: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!safeIdentifier(entry) || seen.has(entry) || (allowed && !allowed.has(entry))) continue;
    seen.add(entry);
    result.push(entry);
    if (result.length === limit) break;
  }
  return result;
}

function nullableCapacity(value: unknown, min: number, max: number, integer = false): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (!finiteNumber(value) || value < min || value > max || (integer && !Number.isInteger(value))) return null;
  return value;
}

function normalizedTimestamp(value: unknown, fallback: string): string {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : fallback;
}

export function createDefaultSystemProfile(): SystemProfile {
  return { ...DEFAULT_SYSTEM_PROFILE };
}

export function createDefaultPlanState(): PlanStateV2 {
  return {
    ...DEFAULT_PLAN_STATE_V2,
    selected: [],
    systemProfile: createDefaultSystemProfile(),
  };
}

export function createDefaultPreferences(): AppPreferencesV1 {
  return {
    ...DEFAULT_APP_PREFERENCES_V1,
    favoriteResourceIds: [],
    comparePlanIds: [],
    gpuCompareIds: [],
    gpuCatalogFilters: { ...DEFAULT_APP_PREFERENCES_V1.gpuCatalogFilters },
    modelCatalogFilters: { ...DEFAULT_APP_PREFERENCES_V1.modelCatalogFilters },
    resourceFilters: { ...DEFAULT_APP_PREFERENCES_V1.resourceFilters },
    deploymentDraft: { ...DEFAULT_APP_PREFERENCES_V1.deploymentDraft },
  };
}

export function normalizeSystemProfile(payload: unknown): SystemProfile {
  if (!isRecord(payload)) return createDefaultSystemProfile();
  return {
    ramGb: nullableCapacity(payload.ramGb, 1, 8192),
    freeStorageGb: nullableCapacity(payload.freeStorageGb, 0, 1_000_000),
    psuWatts: nullableCapacity(payload.psuWatts, 50, 50_000),
    hostPeakWatts: nullableCapacity(payload.hostPeakWatts, 0, 20_000),
    fullLengthGpuSlots: nullableCapacity(payload.fullLengthGpuSlots, 0, 64, true),
    psuHeadroomPct: finiteNumber(payload.psuHeadroomPct) ? clamp(payload.psuHeadroomPct, 0, 80) : DEFAULT_SYSTEM_PROFILE.psuHeadroomPct,
  };
}

/**
 * Accepts v2 state/envelopes, the current unversioned browser draft, v1 plan
 * exports, and the original numeric-model/localized-workload format.
 */
export function normalizePlanState(payload: unknown): PlanStateV2 | null {
  if (!isRecord(payload)) return null;
  const source = isRecord(payload.plan) ? payload.plan : payload;
  const result = createDefaultPlanState();
  let recognized = 0;

  const legacyModelLabel = typeof source.model === "string" ? /^(8|14|32|70)B$/.exec(source.model) : null;
  const legacyModelParams = finiteNumber(source.model) ? source.model : legacyModelLabel ? Number(legacyModelLabel[1]) : undefined;
  const isOriginalPlanner = !("modelId" in source) && legacyModelParams !== undefined;

  const selectedValue = Array.isArray(source.selected)
    ? source.selected
    : Array.isArray(source.selectedGpuIds)
      ? source.selectedGpuIds
      : Array.isArray(payload.selectedGpus)
        ? payload.selectedGpus.map(gpu => isRecord(gpu) ? gpu.id : undefined)
        : undefined;
  if (selectedValue) {
    // The original hosted planner used pro4000 for the 24 GB Blackwell card.
    result.selected = selectedValue
      .map(id => isOriginalPlanner && id === "pro4000" ? "nvidia-rtx-pro-4000-blackwell-sff" : id)
      .filter((id): id is string => typeof id === "string" && gpuIds.has(id));
    recognized += 1;
  }

  const exportedModel = isRecord(payload.model) ? payload.model : null;
  if (typeof source.modelId === "string" && modelIds.has(source.modelId)) {
    result.modelId = source.modelId;
    recognized += 1;
  } else if (exportedModel) {
    const exportedParams = finiteNumber(exportedModel.parametersB) ? exportedModel.parametersB : undefined;
    const match = modelProfiles.find(model => model.hfId === exportedModel.huggingFaceId || model.name === exportedModel.name)
      ?? (exportedParams === undefined
        ? undefined
        : [...modelProfiles].sort((a, b) => Math.abs(a.params - exportedParams) - Math.abs(b.params - exportedParams))[0]);
    if (match) {
      result.modelId = match.id;
      recognized += 1;
    }
  } else if (legacyModelParams !== undefined) {
    result.modelId = [...modelProfiles].sort((a, b) => Math.abs(a.params - legacyModelParams) - Math.abs(b.params - legacyModelParams))[0].id;
    recognized += 1;
  }

  if (finiteNumber(source.quant) && quantValues.includes(source.quant as QuantBytes)) {
    result.quant = source.quant as QuantBytes;
    recognized += 1;
  } else if (typeof payload.quantization === "string") {
    const quantization = payload.quantization.toLowerCase();
    const quant = quantValues.find((_, index) => ["q4", "q5", "q8", "fp16"][index] === quantization);
    if (quant !== undefined) {
      result.quant = quant;
      recognized += 1;
    }
  }

  const rawContext = finiteNumber(source.contextK)
    ? source.contextK
    : finiteNumber(payload.contextTokens)
      ? payload.contextTokens / 1000
      : undefined;
  if (rawContext !== undefined && contextValues.includes(rawContext as ContextK)) {
    result.contextK = rawContext as ContextK;
    recognized += 1;
  }

  if (typeof source.softwareId === "string" && softwareIds.has(source.softwareId as never)) {
    result.softwareId = source.softwareId as PlanStateV2["softwareId"];
    recognized += 1;
  } else if (typeof payload.software === "string") {
    const softwareName = payload.software.toLowerCase();
    const software = softwareOptions.find(option => option.name.toLowerCase() === softwareName);
    if (software) {
      result.softwareId = software.id;
      recognized += 1;
    }
  }

  if (typeof source.optimizationId === "string" && optimizationIds.has(source.optimizationId as never)) {
    result.optimizationId = source.optimizationId as PlanStateV2["optimizationId"];
    recognized += 1;
  } else if (typeof payload.optimization === "string") {
    const value = payload.optimization.toLowerCase();
    const optimization = optimizationOptions.find(option => option.name.en.toLowerCase() === value || option.name.cs.toLowerCase() === value);
    if (optimization) {
      result.optimizationId = optimization.id;
      recognized += 1;
    }
  }

  if (typeof source.hostEnvironmentId === "string" && hostEnvironmentIds.has(source.hostEnvironmentId as never)) {
    result.hostEnvironmentId = source.hostEnvironmentId as PlanStateV2["hostEnvironmentId"];
    recognized += 1;
  } else if (isRecord(payload.hostEnvironment) && typeof payload.hostEnvironment.id === "string" && hostEnvironmentIds.has(payload.hostEnvironment.id as never)) {
    result.hostEnvironmentId = payload.hostEnvironment.id as PlanStateV2["hostEnvironmentId"];
    recognized += 1;
  }

  const currencyValue = typeof source.currency === "string"
    ? source.currency
    : isRecord(payload.currency)
      ? payload.currency.code
      : undefined;
  if (typeof currencyValue === "string" && currencyIds.has(currencyValue)) {
    result.currency = currencyValue as PlanStateV2["currency"];
    recognized += 1;
  }

  const inputs = isRecord(payload.inputs) ? payload.inputs : {};
  const hoursValue = finiteNumber(source.hours) ? source.hours : inputs.hoursPerDay;
  if (finiteNumber(hoursValue)) {
    result.hours = clamp(hoursValue, 1, 24);
    recognized += 1;
  }
  const electricityValue = finiteNumber(source.electricity) ? source.electricity : inputs.electricityCzkPerKwh;
  if (finiteNumber(electricityValue)) {
    result.electricity = clamp(electricityValue, 3, 12);
    recognized += 1;
  }
  const budgetValue = finiteNumber(source.budget) ? source.budget : inputs.budgetCzk;
  if (finiteNumber(budgetValue)) {
    result.budget = clamp(budgetValue, 5_000, 80_000);
    recognized += 1;
  }

  if (typeof source.workload === "string") {
    const workload = legacyWorkloads[source.workload] ?? source.workload;
    if (workloadIds.has(workload)) {
      result.workload = workload as PlanStateV2["workload"];
      recognized += 1;
    }
  }
  if (typeof source.onlyFits === "boolean") {
    result.onlyFits = source.onlyFits;
    recognized += 1;
  }

  const rawSystemProfile = isRecord(source.systemProfile)
    ? source.systemProfile
    : isRecord(source.system)
      ? source.system
      : undefined;
  if (rawSystemProfile) {
    result.systemProfile = normalizeSystemProfile(rawSystemProfile);
    recognized += 1;
  }

  const selectedModel = modelProfiles.find(model => model.id === result.modelId);
  if (selectedModel && result.contextK > selectedModel.maxContextK) {
    result.contextK = contextValues.filter(value => value <= selectedModel.maxContextK).at(-1) ?? 4;
  }

  return recognized > 0 ? result : null;
}

function normalizePlannerFilters(payload: unknown): PlannerFiltersV1 {
  const source = isRecord(payload) ? payload : {};
  const query = typeof source.gpuQuery === "string" ? source.gpuQuery.slice(0, 120) : DEFAULT_PLANNER_FILTERS_V1.gpuQuery;
  const vendor = source.gpuVendor === "NVIDIA" || source.gpuVendor === "AMD" || source.gpuVendor === "Intel" ? source.gpuVendor : "all";
  const segment = source.gpuSegment === "consumer" || source.gpuSegment === "workstation" || source.gpuSegment === "datacenter" ? source.gpuSegment : "all";
  const minVram = finiteNumber(source.gpuMinVram) && gpuMinVramValues.includes(source.gpuMinVram as never) ? source.gpuMinVram : 0;
  return { gpuQuery: query, gpuVendor: vendor, gpuSegment: segment, gpuMinVram: minVram };
}

export function normalizeWorkspace(payload: unknown, validPlanIds?: ReadonlySet<string>): WorkspaceV2 {
  const source = isRecord(payload) ? payload : {};
  const plan = normalizePlanState(source) ?? createDefaultPlanState();
  const filterSource = isRecord(source.filters)
    ? {
        gpuQuery: source.filters.gpuQuery ?? source.filters.query,
        gpuVendor: source.filters.gpuVendor ?? source.filters.vendor,
        gpuSegment: source.filters.gpuSegment ?? source.filters.segment,
        gpuMinVram: source.filters.gpuMinVram ?? source.filters.minVramGb,
      }
    : source;
  const activePlanId = safeIdentifier(source.activePlanId)
    && (!validPlanIds || validPlanIds.has(source.activePlanId))
    ? source.activePlanId
    : null;
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    plan,
    filters: normalizePlannerFilters(filterSource),
    activePlanId,
  };
}

export function normalizeSavedPlans(payload: unknown): SavedPlanV2[] {
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.plans)
      ? payload.plans
      : [];
  const seen = new Set<string>();
  const epoch = new Date(0).toISOString();
  const plans: SavedPlanV2[] = [];

  for (const entry of entries) {
    if (!isRecord(entry) || !safeIdentifier(entry.id, 160) || seen.has(entry.id)) continue;
    const plan = normalizePlanState(entry.plan);
    if (!plan) continue;
    seen.add(entry.id);
    const createdAt = normalizedTimestamp(entry.createdAt, epoch);
    const updatedAt = normalizedTimestamp(entry.updatedAt, createdAt);
    const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 80) : "Plan";
    plans.push({ id: entry.id, name, createdAt, updatedAt, plan });
  }
  return plans;
}

function normalizeGpuCatalogFilters(payload: unknown): GpuCatalogFiltersV1 {
  const source = isRecord(payload) ? payload : {};
  const sortValues: GpuCatalogFiltersV1["sort"][] = ["score", "release", "vram", "bandwidth", "estimatedPower", "maxPower", "price"];
  return {
    query: typeof source.query === "string" ? source.query.slice(0, 120) : "",
    vendor: source.vendor === "NVIDIA" || source.vendor === "AMD" || source.vendor === "Intel" ? source.vendor : "all",
    segment: source.segment === "consumer" || source.segment === "workstation" || source.segment === "datacenter" ? source.segment : "all",
    minVramGb: finiteNumber(source.minVramGb) && source.minVramGb >= 0 && source.minVramGb <= 1024 ? source.minVramGb : 0,
    releaseFrom: finiteNumber(source.releaseFrom) ? clamp(Math.round(source.releaseFrom), 2000, 2100) : DEFAULT_APP_PREFERENCES_V1.gpuCatalogFilters.releaseFrom,
    minBandwidthGbps: finiteNumber(source.minBandwidthGbps) ? clamp(source.minBandwidthGbps, 0, 20_000) : 0,
    maxEstimatedWatts: nullableCapacity(source.maxEstimatedWatts, 1, 5000),
    maxBoardWatts: nullableCapacity(source.maxBoardWatts, 1, 5000),
    reviewedPriceOnly: source.reviewedPriceOnly === true,
    sort: typeof source.sort === "string" && sortValues.includes(source.sort as GpuCatalogFiltersV1["sort"])
      ? source.sort as GpuCatalogFiltersV1["sort"]
      : "score",
  };
}

function normalizeModelCatalogFilters(payload: unknown): ModelCatalogFiltersV1 {
  const source = isRecord(payload) ? payload : {};
  const sortValues: ModelCatalogFiltersV1["sort"][] = ["popularity", "release", "parameters"];
  return {
    query: typeof source.query === "string" ? source.query.slice(0, 120) : "",
    architecture: typeof source.architecture === "string" && architectureIds.has(source.architecture)
      ? source.architecture as ModelCatalogFiltersV1["architecture"]
      : "all",
    maxRequiredVramGb: nullableCapacity(source.maxRequiredVramGb, 0, 10_000),
    minParamsB: finiteNumber(source.minParamsB) ? clamp(source.minParamsB, 0, 10_000) : 0,
    minContextK: finiteNumber(source.minContextK) ? clamp(source.minContextK, 0, 1024) : 0,
    releaseFrom: finiteNumber(source.releaseFrom) ? clamp(Math.round(source.releaseFrom), 2000, 2100) : 2024,
    modality: source.modality === "text" || source.modality === "image" ? source.modality : "all",
    license: typeof source.license === "string" ? source.license.slice(0, 120) : "all",
    sort: typeof source.sort === "string" && sortValues.includes(source.sort as ModelCatalogFiltersV1["sort"])
      ? source.sort as ModelCatalogFiltersV1["sort"]
      : "popularity",
  };
}

function normalizeResourceFilters(payload: unknown): ResourceFiltersV1 {
  const source = isRecord(payload) ? payload : {};
  const category = safeIdentifier(source.category, 80) ? source.category : "all";
  const boundedLabel = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 80 ? value : "all";
  const compatibility = source.compatibility === "all" || compatibilityStatuses.includes(source.compatibility as CompatibilityStatus)
    ? source.compatibility as ResourceFiltersV1["compatibility"]
    : "all";
  return {
    query: typeof source.query === "string" ? source.query.slice(0, 120) : "",
    category,
    compatibility,
    platform: boundedLabel(source.platform),
    vendor: boundedLabel(source.vendor),
    sourceType: source.sourceType === "official" || source.sourceType === "community" ? source.sourceType : "all",
    favoritesOnly: typeof source.favoritesOnly === "boolean" ? source.favoritesOnly : false,
  };
}

function normalizeDeploymentDraft(payload: unknown): DeploymentDraftV1 {
  const source = isRecord(payload) ? payload : {};
  const gpuCount = finiteNumber(source.gpuCount) && Number.isInteger(source.gpuCount) ? clamp(source.gpuCount, 1, 16) : 1;
  return {
    runtime: typeof source.runtime === "string" && recipeRuntimes.includes(source.runtime as RecipeRuntime) ? source.runtime as RecipeRuntime : "llamaCpp",
    bindHost: typeof source.bindHost === "string" ? source.bindHost.slice(0, 253) : "127.0.0.1",
    modelId: typeof source.modelId === "string" && modelIds.has(source.modelId) ? source.modelId : "qwen3-8b",
    contextK: finiteNumber(source.contextK) && Number.isInteger(source.contextK) ? clamp(source.contextK, 1, 1024) : 16,
    gpuCount,
    tensorParallel: finiteNumber(source.tensorParallel) && Number.isInteger(source.tensorParallel) ? clamp(source.tensorParallel, 1, gpuCount) : 1,
    ggufPath: typeof source.ggufPath === "string" ? source.ggufPath.slice(0, 500) : "",
    ollamaTag: typeof source.ollamaTag === "string" ? source.ollamaTag.slice(0, 200) : "",
  };
}

export function normalizeAppPreferences(
  payload: unknown,
  options: { legacyLocale?: unknown; validPlanIds?: ReadonlySet<string> } = {},
): AppPreferencesV1 {
  const source = isRecord(payload) ? payload : {};
  const localeValue = source.locale ?? options.legacyLocale;
  return {
    schemaVersion: APP_PREFERENCES_SCHEMA_VERSION,
    locale: localeValue === "cs" ? "cs" : "en",
    comparisonCurrency: typeof source.comparisonCurrency === "string" && currencyIds.has(source.comparisonCurrency)
      ? source.comparisonCurrency as AppPreferencesV1["comparisonCurrency"]
      : DEFAULT_APP_PREFERENCES_V1.comparisonCurrency,
    favoriteResourceIds: uniqueIdentifiers(source.favoriteResourceIds, 500),
    comparePlanIds: uniqueIdentifiers(source.comparePlanIds, 4, options.validPlanIds),
    gpuCompareIds: uniqueIdentifiers(source.gpuCompareIds, 4, gpuIds),
    gpuCatalogFilters: normalizeGpuCatalogFilters(source.gpuCatalogFilters),
    modelCatalogFilters: normalizeModelCatalogFilters(source.modelCatalogFilters),
    resourceFilters: normalizeResourceFilters(source.resourceFilters),
    deploymentDraft: normalizeDeploymentDraft(source.deploymentDraft),
  };
}

export function createPlanExport(
  plan: PlanStateV2,
  totals?: PlanComparisonTotals,
  exportedAt = new Date().toISOString(),
): PlanExportV2 {
  return {
    kind: "ai-homelab-plan",
    schemaVersion: PLAN_SCHEMA_VERSION,
    exportedAt: normalizedTimestamp(exportedAt, new Date().toISOString()),
    plan: normalizePlanState(plan) ?? createDefaultPlanState(),
    ...(totals ? { totals } : {}),
  };
}

export function normalizePlanExport(payload: unknown): PlanExportV2 | null {
  if (!isRecord(payload)) return null;
  const { kind, schemaVersion, exportedAt } = payload;
  if (kind !== undefined && kind !== "ai-homelab-plan") return null;

  if (schemaVersion === PLAN_SCHEMA_VERSION) {
    if (kind !== "ai-homelab-plan" || !isRecord(payload.plan)
      || typeof exportedAt !== "string" || !Number.isFinite(Date.parse(exportedAt))) return null;
    const plan = normalizePlanState(payload.plan);
    if (!plan || !canonicalPayloadContains(payload.plan, plan)) return null;
    return { kind, schemaVersion, exportedAt: normalizedTimestamp(exportedAt, new Date(0).toISOString()), plan };
  }

  if (schemaVersion !== undefined && schemaVersion !== 1) return null;
  if (schemaVersion === 1 && !isRecord(payload.plan)) return null;
  if (kind !== undefined && schemaVersion === undefined) return null;
  const plan = normalizePlanState(payload);
  if (!plan) return null;
  return {
    kind: "ai-homelab-plan",
    schemaVersion: PLAN_SCHEMA_VERSION,
    exportedAt: normalizedTimestamp(payload.exportedAt, new Date(0).toISOString()),
    plan,
  };
}

export function createAppBackup(
  state: PersistedToolkitState,
  exportedAt = new Date().toISOString(),
): AppBackupV1 {
  const plans = normalizeSavedPlans({ plans: state.plans });
  const validPlanIds = new Set(plans.map(plan => plan.id));
  return {
    kind: "ai-homelab-backup",
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: normalizedTimestamp(exportedAt, new Date().toISOString()),
    workspace: normalizeWorkspace(state.workspace, validPlanIds),
    plans,
    preferences: normalizeAppPreferences(state.preferences, { validPlanIds }),
  };
}

export function normalizeAppBackup(payload: unknown): AppBackupV1 | null {
  if (
    !isRecord(payload)
    || payload.kind !== "ai-homelab-backup"
    || payload.schemaVersion !== BACKUP_SCHEMA_VERSION
    || !Number.isFinite(Date.parse(typeof payload.exportedAt === "string" ? payload.exportedAt : ""))
    || !isRecord(payload.workspace)
    || !Array.isArray(payload.plans)
    || !isRecord(payload.preferences)
  ) return null;
  const plans = normalizeSavedPlans({ plans: payload.plans });
  const validPlanIds = new Set(plans.map(plan => plan.id));
  const normalized: AppBackupV1 = {
    kind: "ai-homelab-backup",
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: normalizedTimestamp(payload.exportedAt, new Date(0).toISOString()),
    workspace: normalizeWorkspace(payload.workspace, validPlanIds),
    plans,
    preferences: normalizeAppPreferences(payload.preferences, { validPlanIds }),
  };
  // Full restores are intentionally stricter than legacy plan imports: every
  // required field must already be canonical so a damaged backup cannot
  // silently reset, clamp, or discard part of the existing workspace.
  return canonicalPayloadContains(payload, normalized) ? normalized : null;
}

function canonicalPayloadContains(source: unknown, canonical: unknown): boolean {
  if (Array.isArray(canonical)) {
    return Array.isArray(source)
      && source.length === canonical.length
      && canonical.every((value, index) => canonicalPayloadContains(source[index], value));
  }
  if (isRecord(canonical)) {
    return isRecord(source)
      && Object.entries(canonical).every(([key, value]) => canonicalPayloadContains(source[key], value));
  }
  return Object.is(source, canonical);
}

function parseJson(raw: string | null): unknown {
  if (raw === null || raw.length > maxStorageLength) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function normalizeToolkitState(
  workspacePayload: unknown,
  planLibraryPayload: unknown,
  preferencesPayload: unknown,
  legacyLocale?: unknown,
): PersistedToolkitState {
  const plans = normalizeSavedPlans(planLibraryPayload);
  const validPlanIds = new Set(plans.map(plan => plan.id));
  return {
    workspace: normalizeWorkspace(workspacePayload, validPlanIds),
    plans,
    preferences: normalizeAppPreferences(preferencesPayload, { legacyLocale, validPlanIds }),
  };
}

export function loadPersistedToolkitState(storage: StorageLike): PersistedToolkitState {
  const stored = storage.getItem(STORAGE_KEYS.snapshot);
  if (stored !== null) {
    const snapshot = parseJson(stored);
    if (!isRecord(snapshot) || snapshot.schemaVersion !== workspaceStorageVersion
      || !isRecord(snapshot.workspace) || !Array.isArray(snapshot.plans) || !isRecord(snapshot.preferences)) {
      throw new Error("Invalid or unsupported workspace snapshot");
    }
    return normalizeToolkitState(snapshot.workspace, snapshot.plans, snapshot.preferences);
  }

  const preferences = parseJson(storage.getItem(STORAGE_KEYS.preferences));
  return normalizeToolkitState(
    parseJson(storage.getItem(STORAGE_KEYS.workspace)),
    parseJson(storage.getItem(STORAGE_KEYS.planLibrary)) ?? parseJson(storage.getItem(STORAGE_KEYS.legacyPlanLibrary)),
    isRecord(preferences) ? preferences : {
      favoriteResourceIds: parseJson(storage.getItem(STORAGE_KEYS.legacyFavorites)),
    },
    storage.getItem(STORAGE_KEYS.legacyLocale),
  );
}

export function savePersistedToolkitState(storage: StorageLike, state: PersistedToolkitState): boolean {
  try {
    const normalized = normalizeToolkitState(state.workspace, state.plans, state.preferences);
    const snapshot = JSON.stringify({ schemaVersion: workspaceStorageVersion, ...normalized });
    if (snapshot.length > maxStorageLength) return false;
    storage.setItem(STORAGE_KEYS.snapshot, snapshot);
    return true;
  } catch {
    return false;
  }
}

export function isSafeShellToken(value: string): boolean {
  return value.length > 0
    && value.length <= 253
    && /^[A-Za-z0-9][A-Za-z0-9._:@+,/\-]*$/.test(value);
}

export function isSafeRecipePath(value: string): boolean {
  if (value.length === 0 || value.length > 500 || /[\0-\x20\x7f]/.test(value)) return false;
  const normalized = value.replaceAll("\\", "/");
  const absolute = normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized);
  if (!absolute || normalized.split("/").includes("..")) return false;
  return /^(?:\/[A-Za-z0-9._@+\-/]+|[A-Za-z]:\/[A-Za-z0-9._@+\-/]+)$/.test(normalized);
}

export function isSafeYamlScalar(value: string): boolean {
  return value.length <= 500 && (isSafeShellToken(value) || isSafeRecipePath(value));
}

export function isSafeBindHost(value: string): boolean {
  if (value === "localhost") return true;
  const ipv4 = value.split(".");
  if (ipv4.length === 4 && ipv4.every(part => /^\d{1,3}$/.test(part))) {
    return ipv4.every(part => Number(part) <= 255);
  }
  if (value.includes(":") && /^[A-Fa-f0-9:]+$/.test(value)) {
    try {
      return new URL(`http://[${value}]/`).hostname.length > 0;
    } catch {
      return false;
    }
  }
  return value.length <= 253
    && value.split(".").every(label => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
}

function recipeIssue(field: RecipeInputField, code: string, message: string): RecipeValidationIssue {
  return { field, code, message };
}

export function validateRecipeInput(payload: unknown): RecipeValidationResult {
  if (!isRecord(payload)) {
    return { valid: false, value: null, issues: [recipeIssue("runtime", "invalid_object", "Recipe input must be an object.")] };
  }
  const issues: RecipeValidationIssue[] = [];
  const runtime = typeof payload.runtime === "string" && recipeRuntimes.includes(payload.runtime as RecipeRuntime)
    ? payload.runtime as RecipeRuntime
    : null;
  if (!runtime) issues.push(recipeIssue("runtime", "unsupported_runtime", "Choose a supported runtime."));

  const bindHost = typeof payload.bindHost === "string" ? payload.bindHost : "";
  if (!isSafeBindHost(bindHost)) issues.push(recipeIssue("bindHost", "invalid_host", "Use a hostname or an IPv4/IPv6 address without a port."));

  const modelId = typeof payload.modelId === "string" ? payload.modelId : "";
  if (!isSafeShellToken(modelId)) issues.push(recipeIssue("modelId", "unsafe_model_id", "Model identifiers may only contain shell-safe token characters."));

  const contextK = payload.contextK;
  if (!finiteNumber(contextK) || !Number.isInteger(contextK) || contextK < 1 || contextK > 1024) {
    issues.push(recipeIssue("contextK", "invalid_context", "Context must be an integer from 1K through 1024K."));
  }
  const gpuCount = payload.gpuCount;
  if (!finiteNumber(gpuCount) || !Number.isInteger(gpuCount) || gpuCount < 1 || gpuCount > 16) {
    issues.push(recipeIssue("gpuCount", "invalid_gpu_count", "GPU count must be an integer from 1 through 16."));
  }
  const tensorParallel = payload.tensorParallel;
  if (!finiteNumber(tensorParallel) || !Number.isInteger(tensorParallel) || tensorParallel < 1 || tensorParallel > 16) {
    issues.push(recipeIssue("tensorParallel", "invalid_tensor_parallel", "Tensor parallelism must be an integer from 1 through 16."));
  } else if (finiteNumber(gpuCount) && tensorParallel > gpuCount) {
    issues.push(recipeIssue("tensorParallel", "exceeds_gpu_count", "Tensor parallelism cannot exceed GPU count."));
  }

  const ggufPath = typeof payload.ggufPath === "string" && payload.ggufPath.length > 0 ? payload.ggufPath : undefined;
  if (ggufPath && (!isSafeRecipePath(ggufPath) || !ggufPath.toLowerCase().endsWith(".gguf"))) {
    issues.push(recipeIssue("ggufPath", "unsafe_gguf_path", "Use an absolute, traversal-free path ending in .gguf."));
  }
  if (runtime === "llamaCpp" && !ggufPath) {
    issues.push(recipeIssue("ggufPath", "required", "llama.cpp recipes require a GGUF model path."));
  }

  const ollamaTag = typeof payload.ollamaTag === "string" && payload.ollamaTag.length > 0 ? payload.ollamaTag : undefined;
  if (ollamaTag && (ollamaTag.length > 200 || !isSafeShellToken(ollamaTag))) {
    issues.push(recipeIssue("ollamaTag", "unsafe_ollama_tag", "Ollama tags may only contain shell-safe token characters."));
  }
  if (runtime === "ollama" && !ollamaTag) {
    issues.push(recipeIssue("ollamaTag", "required", "Ollama recipes require a model tag."));
  }

  if (issues.length > 0 || !runtime || !finiteNumber(contextK) || !finiteNumber(gpuCount) || !finiteNumber(tensorParallel)) {
    return { valid: false, value: null, issues };
  }
  const value: RecipeInput = {
    runtime,
    bindHost,
    modelId,
    contextK,
    gpuCount,
    tensorParallel,
    ...(ggufPath ? { ggufPath } : {}),
    ...(ollamaTag ? { ollamaTag } : {}),
  };
  return { valid: true, value, issues: [] };
}
