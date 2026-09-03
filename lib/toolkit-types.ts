export const PLAN_SCHEMA_VERSION = 2 as const;
export const PLAN_LIBRARY_SCHEMA_VERSION = 2 as const;
export const APP_PREFERENCES_SCHEMA_VERSION = 1 as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;

export type Locale = "en" | "cs";
export type Currency = "CZK" | "EUR" | "USD" | "GBP" | "PLN";
export type Workload = "llmInference" | "training" | "imageGeneration" | "development";
export type SoftwareId = "llamaCpp" | "ollama" | "vllm" | "sglang" | "transformers";
export type RecipeRuntime = Exclude<SoftwareId, "transformers">;
export type OptimizationId = "none" | "flashAttention" | "kvCacheQuant" | "speculative" | "turboQuant";
export type HostEnvironmentId = "headlessLinux" | "linuxDesktop" | "windowsDesktop";
export type GpuVendor = "NVIDIA" | "AMD" | "Intel";
export type GpuSegment = "consumer" | "workstation" | "datacenter";
export type QuantBytes = 0.56 | 0.69 | 1.06 | 2;
export type ContextK = 4 | 16 | 32 | 128 | 256 | 1024;

export type CompatibilityStatus = "official" | "community" | "experimental" | "unsupported" | "unknown";
export type RequirementStatus = "pass" | "fail" | "unknown";

/**
 * User-observed host capacity. Nullable values deliberately mean "not measured"
 * so the toolkit never reports an unsupported pass/fail result.
 */
export interface SystemProfile {
  ramGb: number | null;
  freeStorageGb: number | null;
  psuWatts: number | null;
  hostPeakWatts: number | null;
  fullLengthGpuSlots: number | null;
  psuHeadroomPct: number;
}

/**
 * Version 2 keeps the original planner field names so current browser drafts and
 * exported plans can migrate without lossy field remapping.
 */
export interface PlanStateV2 {
  selected: string[];
  modelId: string;
  quant: QuantBytes;
  contextK: ContextK;
  softwareId: SoftwareId;
  optimizationId: OptimizationId;
  hostEnvironmentId: HostEnvironmentId;
  currency: Currency;
  hours: number;
  electricity: number;
  budget: number;
  workload: Workload;
  onlyFits: boolean;
  systemProfile: SystemProfile;
}

export interface PlannerFiltersV1 {
  gpuQuery: string;
  gpuVendor: "all" | GpuVendor;
  gpuSegment: "all" | GpuSegment;
  gpuMinVram: number;
}

export interface WorkspaceV2 {
  schemaVersion: typeof PLAN_SCHEMA_VERSION;
  plan: PlanStateV2;
  filters: PlannerFiltersV1;
  activePlanId: string | null;
}

export interface SavedPlanV2 {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  plan: PlanStateV2;
}

export interface SavedPlanLibraryV2 {
  schemaVersion: typeof PLAN_LIBRARY_SCHEMA_VERSION;
  plans: SavedPlanV2[];
}

export interface GpuCatalogFiltersV1 {
  query: string;
  vendor: "all" | GpuVendor;
  segment: "all" | GpuSegment;
  minVramGb: number;
  releaseFrom: number;
  minBandwidthGbps: number;
  maxEstimatedWatts: number | null;
  maxBoardWatts: number | null;
  reviewedPriceOnly: boolean;
  sort: "score" | "release" | "vram" | "bandwidth" | "estimatedPower" | "maxPower" | "price";
}

export interface ModelCatalogFiltersV1 {
  query: string;
  architecture: "all" | "Dense" | "MoE" | "MoA";
  maxRequiredVramGb: number | null;
  minParamsB: number;
  minContextK: number;
  releaseFrom: number;
  modality: "all" | "text" | "image";
  license: string;
  sort: "popularity" | "release" | "parameters";
}

export interface ResourceFiltersV1 {
  query: string;
  category: string;
  compatibility: "all" | CompatibilityStatus;
  platform: string;
  vendor: string;
  sourceType: "all" | "official" | "community";
  favoritesOnly: boolean;
}

/** A draft may be incomplete; validate it before rendering shell or YAML. */
export interface DeploymentDraftV1 {
  runtime: RecipeRuntime;
  bindHost: string;
  modelId: string;
  contextK: number;
  gpuCount: number;
  tensorParallel: number;
  ggufPath: string;
  ollamaTag: string;
}

export interface AppPreferencesV1 {
  schemaVersion: typeof APP_PREFERENCES_SCHEMA_VERSION;
  locale: Locale;
  comparisonCurrency: Currency;
  favoriteResourceIds: string[];
  comparePlanIds: string[];
  gpuCompareIds: string[];
  gpuCatalogFilters: GpuCatalogFiltersV1;
  modelCatalogFilters: ModelCatalogFiltersV1;
  resourceFilters: ResourceFiltersV1;
  deploymentDraft: DeploymentDraftV1;
}

export interface CompatibilityAssessment {
  status: CompatibilityStatus;
  softwareSupported: boolean;
  optimizationSupported: boolean;
  vendorStatuses: Partial<Record<GpuVendor, CompatibilityStatus>>;
}

export interface RequirementCheck {
  required: number | null;
  available: number | null;
  status: RequirementStatus;
}

export interface ModelMemoryEstimate {
  modelWeightGb: number;
  kvCacheGb: number;
  requiredVramGb: number;
}

export interface SystemRequirements {
  psuWatts: RequirementCheck;
  ramGb: RequirementCheck;
  storageGb: RequirementCheck;
  fullLengthGpuSlots: RequirementCheck;
}

export interface PlanMetrics extends ModelMemoryEstimate {
  selectedGpuCount: number;
  totalVramGb: number;
  usableVramGb: number;
  reservedVramGb: number;
  estimatedGpuWatts: number;
  maxGpuWatts: number;
  purchaseCzk: number;
  unknownPriceCount: number;
  effectiveScore: number;
  annualEnergyKwh: number;
  maxAnnualEnergyKwh: number;
  annualEnergyCostCzk: number;
  maxAnnualEnergyCostCzk: number;
  fitsSingleGpu: boolean;
  fitsGpuPool: boolean;
  compatibility: CompatibilityAssessment;
  systemRequirements: SystemRequirements;
}

/** The stable subset displayed when several alternative plans are compared. */
export interface PlanComparisonTotals {
  selectedGpuCount: number;
  totalVramGb: number;
  usableVramGb: number;
  requiredVramGb: number;
  estimatedGpuWatts: number;
  maxGpuWatts: number;
  annualEnergyKwh: number;
  annualEnergyCostCzk: number;
  purchaseCzk: number;
  unknownPriceCount: number;
  effectiveScore: number;
  fitsSingleGpu: boolean;
  fitsGpuPool: boolean;
  compatibilityStatus: CompatibilityStatus;
}

export interface PlanExportV2 {
  kind: "ai-homelab-plan";
  schemaVersion: typeof PLAN_SCHEMA_VERSION;
  exportedAt: string;
  plan: PlanStateV2;
  totals?: PlanComparisonTotals;
}

export interface AppBackupV1 {
  kind: "ai-homelab-backup";
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  workspace: WorkspaceV2;
  plans: SavedPlanV2[];
  preferences: AppPreferencesV1;
}

export interface RecipeInput {
  runtime: RecipeRuntime;
  bindHost: string;
  modelId: string;
  contextK: number;
  gpuCount: number;
  tensorParallel: number;
  ggufPath?: string;
  ollamaTag?: string;
}

export type RecipeInputField = keyof RecipeInput;

export interface RecipeValidationIssue {
  field: RecipeInputField;
  code: string;
  message: string;
}

export interface RecipeValidationResult {
  valid: boolean;
  value: RecipeInput | null;
  issues: RecipeValidationIssue[];
}

export const DEFAULT_SYSTEM_PROFILE: SystemProfile = {
  ramGb: null,
  freeStorageGb: null,
  psuWatts: null,
  hostPeakWatts: null,
  fullLengthGpuSlots: null,
  psuHeadroomPct: 20,
};

export const DEFAULT_PLAN_STATE_V2: PlanStateV2 = {
  selected: [],
  modelId: "qwen3-8b",
  quant: 0.56,
  contextK: 16,
  softwareId: "llamaCpp",
  optimizationId: "flashAttention",
  hostEnvironmentId: "headlessLinux",
  currency: "CZK",
  hours: 6,
  electricity: 6.3,
  budget: 30_000,
  workload: "llmInference",
  onlyFits: false,
  systemProfile: { ...DEFAULT_SYSTEM_PROFILE },
};

export const DEFAULT_PLANNER_FILTERS_V1: PlannerFiltersV1 = {
  gpuQuery: "",
  gpuVendor: "all",
  gpuSegment: "all",
  gpuMinVram: 0,
};

export const DEFAULT_APP_PREFERENCES_V1: AppPreferencesV1 = {
  schemaVersion: APP_PREFERENCES_SCHEMA_VERSION,
  locale: "en",
  comparisonCurrency: "CZK",
  favoriteResourceIds: [],
  comparePlanIds: [],
  gpuCompareIds: [],
  gpuCatalogFilters: {
    query: "",
    vendor: "all",
    segment: "all",
    minVramGb: 0,
    releaseFrom: 2020,
    minBandwidthGbps: 0,
    maxEstimatedWatts: null,
    maxBoardWatts: null,
    reviewedPriceOnly: false,
    sort: "score",
  },
  modelCatalogFilters: {
    query: "",
    architecture: "all",
    maxRequiredVramGb: null,
    minParamsB: 0,
    minContextK: 0,
    releaseFrom: 2024,
    modality: "all",
    license: "all",
    sort: "popularity",
  },
  resourceFilters: {
    query: "",
    category: "all",
    compatibility: "all",
    platform: "all",
    vendor: "all",
    sourceType: "all",
    favoritesOnly: false,
  },
  deploymentDraft: {
    runtime: "llamaCpp",
    bindHost: "127.0.0.1",
    modelId: "qwen3-8b",
    contextK: 16,
    gpuCount: 1,
    tensorParallel: 1,
    ggufPath: "",
    ollamaTag: "",
  },
};
