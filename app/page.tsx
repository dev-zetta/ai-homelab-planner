"use client";

import Link from "next/link";
import { gpuDatabase, gpuDatabaseMeta, gpuPriceSnapshotDate } from "./gpu-database";
import { currencies, modelProfiles } from "./planner-data";
import { resources } from "./resources/resource-data";
import { createPlanExport } from "../lib/storage";
import { calculatePlanComparisonTotals } from "../lib/calculations";
import { confirmUserAction, saveJsonDocument } from "../lib/platform";
import { useToolkit } from "../components/toolkit-provider";

const copy = {
  en: {
    eyebrow: "LOCAL-FIRST CONTROL CENTER",
    title: "Plan the machine. Keep control.",
    intro: "Resume a draft, inspect feasibility, compare alternatives, and generate deployment recipes without an account or backend.",
    resume: "Resume planner",
    newDraft: "New draft",
    resetConfirm: "Reset the current draft to neutral defaults? Named plans will not be deleted.",
    current: "Current draft",
    model: "Model",
    gpuPool: "GPU pool",
    fit: "Memory fit",
    cost: "Known GPU subtotal",
    ready: "Ready for review",
    review: "Needs attention",
    noGpu: "No GPU selected",
    single: "Fits one GPU",
    sharded: "Fits pooled VRAM",
    noFit: "Does not fit",
    recent: "Recent plans",
    noPlans: "No named plans yet. Save a draft from the planner or header.",
    updated: "Updated",
    load: "Load",
    duplicate: "Duplicate",
    compare: "Compare",
    export: "Export",
    warnings: "Current warnings",
    noWarnings: "No blocking warning in the current estimate.",
    noGpuWarning: "Select at least one GPU before treating this plan as ready.",
    memoryWarning: "The selected GPU pool does not have enough usable VRAM for this model and context.",
    unknownPrice: "One or more GPU prices are unknown and are not counted as zero.",
    incompatible: "The runtime, vendor, or optimization combination needs review.",
    systemUnknown: "System capacity inputs are incomplete; the System Check will report unknown states.",
    systemFailed: "At least one measured system capacity is below the planning requirement.",
    mixedVendors: "Mixed-vendor GPU pools need separate backends and manual validation.",
    unsupportedHost: "The selected runtime is not supported as a native Windows deployment in this toolkit.",
    quick: "Toolkit sections",
    feeds: "Data freshness",
    rates: "Exchange rates",
    popularity: "Model popularity",
    catalog: "GPU catalog",
    live: "Live",
    fallback: "Bundled fallback",
    partial: "Live and bundled",
    priceSnapshot: "GPU price snapshot",
    bundled: "Bundled snapshot",
    entries: "entries",
    featured: "Featured resources",
    open: "Open",
    usable: "usable",
    required: "required",
    unknownShort: "unknown",
    pricesReviewed: "All selected prices reviewed",
    systemCheck: "System Check",
  },
  cs: {
    eyebrow: "LOKÁLNÍ ŘÍDICÍ CENTRUM",
    title: "Naplánujte stroj. Zachovejte kontrolu.",
    intro: "Pokračujte v konceptu, ověřte proveditelnost, porovnejte varianty a vytvořte recepty nasazení bez účtu a backendu.",
    resume: "Pokračovat v plánovači",
    newDraft: "Nový koncept",
    resetConfirm: "Obnovit aktuální koncept na neutrální hodnoty? Pojmenované plány zůstanou zachované.",
    current: "Aktuální koncept",
    model: "Model",
    gpuPool: "GPU sestava",
    fit: "Paměť",
    cost: "Známý mezisoučet GPU",
    ready: "Připraveno ke kontrole",
    review: "Vyžaduje pozornost",
    noGpu: "Není vybrána GPU",
    single: "Vejde se na jednu GPU",
    sharded: "Vejde se do sdílené VRAM",
    noFit: "Do paměti se nevejde",
    recent: "Nedávné plány",
    noPlans: "Zatím nejsou pojmenované plány. Uložte koncept v plánovači nebo záhlaví.",
    updated: "Aktualizováno",
    load: "Načíst",
    duplicate: "Duplikovat",
    compare: "Porovnat",
    export: "Exportovat",
    warnings: "Aktuální upozornění",
    noWarnings: "V aktuálním odhadu není blokující upozornění.",
    noGpuWarning: "Před označením plánu za připravený vyberte alespoň jednu GPU.",
    memoryWarning: "Vybraná GPU sestava nemá dost použitelné VRAM pro tento model a kontext.",
    unknownPrice: "Jedna nebo více cen GPU není známá a nepočítá se jako nula.",
    incompatible: "Kombinace runtime, výrobce nebo optimalizace vyžaduje kontrolu.",
    systemUnknown: "Údaje o kapacitě systému nejsou úplné; kontrola systému zobrazí neznámé stavy.",
    systemFailed: "Alespoň jedna naměřená kapacita systému je pod plánovaným požadavkem.",
    mixedVendors: "GPU sestavy s více výrobci vyžadují oddělené backendy a ruční ověření.",
    unsupportedHost: "Vybraný runtime není v tomto nástroji podporován jako nativní nasazení pro Windows.",
    quick: "Sekce nástrojů",
    feeds: "Aktuálnost dat",
    rates: "Směnné kurzy",
    popularity: "Popularita modelů",
    catalog: "Katalog GPU",
    live: "Živě",
    fallback: "Přibalená záloha",
    partial: "Živá i přibalená data",
    priceSnapshot: "Snapshot cen GPU",
    bundled: "Přibalený snapshot",
    entries: "položek",
    featured: "Doporučené zdroje",
    open: "Otevřít",
    usable: "použitelných",
    required: "požadováno",
    unknownShort: "neznámé",
    pricesReviewed: "Všechny vybrané ceny jsou ověřené",
    systemCheck: "Kontrola systému",
  },
};

const quickLinks = [
  { href: "/planner", en: "Planner", cs: "Plánovač", detailEn: "Build the current draft", detailCs: "Sestavte aktuální koncept" },
  { href: "/compare", en: "Plan comparison", cs: "Porovnání plánů", detailEn: "Compare 2–4 named plans", detailCs: "Porovnejte 2–4 plány" },
  { href: "/catalog/gpus", en: "GPU catalog", cs: "Katalog GPU", detailEn: "Explore and shortlist hardware", detailCs: "Prozkoumejte hardware" },
  { href: "/catalog/models", en: "Model catalog", cs: "Katalog modelů", detailEn: "Estimate model memory", detailCs: "Odhadněte paměť modelů" },
  { href: "/tools/system", en: "System Check", cs: "Kontrola systému", detailEn: "Size RAM, storage, PSU, and slots", detailCs: "Ověřte RAM, úložiště, PSU a sloty" },
  { href: "/tools/deploy", en: "Deployment recipes", cs: "Recepty nasazení", detailEn: "Generate safe commands and Compose", detailCs: "Vytvořte bezpečné příkazy a Compose" },
  { href: "/resources", en: "Resources", cs: "Zdroje", detailEn: "Curated official links", detailCs: "Kurátorované oficiální odkazy" },
] as const;

export default function DashboardPage() {
  const {
    locale, plan, metrics, rates, savedPlans, loadSavedPlan, duplicateSavedPlan,
    preferences, updatePreferences, resetDraft, liveRateCurrencies, modelStatsStatus, rateDate,
  } = useToolkit();
  const t = copy[locale];
  const rateStatus = liveRateCurrencies.length === 0 ? "fallback" : liveRateCurrencies.length === currencies.length - 1 ? "live" : "partial";
  const model = modelProfiles.find(item => item.id === plan.modelId) ?? modelProfiles[0];
  const money = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-US", {
    style: "currency", currency: plan.currency, maximumFractionDigits: plan.currency === "CZK" ? 0 : 2,
  });
  const formatMoney = (czk: number) => money.format(czk * rates[plan.currency]);
  const recent = [...savedPlans].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 4);
  const selectedVendors = new Set(plan.selected.flatMap(id => {
    const gpu = gpuDatabase.find(item => item.id === id);
    return gpu ? [gpu.vendor] : [];
  }));
  const mixedVendors = selectedVendors.size > 1;
  const unsupportedHostRuntime = plan.hostEnvironmentId === "windowsDesktop"
    && (plan.softwareId === "vllm" || plan.softwareId === "sglang");
  const warnings = [
    metrics.selectedGpuCount === 0 ? t.noGpuWarning : null,
    metrics.selectedGpuCount > 0 && !metrics.fitsGpuPool ? t.memoryWarning : null,
    metrics.unknownPriceCount > 0 ? t.unknownPrice : null,
    metrics.compatibility.status === "unsupported" || metrics.compatibility.status === "experimental" ? t.incompatible : null,
    Object.values(plan.systemProfile).some(value => value === null) ? t.systemUnknown : null,
    Object.values(metrics.systemRequirements).some(check => check.status === "fail") ? t.systemFailed : null,
    mixedVendors ? t.mixedVendors : null,
    unsupportedHostRuntime ? t.unsupportedHost : null,
  ].filter((warning): warning is string => Boolean(warning));
  const ready = metrics.selectedGpuCount > 0
    && metrics.fitsGpuPool
    && (metrics.compatibility.status === "official" || metrics.compatibility.status === "community")
    && Object.values(metrics.systemRequirements).every(check => check.status === "pass")
    && !mixedVendors
    && !unsupportedHostRuntime;

  const compare = (id: string) => {
    if (preferences.comparePlanIds.includes(id)) return;
    updatePreferences({ comparePlanIds: [...preferences.comparePlanIds, id].slice(-4) });
  };

  return (
    <main className="toolkitPage dashboardPage">
      <section className="toolkitHero">
        <div><span className="eyebrow">{t.eyebrow}</span><h1>{t.title}</h1><p>{t.intro}</p><div className="heroActions"><Link className="primary linkButton" href="/planner">{t.resume}</Link><button className="secondary" type="button" onClick={async () => { if (await confirmUserAction(t.resetConfirm)) resetDraft(); }}>{t.newDraft}</button></div></div>
        <div className={`readinessCard ${ready ? "goodBorder" : "warnBorder"}`}><span>{t.current}</span><strong>{ready ? t.ready : t.review}</strong><small>{model.name} · {metrics.selectedGpuCount} GPU</small></div>
      </section>

      <section className="dashboardMetrics" aria-label={t.current}>
        <article><span>{t.model}</span><b>{model.name}</b><small>{model.architecture} · {plan.contextK}K</small></article>
        <article><span>{t.gpuPool}</span><b>{metrics.selectedGpuCount || "—"}</b><small>{metrics.selectedGpuCount ? `${metrics.usableVramGb.toFixed(1)} GB ${t.usable}` : t.noGpu}</small></article>
        <article><span>{t.fit}</span><b className={metrics.fitsGpuPool ? "good" : "warn"}>{metrics.fitsSingleGpu ? t.single : metrics.fitsGpuPool ? t.sharded : t.noFit}</b><small>{metrics.requiredVramGb.toFixed(1)} GB {t.required}</small></article>
        <article><span>{t.cost}</span><b>{formatMoney(metrics.purchaseCzk)}{metrics.unknownPriceCount ? "+" : ""}</b><small>{metrics.unknownPriceCount ? `${metrics.unknownPriceCount} ${t.unknownShort}` : t.pricesReviewed}</small></article>
      </section>

      <div className="dashboardGrid">
        <section className="toolkitCard dashboardRecent">
          <div className="sectionHeading"><div><span>01</span><h2>{t.recent}</h2></div><Link href="/compare">{t.compare} →</Link></div>
          {recent.length === 0 ? <p className="emptyState">{t.noPlans}</p> : <div className="recentPlanList">{recent.map(saved => {
            const savedModel = modelProfiles.find(item => item.id === saved.plan.modelId);
            return <article key={saved.id}><div><b>{saved.name}</b><small>{savedModel?.name ?? saved.plan.modelId} · {saved.plan.selected.length} GPU</small><time>{t.updated} {new Intl.DateTimeFormat(locale === "cs" ? "cs-CZ" : "en-GB", { dateStyle: "medium" }).format(new Date(saved.updatedAt))}</time></div><div className="rowActions"><Link className="secondary linkButton" href="/planner" onClick={() => loadSavedPlan(saved.id)}>{t.load}</Link><button className="secondary" type="button" onClick={() => duplicateSavedPlan(saved.id)}>{t.duplicate}</button><Link className="secondary linkButton" href="/compare" onClick={() => compare(saved.id)}>{t.compare}</Link><button className="secondary" type="button" onClick={() => void saveJsonDocument(`${saved.name.replace(/[^A-Za-z0-9_-]+/g, "-") || "plan"}.json`, createPlanExport(saved.plan, calculatePlanComparisonTotals(saved.plan)))}>{t.export}</button></div></article>;
          })}</div>}
        </section>

        <section className="toolkitCard warningsCard"><div className="sectionHeading"><div><span>02</span><h2>{t.warnings}</h2></div></div>{warnings.length ? <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul> : <p className="good">✓ {t.noWarnings}</p>}<Link className="textLink" href="/tools/system">{t.systemCheck} →</Link></section>
      </div>

      <section className="toolkitSection"><div className="sectionHeading"><div><span>03</span><h2>{t.quick}</h2></div></div><div className="quickLinkGrid">{quickLinks.map(item => <Link key={item.href} href={item.href}><span>↗</span><b>{item[locale]}</b><small>{locale === "cs" ? item.detailCs : item.detailEn}</small></Link>)}</div></section>

      <div className="dashboardGrid bottomGrid">
        <section className="toolkitCard">
          <div className="sectionHeading"><div><span>04</span><h2>{t.feeds}</h2></div></div>
          <div className="freshnessList">
            <div><i className={rateStatus === "live" ? "live" : "snapshot"} /><span><b>{t.rates}</b><small>{t[rateStatus]} · {rateDate}</small></span></div>
            <div><i className={modelStatsStatus === "live" ? "live" : "snapshot"} /><span><b>{t.popularity}</b><small>{t[modelStatsStatus]}</small></span></div>
            <div><i className="snapshot" /><span><b>{t.catalog}</b><small>{t.bundled} · {gpuDatabase.length} {t.entries} · {gpuDatabaseMeta.revision}</small></span></div>
            <div><i className="snapshot" /><span><b>{t.priceSnapshot}</b><small>{gpuPriceSnapshotDate}</small></span></div>
          </div>
        </section>
        <section className="toolkitCard"><div className="sectionHeading"><div><span>05</span><h2>{t.featured}</h2></div><Link href="/resources">{t.open} →</Link></div><div className="featuredLinks">{resources.filter(resource => resource.featured).slice(0, 4).map(resource => <a key={resource.id} href={resource.url} target="_blank" rel="noopener noreferrer"><b>{resource.title}</b><small>{resource.description[locale]}</small></a>)}</div></section>
      </div>
    </main>
  );
}
