"use client";

import { useMemo, useState } from "react";
import { gpuDatabase, gpuDatabaseMeta, gpuPriceSnapshotDate, type Gpu } from "../gpu-database";
import { translations } from "../locales";
import {
  currencies,
  fallbackRateDate,
  hostEnvironmentOptions,
  modelProfiles,
  optimizationOptions,
  softwareOptions,
  type Currency,
  type HostEnvironmentId,
  type OptimizationId,
  type SoftwareId,
} from "../planner-data";
import { useToolkit } from "../../components/toolkit-provider";
import { estimatedGpuWatts } from "../../lib/calculations";
import type { PlanStateV2 } from "../../lib/toolkit-types";

type Workload = "llmInference" | "training" | "imageGeneration" | "development";
type GpuVendorFilter = "all" | Gpu["vendor"];
type GpuSegmentFilter = "all" | Gpu["segment"];

const quantOptions = [
  { label: "Q4", bytes: 0.56 },
  { label: "Q5", bytes: 0.69 },
  { label: "Q8", bytes: 1.06 },
  { label: "FP16", bytes: 2 }
];

const contextOptions = [4, 16, 32, 128, 256, 1024] as const;
const gpuVramOptions = [0, 8, 12, 16, 24, 32, 48, 80];
const workloadIds: Workload[] = ["llmInference", "training", "imageGeneration", "development"];
const gpuById = new Map(gpuDatabase.map(gpu => [gpu.id, gpu]));

export default function LegacyPlanner() {
  const toolkit = useToolkit();
  const { locale, rates, rateDate, liveRateCurrencies, modelStats } = toolkit;
  const gpus = gpuDatabase;
  const { selected, modelId, quant, contextK, softwareId, optimizationId, hostEnvironmentId, currency, hours, electricity, budget, workload, onlyFits } = toolkit.plan;
  const { gpuQuery, gpuVendor, gpuSegment, gpuMinVram } = toolkit.workspace.filters;
  const updateField = <K extends keyof PlanStateV2>(field: K, value: PlanStateV2[K] | ((current: PlanStateV2[K]) => PlanStateV2[K])) => {
    toolkit.updatePlan(current => ({ ...current, [field]: typeof value === "function" ? (value as (current: PlanStateV2[K]) => PlanStateV2[K])(current[field]) : value }));
  };
  const setSelected = (value: string[] | ((current: string[]) => string[])) => updateField("selected", value);
  const setQuant = (value: number) => updateField("quant", value as PlanStateV2["quant"]);
  const setContextK = (value: PlanStateV2["contextK"]) => updateField("contextK", value);
  const setSoftwareId = (value: SoftwareId) => updateField("softwareId", value);
  const setOptimizationId = (value: OptimizationId) => updateField("optimizationId", value);
  const setHostEnvironmentId = (value: HostEnvironmentId) => updateField("hostEnvironmentId", value);
  const setCurrency = (value: Currency) => updateField("currency", value);
  const setHours = (value: number) => updateField("hours", value);
  const setElectricity = (value: number) => updateField("electricity", value);
  const setBudget = (value: number) => updateField("budget", value);
  const setWorkload = (value: Workload) => updateField("workload", value);
  const setOnlyFits = (value: boolean) => updateField("onlyFits", value);
  const setGpuQuery = (value: string) => toolkit.updatePlannerFilters({ gpuQuery: value });
  const setGpuVendor = (value: GpuVendorFilter) => toolkit.updatePlannerFilters({ gpuVendor: value });
  const setGpuSegment = (value: GpuSegmentFilter) => toolkit.updatePlannerFilters({ gpuSegment: value });
  const setGpuMinVram = (value: number) => toolkit.updatePlannerFilters({ gpuMinVram: value });
  const [gpuResultLimit, setGpuResultLimit] = useState(40);
  const [mobileFilters, setMobileFilters] = useState(false);

  const t = translations[locale];
  const selectedModel = modelProfiles.find(model => model.id === modelId) ?? modelProfiles[0];
  const selectedSoftware = softwareOptions.find(software => software.id === softwareId) ?? softwareOptions[0];
  const selectedOptimization = optimizationOptions.find(optimization => optimization.id === optimizationId) ?? optimizationOptions[0];
  const selectedHostEnvironment = hostEnvironmentOptions.find(environment => environment.id === hostEnvironmentId) ?? hostEnvironmentOptions[0];
  const selectedQuant = quantOptions.find(option => option.bytes === quant) ?? quantOptions[0];
  const currencyRate = rates[currency];
  const rateIsLive = liveRateCurrencies.includes(currency);
  const popularityIsLive = modelStats[selectedModel.popularityId] !== undefined;
  const money = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-US" : "cs-CZ", { style: "currency", currency, maximumFractionDigits: currency === "CZK" ? 0 : 2 }), [locale, currency]);
  const num = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-CZ" : "cs-CZ", { maximumFractionDigits: 1 }), [locale]);
  const compactNum = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en" : "cs", { notation: "compact", maximumFractionDigits: 1 }), [locale]);
  const shortDate = useMemo(() => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "cs-CZ", { month: "short", year: "numeric", timeZone: "UTC" }), [locale]);
  const formatMoney = (valueCzk: number) => money.format(valueCzk * currencyRate);
  const popularityFor = (id: string, fallback: number) => modelStats[id]?.downloads ?? fallback;
  const rankedModels = [...modelProfiles].sort((a, b) => popularityFor(b.popularityId, b.downloads) - popularityFor(a.popularityId, a.downloads));
  const modelWeightVram = selectedModel.params * selectedQuant.bytes * 1.08;
  const kvCacheVram = selectedModel.kvCacheGbPer1kTokens * contextK * selectedOptimization.kvCacheMultiplier;
  const requiredVram = modelWeightVram + kvCacheVram;
  const selectedGpus = selected.flatMap(id => {
    const gpu = gpuById.get(id);
    return gpu ? [gpu] : [];
  });
  const selectedQuantities = new Map<Gpu, number>();
  for (const gpu of selectedGpus) selectedQuantities.set(gpu, (selectedQuantities.get(gpu) ?? 0) + 1);
  const usableVramFor = (gpu: Gpu) => Math.max(0, gpu.vram - selectedHostEnvironment.reservedVramGb);
  const maxScore = Math.max(...gpus.map(g => g.score));
  const sharedMetrics = toolkit.metrics;
  const optimizationSupported = sharedMetrics.compatibility.optimizationSupported;
  const softwareSupportsSelection = sharedMetrics.compatibility.softwareSupported;
  const compatibilityStatus = sharedMetrics.compatibility.status;
  const compatibilityNeedsReview = compatibilityStatus === "community" || compatibilityStatus === "experimental";
  const compatibilityUnknown = compatibilityStatus === "unknown";
  const profileTone = !optimizationSupported || !softwareSupportsSelection ? "bad" : compatibilityNeedsReview || compatibilityUnknown ? "warn" : "good";
  const profileDetail = !optimizationSupported
    ? t.profileUnsupported
    : !softwareSupportsSelection
      ? t.vendorMismatch
      : compatibilityUnknown
        ? t.profileUnknown
        : compatibilityStatus === "experimental"
          ? t.profileExperimental
          : compatibilityStatus === "community"
            ? t.profileCommunity
            : t.profileReady;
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

  const plan = {
    totalVram: sharedMetrics.totalVramGb,
    usableVram: sharedMetrics.usableVramGb,
    reservedVram: sharedMetrics.reservedVramGb,
    estimatedWatts: sharedMetrics.estimatedGpuWatts,
    maxWatts: sharedMetrics.maxGpuWatts,
    purchase: sharedMetrics.purchaseCzk,
    unknownPriceCount: sharedMetrics.unknownPriceCount,
    effectiveScore: sharedMetrics.effectiveScore,
    annualEnergy: sharedMetrics.annualEnergyKwh,
    maxAnnualEnergy: sharedMetrics.maxAnnualEnergyKwh,
    annualCost: sharedMetrics.annualEnergyCostCzk,
    maxAnnualCost: sharedMetrics.maxAnnualEnergyCostCzk,
    fitsSingle: sharedMetrics.fitsSingleGpu,
    fitsPool: sharedMetrics.fitsGpuPool,
  };

  const recommendation = useMemo(() => {
    if (sharedMetrics.unknownPriceCount > 0) return null;
    const remainingBudget = budget - sharedMetrics.purchaseCzk;
    const candidates = gpus
      .filter(g => g.price !== null
        && g.price <= remainingBudget
        && selectedSoftware.vendorCompatibility[g.vendor] !== "unsupported"
        && (!onlyFits || usableVramFor(g) >= requiredVram))
      .map(g => ({ ...g, utility: (g.score * 0.55 + usableVramFor(g) * 1.8 + 12000 / estimatedGpuWatts(g, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK)) / Math.max((g.price ?? budget) / 10000, 0.5) }))
      .sort((a, b) => b.utility - a.utility);
    return candidates[0] ?? null;
  }, [gpus, budget, onlyFits, requiredVram, selectedSoftware, selectedModel.activeParams, contextK, workload, selectedHostEnvironment, sharedMetrics.purchaseCzk, sharedMetrics.unknownPriceCount]);

  const addGpu = (id: string) => setSelected(current => [...current, id]);
  const removeGpu = (id: string) => setSelected(current => {
    const index = current.lastIndexOf(id);
    return index < 0 ? current : current.filter((_, position) => position !== index);
  });

  const toggleGpu = (id: string) => {
    if (selected.includes(id)) removeGpu(id);
    else addGpu(id);
  };

  const changeModel = (id: string) => {
    const nextModel = modelProfiles.find(model => model.id === id);
    if (!nextModel) return;
    toolkit.updatePlan(current => ({
      ...current,
      modelId: id,
      contextK: Math.min(current.contextK, nextModel.maxContextK) as PlanStateV2["contextK"],
    }));
  };

  return (
    <main>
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
            <label>{t.currency}<select value={currency} onChange={e => setCurrency(e.target.value as Currency)}>{currencies.map(code => <option key={code} value={code}>{code}</option>)}</select><small className="feedMeta"><i className={rateIsLive ? "live" : "snapshot"} />{currency === "CZK" ? t.exchangeBase : rateIsLive ? `${t.exchangeRateLive} · ${rateDate}` : `${t.exchangeRateFallback} · ${fallbackRateDate}`}</small></label>
            <label>{t.llmModel}<select value={modelId} onChange={e => changeModel(e.target.value)}>{rankedModels.map(model => <option key={model.id} value={model.id}>{model.name} · {model.architecture}{model.preset ? ` · ${t.compositePreset}` : ` · ${compactNum.format(popularityFor(model.popularityId, model.downloads))}`}</option>)}</select><small className="fieldHelp">{t.popularRecentModels}</small></label>
            <div className="selectorMeta">
              <div><span>{selectedModel.architecture}</span><span>{selectedModel.params}B {t.totalParameters}</span>{selectedModel.activeParams < selectedModel.params && <span>{selectedModel.activeParams}B {t.activeParameters}</span>}</div>
              <p>{selectedModel.summary[locale]}</p>
              {selectedModel.preset
                ? <small><i className="snapshot" />{t.compositePresetHelp}</small>
                : <small><i className={popularityIsLive ? "live" : "snapshot"} />{popularityIsLive ? t.popularityLive : t.popularitySnapshot} · {compactNum.format(popularityFor(selectedModel.popularityId, selectedModel.downloads))} {t.monthlyDownloads}</small>}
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
            {selectedQuantities.size > 0 && <ul className="gpuQuantities" aria-label={t.selectedGpuPool}>
              {Array.from(selectedQuantities, ([gpu, count]) => <li key={gpu.id}>
                <span>{gpu.name}</span>
                <button type="button" className="secondary" aria-label={t.removeOneGpu(gpu.name)} onClick={() => removeGpu(gpu.id)}>−</button>
                <output>{count}</output>
                <button type="button" className="secondary" aria-label={t.addOneGpu(gpu.name)} onClick={() => addGpu(gpu.id)}>+</button>
              </li>)}
            </ul>}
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
                  <span className="check">{active ? selectedQuantities.get(gpu) : "+"}</span>
                </button>;
              })}
              {filteredGpus.length === 0 && <div className="gpuEmpty">{t.noGpuResults}</div>}
            </div>
            {visibleGpus.length < filteredGpus.length && <button className="gpuShowMore" onClick={() => setGpuResultLimit(limit => limit + 40)}>{t.showMoreGpus(filteredGpus.length - visibleGpus.length)}</button>}
            <p className="dataNote">{t.powerMethodNote} {t.dataNote} {t.gpuPriceSnapshot} · {gpuPriceSnapshotDate}. <a href={gpuDatabaseMeta.url} target="_blank" rel="noreferrer">{t.gpuDatabaseSource} ↗</a></p>
          </div>
        </div>
      </section>

      <section className="decision section">
        <div className="decisionHead"><div><span>03</span><h2>{t.recommendedArchitecture}</h2></div><div className={`status ${plan.fitsSingle && profileTone === "good" ? "ready" : "review"}`}><i />{!optimizationSupported || !softwareSupportsSelection ? t.checkSoftware : compatibilityUnknown ? t.selectGpuStatus : compatibilityStatus === "experimental" ? t.experimental : compatibilityStatus === "community" ? t.community : plan.fitsSingle ? t.ready : t.checkVram}</div></div>
        <div className="decisionGrid">
          <div className="topology card">
            <div className="node primaryNode"><span>{t.controllerNode}</span><b>Proxmox + Apps VM</b><small>{t.controllerDetails}</small></div>
            <div className="connector"><i /><i /><i /></div>
            <div className="workerGrid">
              {selectedGpus.slice(0, 3).map((g, i) => <div className="node" key={`${g.id}-${i}`}><span>WORKER {String(i + 1).padStart(2, "0")}</span><b>{g.name}</b><small>{num.format(usableVramFor(g))}/{g.vram} GB {t.usable} · ≈ {estimatedGpuWatts(g, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK)} W ({t.maxPower.toLowerCase()} {g.maxWatts} W) · {g.vendor}</small></div>)}
              {selectedGpus.length === 0 && <div className="emptyNode">{t.selectOneGpu}</div>}
            </div>
            {selectedGpus.length > 3 && <p className="moreNodes">{t.moreNodes(selectedGpus.length - 3)}</p>}
          </div>
          <aside className="recommendation">
            <span className="recLabel">{t.bestNextStep}</span>
            {recommendation ? <>
              <h3>{recommendation.name}</h3>
              <p>{recommendation.note[locale]}. {t.recommendationReason}</p>
              <div className="recStats">
                <span><small>{t.usableVramLabel}</small><b>{num.format(usableVramFor(recommendation))}/{recommendation.vram} GB</b></span>
                <span><small>{t.estimatedPower}</small><b>≈ {estimatedGpuWatts(recommendation, workload, selectedSoftware.powerMultiplier, selectedModel.activeParams, contextK)} W</b></span>
                <span><small>{t.estimatedPrice}</small><b>{recommendation.price === null ? t.priceUnknown : formatMoney(recommendation.price)}</b></span>
              </div>
              <button className="primary wide" onClick={() => addGpu(recommendation.id)}>{t.addToPlan}</button>
            </> : <p>{sharedMetrics.unknownPriceCount > 0 ? t.unknownUpgradeBudget : t.noCandidate}</p>}
          </aside>
        </div>
      </section>

      <footer><span>AI Homelab Planner</span><span>{t.footerPrivacy}</span></footer>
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
