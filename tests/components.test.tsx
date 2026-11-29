import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/app-shell";
import { ToolkitProvider, useToolkit } from "../components/toolkit-provider";
import ResourcesPage from "../app/resources/page";
import { fallbackRates } from "../app/planner-data";
import DashboardPage from "../app/page";
import ComparePage from "../app/compare/page";
import GpuCatalogPage from "../app/catalog/gpus/page";
import ModelCatalogPage from "../app/catalog/models/page";
import DeployPage from "../app/tools/deploy/page";
import {
  createAppBackup,
  createDefaultPlanState,
  createDefaultPreferences,
  loadPersistedToolkitState,
  savePersistedToolkitState,
} from "../lib/storage";
import type { SavedPlanV2, WorkspaceV2 } from "../lib/toolkit-types";

const navigation = vi.hoisted(() => ({ pathname: "/catalog/gpus", push: vi.fn() }));
const nativeDialog = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock("@tauri-apps/plugin-dialog", () => nativeDialog);

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: navigation.push }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a>,
}));

function ContextProbe() {
  const { hydrated, storageStatus, locale, setLocale, plan, updatePlan, exportBackup, restoreBackup } = useToolkit();
  return <div>
    <output>{hydrated ? "hydrated" : "loading"}:{storageStatus}</output>
    <output>{locale}:{plan.modelId}:{plan.selected.length}</output>
    <button onClick={() => setLocale(locale === "en" ? "cs" : "en")}>locale</button>
    <button onClick={() => updatePlan({ selected: ["3090"] })}>gpu</button>
    <button onClick={() => {
      const current = exportBackup();
      restoreBackup(createAppBackup({
        ...current,
        workspace: { ...current.workspace, plan: { ...current.workspace.plan, modelId: "phi-4" } },
        preferences: { ...current.preferences, locale: "cs" },
      }));
    }}>restore</button>
  </div>;
}

function FeedProbe() {
  const { rates, rateDate, liveRateCurrencies, modelStats, modelStatsStatus } = useToolkit();
  return <output>{[rates.EUR, rates.USD, rateDate, liveRateCurrencies.join(","), modelStatsStatus, modelStats["Qwen/Qwen3-8B"]?.downloads].join("|")}</output>;
}

function seedToolkit(options: {
  plan?: ReturnType<typeof createDefaultPlanState>;
  plans?: SavedPlanV2[];
  activePlanId?: string | null;
  preferences?: ReturnType<typeof createDefaultPreferences>;
} = {}) {
  const plan = options.plan ?? createDefaultPlanState();
  const workspace: WorkspaceV2 = {
    schemaVersion: 2,
    plan,
    filters: { gpuQuery: "", gpuVendor: "all", gpuSegment: "all", gpuMinVram: 0 },
    activePlanId: options.activePlanId ?? null,
  };
  savePersistedToolkitState(window.localStorage, {
    workspace,
    plans: options.plans ?? [],
    preferences: options.preferences ?? createDefaultPreferences(),
  });
}

function savedPlan(id: string, name: string, plan = createDefaultPlanState()): SavedPlanV2 {
  return { id, name, createdAt: "2026-08-01T10:00:00.000Z", updatedAt: "2026-08-02T10:00:00.000Z", plan };
}

describe("shared application state and shell", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    navigation.pathname = "/catalog/gpus";
    navigation.push.mockReset();
  });

  it("hydrates neutral English defaults and autosaves every setting", async () => {
    render(<ToolkitProvider><ContextProbe /></ToolkitProvider>);
    await waitFor(() => expect(screen.getByText("hydrated:saved")).toBeInTheDocument());
    expect(screen.getByText("en:qwen3-8b:0")).toBeInTheDocument();
    fireEvent.click(screen.getByText("locale"));
    fireEvent.click(screen.getByText("gpu"));
    const stored = loadPersistedToolkitState(window.localStorage);
    expect(stored.preferences.locale).toBe("cs");
    expect(stored.workspace.plan.selected).toEqual(["3090"]);
  });

  it("leaves the visible workspace untouched until a backup can be saved", async () => {
    render(<ToolkitProvider><ContextProbe /></ToolkitProvider>);
    await screen.findByText("hydrated:saved");
    const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    });
    try {
      fireEvent.click(screen.getByText("restore"));
      expect(screen.getByText("en:qwen3-8b:0")).toBeInTheDocument();
      expect(loadPersistedToolkitState(window.localStorage).workspace.plan.modelId).toBe("qwen3-8b");
    } finally {
      writes.mockRestore();
    }
    fireEvent.click(screen.getByText("restore"));
    expect(await screen.findByText("cs:phi-4:0")).toBeInTheDocument();
    expect(loadPersistedToolkitState(window.localStorage).workspace.plan.modelId).toBe("phi-4");
  });

  it("waits for explicit native confirmation before resetting a draft", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    nativeDialog.confirm.mockReset();
    seedToolkit({ plan: { ...createDefaultPlanState(), modelId: "phi-4" } });
    try {
      render(<ToolkitProvider><AppShell><DashboardPage /></AppShell></ToolkitProvider>);
      await screen.findByText("All changes saved");
      const reset = screen.getByRole("button", { name: "New draft" });
      const model = () => loadPersistedToolkitState(window.localStorage).workspace.plan.modelId;

      let answer!: (confirmed: boolean) => void;
      nativeDialog.confirm.mockReturnValueOnce(new Promise<boolean>(resolve => { answer = resolve; }));
      fireEvent.click(reset);
      await waitFor(() => expect(nativeDialog.confirm).toHaveBeenCalledTimes(1));
      expect(model()).toBe("phi-4");
      await act(async () => answer(false));
      expect(model()).toBe("phi-4");

      nativeDialog.confirm.mockRejectedValueOnce(new Error("Dialog unavailable"));
      await act(async () => { fireEvent.click(reset); });
      expect(model()).toBe("phi-4");

      nativeDialog.confirm.mockResolvedValueOnce(true);
      fireEvent.click(reset);
      await waitFor(() => expect(model()).toBe("qwen3-8b"));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("marks the active route and exposes accessible mobile navigation", async () => {
    render(<ToolkitProvider><AppShell><div>route content</div></AppShell></ToolkitProvider>);
    await waitFor(() => expect(screen.getByText("All changes saved")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "GPUs" })).toHaveAttribute("aria-current", "page");
    const menu = screen.getByRole("button", { name: "Open navigation" });
    expect(menu).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");
  });

  it("closes the persistent plan drawer after route navigation", async () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090"] };
    seedToolkit({ plan, plans: [savedPlan("plan-a", "Compare me", plan)] });
    const shell = <ToolkitProvider><AppShell><div>route content</div></AppShell></ToolkitProvider>;
    const { rerender } = render(shell);
    await waitFor(() => expect(screen.getByText("All changes saved")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^Plans/ }));
    expect(screen.getByRole("heading", { name: "Plan library" })).toBeInTheDocument();
    navigation.pathname = "/compare";
    rerender(<ToolkitProvider><AppShell><div>comparison content</div></AppShell></ToolkitProvider>);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Plan library" })).not.toBeInTheDocument());
  });

  it("switches all shared header copy to Czech", async () => {
    render(<ToolkitProvider><AppShell><div /></AppShell></ToolkitProvider>);
    await waitFor(() => expect(screen.getByText("All changes saved")).toBeInTheDocument());
    fireEvent.click(screen.getByTitle("Přepnout do češtiny"));
    expect(await screen.findByRole("link", { name: "Přehled" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("cs");
  });

  it("does not rewrite an unchanged active named plan during hydration", async () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090"] };
    seedToolkit({ plan, plans: [savedPlan("plan-a", "Stable timestamp", plan)], activePlanId: "plan-a" });
    render(<ToolkitProvider><ContextProbe /></ToolkitProvider>);
    await screen.findByText("hydrated:saved");
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(loadPersistedToolkitState(window.localStorage).plans[0].updatedAt).toBe("2026-08-02T10:00:00.000Z");
  });

  it("keeps valid live feed entries alongside bundled values for failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("https://api.frankfurter.dev/")) {
        return { ok: true, json: async () => ({ date: "2026-11-27", rates: { EUR: 0.04, USD: -1 } }) };
      }
      if (url.endsWith("/Qwen/Qwen3-8B")) {
        return { ok: true, json: async () => ({ downloads: 50 }) };
      }
      return { ok: false };
    }));
    render(<ToolkitProvider><FeedProbe /></ToolkitProvider>);
    expect(await screen.findByText(`0.04|${fallbackRates.USD}|2026-11-27|EUR|partial|50`)).toBeInTheDocument();
  });
});

describe("dashboard, comparison, and catalogs", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    navigation.push.mockReset();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("resets only the current draft and retains named plans", async () => {
    const plan = { ...createDefaultPlanState(), selected: ["3090"] };
    seedToolkit({ plan, plans: [savedPlan("plan-a", "Keep me", plan)] });
    render(<ToolkitProvider><DashboardPage /></ToolkitProvider>);
    await screen.findByRole("heading", { name: /Plan the machine/ });
    fireEvent.click(screen.getByRole("button", { name: "New draft" }));
    await waitFor(() => expect(loadPersistedToolkitState(window.localStorage).workspace.plan.selected).toEqual([]));
    expect(loadPersistedToolkitState(window.localStorage).plans).toHaveLength(1);
  });

  it("persists comparison currency without editing the active plan", async () => {
    const planA = { ...createDefaultPlanState(), selected: ["3090"], currency: "CZK" as const };
    const planB = { ...createDefaultPlanState(), selected: ["nvidia-geforce-rtx-3090-ti"], currency: "USD" as const };
    const preferences = createDefaultPreferences();
    preferences.comparePlanIds = ["plan-a", "plan-b"];
    seedToolkit({ plan: planA, plans: [savedPlan("plan-a", "A", planA), savedPlan("plan-b", "B", planB)], activePlanId: "plan-a", preferences });
    render(<ToolkitProvider><ComparePage /></ToolkitProvider>);
    const currency = await screen.findByRole("combobox", { name: /Comparison currency/ });
    fireEvent.change(currency, { target: { value: "EUR" } });
    await waitFor(() => expect(loadPersistedToolkitState(window.localStorage).preferences.comparisonCurrency).toBe("EUR"));
    expect(loadPersistedToolkitState(window.localStorage).workspace.plan.currency).toBe("CZK");
    expect(screen.getAllByText(/unknown item/).length).toBeGreaterThanOrEqual(1);
  });

  it("shows a persisted side-by-side GPU comparison and appends hardware to the planner", async () => {
    const preferences = createDefaultPreferences();
    preferences.gpuCatalogFilters.query = "GeForce RTX 3090";
    seedToolkit({ preferences });
    render(<ToolkitProvider><GpuCatalogPage /></ToolkitProvider>);
    const heading = await screen.findByRole("heading", { name: "GeForce RTX 3090" });
    const card = heading.closest("article")!;
    fireEvent.click(within(card).getByRole("button", { name: "Compare" }));
    expect(await screen.findByRole("table")).toHaveTextContent("Bandwidth");
    expect(screen.getByRole("table")).toHaveTextContent("350 W");
    fireEvent.click(within(card).getByRole("button", { name: "Add to planner" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/planner"));
    expect(loadPersistedToolkitState(window.localStorage).workspace.plan.selected).toContain("3090");
  });

  it("uses a model catalog entry in the current planner draft", async () => {
    const preferences = createDefaultPreferences();
    preferences.modelCatalogFilters.query = "Qwen3 32B";
    seedToolkit({ preferences });
    render(<ToolkitProvider><ModelCatalogPage /></ToolkitProvider>);
    const heading = await screen.findByRole("heading", { name: "Qwen3 32B" });
    fireEvent.click(within(heading.closest("article")!).getByRole("button", { name: "Use in planner" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/planner"));
    expect(loadPersistedToolkitState(window.localStorage).workspace.plan.modelId).toBe("qwen3-32b");
  });
});

describe("resources", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  });

  it("filters the bundled catalog and persists favorites in shared preferences", async () => {
    render(<ToolkitProvider><ResourcesPage /></ToolkitProvider>);
    await screen.findByText(/Build a better local-AI stack/);
    const search = screen.getByPlaceholderText(/Search by app/);
    fireEvent.change(search, { target: { value: "llama.cpp" } });
    expect(screen.getByRole("heading", { name: "llama.cpp" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /LM Studio/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add to favorites: llama.cpp" }));
    await waitFor(() => {
      const stored = loadPersistedToolkitState(window.localStorage).preferences;
      expect(stored.favoriteResourceIds).toContain("llama-cpp");
      expect(stored.resourceFilters.query).toBe("llama.cpp");
    });
  });
});

describe("deployment route", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  });

  it("derives tensor parallelism from the selected GPU count", async () => {
    const plan = {
      ...createDefaultPlanState(),
      selected: ["3090", "nvidia-geforce-rtx-3090-ti"],
      softwareId: "vllm" as const,
      optimizationId: "none" as const,
    };
    seedToolkit({ plan });
    render(<ToolkitProvider><DeployPage /></ToolkitProvider>);
    const tensorParallel = await screen.findByRole("spinbutton", { name: "Tensor parallelism" });
    expect(tensorParallel).toHaveValue(2);
    expect(tensorParallel).toHaveAttribute("readonly");
    expect(document.querySelector(".codePanel code")?.textContent).toMatch(/--tensor-parallel-size\s+\\\s+2/);
  });
});
