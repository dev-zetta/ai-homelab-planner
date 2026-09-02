"use client";

import { useEffect, useMemo, useState } from "react";
import { type Locale, translations } from "./locales";

type GpuState = "owned" | "candidate" | "archived";
type Workload = "llmInference" | "training" | "imageGeneration" | "development";

type Gpu = {
  id: string;
  name: string;
  vendor: "NVIDIA" | "AMD" | "Intel";
  vram: number;
  watts: number;
  price: number;
  score: number;
  bus: string;
  state: GpuState;
  note: Record<Locale, string>;
};

const defaultGpus: Gpu[] = [
  { id: "mi50", name: "Instinct MI50", vendor: "AMD", vram: 16, watts: 300, price: 4500, score: 29, bus: "PCIe", state: "owned", note: { en: "Affordable VRAM, older ROCm", cs: "Levná VRAM, starší ROCm" } },
  { id: "5060ti", name: "RTX 5060 Ti", vendor: "NVIDIA", vram: 16, watts: 180, price: 13990, score: 48, bus: "Oculink", state: "owned", note: { en: "Efficient CUDA node", cs: "Efektivní CUDA uzel" } },
  { id: "3090", name: "RTX 3090", vendor: "NVIDIA", vram: 24, watts: 350, price: 19000, score: 76, bus: "PCIe", state: "candidate", note: { en: "Strong VRAM-to-price ratio", cs: "Silný poměr VRAM / cena" } },
  { id: "pro4000", name: "RTX PRO 4000 SFF", vendor: "NVIDIA", vram: 24, watts: 70, price: 44900, score: 62, bus: "PCIe", state: "candidate", note: { en: "Quiet and efficient 24 GB node", cs: "Tichý a úsporný 24GB uzel" } },
  { id: "r9700", name: "Radeon AI PRO R9700", vendor: "AMD", vram: 32, watts: 300, price: 29900, score: 84, bus: "PCIe 5.0", state: "candidate", note: { en: "32 GB with a high local ceiling", cs: "32 GB, vysoký lokální strop" } },
  { id: "arcb50", name: "Arc Pro B50", vendor: "Intel", vram: 16, watts: 70, price: 10500, score: 32, bus: "PCIe", state: "candidate", note: { en: "Efficient oneAPI alternative", cs: "Úsporná alternativa, oneAPI" } },
  { id: "v100", name: "Tesla V100 32GB", vendor: "NVIDIA", vram: 32, watts: 300, price: 15500, score: 53, bus: "PCIe", state: "candidate", note: { en: "Plenty of HBM, older CUDA", cs: "Hodně HBM, starší CUDA" } },
  { id: "m60", name: "Tesla M60", vendor: "NVIDIA", vram: 16, watts: 300, price: 2200, score: 9, bus: "PCIe", state: "archived", note: { en: "2× 8 GB; VRAM is not pooled", cs: "2× 8 GB; VRAM se nesčítá" } },
  { id: "k80", name: "Tesla K80", vendor: "NVIDIA", vram: 24, watts: 300, price: 1500, score: 5, bus: "PCIe", state: "archived", note: { en: "2× 12 GB; very old architecture", cs: "2× 12 GB; velmi stará architektura" } }
];

const modelOptions = [
  { label: "8B", params: 8 },
  { label: "14B", params: 14 },
  { label: "32B", params: 32 },
  { label: "70B", params: 70 }
];

const quantOptions = [
  { label: "Q4", bytes: 0.56 },
  { label: "Q5", bytes: 0.69 },
  { label: "Q8", bytes: 1.06 },
  { label: "FP16", bytes: 2 }
];

const workloadIds: Workload[] = ["llmInference", "training", "imageGeneration", "development"];

const legacyWorkloads: Record<string, Workload> = {
  "LLM inference": "llmInference",
  "Trénování / LoRA": "training",
  "Image generation": "imageGeneration",
  "Vývoj a experimenty": "development",
};

export default function Home() {
  const [locale, setLocale] = useState<Locale>("en");
  const gpus = defaultGpus;
  const [selected, setSelected] = useState<string[]>(["mi50", "5060ti", "3090"]);
  const [model, setModel] = useState(14);
  const [quant, setQuant] = useState(0.56);
  const [hours, setHours] = useState(6);
  const [electricity, setElectricity] = useState(6.3);
  const [budget, setBudget] = useState(30000);
  const [workload, setWorkload] = useState<Workload>("llmInference");
  const [onlyFits, setOnlyFits] = useState(false);
  const [notice, setNotice] = useState("");
  const [mobileFilters, setMobileFilters] = useState(false);

  const t = translations[locale];
  const money = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-CZ" : "cs-CZ", { style: "currency", currency: "CZK", maximumFractionDigits: 0 }), [locale]);
  const num = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-CZ" : "cs-CZ", { maximumFractionDigits: 1 }), [locale]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ai-homelab-plan");
      if (saved) {
        const state = JSON.parse(saved);
        if (Array.isArray(state.selected)) setSelected(state.selected);
        if (typeof state.model === "number") setModel(state.model);
        if (typeof state.quant === "number") setQuant(state.quant);
        if (typeof state.hours === "number") setHours(state.hours);
        if (typeof state.electricity === "number") setElectricity(state.electricity);
        if (typeof state.budget === "number") setBudget(state.budget);
        if (typeof state.workload === "string") {
          const normalized = legacyWorkloads[state.workload] ?? state.workload;
          if (workloadIds.includes(normalized as Workload)) setWorkload(normalized as Workload);
        }
      }
    } catch { /* malformed local state is safely ignored */ }
    try {
      const savedLocale = localStorage.getItem("ai-homelab-locale");
      if (savedLocale === "en" || savedLocale === "cs") setLocale(savedLocale);
    } catch { /* unavailable local storage is safely ignored */ }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem("ai-homelab-locale", locale);
    } catch { /* unavailable local storage is safely ignored */ }
  }, [locale]);

  const requiredVram = model * quant * 1.18;
  const selectedGpus = gpus.filter(g => selected.includes(g.id));
  const maxScore = Math.max(...gpus.map(g => g.score));

  const plan = useMemo(() => {
    const totalVram = selectedGpus.reduce((sum, g) => sum + g.vram, 0);
    const totalWatts = selectedGpus.reduce((sum, g) => sum + g.watts, 0);
    const purchase = selectedGpus.filter(g => g.state !== "owned").reduce((sum, g) => sum + g.price, 0);
    const effectiveScore = selectedGpus.reduce((sum, g) => sum + g.score, 0) * (workload === "imageGeneration" ? 0.82 : workload === "training" ? 0.72 : 1);
    const annualEnergy = totalWatts / 1000 * hours * 365;
    const annualCost = annualEnergy * electricity;
    const fitsSingle = selectedGpus.some(g => g.vram >= requiredVram);
    const fitsPool = totalVram >= requiredVram;
    return { totalVram, totalWatts, purchase, effectiveScore, annualEnergy, annualCost, fitsSingle, fitsPool };
  }, [selectedGpus, hours, electricity, requiredVram, workload]);

  const recommendation = useMemo(() => {
    const candidates = gpus
      .filter(g => g.state === "candidate" && g.price <= budget && (!onlyFits || g.vram >= requiredVram))
      .map(g => ({ ...g, utility: (g.score * 0.55 + g.vram * 1.8 + 12000 / g.watts) / Math.max(g.price / 10000, 0.5) }))
      .sort((a, b) => b.utility - a.utility);
    return candidates[0] ?? null;
  }, [gpus, budget, onlyFits, requiredVram]);

  const toggleGpu = (id: string) => {
    setSelected(curr => curr.includes(id) ? curr.filter(x => x !== id) : [...curr, id]);
  };

  const savePlan = () => {
    localStorage.setItem("ai-homelab-plan", JSON.stringify({ selected, model, quant, hours, electricity, budget, workload }));
    setNotice(t.savedNotice);
    window.setTimeout(() => setNotice(""), 2600);
  };

  const exportPlan = () => {
    const payload = { exportedAt: new Date().toISOString(), workload, model: `${model}B`, quantization: quantOptions.find(q => q.bytes === quant)?.label, inputs: { hoursPerDay: hours, electricityCzkPerKwh: electricity, budgetCzk: budget }, selectedGpus, totals: plan };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "ai-homelab-plan.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main>
      <header className="topbar">
        <div className="brand"><span className="brandMark">Z</span><span>AI Homelab <b>Planner</b></span></div>
        <div className="headerActions">
          <span className="privateBadge"><i /> {t.privateSpace}</span>
          <button className="languageButton" onClick={() => setLocale(locale === "en" ? "cs" : "en")} title={t.switchLanguage} aria-label={t.switchLanguage}>{locale === "en" ? "CS" : "EN"}</button>
          <button className="secondary" onClick={exportPlan}>{t.exportJson}</button>
          <button className="primary" onClick={savePlan}>{t.savePlan}</button>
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
          <div className="pulseMeta"><span>{t.requirement}</span><b>{num.format(requiredVram)} GB VRAM</b><small>{model}B · {quantOptions.find(q => q.bytes === quant)?.label}</small></div>
        </div>
      </section>

      <section className="workspace section">
        <div className={`controlPanel ${mobileFilters ? "open" : ""}`}>
          <button className="mobileFilter" onClick={() => setMobileFilters(v => !v)}>{t.planParameters} <span>{mobileFilters ? "−" : "+"}</span></button>
          <div className="controlsBody">
            <div className="controlHeader"><span>01</span><h2>{t.computeGoal}</h2></div>
            <label>{t.workload}<select value={workload} onChange={e => setWorkload(e.target.value as Workload)}>{workloadIds.map(id => <option key={id} value={id}>{t.workloadOptions[id]}</option>)}</select></label>
            <label>{t.modelSize}<div className="segmented">{modelOptions.map(m => <button key={m.params} className={model === m.params ? "active" : ""} onClick={() => setModel(m.params)}>{m.label}</button>)}</div></label>
            <label>{t.quantization}<div className="segmented">{quantOptions.map(q => <button key={q.label} className={quant === q.bytes ? "active" : ""} onClick={() => setQuant(q.bytes)}>{q.label}</button>)}</div></label>
            <Range label={t.upgradeBudget} value={budget} min={5000} max={80000} step={1000} suffix={money.format(budget)} onChange={setBudget} />
            <Range label={t.dailyRuntime} value={hours} min={1} max={24} step={1} suffix={`${hours} h`} onChange={setHours} />
            <Range label={t.electricityPrice} value={electricity} min={3} max={12} step={0.1} suffix={`${num.format(electricity)} ${locale === "en" ? "CZK" : "Kč"}/kWh`} onChange={setElectricity} />
            <label className="switchRow"><span><b>{t.onlyFits}</b><small>{t.onlyFitsHelp}</small></span><input type="checkbox" checked={onlyFits} onChange={e => setOnlyFits(e.target.checked)} /><i /></label>
          </div>
        </div>

        <div className="results">
          <div className="metrics">
            <Metric label={t.vramInPlan} value={`${plan.totalVram} GB`} detail={plan.fitsSingle ? t.fitsSingle : plan.fitsPool ? t.requiresSharding : t.insufficientCapacity} tone={plan.fitsSingle ? "good" : plan.fitsPool ? "warn" : "bad"} />
            <Metric label={t.estimatedPower} value={`${plan.totalWatts} W`} detail={`${num.format(plan.annualEnergy)} kWh ${t.perYear}`} tone="neutral" />
            <Metric label={t.annualOperatingCost} value={money.format(plan.annualCost)} detail={`${money.format(plan.annualCost / 12)} ${t.monthly}`} tone="neutral" />
            <Metric label={t.newInvestment} value={money.format(plan.purchase)} detail={plan.purchase <= budget ? `${t.budgetRemaining} ${money.format(budget - plan.purchase)}` : `${t.overBudget} ${money.format(plan.purchase - budget)}`} tone={plan.purchase <= budget ? "good" : "bad"} />
          </div>

          <div className="card comparisonCard">
            <div className="cardTitle"><div><span>02</span><h2>{t.gpuLab}</h2></div><p>{t.gpuLabHelp}</p></div>
            <div className="gpuTable">
              <div className="gpuRow gpuHead"><span>{t.gpuState}</span><span>VRAM</span><span>{t.relativePerformance}</span><span>{t.power}</span><span>{t.price}</span><span /></div>
              {gpus.map(gpu => {
                const active = selected.includes(gpu.id);
                const fits = gpu.vram >= requiredVram;
                return <button key={gpu.id} className={`gpuRow ${active ? "selected" : ""}`} onClick={() => toggleGpu(gpu.id)}>
                  <span className="gpuName"><i className={`vendor ${gpu.vendor.toLowerCase()}`} /> <span><b>{gpu.name}</b><small>{t.state[gpu.state]} · {gpu.bus} · {gpu.note[locale]}</small></span></span>
                  <span><b>{gpu.vram} GB</b><small className={fits ? "fit" : "noFit"}>{fits ? t.modelFits : t.modelDoesNotFit}</small></span>
                  <span className="score"><i><u style={{ width: `${gpu.score / maxScore * 100}%` }} /></i><b>{gpu.score}</b></span>
                  <span>{gpu.watts} W</span>
                  <span>{money.format(gpu.price)}</span>
                  <span className="check">{active ? "✓" : "+"}</span>
                </button>;
              })}
            </div>
            <p className="dataNote">{t.dataNote}</p>
          </div>
        </div>
      </section>

      <section className="decision section">
        <div className="decisionHead"><div><span>03</span><h2>{t.recommendedArchitecture}</h2></div><div className={`status ${plan.fitsSingle ? "ready" : "review"}`}><i />{plan.fitsSingle ? t.ready : t.checkVram}</div></div>
        <div className="decisionGrid">
          <div className="topology card">
            <div className="node primaryNode"><span>{t.controllerNode}</span><b>Proxmox + Apps VM</b><small>{t.controllerDetails}</small></div>
            <div className="connector"><i /><i /><i /></div>
            <div className="workerGrid">
              {selectedGpus.slice(0, 3).map((g, i) => <div className="node" key={g.id}><span>WORKER {String(i + 1).padStart(2, "0")}</span><b>{g.name}</b><small>{g.vram} GB · {g.watts} W · {g.vendor}</small></div>)}
              {selectedGpus.length === 0 && <div className="emptyNode">{t.selectOneGpu}</div>}
            </div>
            {selectedGpus.length > 3 && <p className="moreNodes">{t.moreNodes(selectedGpus.length - 3)}</p>}
          </div>
          <aside className="recommendation">
            <span className="recLabel">{t.bestNextStep}</span>
            {recommendation ? <><h3>{recommendation.name}</h3><p>{recommendation.note[locale]}. {t.recommendationReason}</p><div className="recStats"><span><small>VRAM</small><b>{recommendation.vram} GB</b></span><span><small>{t.power}</small><b>{recommendation.watts} W</b></span><span><small>{t.estimatedPrice}</small><b>{money.format(recommendation.price)}</b></span></div><button className="primary wide" onClick={() => !selected.includes(recommendation.id) && setSelected([...selected, recommendation.id])}>{selected.includes(recommendation.id) ? t.alreadyInPlan : t.addToPlan}</button></> : <><h3>{t.expandBudgetTitle}</h3><p>{t.noCandidate}</p></>}
          </aside>
        </div>
      </section>

      <footer><span>AI Homelab Planner</span><span>{t.footerPrivacy}</span></footer>
      {notice && <div className="toast">✓ {notice}</div>}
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
