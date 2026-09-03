import { gpuDatabase, type Gpu } from "../app/gpu-database";
import {
  hostEnvironmentOptions,
  modelProfiles,
  optimizationOptions,
  softwareOptions,
  type ModelProfile,
} from "../app/planner-data";
import type {
  CompatibilityAssessment,
  CompatibilityStatus,
  GpuVendor,
  PlanComparisonTotals,
  PlanMetrics,
  PlanStateV2,
  RequirementCheck,
  SystemProfile,
  SystemRequirements,
  Workload,
} from "./toolkit-types";

type SoftwareProfile = (typeof softwareOptions)[number] & {
  vendorCompatibility?: Partial<Record<GpuVendor, CompatibilityStatus>>;
};

type OptimizationProfile = (typeof optimizationOptions)[number];
type HostEnvironmentProfile = (typeof hostEnvironmentOptions)[number];

export interface CalculationCatalog {
  gpus: readonly Gpu[];
  models: readonly ModelProfile[];
  software: readonly SoftwareProfile[];
  optimizations: readonly OptimizationProfile[];
  hostEnvironments: readonly HostEnvironmentProfile[];
}

export interface SystemRequirementInputs {
  maxGpuWatts: number;
  selectedGpuCount: number;
  requiredVramGb: number;
  usableVramGb: number;
  modelWeightGb: number;
}

export const DEFAULT_CALCULATION_CATALOG: CalculationCatalog = {
  gpus: gpuDatabase,
  models: modelProfiles,
  software: softwareOptions,
  optimizations: optimizationOptions,
  hostEnvironments: hostEnvironmentOptions,
};

const workloadScoreMultiplier: Record<Workload, number> = {
  llmInference: 1,
  training: 0.72,
  imageGeneration: 0.82,
  development: 1,
};

const compatibilityPriority: Record<CompatibilityStatus, number> = {
  official: 0,
  community: 1,
  unknown: 2,
  experimental: 3,
  unsupported: 4,
};

export function roundUpTo(value: number, increment: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(increment) || increment <= 0) {
    throw new RangeError("A finite value and positive increment are required.");
  }
  return Math.ceil(Math.max(0, value) / increment) * increment;
}

export function estimatedGpuWatts(
  gpu: Pick<Gpu, "llmWatts" | "maxWatts">,
  workload: Workload,
  runtimePowerMultiplier: number,
  activeParamsB: number,
  contextK: number,
): number {
  if (workload === "training") return Math.round(gpu.maxWatts * 0.9);
  if (workload === "imageGeneration") return Math.round(gpu.maxWatts * 0.88);
  if (workload === "development") return Math.round(gpu.maxWatts * 0.45);

  // Matches the planner's interactive-decoding estimate. It intentionally caps
  // at board power and treats the 8B/16K profile as the per-card baseline.
  const modelFactor = Math.min(1.25, Math.max(0.85, 1 + Math.log2(Math.max(activeParamsB, 1) / 8) * 0.08));
  const contextFactor = Math.min(1.12, Math.max(0.92, 1 + Math.log2(Math.max(contextK, 4) / 16) * 0.025));
  return Math.round(Math.min(gpu.maxWatts, gpu.llmWatts * runtimePowerMultiplier * modelFactor * contextFactor));
}

export function requirementCheck(required: number | null, available: number | null): RequirementCheck {
  return {
    required,
    available,
    status: required === null || available === null ? "unknown" : available >= required ? "pass" : "fail",
  };
}

export function calculateSystemRequirements(
  profile: SystemProfile,
  inputs: SystemRequirementInputs,
): SystemRequirements {
  const headroomFraction = Math.min(0.8, Math.max(0, profile.psuHeadroomPct / 100));
  const requiredPsuWatts = profile.hostPeakWatts === null
    ? null
    : roundUpTo((inputs.maxGpuWatts + profile.hostPeakWatts) / (1 - headroomFraction), 50);
  const requiredRamGb = roundUpTo(16 + 1.2 * Math.max(inputs.requiredVramGb - inputs.usableVramGb, 0), 8);
  const requiredStorageGb = roundUpTo(inputs.modelWeightGb * 1.25 + 10, 10);

  return {
    psuWatts: requirementCheck(requiredPsuWatts, profile.psuWatts),
    ramGb: requirementCheck(requiredRamGb, profile.ramGb),
    storageGb: requirementCheck(requiredStorageGb, profile.freeStorageGb),
    fullLengthGpuSlots: requirementCheck(inputs.selectedGpuCount, profile.fullLengthGpuSlots),
  };
}

function leastCompatible(statuses: readonly CompatibilityStatus[]): CompatibilityStatus {
  return statuses.reduce<CompatibilityStatus>(
    (result, status) => compatibilityPriority[status] > compatibilityPriority[result] ? status : result,
    "official",
  );
}

export function assessCompatibility(
  selectedGpus: readonly Pick<Gpu, "vendor">[],
  software: SoftwareProfile,
  optimization: OptimizationProfile,
): CompatibilityAssessment {
  const vendorStatuses: Partial<Record<GpuVendor, CompatibilityStatus>> = {};

  for (const gpu of selectedGpus) {
    const vendor = gpu.vendor as GpuVendor;
    const explicitStatus = software.vendorCompatibility?.[vendor];
    const status = explicitStatus ?? (software.vendors.includes(gpu.vendor) ? "official" : "unsupported");
    const previous = vendorStatuses[vendor];
    vendorStatuses[vendor] = previous ? leastCompatible([previous, status]) : status;
  }

  const optimizationSupported = optimization.software.includes(software.id);
  const vendorResults = Object.values(vendorStatuses);
  const softwareSupported = vendorResults.every(status => status !== "unsupported");
  let status: CompatibilityStatus;
  if (selectedGpus.length === 0) status = "unknown";
  else if (!softwareSupported || !optimizationSupported) status = "unsupported";
  else if (optimization.experimental) status = "experimental";
  else status = leastCompatible(vendorResults);

  return { status, softwareSupported, optimizationSupported, vendorStatuses };
}

function catalogEntry<T extends { id: string }>(entries: readonly T[], id: string, label: string): T {
  const entry = entries.find(item => item.id === id) ?? entries[0];
  if (!entry) throw new Error(`The calculation catalog has no ${label} entries.`);
  return entry;
}

export function calculatePlanMetrics(
  plan: PlanStateV2,
  catalog: CalculationCatalog = DEFAULT_CALCULATION_CATALOG,
): PlanMetrics {
  const model = catalogEntry(catalog.models, plan.modelId, "model");
  const software = catalogEntry(catalog.software, plan.softwareId, "software");
  const optimization = catalogEntry(catalog.optimizations, plan.optimizationId, "optimization");
  const hostEnvironment = catalogEntry(catalog.hostEnvironments, plan.hostEnvironmentId, "host environment");
  const gpuById = new Map(catalog.gpus.map(gpu => [gpu.id, gpu]));
  const selectedGpus = [...new Set(plan.selected)].flatMap(id => {
    const gpu = gpuById.get(id);
    return gpu ? [gpu] : [];
  });

  const modelWeightGb = model.params * plan.quant * 1.08;
  const kvCacheGb = model.kvCacheGbPer1kTokens * plan.contextK * optimization.kvCacheMultiplier;
  const requiredVramGb = modelWeightGb + kvCacheGb;
  const usableVramFor = (gpu: Gpu) => Math.max(0, gpu.vram - hostEnvironment.reservedVramGb);
  const totalVramGb = selectedGpus.reduce((sum, gpu) => sum + gpu.vram, 0);
  const usableVramGb = selectedGpus.reduce((sum, gpu) => sum + usableVramFor(gpu), 0);
  const reservedVramGb = totalVramGb - usableVramGb;
  const estimatedGpuPower = selectedGpus.reduce(
    (sum, gpu) => sum + estimatedGpuWatts(gpu, plan.workload, software.powerMultiplier, model.activeParams, plan.contextK),
    0,
  );
  const maxGpuWatts = selectedGpus.reduce((sum, gpu) => sum + gpu.maxWatts, 0);
  const purchaseCzk = selectedGpus.reduce((sum, gpu) => sum + (gpu.price ?? 0), 0);
  const unknownPriceCount = selectedGpus.filter(gpu => gpu.price === null).length;
  const effectiveScore = selectedGpus.reduce((sum, gpu) => sum + gpu.score, 0)
    * workloadScoreMultiplier[plan.workload]
    * software.performanceMultiplier
    * optimization.performanceMultiplier;
  const annualEnergyKwh = estimatedGpuPower / 1000 * plan.hours * 365;
  const maxAnnualEnergyKwh = maxGpuWatts / 1000 * plan.hours * 365;
  const annualEnergyCostCzk = annualEnergyKwh * plan.electricity;
  const maxAnnualEnergyCostCzk = maxAnnualEnergyKwh * plan.electricity;
  const fitsSingleGpu = selectedGpus.some(gpu => usableVramFor(gpu) >= requiredVramGb);
  const fitsGpuPool = usableVramGb >= requiredVramGb;
  const compatibility = assessCompatibility(selectedGpus, software, optimization);
  const systemRequirements = calculateSystemRequirements(plan.systemProfile, {
    maxGpuWatts,
    selectedGpuCount: selectedGpus.length,
    requiredVramGb,
    usableVramGb,
    modelWeightGb,
  });

  return {
    modelWeightGb,
    kvCacheGb,
    requiredVramGb,
    selectedGpuCount: selectedGpus.length,
    totalVramGb,
    usableVramGb,
    reservedVramGb,
    estimatedGpuWatts: estimatedGpuPower,
    maxGpuWatts,
    purchaseCzk,
    unknownPriceCount,
    effectiveScore,
    annualEnergyKwh,
    maxAnnualEnergyKwh,
    annualEnergyCostCzk,
    maxAnnualEnergyCostCzk,
    fitsSingleGpu,
    fitsGpuPool,
    compatibility,
    systemRequirements,
  };
}

export function calculatePlanComparisonTotals(
  plan: PlanStateV2,
  catalog: CalculationCatalog = DEFAULT_CALCULATION_CATALOG,
): PlanComparisonTotals {
  const metrics = calculatePlanMetrics(plan, catalog);
  return {
    selectedGpuCount: metrics.selectedGpuCount,
    totalVramGb: metrics.totalVramGb,
    usableVramGb: metrics.usableVramGb,
    requiredVramGb: metrics.requiredVramGb,
    estimatedGpuWatts: metrics.estimatedGpuWatts,
    maxGpuWatts: metrics.maxGpuWatts,
    annualEnergyKwh: metrics.annualEnergyKwh,
    annualEnergyCostCzk: metrics.annualEnergyCostCzk,
    purchaseCzk: metrics.purchaseCzk,
    unknownPriceCount: metrics.unknownPriceCount,
    effectiveScore: metrics.effectiveScore,
    fitsSingleGpu: metrics.fitsSingleGpu,
    fitsGpuPool: metrics.fitsGpuPool,
    compatibilityStatus: metrics.compatibility.status,
  };
}
