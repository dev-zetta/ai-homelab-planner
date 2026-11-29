"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useToolkit } from "../../../components/toolkit-provider";
import { estimatedGpuWatts } from "../../../lib/calculations";
import type { GpuCatalogFiltersV1 } from "../../../lib/toolkit-types";
import { gpuDatabase, gpuDatabaseMeta, gpuPriceSnapshotDate, type Gpu } from "../../gpu-database";
import { hostEnvironmentOptions, modelProfiles, softwareOptions } from "../../planner-data";

const copy = {
  en: {
    priceSnapshot: "GPU price snapshot",
    eyebrow: "BUNDLED HARDWARE EXPLORER", title: "Find the right GPU pool.", intro: "Search the local catalog, compare up to four cards, and append a candidate to the current planner draft.",
    search: "Search", vendor: "Vendor", segment: "Segment", vram: "Minimum VRAM", release: "Released since", bandwidth: "Minimum bandwidth", estPower: "Maximum estimated LLM power", maxPower: "Maximum board power", priceOnly: "Reviewed prices only", sort: "Sort",
    all: "All", consumer: "Consumer", workstation: "Workstation", datacenter: "Datacenter", results: "results", add: "Add to planner", added: "Already in draft", compare: "Compare", details: "Details", close: "Close", clear: "Clear comparison", remove: "Remove",
    score: "Score", memory: "Memory", power: "Estimated / max", price: "Reviewed price", notReviewed: "Not reviewed", tray: "GPU comparison", noResults: "No GPUs match these filters.", source: "Pinned RightNow GPU Database snapshot", spec: "Open specification", usable: "usable in current OS profile",
    sortScore: "Score", sortRelease: "Newest", sortVram: "VRAM", sortBandwidth: "Bandwidth", sortEstPower: "Lowest estimated power", sortMaxPower: "Lowest max power", sortPrice: "Lowest reviewed price",
    bundled: "bundled", bandwidthLabel: "Bandwidth", osReserve: "Usable after OS reserve", architectureLabel: "Architecture", releaseLabel: "Release", vendorLabel: "Vendor / segment", busLabel: "Bus", openDetails: "Open details",
  },
  cs: {
    priceSnapshot: "Snapshot cen GPU",
    eyebrow: "PŘIBALENÝ PRŮZKUMNÍK HARDWARU", title: "Najděte vhodnou GPU sestavu.", intro: "Prohledejte lokální katalog, porovnejte až čtyři karty a přidejte kandidáta do aktuálního konceptu.",
    search: "Hledat", vendor: "Výrobce", segment: "Segment", vram: "Minimální VRAM", release: "Vydáno od", bandwidth: "Minimální propustnost", estPower: "Maximum odhadovaného LLM příkonu", maxPower: "Maximum příkonu karty", priceOnly: "Pouze ověřené ceny", sort: "Řazení",
    all: "Vše", consumer: "Spotřebitelské", workstation: "Pracovní stanice", datacenter: "Datacentrum", results: "výsledků", add: "Přidat do plánovače", added: "Již v konceptu", compare: "Porovnat", details: "Detaily", close: "Zavřít", clear: "Vymazat porovnání", remove: "Odebrat",
    score: "Skóre", memory: "Paměť", power: "Odhad / maximum", price: "Ověřená cena", notReviewed: "Neověřeno", tray: "Porovnání GPU", noResults: "Filtrům neodpovídá žádná GPU.", source: "Připnutý snapshot RightNow GPU Database", spec: "Otevřít specifikaci", usable: "použitelných v aktuálním OS profilu",
    sortScore: "Skóre", sortRelease: "Nejnovější", sortVram: "VRAM", sortBandwidth: "Propustnost", sortEstPower: "Nejnižší odhad příkonu", sortMaxPower: "Nejnižší maximum příkonu", sortPrice: "Nejnižší ověřená cena",
    bundled: "přibalených", bandwidthLabel: "Propustnost", osReserve: "Použitelné po rezervě OS", architectureLabel: "Architektura", releaseLabel: "Vydání", vendorLabel: "Výrobce / segment", busLabel: "Sběrnice", openDetails: "Otevřít detaily",
  },
};

function nullableNumber(value: string): number | null {
  return value === "" ? null : Number(value);
}

export default function GpuCatalogPage() {
  const router = useRouter();
  const { locale, plan, rates, preferences, updatePreferences, updatePlan } = useToolkit();
  const t = copy[locale];
  const filters = preferences.gpuCatalogFilters;
  const [detailId, setDetailId] = useState<string | null>(null);
  const model = modelProfiles.find(item => item.id === plan.modelId) ?? modelProfiles[0];
  const software = softwareOptions.find(item => item.id === plan.softwareId) ?? softwareOptions[0];
  const host = hostEnvironmentOptions.find(item => item.id === plan.hostEnvironmentId) ?? hostEnvironmentOptions[0];
  const formatter = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-US", { style: "currency", currency: plan.currency, maximumFractionDigits: plan.currency === "CZK" ? 0 : 2 });
  const number = new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-US", { maximumFractionDigits: 1 });
  const money = (czk: number) => formatter.format(czk * rates[plan.currency]);
  const estimated = (gpu: Gpu) => estimatedGpuWatts(gpu, plan.workload, software.powerMultiplier, model.activeParams, plan.contextK);
  const updateFilters = (patch: Partial<GpuCatalogFiltersV1>) => updatePreferences({ gpuCatalogFilters: { ...filters, ...patch } });

  const filtered = useMemo(() => {
    const query = filters.query.trim().toLocaleLowerCase();
    const result = gpuDatabase.filter(gpu => {
      const searchable = `${gpu.name} ${gpu.vendor} ${gpu.architecture} ${gpu.memoryType} ${gpu.bus}`.toLocaleLowerCase();
      return (!query || searchable.includes(query))
        && (filters.vendor === "all" || gpu.vendor === filters.vendor)
        && (filters.segment === "all" || gpu.segment === filters.segment)
        && gpu.vram >= filters.minVramGb
        && Number(gpu.releaseDate.slice(0, 4)) >= filters.releaseFrom
        && gpu.memoryBandwidthGbps >= filters.minBandwidthGbps
        && (filters.maxEstimatedWatts === null || estimated(gpu) <= filters.maxEstimatedWatts)
        && (filters.maxBoardWatts === null || gpu.maxWatts <= filters.maxBoardWatts)
        && (!filters.reviewedPriceOnly || gpu.price !== null);
    });
    return result.sort((a, b) => {
      if (filters.sort === "release") return b.releaseDate.localeCompare(a.releaseDate);
      if (filters.sort === "vram") return b.vram - a.vram;
      if (filters.sort === "bandwidth") return b.memoryBandwidthGbps - a.memoryBandwidthGbps;
      if (filters.sort === "estimatedPower") return estimated(a) - estimated(b);
      if (filters.sort === "maxPower") return a.maxWatts - b.maxWatts;
      if (filters.sort === "price") return (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY);
      return b.score - a.score;
    });
  }, [filters, model.activeParams, plan.contextK, plan.workload, software.powerMultiplier]);

  const compared = preferences.gpuCompareIds.flatMap(id => {
    const gpu = gpuDatabase.find(item => item.id === id);
    return gpu ? [gpu] : [];
  });
  const toggleCompare = (id: string) => {
    const current = preferences.gpuCompareIds;
    if (!current.includes(id) && current.length >= 4) return;
    const next = current.includes(id) ? current.filter(value => value !== id) : [...current, id];
    updatePreferences({ gpuCompareIds: next });
  };
  const addToPlanner = (id: string) => {
    if (!plan.selected.includes(id)) updatePlan({ selected: [...plan.selected, id] });
    router.push("/planner");
  };
  const detail = detailId ? gpuDatabase.find(item => item.id === detailId) ?? null : null;

  return (
    <main className="toolkitPage catalogPage">
      <section className="subappHero"><span className="eyebrow">{t.eyebrow}</span><h1>{t.title}</h1><p>{t.intro}</p></section>
      <section className="catalogFilters toolkitCard">
        <label className="wideFilter"><span>{t.search}</span><input type="search" value={filters.query} onChange={event => updateFilters({ query: event.target.value })} placeholder="RTX 3090, RDNA, HBM…" /></label>
        <label><span>{t.vendor}</span><select value={filters.vendor} onChange={event => updateFilters({ vendor: event.target.value as GpuCatalogFiltersV1["vendor"] })}><option value="all">{t.all}</option><option>NVIDIA</option><option>AMD</option><option>Intel</option></select></label>
        <label><span>{t.segment}</span><select value={filters.segment} onChange={event => updateFilters({ segment: event.target.value as GpuCatalogFiltersV1["segment"] })}><option value="all">{t.all}</option><option value="consumer">{t.consumer}</option><option value="workstation">{t.workstation}</option><option value="datacenter">{t.datacenter}</option></select></label>
        <label><span>{t.vram}</span><input type="number" min="0" max="1024" value={filters.minVramGb} onChange={event => updateFilters({ minVramGb: Number(event.target.value) })} /></label>
        <label><span>{t.release}</span><input type="number" min="2020" max="2026" value={filters.releaseFrom} onChange={event => updateFilters({ releaseFrom: Number(event.target.value) })} /></label>
        <label><span>{t.bandwidth} (GB/s)</span><input type="number" min="0" value={filters.minBandwidthGbps} onChange={event => updateFilters({ minBandwidthGbps: Number(event.target.value) })} /></label>
        <label><span>{t.estPower} (W)</span><input type="number" min="1" value={filters.maxEstimatedWatts ?? ""} placeholder="—" onChange={event => updateFilters({ maxEstimatedWatts: nullableNumber(event.target.value) })} /></label>
        <label><span>{t.maxPower} (W)</span><input type="number" min="1" value={filters.maxBoardWatts ?? ""} placeholder="—" onChange={event => updateFilters({ maxBoardWatts: nullableNumber(event.target.value) })} /></label>
        <label><span>{t.sort}</span><select value={filters.sort} onChange={event => updateFilters({ sort: event.target.value as GpuCatalogFiltersV1["sort"] })}><option value="score">{t.sortScore}</option><option value="release">{t.sortRelease}</option><option value="vram">{t.sortVram}</option><option value="bandwidth">{t.sortBandwidth}</option><option value="estimatedPower">{t.sortEstPower}</option><option value="maxPower">{t.sortMaxPower}</option><option value="price">{t.sortPrice}</option></select></label>
        <label className="checkFilter"><input type="checkbox" checked={filters.reviewedPriceOnly} onChange={event => updateFilters({ reviewedPriceOnly: event.target.checked })} />{t.priceOnly}</label>
      </section>
      <div className="catalogMeta"><b>{filtered.length}</b> {t.results}<span>{gpuDatabase.length} {t.bundled} · {gpuDatabaseMeta.revision}</span></div>
      {filtered.length ? <section className="catalogGrid">{filtered.map(gpu => {
        const selected = plan.selected.includes(gpu.id);
        const comparing = preferences.gpuCompareIds.includes(gpu.id);
        return <article className="catalogCard" key={gpu.id}><div className="catalogCardTop"><span className={`vendor ${gpu.vendor.toLowerCase()}`} /><span>{gpu.vendor} · {t[gpu.segment]}</span><b>{gpu.releaseDate.slice(0, 4)}</b></div><h2>{gpu.name}</h2><p>{gpu.architecture} · {gpu.memoryType} · {gpu.bus}</p><dl><div><dt>{t.memory}</dt><dd>{gpu.vram} GB</dd></div><div><dt>{t.bandwidthLabel}</dt><dd>{number.format(gpu.memoryBandwidthGbps)} GB/s</dd></div><div><dt>{t.score}</dt><dd>{gpu.score}</dd></div><div><dt>{t.power}</dt><dd>≈ {estimated(gpu)} / {gpu.maxWatts} W</dd></div><div><dt>{t.price}</dt><dd>{gpu.price === null ? t.notReviewed : money(gpu.price)}</dd></div><div><dt>{t.osReserve}</dt><dd>{Math.max(0, gpu.vram - host.reservedVramGb)} GB</dd></div></dl><div className="cardActions"><button className="primary" type="button" onClick={() => addToPlanner(gpu.id)}>{selected ? t.added : t.add}</button><button className={comparing ? "secondary activeButton" : "secondary"} type="button" disabled={!comparing && compared.length >= 4} onClick={() => toggleCompare(gpu.id)}>{t.compare}</button><button className="secondary" type="button" onClick={() => setDetailId(gpu.id)}>{t.details}</button></div></article>;
      })}</section> : <p className="emptyState catalogEmpty">{t.noResults}</p>}

      {compared.length > 0 && <aside className="comparisonTray" aria-label={t.tray}>
        <div className="comparisonTrayHead"><div><b>{t.tray}</b><span>{compared.length}/4</span></div><button type="button" onClick={() => updatePreferences({ gpuCompareIds: [] })}>{t.clear}</button></div>
        <div className="gpuCompareScroll"><table><thead><tr><th>{t.details}</th>{compared.map(gpu => <th key={gpu.id}>{gpu.name}</th>)}</tr></thead><tbody>
          <tr><th>{t.vendorLabel}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.vendor} · {t[gpu.segment]}</td>)}</tr>
          <tr><th>{t.releaseLabel}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.releaseDate}</td>)}</tr>
          <tr><th>{t.architectureLabel}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.architecture}</td>)}</tr>
          <tr><th>{t.memory}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.vram} GB · {gpu.memoryType}</td>)}</tr>
          <tr><th>{t.bandwidthLabel}</th>{compared.map(gpu => <td key={gpu.id}>{number.format(gpu.memoryBandwidthGbps)} GB/s</td>)}</tr>
          <tr><th>{t.busLabel}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.bus}</td>)}</tr>
          <tr><th>{t.power}</th>{compared.map(gpu => <td key={gpu.id}>≈ {estimated(gpu)} / {gpu.maxWatts} W</td>)}</tr>
          <tr><th>{t.price}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.price === null ? t.notReviewed : money(gpu.price)}</td>)}</tr>
          <tr><th>{t.score}</th>{compared.map(gpu => <td key={gpu.id}>{gpu.score}</td>)}</tr>
          <tr><th>{t.osReserve}</th>{compared.map(gpu => <td key={gpu.id}>{Math.max(0, gpu.vram - host.reservedVramGb)} GB</td>)}</tr>
          <tr><th>{t.remove}</th>{compared.map(gpu => <td key={gpu.id}><button type="button" onClick={() => toggleCompare(gpu.id)}>{t.remove}</button> <button type="button" onClick={() => setDetailId(gpu.id)}>{t.openDetails}</button></td>)}</tr>
        </tbody></table></div>
      </aside>}

      {detail && <div className="detailOverlay" onMouseDown={event => event.target === event.currentTarget && setDetailId(null)}><aside className="detailPanel" role="dialog" aria-modal="true"><button className="planClose" type="button" onClick={() => setDetailId(null)} aria-label={t.close}>×</button><span>{detail.vendor} · {t[detail.segment]}</span><h2>{detail.name}</h2><p>{detail.note[locale]}</p><dl><div><dt>{t.architectureLabel}</dt><dd>{detail.architecture}</dd></div><div><dt>{t.releaseLabel}</dt><dd>{detail.releaseDate}</dd></div><div><dt>VRAM</dt><dd>{detail.vram} GB {detail.memoryType}</dd></div><div><dt>{t.bandwidthLabel}</dt><dd>{number.format(detail.memoryBandwidthGbps)} GB/s</dd></div><div><dt>{t.power}</dt><dd>≈ {estimated(detail)} / {detail.maxWatts} W</dd></div><div><dt>{t.price}</dt><dd>{detail.price === null ? t.notReviewed : money(detail.price)}</dd></div></dl><a className="primary linkButton" href={detail.specUrl} target="_blank" rel="noopener noreferrer">{t.spec} ↗</a></aside></div>}
      <p className="catalogSource">{t.priceSnapshot} · {gpuPriceSnapshotDate}. {t.source} · <a href={gpuDatabaseMeta.url} target="_blank" rel="noopener noreferrer">{gpuDatabaseMeta.name} ↗</a></p>
    </main>
  );
}
