"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useToolkit } from "../../components/toolkit-provider";
import { calculatePlanMetrics } from "../../lib/calculations";
import { createPlanExport } from "../../lib/storage";
import { saveJsonDocument } from "../../lib/platform";
import { gpuDatabase } from "../gpu-database";
import { currencies, modelProfiles, optimizationOptions, softwareOptions } from "../planner-data";
import type { Currency, SavedPlanV2 } from "../../lib/toolkit-types";

const copy = {
  en: {
    eyebrow: "SIDE-BY-SIDE DECISIONS", title: "Compare named plans.", intro: "Choose two to four saved alternatives. Unknown purchase prices remain explicit and never become zero-cost hardware.",
    choose: "Choose plans", selected: "selected", need: "Select at least two named plans to compare.", empty: "No named plans exist yet.", planner: "Open planner",
    comparisonCurrency: "Comparison currency", plan: "Metric", model: "Model", quant: "Quantization", context: "Context", runtime: "Runtime", gpus: "GPUs",
    memory: "Usable / required VRAM", fit: "Fit", performance: "Performance index", purchase: "Purchase subtotal", power: "Estimated / max power", energy: "Annual energy", energyCost: "Annual energy cost", budget: "Budget delta", system: "System Check", actions: "Actions",
    single: "single GPU", pool: "pooled", insufficient: "insufficient", unknown: "unknown", unknownItems: "unknown item(s)", remaining: "remaining", over: "over", pass: "pass", fail: "fail", review: "review",
    load: "Load", duplicate: "Duplicate", export: "Export", remove: "Remove", compareHint: "Selection is stored locally and remains after reload.",
  },
  cs: {
    eyebrow: "ROZHODOVÁNÍ VEDLE SEBE", title: "Porovnejte pojmenované plány.", intro: "Vyberte dvě až čtyři uložené varianty. Neznámé nákupní ceny zůstávají viditelné a nikdy se nezmění na nulovou cenu.",
    choose: "Vybrat plány", selected: "vybráno", need: "Pro porovnání vyberte alespoň dva pojmenované plány.", empty: "Zatím neexistují pojmenované plány.", planner: "Otevřít plánovač",
    comparisonCurrency: "Měna porovnání", plan: "Metrika", model: "Model", quant: "Kvantizace", context: "Kontext", runtime: "Runtime", gpus: "GPU",
    memory: "Použitelná / požadovaná VRAM", fit: "Paměť", performance: "Index výkonu", purchase: "Mezisoučet nákupu", power: "Odhad / maximum příkonu", energy: "Roční energie", energyCost: "Roční cena energie", budget: "Rozdíl rozpočtu", system: "Kontrola systému", actions: "Akce",
    single: "jedna GPU", pool: "sdílená", insufficient: "nedostatečná", unknown: "neznámé", unknownItems: "neznámých položek", remaining: "zbývá", over: "přes rozpočet", pass: "vyhovuje", fail: "nevyhovuje", review: "ověřit",
    load: "Načíst", duplicate: "Duplikovat", export: "Exportovat", remove: "Odebrat", compareHint: "Výběr se ukládá lokálně a zůstane po obnovení stránky.",
  },
};

const quantLabels: Record<number, string> = { 0.56: "Q4", 0.69: "Q5", 1.06: "Q8", 2: "FP16" };

export default function ComparePage() {
  const { locale, savedPlans, preferences, updatePreferences, rates, loadSavedPlan, duplicateSavedPlan } = useToolkit();
  const t = copy[locale];
  const selectedPlans = preferences.comparePlanIds.flatMap(id => {
    const saved = savedPlans.find(item => item.id === id);
    return saved ? [saved] : [];
  });
  const compared = useMemo(() => selectedPlans.map(saved => ({ saved, metrics: calculatePlanMetrics(saved.plan) })), [selectedPlans]);
  const comparisonCurrency = preferences.comparisonCurrency;
  const formatter = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-US", { style: "currency", currency: comparisonCurrency, maximumFractionDigits: comparisonCurrency === "CZK" ? 0 : 2 });
  const number = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-US", { maximumFractionDigits: 1 });
  const money = (czk: number) => formatter.format(czk * rates[comparisonCurrency]);

  const toggle = (id: string) => {
    const current = preferences.comparePlanIds;
    const next = current.includes(id) ? current.filter(value => value !== id) : [...current, id].slice(-4);
    updatePreferences({ comparePlanIds: next });
  };
  const systemStatus = (saved: SavedPlanV2) => {
    const metrics = calculatePlanMetrics(saved.plan);
    const checks = Object.values(metrics.systemRequirements);
    const selectedGpus = saved.plan.selected.flatMap(id => {
      const gpu = gpuDatabase.find(item => item.id === id);
      return gpu ? [gpu] : [];
    });
    const mixedVendors = new Set(selectedGpus.map(gpu => gpu.vendor)).size > 1;
    const unsupportedWindowsRuntime = saved.plan.hostEnvironmentId === "windowsDesktop"
      && (saved.plan.softwareId === "vllm" || saved.plan.softwareId === "sglang");
    if (selectedGpus.length === 0 || metrics.compatibility.status === "unknown") return t.unknown;
    if (checks.some(check => check.status === "fail")) return t.fail;
    if (mixedVendors || unsupportedWindowsRuntime || metrics.compatibility.status === "unsupported") return t.fail;
    if (metrics.compatibility.status === "experimental"
      || optimizationOptions.find(item => item.id === saved.plan.optimizationId)?.experimental) return t.review;
    if (checks.some(check => check.status === "unknown")) return t.unknown;
    return t.pass;
  };
  const cells = (render: (saved: SavedPlanV2, metrics: ReturnType<typeof calculatePlanMetrics>) => React.ReactNode) => compared.map(({ saved, metrics }) => <td key={saved.id}>{render(saved, metrics)}</td>);

  return (
    <main className="toolkitPage comparePage">
      <section className="subappHero"><span className="eyebrow">{t.eyebrow}</span><h1>{t.title}</h1><p>{t.intro}</p></section>
      <section className="toolkitCard selectionPanel">
        <div className="sectionHeading"><div><span>01</span><h2>{t.choose}</h2></div><b>{selectedPlans.length}/4 {t.selected}</b></div>
        {savedPlans.length ? <div className="planSelectorGrid">{savedPlans.map(saved => <label key={saved.id} className={preferences.comparePlanIds.includes(saved.id) ? "selected" : ""}><input type="checkbox" checked={preferences.comparePlanIds.includes(saved.id)} disabled={!preferences.comparePlanIds.includes(saved.id) && preferences.comparePlanIds.length >= 4} onChange={() => toggle(saved.id)} /><span><b>{saved.name}</b><small>{modelProfiles.find(model => model.id === saved.plan.modelId)?.name ?? saved.plan.modelId} · {saved.plan.selected.length} GPU</small></span></label>)}</div> : <p className="emptyState">{t.empty} <Link href="/planner">{t.planner} →</Link></p>}
        <p className="panelNote">{t.compareHint}</p>
      </section>

      <div className="compareToolbar"><label>{t.comparisonCurrency}<select value={comparisonCurrency} onChange={event => updatePreferences({ comparisonCurrency: event.target.value as Currency })}>{currencies.map(currency => <option key={currency}>{currency}</option>)}</select></label></div>

      {selectedPlans.length < 2 ? <section className="emptyCompare"><strong>2–4</strong><p>{t.need}</p></section> : <section className="comparisonTableWrap" aria-label={t.title}><table className="planComparisonTable"><thead><tr><th>{t.plan}</th>{selectedPlans.map(saved => <th key={saved.id}>{saved.name}</th>)}</tr></thead><tbody>
        <tr><th>{t.model}</th>{cells(saved => modelProfiles.find(model => model.id === saved.plan.modelId)?.name ?? saved.plan.modelId)}</tr>
        <tr><th>{t.quant}</th>{cells(saved => quantLabels[saved.plan.quant])}</tr>
        <tr><th>{t.context}</th>{cells(saved => `${saved.plan.contextK}K`)}</tr>
        <tr><th>{t.runtime}</th>{cells(saved => `${softwareOptions.find(item => item.id === saved.plan.softwareId)?.name ?? saved.plan.softwareId} · ${optimizationOptions.find(item => item.id === saved.plan.optimizationId)?.name[locale] ?? saved.plan.optimizationId}`)}</tr>
        <tr><th>{t.gpus}</th>{cells(saved => saved.plan.selected.length ? <ul className="compactList">{saved.plan.selected.map((id, index) => <li key={`${id}-${index}`}>{gpuDatabase.find(gpu => gpu.id === id)?.name ?? id}</li>)}</ul> : "—")}</tr>
        <tr><th>{t.memory}</th>{cells((_, metrics) => `${number.format(metrics.usableVramGb)} / ${number.format(metrics.requiredVramGb)} GB`)}</tr>
        <tr><th>{t.fit}</th>{cells((_, metrics) => <span className={metrics.fitsGpuPool ? "good" : "bad"}>{metrics.fitsSingleGpu ? t.single : metrics.fitsGpuPool ? t.pool : t.insufficient}</span>)}</tr>
        <tr><th>{t.performance}</th>{cells((_, metrics) => number.format(metrics.effectiveScore))}</tr>
        <tr><th>{t.purchase}</th>{cells((_, metrics) => <span>{money(metrics.purchaseCzk)}{metrics.unknownPriceCount ? <small className="unknownPrice"> + {metrics.unknownPriceCount} {t.unknownItems}</small> : null}</span>)}</tr>
        <tr><th>{t.power}</th>{cells((_, metrics) => `≈ ${metrics.estimatedGpuWatts} / ${metrics.maxGpuWatts} W`)}</tr>
        <tr><th>{t.energy}</th>{cells((_, metrics) => `${number.format(metrics.annualEnergyKwh)} kWh`)}</tr>
        <tr><th>{t.energyCost}</th>{cells((_, metrics) => money(metrics.annualEnergyCostCzk))}</tr>
        <tr><th>{t.budget}</th>{cells((saved, metrics) => metrics.unknownPriceCount > 0
          ? <span className="unknownPrice">{t.unknown} · {metrics.unknownPriceCount} {t.unknownItems}</span>
          : metrics.purchaseCzk <= saved.plan.budget ? `${money(saved.plan.budget - metrics.purchaseCzk)} ${t.remaining}` : `${money(metrics.purchaseCzk - saved.plan.budget)} ${t.over}`)}</tr>
        <tr><th>{t.system}</th>{cells(saved => systemStatus(saved))}</tr>
        <tr><th>{t.actions}</th>{cells(saved => <div className="compareActions"><Link href="/planner" onClick={() => loadSavedPlan(saved.id)}>{t.load}</Link><button type="button" onClick={() => duplicateSavedPlan(saved.id)}>{t.duplicate}</button><button type="button" onClick={() => void saveJsonDocument(`${saved.name.replace(/[^A-Za-z0-9_-]+/g, "-") || "plan"}.json`, createPlanExport(saved.plan))}>{t.export}</button><button type="button" onClick={() => toggle(saved.id)}>{t.remove}</button></div>)}</tr>
      </tbody></table></section>}
    </main>
  );
}
