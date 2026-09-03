"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { gpuDatabase, gpuDatabaseMeta, type Gpu } from "./gpu-database";
import { type Locale, translations } from "./locales";
import {
  currencies,
  fallbackRateDate,
  fallbackRates,
  hostEnvironmentOptions,
  modelProfiles,
  optimizationOptions,
  softwareOptions,
  type Currency,
  type HostEnvironmentId,
  type OptimizationId,
  type SoftwareId,
} from "./planner-data";

type Workload = "llmInference" | "training" | "imageGeneration" | "development";
type GpuVendorFilter = "all" | Gpu["vendor"];
type GpuSegmentFilter = "all" | Gpu["segment"];

type PlanState = {
  selected: string[];
  modelId: string;
  quant: number;
  contextK: number;
  softwareId: SoftwareId;
  optimizationId: OptimizationId;
  hostEnvironmentId: HostEnvironmentId;
  currency: Currency;
  hours: number;
  electricity: number;
  budget: number;
  workload: Workload;
  onlyFits: boolean;
};

type SavedPlan = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  plan: PlanState;
};

type PersistedWorkspace = PlanState & {
  gpuQuery: string;
  gpuVendor: GpuVendorFilter;
  gpuSegment: GpuSegmentFilter;
  gpuMinVram: number;
  activePlanId: string | null;
};

const quantOptions = [
  { label: "Q4", bytes: 0.56 },
  { label: "Q5", bytes: 0.69 },
  { label: "Q8", bytes: 1.06 },
  { label: "FP16", bytes: 2 }
];

const contextOptions = [4, 16, 32, 128, 256, 1024];
const gpuVramOptions = [0, 8, 12, 16, 24, 32, 48, 80];
const modelIds = modelProfiles.map(model => model.id);
const currencyIds: Currency[] = currencies;
const softwareIds = softwareOptions.map(software => software.id);
const optimizationIds = optimizationOptions.map(optimization => optimization.id);
const hostEnvironmentIds = hostEnvironmentOptions.map(environment => environment.id);
const gpuIds = gpuDatabase.map(gpu => gpu.id);

const workloadIds: Workload[] = ["llmInference", "training", "imageGeneration", "development"];
const workspaceStorageKey = "ai-homelab-plan";
const planLibraryStorageKey = "ai-homelab-plans-v1";
const localeStorageKey = "ai-homelab-locale";

const defaultPlanState: PlanState = {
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
  budget: 30000,
  workload: "llmInference",
  onlyFits: false,
};

const legacyWorkloads: Record<string, Workload> = {
  "LLM inference": "llmInference",
  "Trénování / LoRA": "training",
  "Image generation": "imageGeneration",
  "Vývoj a experimenty": "development",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizePlanState(payload: unknown): Partial<PlanState> | null {
  if (!isRecord(payload)) return null;
  const source = isRecord(payload.plan) ? payload.plan : payload;
  const imported: Partial<PlanState> = {};
  let recognized = 0;

  const selectedValue = Array.isArray(source.selected)
    ? source.selected
    : Array.isArray(payload.selectedGpus)
      ? payload.selectedGpus.map(gpu => isRecord(gpu) ? gpu.id : undefined)
      : undefined;
  if (selectedValue) {
    imported.selected = [...new Set(selectedValue.filter((id): id is string => typeof id === "string" && gpuIds.includes(id)))];
    recognized += 1;
  }

  const exportedModel = isRecord(payload.model) ? payload.model : null;
  const legacyModelParams = typeof source.model === "number" ? source.model : undefined;
  if (typeof source.modelId === "string" && modelIds.includes(source.modelId)) {
    imported.modelId = source.modelId;
    recognized += 1;
  } else if (exportedModel) {
    const exportedParams = typeof exportedModel.parametersB === "number" ? exportedModel.parametersB : undefined;
    const match = modelProfiles.find(model => model.hfId === exportedModel.huggingFaceId || model.name === exportedModel.name)
      ?? (exportedParams !== undefined ? [...modelProfiles].sort((a, b) => Math.abs(a.params - exportedParams) - Math.abs(b.params - exportedParams))[0] : undefined);
    if (match) {
      imported.modelId = match.id;
      recognized += 1;
    }
  } else if (legacyModelParams !== undefined) {
    imported.modelId = [...modelProfiles].sort((a, b) => Math.abs(a.params - legacyModelParams) - Math.abs(b.params - legacyModelParams))[0].id;
    recognized += 1;
  }

  if (typeof source.quant === "number" && quantOptions.some(option => option.bytes === source.quant)) {
    imported.quant = source.quant;
    recognized += 1;
  } else if (typeof payload.quantization === "string") {
    const quantization = quantOptions.find(option => option.label.toLowerCase() === (payload.quantization as string).toLowerCase());
    if (quantization) {
      imported.quant = quantization.bytes;
      recognized += 1;
    }
  }

  const contextValue = typeof source.contextK === "number" ? source.contextK : typeof payload.contextTokens === "number" ? payload.contextTokens / 1000 : undefined;
  if (typeof contextValue === "number" && contextOptions.includes(contextValue)) {
    imported.contextK = contextValue;
    recognized += 1;
  }

  if (typeof source.softwareId === "string" && softwareIds.includes(source.softwareId as SoftwareId)) {
    imported.softwareId = source.softwareId as SoftwareId;
    recognized += 1;
  } else if (typeof payload.software === "string") {
    const software = softwareOptions.find(option => option.name.toLowerCase() === (payload.software as string).toLowerCase());
    if (software) {
      imported.softwareId = software.id;
      recognized += 1;
    }
  }

  if (typeof source.optimizationId === "string" && optimizationIds.includes(source.optimizationId as OptimizationId)) {
    imported.optimizationId = source.optimizationId as OptimizationId;
    recognized += 1;
  } else if (typeof payload.optimization === "string") {
    const optimization = optimizationOptions.find(option => option.name.en.toLowerCase() === (payload.optimization as string).toLowerCase());
    if (optimization) {
      imported.optimizationId = optimization.id;
      recognized += 1;
    }
  }

  if (typeof source.hostEnvironmentId === "string" && hostEnvironmentIds.includes(source.hostEnvironmentId as HostEnvironmentId)) {
    imported.hostEnvironmentId = source.hostEnvironmentId as HostEnvironmentId;
    recognized += 1;
  } else if (isRecord(payload.hostEnvironment) && typeof payload.hostEnvironment.id === "string" && hostEnvironmentIds.includes(payload.hostEnvironment.id as HostEnvironmentId)) {
    imported.hostEnvironmentId = payload.hostEnvironment.id as HostEnvironmentId;
    recognized += 1;
  }

  const currencyValue = typeof source.currency === "string" ? source.currency : isRecord(payload.currency) ? payload.currency.code : undefined;
  if (typeof currencyValue === "string" && currencyIds.includes(currencyValue as Currency)) {
    imported.currency = currencyValue as Currency;
    recognized += 1;
  }

  const inputs = isRecord(payload.inputs) ? payload.inputs : {};
  const hoursValue = typeof source.hours === "number" ? source.hours : inputs.hoursPerDay;
  if (typeof hoursValue === "number" && Number.isFinite(hoursValue)) {
    imported.hours = clamp(hoursValue, 1, 24);
    recognized += 1;
  }
  const electricityValue = typeof source.electricity === "number" ? source.electricity : inputs.electricityCzkPerKwh;
  if (typeof electricityValue === "number" && Number.isFinite(electricityValue)) {
    imported.electricity = clamp(electricityValue, 3, 12);
    recognized += 1;
  }
  const budgetValue = typeof source.budget === "number" ? source.budget : inputs.budgetCzk;
  if (typeof budgetValue === "number" && Number.isFinite(budgetValue)) {
    imported.budget = clamp(budgetValue, 5000, 80000);
    recognized += 1;
  }

  if (typeof source.workload === "string") {
    const normalized = legacyWorkloads[source.workload] ?? source.workload;
    if (workloadIds.includes(normalized as Workload)) {
      imported.workload = normalized as Workload;
      recognized += 1;
    }
  }
  if (typeof source.onlyFits === "boolean") {
    imported.onlyFits = source.onlyFits;
    recognized += 1;
  }

  return recognized > 0 ? imported : null;
}

function normalizeSavedPlans(payload: unknown): SavedPlan[] {
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.plans)
      ? payload.plans
      : [];
  const seen = new Set<string>();

  return entries.flatMap(entry => {
    if (!isRecord(entry) || typeof entry.id !== "string" || seen.has(entry.id)) return [];
    const plan = normalizePlanState(entry.plan);
    if (!plan) return [];
    seen.add(entry.id);
    const createdAt = typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt)) ? entry.createdAt : new Date(0).toISOString();
    const updatedAt = typeof entry.updatedAt === "string" && Number.isFinite(Date.parse(entry.updatedAt)) ? entry.updatedAt : createdAt;
    const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 80) : "Plan";
    return [{ id: entry.id, name, createdAt, updatedAt, plan: { ...defaultPlanState, ...plan } }];
  });
}

function estimatedGpuWatts(gpu: Gpu, workload: Workload, runtimePowerMultiplier: number, activeParams: number, contextK: number) {
  if (workload === "training") return Math.round(gpu.maxWatts * 0.9);
  if (workload === "imageGeneration") return Math.round(gpu.maxWatts * 0.88);
  if (workload === "development") return Math.round(gpu.maxWatts * 0.45);

  // Interactive decoding is generally memory-bandwidth-bound. The per-card baseline
  // represents an approximately 8B-active model at 16K context; serving software,
  // active parameters, and longer attention windows move the estimate toward the cap.
  const modelFactor = Math.min(1.25, Math.max(0.85, 1 + Math.log2(Math.max(activeParams, 1) / 8) * 0.08));
  const contextFactor = Math.min(1.12, Math.max(0.92, 1 + Math.log2(Math.max(contextK, 4) / 16) * 0.025));
  return Math.round(Math.min(gpu.maxWatts, gpu.llmWatts * runtimePowerMultiplier * modelFactor * contextFactor));
}

export default function Home() {
  const [locale, setLocale] = useState<Locale>("en");
  const gpus = gpuDatabase;
  const [selected, setSelected] = useState<string[]>(defaultPlanState.selected);
  const [modelId, setModelId] = useState(defaultPlanState.modelId);
  const [quant, setQuant] = useState(defaultPlanState.quant);
  const [contextK, setContextK] = useState(defaultPlanState.contextK);
  const [softwareId, setSoftwareId] = useState<SoftwareId>(defaultPlanState.softwareId);
  const [optimizationId, setOptimizationId] = useState<OptimizationId>(defaultPlanState.optimizationId);
  const [hostEnvironmentId, setHostEnvironmentId] = useState<HostEnvironmentId>(defaultPlanState.hostEnvironmentId);
  const [currency, setCurrency] = useState<Currency>(defaultPlanState.currency);
  const [rates, setRates] = useState<Record<Currency, number>>(fallbackRates);
  const [rateDate, setRateDate] = useState(fallbackRateDate);
  const [ratesAreLive, setRatesAreLive] = useState(false);
  const [modelStats, setModelStats] = useState<Record<string, { downloads: number; lastModified: string }>>({});
  const [modelStatsAreLive, setModelStatsAreLive] = useState(false);
  const [hours, setHours] = useState(defaultPlanState.hours);
  const [electricity, setElectricity] = useState(defaultPlanState.electricity);
  const [budget, setBudget] = useState(defaultPlanState.budget);
  const [workload, setWorkload] = useState<Workload>(defaultPlanState.workload);
  const [onlyFits, setOnlyFits] = useState(defaultPlanState.onlyFits);
  const [gpuQuery, setGpuQuery] = useState("");
  const [gpuVendor, setGpuVendor] = useState<GpuVendorFilter>("all");
  const [gpuSegment, setGpuSegment] = useState<GpuSegmentFilter>("all");
  const [gpuMinVram, setGpuMinVram] = useState(0);
  const [gpuResultLimit, setGpuResultLimit] = useState(40);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"success" | "error">("success");
  const [mobileFilters, setMobileFilters] = useState(false);
  const [savedPlans, setSavedPlans] = useState<SavedPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [plansOpen, setPlansOpen] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [storageStatus, setStorageStatus] = useState<"loading" | "saved" | "unavailable">("loading");
  const importInputRef = useRef<HTMLInputElement>(null);
  const savedPlansRef = useRef<SavedPlan[]>([]);

  const t = translations[locale];
  const selectedModel = modelProfiles.find(model => model.id === modelId) ?? modelProfiles[0];
  const selectedSoftware = softwareOptions.find(software => software.id === softwareId) ?? softwareOptions[0];
  const selectedOptimization = optimizationOptions.find(optimization => optimization.id === optimizationId) ?? optimizationOptions[0];
  const selectedHostEnvironment = hostEnvironmentOptions.find(environment => environment.id === hostEnvironmentId) ?? hostEnvironmentOptions[0];
  const selectedQuant = quantOptions.find(option => option.bytes === quant) ?? quantOptions[0];
  const currencyRate = rates[currency];
  const money = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-US" : "cs-CZ", { style: "currency", currency, maximumFractionDigits: currency === "CZK" ? 0 : 2 }), [locale, currency]);
  const num = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-CZ" : "cs-CZ", { maximumFractionDigits: 1 }), [locale]);
  const compactNum = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en" : "cs", { notation: "compact", maximumFractionDigits: 1 }), [locale]);
  const shortDate = useMemo(() => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "cs-CZ", { month: "short", year: "numeric", timeZone: "UTC" }), [locale]);
  const planDate = useMemo(() => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "cs-CZ", { dateStyle: "medium", timeStyle: "short" }), [locale]);
  const formatMoney = (valueCzk: number) => money.format(valueCzk * currencyRate);
  const popularityFor = (id: string, fallback: number) => modelStats[id]?.downloads ?? fallback;
  const rankedModels = [...modelProfiles].sort((a, b) => popularityFor(b.popularityId, b.downloads) - popularityFor(a.popularityId, a.downloads));
  const currentPlanState = useMemo<PlanState>(() => ({ selected, modelId, quant, contextK, softwareId, optimizationId, hostEnvironmentId, currency, hours, electricity, budget, workload, onlyFits }), [selected, modelId, quant, contextK, softwareId, optimizationId, hostEnvironmentId, currency, hours, electricity, budget, workload, onlyFits]);

  const applyPlanState = (state: Partial<PlanState>) => {
    if (state.selected) setSelected(state.selected);
    if (state.quant !== undefined) setQuant(state.quant);
    if (state.softwareId) setSoftwareId(state.softwareId);
    if (state.optimizationId) setOptimizationId(state.optimizationId);
    if (state.hostEnvironmentId) setHostEnvironmentId(state.hostEnvironmentId);
    if (state.currency) setCurrency(state.currency);
    if (state.hours !== undefined) setHours(state.hours);
    if (state.electricity !== undefined) setElectricity(state.electricity);
    if (state.budget !== undefined) setBudget(state.budget);
    if (state.workload) setWorkload(state.workload);
    if (state.onlyFits !== undefined) setOnlyFits(state.onlyFits);

    const targetModel = modelProfiles.find(model => model.id === state.modelId) ?? selectedModel;
    if (state.modelId) setModelId(state.modelId);
    if (state.modelId || state.contextK !== undefined) {
      setContextK(current => Math.min(state.contextK ?? current, targetModel.maxContextK));
    }
  };

  useEffect(() => {
    let library: SavedPlan[] = [];
    try {
      const savedLibrary = localStorage.getItem(planLibraryStorageKey);
      if (savedLibrary) {
        library = normalizeSavedPlans(JSON.parse(savedLibrary));
        savedPlansRef.current = library;
        setSavedPlans(library);
      }
    } catch { /* malformed local state is safely ignored */ }

    try {
      const saved = localStorage.getItem(workspaceStorageKey);
      if (saved) {
        const payload: unknown = JSON.parse(saved);
        const state = normalizePlanState(payload);
        if (state) applyPlanState(state);
        if (isRecord(payload)) {
          if (typeof payload.gpuQuery === "string") setGpuQuery(payload.gpuQuery.slice(0, 120));
          if (payload.gpuVendor === "all" || payload.gpuVendor === "NVIDIA" || payload.gpuVendor === "AMD" || payload.gpuVendor === "Intel") setGpuVendor(payload.gpuVendor);
          if (payload.gpuSegment === "all" || payload.gpuSegment === "consumer" || payload.gpuSegment === "workstation" || payload.gpuSegment === "datacenter") setGpuSegment(payload.gpuSegment);
          if (typeof payload.gpuMinVram === "number" && gpuVramOptions.includes(payload.gpuMinVram)) setGpuMinVram(payload.gpuMinVram);
          if (typeof payload.activePlanId === "string" && library.some(plan => plan.id === payload.activePlanId)) setActivePlanId(payload.activePlanId);
        }
      }
    } catch { /* malformed local state is safely ignored */ }
    try {
      const savedLocale = localStorage.getItem(localeStorageKey);
      if (savedLocale === "en" || savedLocale === "cs") setLocale(savedLocale);
    } catch { /* unavailable local storage is safely ignored */ }
    setSettingsLoaded(true);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!settingsLoaded) return;

    const workspace: PersistedWorkspace = { ...currentPlanState, gpuQuery, gpuVendor, gpuSegment, gpuMinVram, activePlanId };
    try {
      localStorage.setItem(workspaceStorageKey, JSON.stringify(workspace));
      localStorage.setItem(localeStorageKey, locale);

      if (activePlanId) {
        const now = new Date().toISOString();
        let found = false;
        const nextPlans = savedPlansRef.current.map(savedPlan => {
          if (savedPlan.id !== activePlanId) return savedPlan;
          found = true;
          return { ...savedPlan, updatedAt: now, plan: currentPlanState };
        });
        if (found) {
          localStorage.setItem(planLibraryStorageKey, JSON.stringify({ schemaVersion: 1, plans: nextPlans }));
          savedPlansRef.current = nextPlans;
          setSavedPlans(nextPlans);
        }
      }

      setStorageStatus("saved");
    } catch {
      setStorageStatus("unavailable");
    }
  }, [settingsLoaded, currentPlanState, gpuQuery, gpuVendor, gpuSegment, gpuMinVram, activePlanId, locale]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("https://api.frankfurter.dev/v1/latest?base=CZK&symbols=EUR,USD,GBP,PLN", { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Exchange-rate request failed");
        return response.json();
      })
      .then((payload: { date?: unknown; rates?: Record<string, unknown> }) => {
        if (!payload.rates) return;
        const nextRates = { ...fallbackRates };
        for (const code of currencies) {
          if (code !== "CZK" && typeof payload.rates[code] === "number") nextRates[code] = payload.rates[code];
        }
        setRates(nextRates);
        if (typeof payload.date === "string") setRateDate(payload.date);
        setRatesAreLive(true);
      })
      .catch(error => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setRatesAreLive(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("https://huggingface.co/api/models?pipeline_tag=text-generation&sort=downloads&direction=-1&limit=100", { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Model-popularity request failed");
        return response.json();
      })
      .then((payload: Array<{ id?: unknown; downloads?: unknown; lastModified?: unknown }>) => {
        if (!Array.isArray(payload)) return;
        const nextStats: Record<string, { downloads: number; lastModified: string }> = {};
        for (const item of payload) {
          if (typeof item.id === "string" && typeof item.downloads === "number") {
            nextStats[item.id] = { downloads: item.downloads, lastModified: typeof item.lastModified === "string" ? item.lastModified : "" };
          }
        }
        setModelStats(nextStats);
        setModelStatsAreLive(true);
      })
      .catch(error => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setModelStatsAreLive(false);
      });
    return () => controller.abort();
  }, []);

  const modelWeightVram = selectedModel.params * selectedQuant.bytes * 1.08;
  const kvCacheVram = selectedModel.kvCacheGbPer1kTokens * contextK * selectedOptimization.kvCacheMultiplier;
  const requiredVram = modelWeightVram + kvCacheVram;
  const selectedGpus = gpus.filter(g => selected.includes(g.id));
  const usableVramFor = (gpu: Gpu) => Math.max(0, gpu.vram - selectedHostEnvironment.reservedVramGb);
  const maxScore = Math.max(...gpus.map(g => g.score));
  const optimizationSupported = selectedOptimization.software.includes(softwareId);
  const softwareSupportsSelection = selectedGpus.every(gpu => selectedSoftware.vendors.includes(gpu.vendor));
  const profileTone = !optimizationSupported || !softwareSupportsSelection ? "bad" : selectedOptimization.experimental ? "warn" : "good";
  const profileDetail = !optimizationSupported ? t.profileUnsupported : !softwareSupportsSelection ? t.vendorMismatch : selectedOptimization.experimental ? t.profileExperimental : t.profileReady;
  const filteredGpus = useMemo(() => {
    const query = gpuQuery.trim().toLocaleLowerCase();
    return gpus.filter(gpu => {
      const searchable = `${gpu.name} ${gpu.vendor} ${gpu.segment} ${gpu.architecture} ${gpu.memoryType} ${gpu.bus}`.toLocaleLowerCase();
      return (!query || searchable.includes(query))
        && (gpuVendor === "all" || gpu.vendor === gpuVendor)
        && (gpuSegment === "all" || gpu.segment === gpuSegment)
        && gpu.vram >= gpuMinVram
        && (!onlyFits || Math.max(0, gpu.vram - selectedHostEnvironment.reservedVramGb) >= requiredVram);
    });
  }, [gpus, gpuQuery, gpuVendor, gpuSegment, gpuMinVram, onlyFits, selectedHostEnvironment.reservedVramGb, requiredVram]);
  const visibleGpus = filteredGpus.slice(0, gpuResultLimit);

  const plan = useMemo(() => {
    const totalVram = selectedGpus.reduce((sum, g) => sum + g.vram, 0);
    const usableVram = selectedGpus.reduce((sum, g) => sum + Math.max(0, g.vram - selectedHostEnvironment.reservedVramGb), 0);
    const reservedVram = totalVram - usableVram;
    const estimatedWatts = selectedGpus.reduce((sum, g) => sum + estimatedGpuWatts(g, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK), 0);
    const maxWatts = selectedGpus.reduce((sum, g) => sum + g.maxWatts, 0);
    const purchase = selectedGpus.reduce((sum, g) => sum + (g.price ?? 0), 0);
    const unknownPriceCount = selectedGpus.filter(g => g.price === null).length;
    const effectiveScore = selectedGpus.reduce((sum, g) => sum + g.score, 0)
      * (workload === "imageGeneration" ? 0.82 : workload === "training" ? 0.72 : 1)
      * selectedSoftware.performanceMultiplier
      * selectedOptimization.performanceMultiplier;
    const annualEnergy = estimatedWatts / 1000 * hours * 365;
    const maxAnnualEnergy = maxWatts / 1000 * hours * 365;
    const annualCost = annualEnergy * electricity;
    const maxAnnualCost = maxAnnualEnergy * electricity;
    const fitsSingle = selectedGpus.some(g => Math.max(0, g.vram - selectedHostEnvironment.reservedVramGb) >= requiredVram);
    const fitsPool = usableVram >= requiredVram;
    return { totalVram, usableVram, reservedVram, estimatedWatts, maxWatts, purchase, unknownPriceCount, effectiveScore, annualEnergy, maxAnnualEnergy, annualCost, maxAnnualCost, fitsSingle, fitsPool, modelWeightVram, kvCacheVram, optimizationSupported, softwareSupportsSelection };
  }, [selectedGpus, selectedHostEnvironment, hours, electricity, requiredVram, workload, selectedSoftware, selectedOptimization, selectedModel.activeParams, contextK, modelWeightVram, kvCacheVram, optimizationSupported, softwareSupportsSelection]);

  const recommendation = useMemo(() => {
    const candidates = gpus
      .filter(g => g.price !== null && g.price <= budget && selectedSoftware.vendors.includes(g.vendor) && (!onlyFits || usableVramFor(g) >= requiredVram))
      .map(g => ({ ...g, utility: (g.score * 0.55 + usableVramFor(g) * 1.8 + 12000 / estimatedGpuWatts(g, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK)) / Math.max((g.price ?? budget) / 10000, 0.5) }))
      .sort((a, b) => b.utility - a.utility);
    return candidates[0] ?? null;
  }, [gpus, budget, onlyFits, requiredVram, selectedSoftware, selectedModel.activeParams, contextK, workload, selectedHostEnvironment]);

  const toggleGpu = (id: string) => {
    setSelected(curr => curr.includes(id) ? curr.filter(x => x !== id) : [...curr, id]);
  };

  const changeModel = (id: string) => {
    const nextModel = modelProfiles.find(model => model.id === id);
    if (!nextModel) return;
    setModelId(id);
    setContextK(current => Math.min(current, nextModel.maxContextK));
  };

  const showNotice = (message: string, tone: "success" | "error" = "success") => {
    setNoticeTone(tone);
    setNotice(message);
    window.setTimeout(() => setNotice(""), tone === "success" ? 2600 : 3200);
  };

  const persistPlanLibrary = (plans: SavedPlan[]) => {
    savedPlansRef.current = plans;
    setSavedPlans(plans);
    try {
      localStorage.setItem(planLibraryStorageKey, JSON.stringify({ schemaVersion: 1, plans }));
      setStorageStatus("saved");
      return true;
    } catch {
      setStorageStatus("unavailable");
      return false;
    }
  };

  const createPlan = () => {
    const now = new Date().toISOString();
    const id = globalThis.crypto?.randomUUID?.() ?? `plan-${Date.now()}`;
    let planNumber = 1;
    while (savedPlans.some(savedPlan => savedPlan.name === `${t.defaultPlanName} ${planNumber}`)) planNumber += 1;
    const newPlan: SavedPlan = {
      id,
      name: `${t.defaultPlanName} ${planNumber}`,
      createdAt: now,
      updatedAt: now,
      plan: currentPlanState,
    };
    const stored = persistPlanLibrary([newPlan, ...savedPlans]);
    setActivePlanId(id);
    setPlansOpen(true);
    showNotice(stored ? t.planCreatedNotice : t.storageUnavailable, stored ? "success" : "error");
  };

  const loadSavedPlan = (savedPlan: SavedPlan) => {
    applyPlanState(savedPlan.plan);
    setActivePlanId(savedPlan.id);
    setPlansOpen(false);
    showNotice(t.planLoadedNotice);
  };

  const renameSavedPlan = (id: string, name: string) => {
    const nextName = name.slice(0, 80);
    persistPlanLibrary(savedPlans.map(savedPlan => savedPlan.id === id ? { ...savedPlan, name: nextName, updatedAt: new Date().toISOString() } : savedPlan));
  };

  const finishRenamingPlan = (savedPlan: SavedPlan) => {
    if (savedPlan.name.trim()) return;
    renameSavedPlan(savedPlan.id, t.defaultPlanName);
  };

  const deleteSavedPlan = (id: string) => {
    if (!window.confirm(t.deletePlanConfirm)) return;
    persistPlanLibrary(savedPlans.filter(savedPlan => savedPlan.id !== id));
    if (activePlanId === id) setActivePlanId(null);
  };

  const exportPlan = () => {
    const payload = { schemaVersion: 1, exportedAt: new Date().toISOString(), plan: currentPlanState, workload, model: { name: selectedModel.name, architecture: selectedModel.architecture, source: selectedModel.source ?? `https://huggingface.co/${selectedModel.hfId}`, huggingFaceId: selectedModel.hfId || null, parametersB: selectedModel.params, activeParametersB: selectedModel.activeParams }, quantization: selectedQuant.label, contextTokens: contextK * 1000, software: selectedSoftware.name, optimization: selectedOptimization.name.en, hostEnvironment: { id: selectedHostEnvironment.id, name: selectedHostEnvironment.name.en, reservedVramGbPerGpu: selectedHostEnvironment.reservedVramGb }, currency: { code: currency, czkRate: currencyRate, rateDate }, inputs: { hoursPerDay: hours, electricityCzkPerKwh: electricity, budgetCzk: budget }, selectedGpus, totals: plan };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "ai-homelab-plan.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const importPlan = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 1_000_000) {
      showNotice(t.importTooLarge, "error");
      return;
    }
    try {
      const state = normalizePlanState(JSON.parse(await file.text()));
      if (!state) throw new Error("No supported plan fields");
      applyPlanState(state);
      setActivePlanId(null);
      showNotice(t.importedNotice);
    } catch {
      showNotice(t.importInvalid, "error");
    }
  };

  return (
    <main>
      <header className="topbar">
        <div className="brand"><span className="brandMark">AI</span><span>AI Homelab <b>Planner</b></span></div>
        <div className="headerActions">
          <span className={`autoSaveBadge ${storageStatus}`} aria-live="polite"><i /> {storageStatus === "loading" ? t.loadingSettings : storageStatus === "saved" ? t.autoSaved : t.storageUnavailable}</span>
          <button className="languageButton" onClick={() => setLocale(locale === "en" ? "cs" : "en")} title={t.switchLanguage} aria-label={t.switchLanguage}>{locale === "en" ? "CS" : "EN"}</button>
          <button className="secondary importButton" onClick={() => importInputRef.current?.click()} title={t.importJson}>{t.importJson}</button>
          <input ref={importInputRef} className="fileInput" type="file" accept=".json,application/json" onChange={importPlan} />
          <button className="secondary exportButton" onClick={exportPlan}>{t.exportJson}</button>
          <button className="secondary plansButton" onClick={() => setPlansOpen(true)} title={t.planLibrary}>{t.plans} <b>{savedPlans.length}</b></button>
          <button className="primary saveAsPlanButton" onClick={createPlan} title={t.saveAsPlan}>{t.saveAsPlan}</button>
        </div>
      </header>

      <section className="hero section">
        <div>
          <div className="eyebrow"><span>{t.eyebrowPlan}</span><span>•</span><span>{t.eyebrowData}</span></div>
          <h1>{t.heroTitle},<br /><em>{t.heroEmphasis}</em></h1>
          <p>{t.heroDescription}</p>
        </div>
        <div className="heroPulse" aria-label={t.currentSummary}>
          <div className="pulseRing"><span>{selected.length}</span><small>{t.gpusInPlan}</small></div>
          <div className="pulseMeta"><span>{t.requirement}</span><b>{num.format(requiredVram)} GB VRAM</b><small>{selectedModel.name} · {selectedQuant.label}</small></div>
        </div>
      </section>

      <section className="workspace section">
        <div className={`controlPanel ${mobileFilters ? "open" : ""}`}>
          <button className="mobileFilter" onClick={() => setMobileFilters(v => !v)}>{t.planParameters} <span>{mobileFilters ? "−" : "+"}</span></button>
          <div className="controlsBody">
            <div className="controlHeader"><span>01</span><h2>{t.computeGoal}</h2></div>
            <label>{t.workload}<select value={workload} onChange={e => setWorkload(e.target.value as Workload)}>{workloadIds.map(id => <option key={id} value={id}>{t.workloadOptions[id]}</option>)}</select></label>
            <label>{t.currency}<select value={currency} onChange={e => setCurrency(e.target.value as Currency)}>{currencies.map(code => <option key={code} value={code}>{code}</option>)}</select><small className="feedMeta"><i className={ratesAreLive ? "live" : "snapshot"} />{ratesAreLive ? t.exchangeRateLive : t.exchangeRateFallback} · {rateDate}</small></label>
            <label>{t.llmModel}<select value={modelId} onChange={e => changeModel(e.target.value)}>{rankedModels.map(model => <option key={model.id} value={model.id}>{model.name} · {model.architecture}{model.preset ? ` · ${t.compositePreset}` : ` · ${compactNum.format(popularityFor(model.popularityId, model.downloads))}`}</option>)}</select><small className="fieldHelp">{t.popularRecentModels}</small></label>
            <div className="selectorMeta">
              <div><span>{selectedModel.architecture}</span><span>{selectedModel.params}B {t.totalParameters}</span>{selectedModel.activeParams < selectedModel.params && <span>{selectedModel.activeParams}B {t.activeParameters}</span>}</div>
              <p>{selectedModel.summary[locale]}</p>
              {selectedModel.preset
                ? <small><i className="snapshot" />{t.compositePresetHelp}</small>
                : <small><i className={modelStatsAreLive ? "live" : "snapshot"} />{modelStatsAreLive ? t.popularityLive : t.popularitySnapshot} · {compactNum.format(popularityFor(selectedModel.popularityId, selectedModel.downloads))} {t.monthlyDownloads}</small>}
              <small>{t.released} {shortDate.format(new Date(`${selectedModel.released}T00:00:00Z`))}</small>
              <a href={selectedModel.source ?? `https://huggingface.co/${selectedModel.hfId}`} target="_blank" rel="noreferrer">{selectedModel.preset ? t.viewArchitecture : t.viewModel} ↗</a>
            </div>
            <label>{t.contextWindow}<div className="segmented contextSegments">{contextOptions.map(size => <button key={size} className={contextK === size ? "active" : ""} disabled={size > selectedModel.maxContextK} onClick={() => setContextK(size)}>{size === 1024 ? "1M" : `${size}K`}</button>)}</div><small className="fieldHelp">{t.contextHelp}</small></label>
            <label>{t.quantization}<div className="segmented">{quantOptions.map(q => <button key={q.label} className={quant === q.bytes ? "active" : ""} onClick={() => setQuant(q.bytes)}>{q.label}</button>)}</div></label>
            <label>{t.inferenceSoftware}<select value={softwareId} onChange={e => setSoftwareId(e.target.value as SoftwareId)}>{softwareOptions.map(software => <option key={software.id} value={software.id}>{software.name}</option>)}</select></label>
            <div className="selectorMeta compactMeta"><p>{selectedSoftware.description[locale]}</p><a href={selectedSoftware.source} target="_blank" rel="noreferrer">{t.viewSoftware} ↗</a></div>
            <label>{t.hostEnvironment}<select value={hostEnvironmentId} onChange={e => setHostEnvironmentId(e.target.value as HostEnvironmentId)}>{hostEnvironmentOptions.map(environment => <option key={environment.id} value={environment.id}>{environment.name[locale]}</option>)}</select><small className="fieldHelp">{selectedHostEnvironment.description[locale]} {t.environmentReserveHelp}</small></label>
            <label>{t.optimization}<select value={optimizationId} onChange={e => setOptimizationId(e.target.value as OptimizationId)}>{optimizationOptions.map(optimization => <option key={optimization.id} value={optimization.id}>{optimization.name[locale]}</option>)}</select></label>
            <div className="selectorMeta compactMeta"><div><span className={selectedOptimization.experimental ? "experimentalTag" : "stableTag"}>{selectedOptimization.experimental ? t.experimental : t.stable}</span></div><p>{selectedOptimization.description[locale]}</p>{selectedOptimization.source && <a href={selectedOptimization.source} target="_blank" rel="noreferrer">{t.viewOptimization} ↗</a>}</div>
            <Range label={t.upgradeBudget} value={budget} min={5000} max={80000} step={1000} suffix={formatMoney(budget)} onChange={setBudget} />
            <Range label={t.dailyRuntime} value={hours} min={1} max={24} step={1} suffix={`${hours} h`} onChange={setHours} />
            <Range label={t.electricityPrice} value={electricity} min={3} max={12} step={0.1} suffix={`${formatMoney(electricity)}/kWh`} onChange={setElectricity} />
            <label className="switchRow"><span><b>{t.onlyFits}</b><small>{t.onlyFitsHelp}</small></span><input type="checkbox" checked={onlyFits} onChange={e => { setOnlyFits(e.target.checked); setGpuResultLimit(40); }} /><i /></label>
          </div>
        </div>

        <div className="results">
          <div className="profileStrip">
            <div><span>{t.llmModel}</span><b>{selectedModel.name}</b><small>{selectedModel.architecture} · {selectedModel.params}B {t.totalParameters}{selectedModel.activeParams < selectedModel.params ? ` · ${selectedModel.activeParams}B ${t.activeParameters}` : ""}</small></div>
            <div><span>{t.requirement}</span><b>{num.format(requiredVram)} GB</b><small>{t.modelWeights} {num.format(modelWeightVram)} · {t.kvCache} {num.format(kvCacheVram)} GB</small></div>
            <div><span>{t.runtimeProfile}</span><b>{selectedSoftware.name}</b><small>{selectedOptimization.name[locale]} · {selectedHostEnvironment.name[locale]}</small></div>
            <div><span>{t.throughputIndex}</span><b>{num.format(plan.effectiveScore)}</b><small className={profileTone}><i />{profileDetail}</small></div>
          </div>
          <div className="metrics">
            <Metric label={t.usableVramInPlan} value={`${num.format(plan.usableVram)} GB`} detail={`${plan.fitsSingle ? t.fitsSingle : plan.fitsPool ? t.requiresSharding : t.insufficientCapacity} · ${num.format(plan.reservedVram)} GB ${t.reserved}`} tone={plan.fitsSingle ? "good" : plan.fitsPool ? "warn" : "bad"} />
            <Metric label={t.estimatedPower} value={`≈ ${plan.estimatedWatts} W`} detail={`${num.format(plan.annualEnergy)} kWh ${t.perYear} · ${t.maxPower}: ${plan.maxWatts} W`} tone="neutral" />
            <Metric label={t.annualOperatingCost} value={formatMoney(plan.annualCost)} detail={`${t.worstCase}: ${formatMoney(plan.maxAnnualCost)} ${t.perYear}`} tone="neutral" />
            <Metric label={t.newInvestment} value={`${formatMoney(plan.purchase)}${plan.unknownPriceCount ? "+" : ""}`} detail={plan.unknownPriceCount ? t.unknownPrices(plan.unknownPriceCount) : plan.purchase <= budget ? `${t.budgetRemaining} ${formatMoney(budget - plan.purchase)}` : `${t.overBudget} ${formatMoney(plan.purchase - budget)}`} tone={plan.unknownPriceCount ? "warn" : plan.purchase <= budget ? "good" : "bad"} />
          </div>

          <div className="card comparisonCard">
            <div className="cardTitle"><div><span>02</span><h2>{t.gpuLab}</h2></div><p>{t.gpuLabHelp}</p></div>
            <div className="gpuFilters">
              <label className="gpuSearch"><span>{t.searchGpus}</span><input type="search" value={gpuQuery} placeholder={t.searchGpusPlaceholder} onChange={e => { setGpuQuery(e.target.value); setGpuResultLimit(40); }} /></label>
              <label><span>{t.vendor}</span><select value={gpuVendor} onChange={e => { setGpuVendor(e.target.value as GpuVendorFilter); setGpuResultLimit(40); }}><option value="all">{t.allVendors}</option><option value="NVIDIA">NVIDIA</option><option value="AMD">AMD</option><option value="Intel">Intel</option></select></label>
              <label><span>{t.gpuSegment}</span><select value={gpuSegment} onChange={e => { setGpuSegment(e.target.value as GpuSegmentFilter); setGpuResultLimit(40); }}><option value="all">{t.allSegments}</option><option value="consumer">{t.segment.consumer}</option><option value="workstation">{t.segment.workstation}</option><option value="datacenter">{t.segment.datacenter}</option></select></label>
              <label><span>{t.minimumVram}</span><select value={gpuMinVram} onChange={e => { setGpuMinVram(Number(e.target.value)); setGpuResultLimit(40); }}>{gpuVramOptions.map(amount => <option value={amount} key={amount}>{amount === 0 ? t.anyVram : `${amount}+ GB`}</option>)}</select></label>
              <span className="gpuResultCount">{t.gpuResultCount(filteredGpus.length, gpus.length)}</span>
            </div>
            <div className="gpuTable">
              <div className="gpuRow gpuHead"><span>{t.gpu}</span><span>VRAM</span><span>{t.relativePerformance}</span><span>{t.estimatedAndMaxPower}</span><span>{t.price}</span><span /></div>
              {visibleGpus.map(gpu => {
                const active = selected.includes(gpu.id);
                const usableVram = usableVramFor(gpu);
                const fits = usableVram >= requiredVram;
                const estimatedWatts = estimatedGpuWatts(gpu, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK);
                return <button key={gpu.id} className={`gpuRow ${active ? "selected" : ""}`} onClick={() => toggleGpu(gpu.id)}>
                  <span className="gpuName"><i className={`vendor ${gpu.vendor.toLowerCase()}`} /> <span><b>{gpu.name}</b><small>{t.prevalence[gpu.prevalence]} · {t.segment[gpu.segment]} · {gpu.releaseDate.slice(0, 4)}</small><small>{gpu.architecture} · {gpu.memoryType} · {num.format(gpu.memoryBandwidthGbps)} GB/s · {gpu.note[locale]}</small></span></span>
                  <span><b>{gpu.vram} GB</b><small>{num.format(usableVram)} GB {t.usable}</small><small className={fits ? "fit" : "noFit"}>{fits ? t.modelFits : t.modelDoesNotFit}</small></span>
                  <span className="score"><i><u style={{ width: `${gpu.score / maxScore * 100}%` }} /></i><b>{gpu.score}</b></span>
                  <span className="gpuPower"><b>≈ {estimatedWatts} W</b><small>{t.maxPower} {gpu.maxWatts} W</small></span>
                  <span>{gpu.price === null ? t.priceUnknown : formatMoney(gpu.price)}</span>
                  <span className="check">{active ? "✓" : "+"}</span>
                </button>;
              })}
              {filteredGpus.length === 0 && <div className="gpuEmpty">{t.noGpuResults}</div>}
            </div>
            {visibleGpus.length < filteredGpus.length && <button className="gpuShowMore" onClick={() => setGpuResultLimit(limit => limit + 40)}>{t.showMoreGpus(filteredGpus.length - visibleGpus.length)}</button>}
            <p className="dataNote">{t.powerMethodNote} {t.dataNote} <a href={gpuDatabaseMeta.url} target="_blank" rel="noreferrer">{t.gpuDatabaseSource} ↗</a></p>
          </div>
        </div>
      </section>

      <section className="decision section">
        <div className="decisionHead"><div><span>03</span><h2>{t.recommendedArchitecture}</h2></div><div className={`status ${plan.fitsSingle && profileTone === "good" ? "ready" : "review"}`}><i />{!optimizationSupported || !softwareSupportsSelection ? t.checkSoftware : selectedOptimization.experimental ? t.experimental : plan.fitsSingle ? t.ready : t.checkVram}</div></div>
        <div className="decisionGrid">
          <div className="topology card">
            <div className="node primaryNode"><span>{t.controllerNode}</span><b>Proxmox + Apps VM</b><small>{t.controllerDetails}</small></div>
            <div className="connector"><i /><i /><i /></div>
            <div className="workerGrid">
              {selectedGpus.slice(0, 3).map((g, i) => <div className="node" key={g.id}><span>WORKER {String(i + 1).padStart(2, "0")}</span><b>{g.name}</b><small>{num.format(usableVramFor(g))}/{g.vram} GB {t.usable} · ≈ {estimatedGpuWatts(g, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK)} W ({t.maxPower.toLowerCase()} {g.maxWatts} W) · {g.vendor}</small></div>)}
              {selectedGpus.length === 0 && <div className="emptyNode">{t.selectOneGpu}</div>}
            </div>
            {selectedGpus.length > 3 && <p className="moreNodes">{t.moreNodes(selectedGpus.length - 3)}</p>}
          </div>
          <aside className="recommendation">
            <span className="recLabel">{t.bestNextStep}</span>
            {recommendation ? <><h3>{recommendation.name}</h3><p>{recommendation.note[locale]}. {t.recommendationReason}</p><div className="recStats"><span><small>{t.usableVramLabel}</small><b>{num.format(usableVramFor(recommendation))}/{recommendation.vram} GB</b></span><span><small>{t.estimatedPower}</small><b>≈ {estimatedGpuWatts(recommendation, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK)} W</b></span><span><small>{t.estimatedPrice}</small><b>{recommendation.price === null ? t.priceUnknown : formatMoney(recommendation.price)}</b></span></div><button className="primary wide" onClick={() => !selected.includes(recommendation.id) && setSelected([...selected, recommendation.id])}>{selected.includes(recommendation.id) ? t.alreadyInPlan : t.addToPlan}</button></> : <><h3>{t.expandBudgetTitle}</h3><p>{t.noCandidate}</p></>}
          </aside>
        </div>
      </section>

      {plansOpen && <div className="planOverlay" onMouseDown={event => event.target === event.currentTarget && setPlansOpen(false)}>
        <aside className="planDrawer" role="dialog" aria-modal="true" aria-labelledby="plan-library-title">
          <div className="planDrawerHead">
            <div><span>{t.savedLocally}</span><h2 id="plan-library-title">{t.planLibrary}</h2></div>
            <button className="planClose" onClick={() => setPlansOpen(false)} aria-label={t.closePlans}>×</button>
          </div>
          <p className="planLibraryHelp">{t.planLibraryHelp}</p>
          <button className="primary newPlanButton" onClick={createPlan}>+ {t.saveCurrentAsPlan}</button>
          <div className="planList">
            {savedPlans.map(savedPlan => {
              const savedModel = modelProfiles.find(model => model.id === savedPlan.plan.modelId);
              return <article className={`planItem ${activePlanId === savedPlan.id ? "active" : ""}`} key={savedPlan.id}>
                <div className="planItemTop">
                  <input value={savedPlan.name} onChange={event => renameSavedPlan(savedPlan.id, event.target.value)} onBlur={() => finishRenamingPlan(savedPlan)} aria-label={t.renamePlan} />
                  {activePlanId === savedPlan.id && <span>{t.activePlan}</span>}
                </div>
                <p>{savedModel?.name ?? savedPlan.plan.modelId} · {t.gpuCount(savedPlan.plan.selected.length)}</p>
                <time dateTime={savedPlan.updatedAt}>{t.updated} {planDate.format(new Date(savedPlan.updatedAt))}</time>
                <div className="planItemActions">
                  <button className="secondary" onClick={() => loadSavedPlan(savedPlan)}>{t.loadPlan}</button>
                  <button className="deletePlanButton" onClick={() => deleteSavedPlan(savedPlan.id)}>{t.deletePlan}</button>
                </div>
              </article>;
            })}
            {savedPlans.length === 0 && <div className="emptyPlanList"><b>{t.noSavedPlans}</b><p>{t.noSavedPlansHelp}</p></div>}
          </div>
        </aside>
      </div>}

      <footer><span>AI Homelab Planner</span><span>{t.footerPrivacy}</span></footer>
      {notice && <div className={`toast ${noticeTone}`}>{noticeTone === "success" ? "✓" : "!"} {notice}</div>}
    </main>
  );
}

function Range({ label, value, min, max, step, suffix, onChange }: { label: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (v: number) => void }) {
  const progress = (value - min) / (max - min) * 100;
  return <label className="rangeLabel"><span><b>{label}</b><strong>{suffix}</strong></span><input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} style={{ background: `linear-gradient(90deg, var(--lime) ${progress}%, var(--line) ${progress}%)` }} /></label>;
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: string }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong><small className={tone}><i />{detail}</small></div>;
}
