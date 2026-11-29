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
  isRecord,
  loadPersistedToolkitState,
  normalizeAppBackup,
  normalizePlanExport,
  savePersistedToolkitState,
  STORAGE_KEYS,
  type PersistedToolkitState,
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
  liveRateCurrencies: readonly Currency[];
  modelStats: Record<string, { downloads: number; lastModified: string }>;
  modelStatsStatus: "live" | "partial" | "fallback";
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
  restoreBackup: (backup: AppBackupV1) => boolean;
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

function writeWorkspace(state: PersistedToolkitState): boolean {
  try {
    return savePersistedToolkitState(window.localStorage, state);
  } catch {
    return false;
  }
}

export function ToolkitProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedToolkitState>(() => ({
    workspace: defaultWorkspace(),
    plans: [],
    preferences: createDefaultPreferences(),
  }));
  const { workspace, plans: savedPlans, preferences } = state;
  const [hydrated, setHydrated] = useState(false);
  const [storageStatus, setStorageStatus] = useState<ToolkitStorageStatus>("loading");
  const [{ rates, rateDate, liveRateCurrencies }, setExchangeRates] = useState({
    rates: fallbackRates,
    rateDate: fallbackRateDate,
    liveRateCurrencies: [] as Currency[],
  });
  const [modelStats, setModelStats] = useState<Record<string, { downloads: number; lastModified: string }>>({});
  const [modelStatsStatus, setModelStatsStatus] = useState<ToolkitContextValue["modelStatsStatus"]>("fallback");
  const stateRef = useRef(state);
  const hasUnsavedChanges = useRef(false);
  const allowWrites = useRef(false);

  const publishState = useCallback((next: PersistedToolkitState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const refreshFromStorage = useCallback((migrate: boolean) => {
    try {
      const storage = window.localStorage;
      const loaded = loadPersistedToolkitState(storage);
      allowWrites.current = true;
      const stored = !migrate || storage.getItem(STORAGE_KEYS.snapshot) !== null || savePersistedToolkitState(storage, loaded);
      publishState(loaded);
      setStorageStatus(stored ? "saved" : "unavailable");
    } catch {
      allowWrites.current = false;
      setStorageStatus("unavailable");
    } finally {
      setHydrated(true);
    }
  }, [publishState]);

  useEffect(() => {
    refreshFromStorage(true);
  }, [refreshFromStorage]);

  const applyChanges = useCallback((change: (current: PersistedToolkitState) => PersistedToolkitState) => {
    const next = change(stateRef.current);
    const stored = allowWrites.current && writeWorkspace(next);
    hasUnsavedChanges.current = !stored;
    publishState(next);
    setStorageStatus(stored ? "saved" : "unavailable");
  }, [publishState]);

  useEffect(() => {
    document.documentElement.lang = preferences.locale;
  }, [preferences.locale]);

  useEffect(() => {
    const syncOtherTab = (event: StorageEvent) => {
      if (!hasUnsavedChanges.current && (event.key === null || event.key === STORAGE_KEYS.snapshot)) {
        refreshFromStorage(false);
      }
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
      .then((payload: unknown) => {
        if (controller.signal.aborted || !isRecord(payload) || !isRecord(payload.rates)
          || typeof payload.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(payload.date)
          || !Number.isFinite(Date.parse(payload.date))
          || new Date(payload.date).toISOString().slice(0, 10) !== payload.date) return;
        const next = { ...fallbackRates };
        const liveCurrencies: Currency[] = [];
        for (const currency of currencies) {
          const value = payload.rates[currency];
          if (currency !== "CZK" && typeof value === "number" && Number.isFinite(value) && value > 0) {
            next[currency] = value;
            liveCurrencies.push(currency);
          }
        }
        if (liveCurrencies.length) {
          setExchangeRates({ rates: next, rateDate: payload.date, liveRateCurrencies: liveCurrencies });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const ids = [...new Set(modelProfiles.map(model => model.popularityId).filter(Boolean))];
    Promise.allSettled(ids.map(async id => {
      const safePath = id.split("/").map(segment => encodeURIComponent(segment)).join("/");
      const response = await fetch(`https://huggingface.co/api/models/${safePath}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Model metadata request failed");
      const payload = await response.json() as { downloads?: unknown; lastModified?: unknown };
      if (typeof payload?.downloads !== "number" || !Number.isFinite(payload.downloads) || payload.downloads < 0) {
        throw new Error("Invalid download count");
      }
      return [id, {
        downloads: payload.downloads,
        lastModified: typeof payload.lastModified === "string" ? payload.lastModified : "",
      }] as const;
    }))
      .then(results => {
        if (controller.signal.aborted) return;
        const entries = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
        setModelStats(Object.fromEntries(entries));
        setModelStatsStatus(entries.length === 0 ? "fallback" : entries.length === ids.length ? "live" : "partial");
      });
    return () => controller.abort();
  }, []);

  const updatePlan = useCallback<ToolkitContextValue["updatePlan"]>(patch => {
    applyChanges(current => {
      const { workspace, plans } = current;
      const plan = typeof patch === "function" ? patch(workspace.plan) : { ...workspace.plan, ...patch };
      if (plansHaveSameValues(workspace.plan, plan)) return current;
      return {
        ...current,
        workspace: { ...workspace, plan },
        plans: workspace.activePlanId
          ? plans.map(saved => saved.id === workspace.activePlanId ? { ...saved, plan, updatedAt: new Date().toISOString() } : saved)
          : plans,
      };
    });
  }, [applyChanges]);

  const replacePlan = useCallback((plan: PlanStateV2, activePlanId: string | null = null) => {
    applyChanges(current => ({ ...current, workspace: { ...current.workspace, plan, activePlanId } }));
  }, [applyChanges]);

  const updatePlannerFilters = useCallback((patch: Partial<PlannerFiltersV1>) => {
    applyChanges(current => ({
      ...current,
      workspace: { ...current.workspace, filters: { ...current.workspace.filters, ...patch } },
    }));
  }, [applyChanges]);

  const updatePreferences = useCallback<ToolkitContextValue["updatePreferences"]>(patch => {
    applyChanges(current => ({
      ...current,
      preferences: typeof patch === "function" ? patch(current.preferences) : { ...current.preferences, ...patch },
    }));
  }, [applyChanges]);

  const setLocale = useCallback((locale: AppPreferencesV1["locale"]) => {
    updatePreferences({ locale });
  }, [updatePreferences]);

  const saveCurrentAsPlan = useCallback((requestedName?: string) => {
    const now = new Date().toISOString();
    const current = stateRef.current;
    let number = 1;
    const label = current.preferences.locale === "cs" ? "Plán" : "Plan";
    while (current.plans.some(plan => plan.name === `${label} ${number}`)) number += 1;
    const saved: SavedPlanV2 = {
      id: createId("plan"),
      name: requestedName?.trim().slice(0, 80) || `${label} ${number}`,
      createdAt: now,
      updatedAt: now,
      plan: current.workspace.plan,
    };
    applyChanges(value => ({
      ...value,
      plans: [saved, ...value.plans],
      workspace: { ...value.workspace, activePlanId: saved.id },
    }));
    return saved;
  }, [applyChanges]);

  const loadSavedPlan = useCallback((id: string) => {
    const saved = stateRef.current.plans.find(plan => plan.id === id);
    if (!saved) return false;
    replacePlan(saved.plan, saved.id);
    return true;
  }, [replacePlan]);

  const duplicateSavedPlan = useCallback((id: string) => {
    const source = stateRef.current.plans.find(plan => plan.id === id);
    if (!source) return null;
    const now = new Date().toISOString();
    const duplicate: SavedPlanV2 = {
      ...source,
      id: createId("plan"),
      name: `${source.name} ${stateRef.current.preferences.locale === "cs" ? "– kopie" : "– copy"}`.slice(0, 80),
      createdAt: now,
      updatedAt: now,
    };
    applyChanges(current => ({ ...current, plans: [duplicate, ...current.plans] }));
    return duplicate;
  }, [applyChanges]);

  const renameSavedPlan = useCallback((id: string, name: string) => {
    const safeName = name.trim().slice(0, 80) || (stateRef.current.preferences.locale === "cs" ? "Plán" : "Plan");
    applyChanges(current => ({
      ...current,
      plans: current.plans.map(plan => plan.id === id ? { ...plan, name: safeName, updatedAt: new Date().toISOString() } : plan),
    }));
  }, [applyChanges]);

  const deleteSavedPlan = useCallback((id: string) => {
    applyChanges(({ workspace, plans, preferences }) => ({
      workspace: workspace.activePlanId === id ? { ...workspace, activePlanId: null } : workspace,
      plans: plans.filter(plan => plan.id !== id),
      preferences: { ...preferences, comparePlanIds: preferences.comparePlanIds.filter(planId => planId !== id) },
    }));
  }, [applyChanges]);

  const resetDraft = useCallback(() => {
    replacePlan(createDefaultPlanState());
  }, [replacePlan]);

  const exportCurrentPlan = useCallback(() => {
    const current = stateRef.current.workspace.plan;
    return createPlanExport(current, calculatePlanComparisonTotals(current));
  }, []);

  const importPlanText = useCallback((text: string) => {
    const normalized = normalizePlanExport(parseJsonText(text));
    if (!normalized) return false;
    replacePlan(normalized.plan);
    return true;
  }, [replacePlan]);

  const exportBackup = useCallback(() => createAppBackup(stateRef.current), []);

  const restoreBackup = useCallback((backup: AppBackupV1) => {
    const validated = normalizeAppBackup(backup);
    if (!validated || !writeWorkspace(validated)) return false;
    const { workspace, plans, preferences } = validated;
    allowWrites.current = true;
    hasUnsavedChanges.current = false;
    publishState({ workspace, plans, preferences });
    setStorageStatus("saved");
    return true;
  }, [publishState]);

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
    liveRateCurrencies,
    modelStats,
    modelStatsStatus,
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
    restoreBackup,
  }), [
    hydrated, storageStatus, workspace, metrics, savedPlans, preferences, rates, rateDate, liveRateCurrencies,
    modelStats, modelStatsStatus, updatePlan, replacePlan, updatePlannerFilters, updatePreferences,
    setLocale, saveCurrentAsPlan, loadSavedPlan, duplicateSavedPlan, renameSavedPlan, deleteSavedPlan,
    resetDraft, exportCurrentPlan, importPlanText, exportBackup, restoreBackup,
  ]);

  return <ToolkitContext.Provider value={value}>{children}</ToolkitContext.Provider>;
}

export function useToolkit() {
  const context = useContext(ToolkitContext);
  if (!context) throw new Error("useToolkit must be used inside ToolkitProvider");
  return context;
}
