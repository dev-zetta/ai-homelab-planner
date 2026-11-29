"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useToolkit } from "../../../components/toolkit-provider";
import type { ModelCatalogFiltersV1 } from "../../../lib/toolkit-types";
import { gpuDatabase } from "../../gpu-database";
import { modelCatalogProfiles, quantizationProfiles } from "../../model-catalog-data";
import { hostEnvironmentOptions, optimizationOptions } from "../../planner-data";

const copy = {
  en: {
    eyebrow: "CURATED MODEL EXPLORER", title: "Match models to your memory.", intro: "Explore recent widely used checkpoints and composite MoA presets. Estimates include weights and the current context profile.",
    search: "Search", architecture: "Architecture", size: "Minimum parameters", context: "Minimum context", release: "Released since", modality: "Modality", license: "License", maxMemory: "Maximum Q4 requirement", sort: "Sort", all: "All",
    popularity: "Popularity", newest: "Newest", parameters: "Parameters", pool: "Current usable GPU pool", noGpu: "No GPUs selected", fits: "fits", noFit: "does not fit", weight: "weights", kv: "context", use: "Use in planner", modelCard: "Model card / source", deployment: "Deployment note", useCases: "Use cases", ollama: "Ollama tag", results: "models", noResults: "No models match these filters.", snapshot: "Bundled popularity", live: "Live Hugging Face metadata",
    text: "Text", image: "Image", active: "active", contextLabel: "Context",
    partial: "Live and bundled popularity",
  },
  cs: {
    eyebrow: "KURÁTOROVANÝ PRŮZKUMNÍK MODELŮ", title: "Přiřaďte modely k paměti.", intro: "Prozkoumejte nové široce používané checkpointy a složené MoA presety. Odhady zahrnují váhy i aktuální kontext.",
    search: "Hledat", architecture: "Architektura", size: "Minimum parametrů", context: "Minimální kontext", release: "Vydáno od", modality: "Modalita", license: "Licence", maxMemory: "Maximum Q4 požadavku", sort: "Řazení", all: "Vše",
    popularity: "Popularita", newest: "Nejnovější", parameters: "Parametry", pool: "Aktuální použitelná GPU paměť", noGpu: "Není vybrána GPU", fits: "vejde se", noFit: "nevejde se", weight: "váhy", kv: "kontext", use: "Použít v plánovači", modelCard: "Karta modelu / zdroj", deployment: "Poznámka k nasazení", useCases: "Použití", ollama: "Ollama tag", results: "modelů", noResults: "Filtrům neodpovídá žádný model.", snapshot: "Přibalená popularita", live: "Živá metadata Hugging Face",
    text: "Text", image: "Obraz", active: "aktivních", contextLabel: "Kontext",
    partial: "Živá i přibalená popularita",
  },
};

export default function ModelCatalogPage() {
  const router = useRouter();
  const { locale, plan, preferences, updatePreferences, updatePlan, modelStats, modelStatsStatus } = useToolkit();
  const t = copy[locale];
  const filters = preferences.modelCatalogFilters;
  const host = hostEnvironmentOptions.find(item => item.id === plan.hostEnvironmentId) ?? hostEnvironmentOptions[0];
  const optimization = optimizationOptions.find(item => item.id === plan.optimizationId) ?? optimizationOptions[0];
  const poolVram = plan.selected.reduce((sum, id) => {
    const gpu = gpuDatabase.find(item => item.id === id);
    return sum + (gpu ? Math.max(0, gpu.vram - host.reservedVramGb) : 0);
  }, 0);
  const licenses = [...new Set(modelCatalogProfiles.map(model => model.license))].sort();
  const updateFilters = (patch: Partial<ModelCatalogFiltersV1>) => updatePreferences({ modelCatalogFilters: { ...filters, ...patch } });
  const popularity = (model: (typeof modelCatalogProfiles)[number]) => modelStats[model.popularityId]?.downloads ?? model.downloads;
  const memoryFor = (model: (typeof modelCatalogProfiles)[number], bytes: number) => {
    const weights = model.params * bytes * 1.08;
    const contextK = Math.min(plan.contextK, model.maxContextK);
    const kv = model.kvCacheGbPer1kTokens * contextK * optimization.kvCacheMultiplier;
    return { weights, kv, total: weights + kv };
  };
  const filtered = useMemo(() => {
    const query = filters.query.trim().toLocaleLowerCase();
    return modelCatalogProfiles.filter(model => {
      const searchable = `${model.name} ${model.hfId} ${model.architecture} ${model.license} ${model.modalities.join(" ")} ${model.useCases[locale].join(" ")}`.toLocaleLowerCase();
      const q4 = memoryFor(model, 0.56).total;
      return (!query || searchable.includes(query))
        && (filters.architecture === "all" || model.architecture === filters.architecture)
        && model.params >= filters.minParamsB
        && model.maxContextK >= filters.minContextK
        && Number(model.released.slice(0, 4)) >= filters.releaseFrom
        && (filters.modality === "all" || model.modalities.includes(filters.modality))
        && (filters.license === "all" || model.license === filters.license)
        && (filters.maxRequiredVramGb === null || q4 <= filters.maxRequiredVramGb);
    }).sort((a, b) => filters.sort === "release" ? b.released.localeCompare(a.released) : filters.sort === "parameters" ? b.params - a.params : popularity(b) - popularity(a));
  }, [filters, locale, modelStats, optimization.kvCacheMultiplier, plan.contextK]);

  const useModel = (id: string, maxContextK: number) => {
    updatePlan({ modelId: id, contextK: Math.min(plan.contextK, maxContextK) as typeof plan.contextK });
    router.push("/planner");
  };

  return (
    <main className="toolkitPage catalogPage modelCatalogPage">
      <section className="subappHero"><span className="eyebrow">{t.eyebrow}</span><h1>{t.title}</h1><p>{t.intro}</p><div className="poolBadge"><span>{t.pool}</span><b>{poolVram ? `${poolVram.toFixed(1)} GB` : t.noGpu}</b></div></section>
      <section className="catalogFilters modelFilters toolkitCard">
        <label className="wideFilter"><span>{t.search}</span><input type="search" value={filters.query} onChange={event => updateFilters({ query: event.target.value })} placeholder="Qwen, coding, Apache…" /></label>
        <label><span>{t.architecture}</span><select value={filters.architecture} onChange={event => updateFilters({ architecture: event.target.value as ModelCatalogFiltersV1["architecture"] })}><option value="all">{t.all}</option><option>Dense</option><option>MoE</option><option>MoA</option></select></label>
        <label><span>{t.size} (B)</span><input type="number" min="0" value={filters.minParamsB} onChange={event => updateFilters({ minParamsB: Number(event.target.value) })} /></label>
        <label><span>{t.context} (K)</span><input type="number" min="0" value={filters.minContextK} onChange={event => updateFilters({ minContextK: Number(event.target.value) })} /></label>
        <label><span>{t.release}</span><input type="number" min="2020" max="2026" value={filters.releaseFrom} onChange={event => updateFilters({ releaseFrom: Number(event.target.value) })} /></label>
        <label><span>{t.modality}</span><select value={filters.modality} onChange={event => updateFilters({ modality: event.target.value as ModelCatalogFiltersV1["modality"] })}><option value="all">{t.all}</option><option value="text">{t.text}</option><option value="image">{t.image}</option></select></label>
        <label><span>{t.license}</span><select value={filters.license} onChange={event => updateFilters({ license: event.target.value })}><option value="all">{t.all}</option>{licenses.map(license => <option key={license}>{license}</option>)}</select></label>
        <label><span>{t.maxMemory} (GB)</span><input type="number" min="1" value={filters.maxRequiredVramGb ?? ""} placeholder="—" onChange={event => updateFilters({ maxRequiredVramGb: event.target.value ? Number(event.target.value) : null })} /></label>
        <label><span>{t.sort}</span><select value={filters.sort} onChange={event => updateFilters({ sort: event.target.value as ModelCatalogFiltersV1["sort"] })}><option value="popularity">{t.popularity}</option><option value="release">{t.newest}</option><option value="parameters">{t.parameters}</option></select></label>
      </section>
      <div className="catalogMeta"><b>{filtered.length}</b> {t.results}<span>{modelStatsStatus === "fallback" ? t.snapshot : t[modelStatsStatus]}</span></div>
      {filtered.length ? <section className="modelGrid">{filtered.map(model => <article className="modelCard" key={model.id}><div className="modelCardTop"><div><span>{model.architecture}</span>{model.modalities.map(modality => <span key={modality}>{t[modality]}</span>)}</div><time>{model.released}</time></div><h2>{model.name}</h2><p>{model.summary[locale]}</p><div className="modelStats"><span><small>{t.parameters}</small><b>{model.params}B</b>{model.activeParams < model.params && <em>{model.activeParams}B {t.active}</em>}</span><span><small>{t.contextLabel}</small><b>{model.maxContextK === 1024 ? "1M" : `${model.maxContextK}K`}</b></span><span><small>{t.popularity}</small><b>{model.preset ? "—" : new Intl.NumberFormat(locale, { notation: "compact" }).format(popularity(model))}</b></span></div><div className="memoryMatrix">{quantizationProfiles.map(quant => {
          const memory = memoryFor(model, quant.bytesPerParameter);
          const fits = poolVram > 0 && memory.total <= poolVram;
          return <div key={quant.id} className={fits ? "fits" : ""}><b>{quant.label}</b><span>{memory.total.toFixed(1)} GB</span><small>{memory.weights.toFixed(1)} {t.weight} + {memory.kv.toFixed(1)} {t.kv}</small><em>{poolVram ? (fits ? t.fits : t.noFit) : t.noGpu}</em></div>;
        })}</div><dl className="modelMeta"><div><dt>{t.license}</dt><dd><a href={model.licenseUrl} target="_blank" rel="noopener noreferrer">{model.license} ↗</a></dd></div><div><dt>{t.useCases}</dt><dd>{model.useCases[locale].join(" · ")}</dd></div>{model.ollamaTag && <div><dt>{t.ollama}</dt><dd><code>{model.ollamaTag}</code></dd></div>}<div><dt>{t.deployment}</dt><dd>{model.deploymentHints[locale]}</dd></div></dl><div className="cardActions"><button className="primary" type="button" onClick={() => useModel(model.id, model.maxContextK)}>{t.use}</button><a className="secondary linkButton" href={model.source ?? `https://huggingface.co/${model.hfId}`} target="_blank" rel="noopener noreferrer">{t.modelCard} ↗</a></div></article>)}</section> : <p className="emptyState catalogEmpty">{t.noResults}</p>}
    </main>
  );
}
