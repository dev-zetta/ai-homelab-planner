"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { currencies, fallbackRateDate, fallbackRates, modelProfiles } from "../app/planner-data";
import { calculatePlanComparisonTotals, calculatePlanMetrics } from "../lib/calculations";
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
} from "../lib/storage";
import {
  PLAN_SCHEMA_VERSION,
  type AppBackupV1,
  type AppPreferencesV1,
  type Currency,
  type PlanExportV2,
  type PlannerFiltersV1,
  type PlanMetrics,
  type PlanStateV2,
  type SavedPlanV2,
  type WorkspaceV2,
} from "../lib/toolkit-types";

// Keep the context API independent from the storage module's internal alias.
export type ToolkitStorageStatus = "loading" | "saved" | "unavailable";

type ToolkitContextValue = {
  hydrated: boolean;
  storageStatus: ToolkitStorageStatus;
  workspace: WorkspaceV2;
  plan: PlanStateV2;
  metrics: PlanMetrics;
  savedPlans: SavedPlanV2[];
  preferences: AppPreferencesV1;
  locale: AppPreferencesV1["locale"];
  rates: Record<Currency, number>;
  rateDate: string;
  ratesAreLive: boolean;
  modelStats: Record<string, { downloads: number; lastModified: string }>;
  modelStatsAreLive: boolean;
  updatePlan: (patch: Partial<PlanStateV2> | ((current: PlanStateV2) => PlanStateV2)) => void;
  replacePlan: (plan: PlanStateV2, activePlanId?: string | null) => void;
  updatePlannerFilters: (patch: Partial<PlannerFiltersV1>) => void;
  updatePreferences: (patch: Partial<AppPreferencesV1> | ((current: AppPreferencesV1) => AppPreferencesV1)) => void;
  setLocale: (locale: AppPreferencesV1["locale"]) => void;
  saveCurrentAsPlan: (name?: string) => SavedPlanV2;
  loadSavedPlan: (id: string) => boolean;
  duplicateSavedPlan: (id: string) => SavedPlanV2 | null;
  renameSavedPlan: (id: string, name: string) => void;
  deleteSavedPlan: (id: string) => void;
  resetDraft: () => void;
  exportCurrentPlan: () => PlanExportV2;
  importPlanText: (text: string) => boolean;
  exportBackup: () => AppBackupV1;
  restoreBackupText: (text: string) => boolean;
  refreshFromStorage: () => void;
};

const ToolkitContext = createContext<ToolkitContextValue | null>(null);

function defaultWorkspace(): WorkspaceV2 {
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    plan: createDefaultPlanState(),
    filters: { gpuQuery: "", gpuVendor: "all", gpuSegment: "all", gpuMinVram: 0 },
    activePlanId: null,
  };
}

function createId(prefix: string) {
  return globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseJsonText(text: string): unknown {
  if (text.length === 0 || text.length > 5_000_000) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function plansHaveSameValues(left: PlanStateV2, right: PlanStateV2): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function ToolkitProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<WorkspaceV2>(defaultWorkspace);
  const [savedPlans, setSavedPlans] = useState<SavedPlanV2[]>([]);
  const [preferences, setPreferences] = useState<AppPreferencesV1>(createDefaultPreferences);
  const [hydrated, setHydrated] = useState(false);
  const [storageStatus, setStorageStatus] = useState<ToolkitStorageStatus>("loading");
  const [rates, setRates] = useState<Record<Currency, number>>(fallbackRates);
  const [rateDate, setRateDate] = useState(fallbackRateDate);
  const [ratesAreLive, setRatesAreLive] = useState(false);
  const [modelStats, setModelStats] = useState<Record<string, { downloads: number; lastModified: string }>>({});
  const [modelStatsAreLive, setModelStatsAreLive] = useState(false);
  const stateRef = useRef({ workspace, savedPlans, preferences });

  useEffect(() => {
    stateRef.current = { workspace, savedPlans, preferences };
  }, [workspace, savedPlans, preferences]);

  const refreshFromStorage = useCallback(() => {
    try {
      const loaded = loadPersistedToolkitState(window.localStorage);
      // Migrate the standalone favorites key used by the first resources view.
      const legacyFavorites = parseJsonText(window.localStorage.getItem("ai-homelab-resource-favorites-v1") ?? "");
      if (Array.isArray(legacyFavorites) && loaded.preferences.favoriteResourceIds.length === 0) {
        loaded.preferences.favoriteResourceIds = legacyFavorites.filter((id): id is string => typeof id === "string").slice(0, 500);
      }
      setWorkspace(loaded.workspace);
      setSavedPlans(loaded.plans);
      setPreferences(loaded.preferences);
      setStorageStatus("saved");
    } catch {
      setStorageStatus("unavailable");
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    refreshFromStorage();
  }, [refreshFromStorage]);

  useEffect(() => {
    if (!hydrated) return;
    const stored = savePersistedToolkitState(window.localStorage, { workspace, plans: savedPlans, preferences });
    setStorageStatus(stored ? "saved" : "unavailable");
    if (stored) window.dispatchEvent(new CustomEvent("ai-homelab:storage-changed"));
  }, [hydrated, preferences, savedPlans, workspace]);

  useEffect(() => {
    document.documentElement.lang = preferences.locale;
  }, [preferences.locale]);

  useEffect(() => {
    const syncOtherTab = (event: StorageEvent) => {
      if (!event.key || Object.values(STORAGE_KEYS).includes(event.key as never)) refreshFromStorage();
    };
    window.addEventListener("storage", syncOtherTab);
    return () => window.removeEventListener("storage", syncOtherTab);
  }, [refreshFromStorage]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("https://api.frankfurter.dev/v1/latest?base=CZK&symbols=EUR,USD,GBP,PLN", { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Exchange-rate request failed");
        return response.json();
      })
      .then((payload: { date?: unknown; rates?: Record<string, unknown> }) => {
        if (!payload.rates) return;
        const next = { ...fallbackRates };
        for (const currency of currencies) {
          const value = payload.rates[currency];
          if (currency !== "CZK" && typeof value === "number") next[currency] = value;
        }
        setRates(next);
        if (typeof payload.date === "string") setRateDate(payload.date);
        setRatesAreLive(true);
      })
      .catch(error => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setRatesAreLive(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const ids = [...new Set(modelProfiles.map(model => model.popularityId).filter(Boolean))];
    Promise.all(ids.map(async id => {
      const safePath = id.split("/").map(segment => encodeURIComponent(segment)).join("/");
      const response = await fetch(`https://huggingface.co/api/models/${safePath}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Model metadata request failed");
      const payload = await response.json() as { downloads?: unknown; lastModified?: unknown };
      return [id, {
        downloads: typeof payload.downloads === "number" ? payload.downloads : 0,
        lastModified: typeof payload.lastModified === "string" ? payload.lastModified : "",
      }] as const;
    }))
      .then(entries => {
        setModelStats(Object.fromEntries(entries));
        setModelStatsAreLive(true);
      })
      .catch(error => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setModelStatsAreLive(false);
      });
    return () => controller.abort();
  }, []);

  const updatePlan = useCallback<ToolkitContextValue["updatePlan"]>(patch => {
    setWorkspace(current => {
      const nextPlan = typeof patch === "function" ? patch(current.plan) : { ...current.plan, ...patch };
      return { ...current, plan: nextPlan };
    });
  }, []);

  const replacePlan = useCallback((plan: PlanStateV2, activePlanId: string | null = null) => {
    setWorkspace(current => ({ ...current, plan, activePlanId }));
  }, []);

  const updatePlannerFilters = useCallback((patch: Partial<PlannerFiltersV1>) => {
    setWorkspace(current => ({ ...current, filters: { ...current.filters, ...patch } }));
  }, []);

  const updatePreferences = useCallback<ToolkitContextValue["updatePreferences"]>(patch => {
    setPreferences(current => typeof patch === "function" ? patch(current) : { ...current, ...patch });
  }, []);

  const setLocale = useCallback((locale: AppPreferencesV1["locale"]) => {
    setPreferences(current => ({ ...current, locale }));
  }, []);

  const saveCurrentAsPlan = useCallback((requestedName?: string) => {
    const now = new Date().toISOString();
    const current = stateRef.current;
    let number = 1;
    const label = current.preferences.locale === "cs" ? "Plán" : "Plan";
    while (current.savedPlans.some(plan => plan.name === `${label} ${number}`)) number += 1;
    const saved: SavedPlanV2 = {
      id: createId("plan"),
      name: requestedName?.trim().slice(0, 80) || `${label} ${number}`,
      createdAt: now,
      updatedAt: now,
      plan: current.workspace.plan,
    };
    setSavedPlans(plans => [saved, ...plans]);
    setWorkspace(value => ({ ...value, activePlanId: saved.id }));
    return saved;
  }, []);

  const loadSavedPlan = useCallback((id: string) => {
    const saved = stateRef.current.savedPlans.find(plan => plan.id === id);
    if (!saved) return false;
    setWorkspace(current => ({ ...current, plan: saved.plan, activePlanId: saved.id }));
    return true;
  }, []);

  const duplicateSavedPlan = useCallback((id: string) => {
    const source = stateRef.current.savedPlans.find(plan => plan.id === id);
    if (!source) return null;
    const now = new Date().toISOString();
    const duplicate: SavedPlanV2 = {
      ...source,
      id: createId("plan"),
      name: `${source.name} ${stateRef.current.preferences.locale === "cs" ? "– kopie" : "– copy"}`.slice(0, 80),
      createdAt: now,
      updatedAt: now,
    };
    setSavedPlans(plans => [duplicate, ...plans]);
    return duplicate;
  }, []);

  const renameSavedPlan = useCallback((id: string, name: string) => {
    const safeName = name.trim().slice(0, 80) || (stateRef.current.preferences.locale === "cs" ? "Plán" : "Plan");
    setSavedPlans(plans => plans.map(plan => plan.id === id ? { ...plan, name: safeName, updatedAt: new Date().toISOString() } : plan));
  }, []);

  const deleteSavedPlan = useCallback((id: string) => {
    setSavedPlans(plans => plans.filter(plan => plan.id !== id));
    setWorkspace(current => current.activePlanId === id ? { ...current, activePlanId: null } : current);
    setPreferences(current => ({ ...current, comparePlanIds: current.comparePlanIds.filter(planId => planId !== id) }));
  }, []);

  const resetDraft = useCallback(() => {
    setWorkspace(current => ({ ...current, plan: createDefaultPlanState(), activePlanId: null }));
  }, []);

  const exportCurrentPlan = useCallback(() => {
    const current = stateRef.current.workspace.plan;
    return createPlanExport(current, calculatePlanComparisonTotals(current));
  }, []);

  const importPlanText = useCallback((text: string) => {
    const normalized = normalizePlanExport(parseJsonText(text));
    if (!normalized) return false;
    setWorkspace(current => ({ ...current, plan: normalized.plan, activePlanId: null }));
    return true;
  }, []);

  const exportBackup = useCallback(() => createAppBackup({
    workspace: stateRef.current.workspace,
    plans: stateRef.current.savedPlans,
    preferences: stateRef.current.preferences,
  }), []);

  const restoreBackupText = useCallback((text: string) => {
    const normalized = normalizeAppBackup(parseJsonText(text));
    if (!normalized) return false;
    // Replacement occurs only after full validation; callers own confirmation UI.
    setWorkspace(normalized.workspace);
    setSavedPlans(normalized.plans);
    setPreferences(normalized.preferences);
    return true;
  }, []);

  useEffect(() => {
    if (!hydrated || !workspace.activePlanId) return;
    setSavedPlans(plans => {
      const current = plans.find(plan => plan.id === workspace.activePlanId);
      if (!current || plansHaveSameValues(current.plan, workspace.plan)) return plans;
      return plans.map(plan => plan.id === workspace.activePlanId
        ? { ...plan, plan: workspace.plan, updatedAt: new Date().toISOString() }
        : plan);
    });
  }, [hydrated, workspace.activePlanId, workspace.plan]);

  const metrics = useMemo(() => calculatePlanMetrics(workspace.plan), [workspace.plan]);
  const value = useMemo<ToolkitContextValue>(() => ({
    hydrated,
    storageStatus,
    workspace,
    plan: workspace.plan,
    metrics,
    savedPlans,
    preferences,
    locale: preferences.locale,
    rates,
    rateDate,
    ratesAreLive,
    modelStats,
    modelStatsAreLive,
    updatePlan,
    replacePlan,
    updatePlannerFilters,
    updatePreferences,
    setLocale,
    saveCurrentAsPlan,
    loadSavedPlan,
    duplicateSavedPlan,
    renameSavedPlan,
    deleteSavedPlan,
    resetDraft,
    exportCurrentPlan,
    importPlanText,
    exportBackup,
    restoreBackupText,
    refreshFromStorage,
  }), [
    hydrated, storageStatus, workspace, metrics, savedPlans, preferences, rates, rateDate, ratesAreLive,
    modelStats, modelStatsAreLive, updatePlan, replacePlan, updatePlannerFilters, updatePreferences,
    setLocale, saveCurrentAsPlan, loadSavedPlan, duplicateSavedPlan, renameSavedPlan, deleteSavedPlan,
    resetDraft, exportCurrentPlan, importPlanText, exportBackup, restoreBackupText, refreshFromStorage,
  ]);

  return <ToolkitContext.Provider value={value}>{children}</ToolkitContext.Provider>;
}

export function useToolkit() {
  const context = useContext(ToolkitContext);
  if (!context) throw new Error("useToolkit must be used inside ToolkitProvider");
  return context;
}
