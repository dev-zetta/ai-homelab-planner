"use client";

import Link from "next/link";
import { useToolkit } from "../../../components/toolkit-provider";
import type { RequirementCheck, SystemProfile } from "../../../lib/toolkit-types";
import { gpuDatabase } from "../../gpu-database";
import { modelProfiles, optimizationOptions, softwareOptions } from "../../planner-data";

const copy = {
  en: {
    eyebrow: "PLANNING ESTIMATE", title: "Check the rest of the system.", intro: "Size host RAM, free model storage, PSU capacity, and physical GPU slots around the current draft. Blank inputs stay unknown.",
    inputs: "Measured host inputs", ram: "Installed RAM", storage: "Free model storage", psu: "PSU rating", hostPeak: "Non-GPU host peak", slots: "Full-length GPU slots", slotUnit: "slots", headroom: "PSU headroom", blank: "Leave blank if unknown", results: "Estimated requirements", required: "Required", available: "Available", pass: "Pass", fail: "Insufficient", unknown: "Unknown", warnings: "Compatibility notes", noWarnings: "No additional compatibility warning for the current selections.",
    psuFormula: "GPU maximum board power plus host peak, divided by remaining headroom, rounded up to 50 W.", ramFormula: "16 GB system reserve plus 120% of model memory offloaded from VRAM, rounded up to 8 GB.", storageFormula: "Quantized model weights × 1.25 plus 10 GB, rounded up to 10 GB.", slotsFormula: "One full-length slot per selected GPU.",
    noGpu: "No GPU is selected, so this is not a complete system plan.", mixed: "Mixed-vendor GPU pools usually require separate backends and manual validation.", windowsRuntime: "vLLM and SGLang are not supported as native Windows recipes in this toolkit; use a supported Linux environment or validate WSL/container support manually.", experimental: "The selected optimization is experimental and needs runtime-specific validation.", experimentalRuntime: "The selected runtime and GPU vendor combination is experimental and needs hardware-specific validation.", incompatible: "The selected runtime does not officially cover every selected GPU vendor.", slotWarn: "The measured slot count is below the selected GPU count.", caveat: "These are planning estimates—not motherboard PCIe-lane, chassis clearance, cooling, cabling, connector, or electrical certification. Validate the complete build with the hardware and runtime vendors.", planner: "Adjust planner", deploy: "Deployment recipes", maxBoardPower: "maximum GPU board power",
  },
  cs: {
    eyebrow: "PLÁNOVACÍ ODHAD", title: "Zkontrolujte zbytek systému.", intro: "Odhadněte RAM hostitele, volné úložiště, kapacitu zdroje a fyzické GPU sloty pro aktuální koncept. Prázdné vstupy zůstávají neznámé.",
    inputs: "Změřené vstupy hostitele", ram: "Nainstalovaná RAM", storage: "Volné úložiště pro modely", psu: "Výkon zdroje", hostPeak: "Špička hostitele bez GPU", slots: "Plnohodnotné GPU sloty", slotUnit: "slotů", headroom: "Rezerva zdroje", blank: "Nechte prázdné, pokud nevíte", results: "Odhadované požadavky", required: "Požadováno", available: "K dispozici", pass: "Vyhovuje", fail: "Nedostatečné", unknown: "Neznámé", warnings: "Poznámky ke kompatibilitě", noWarnings: "Pro aktuální výběr nejsou další upozornění ke kompatibilitě.",
    psuFormula: "Maximální příkon GPU plus špička hostitele, děleno zbývající rezervou a zaokrouhleno nahoru na 50 W.", ramFormula: "16 GB rezerva systému plus 120 % paměti modelu offloadované z VRAM, zaokrouhleno nahoru na 8 GB.", storageFormula: "Kvantizované váhy modelu × 1,25 plus 10 GB, zaokrouhleno nahoru na 10 GB.", slotsFormula: "Jeden plnohodnotný slot pro každou vybranou GPU.",
    noGpu: "Není vybrána GPU, proto nejde o úplný plán systému.", mixed: "GPU sestavy s více výrobci obvykle vyžadují oddělené backendy a ruční ověření.", windowsRuntime: "vLLM a SGLang nejsou v tomto nástroji podporované jako nativní recepty pro Windows; použijte podporovaný Linux nebo ručně ověřte WSL/kontejner.", experimental: "Vybraná optimalizace je experimentální a vyžaduje ověření v konkrétním runtime.", experimentalRuntime: "Kombinace vybraného runtime a výrobce GPU je experimentální a vyžaduje ověření pro konkrétní hardware.", incompatible: "Vybraný runtime oficiálně nepokrývá všechny výrobce vybraných GPU.", slotWarn: "Zadaný počet slotů je nižší než počet vybraných GPU.", caveat: "Jde o plánovací odhady, nikoli certifikaci PCIe linek základní desky, prostoru skříně, chlazení, kabeláže, konektorů nebo elektroinstalace. Celou sestavu ověřte u výrobců.", planner: "Upravit plán", deploy: "Recepty nasazení", maxBoardPower: "maximální příkon GPU",
  },
};

type NullableProfileKey = "ramGb" | "freeStorageGb" | "psuWatts" | "hostPeakWatts" | "fullLengthGpuSlots";

function RequirementCard({ title, unit, check, formula, locale }: { title: string; unit: string; check: RequirementCheck; formula: string; locale: "en" | "cs" }) {
  const t = copy[locale];
  const format = (value: number | null) => value === null ? "—" : `${new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "en-US", { maximumFractionDigits: 1 }).format(value)} ${unit}`;
  return <article className={`requirementCard ${check.status}`}><div><span>{title}</span><b>{check.status === "pass" ? t.pass : check.status === "fail" ? t.fail : t.unknown}</b></div><dl><div><dt>{t.required}</dt><dd>{format(check.required)}</dd></div><div><dt>{t.available}</dt><dd>{format(check.available)}</dd></div></dl><p>{formula}</p></article>;
}

export default function SystemCheckPage() {
  const { locale, plan, metrics, updatePlan } = useToolkit();
  const t = copy[locale];
  const profile = plan.systemProfile;
  const selectedGpus = plan.selected.flatMap(id => {
    const gpu = gpuDatabase.find(item => item.id === id);
    return gpu ? [gpu] : [];
  });
  const vendors = new Set(selectedGpus.map(gpu => gpu.vendor));
  const software = softwareOptions.find(item => item.id === plan.softwareId) ?? softwareOptions[0];
  const optimization = optimizationOptions.find(item => item.id === plan.optimizationId) ?? optimizationOptions[0];
  const model = modelProfiles.find(item => item.id === plan.modelId) ?? modelProfiles[0];
  const updateProfile = (key: keyof SystemProfile, value: number | null) => updatePlan({ systemProfile: { ...profile, [key]: value } });
  const input = (key: NullableProfileKey, label: string, unit: string, step = "1") => <label><span>{label}</span><div className="unitInput"><input type="number" min="0" step={step} value={profile[key] ?? ""} placeholder={t.blank} onChange={event => updateProfile(key, event.target.value === "" ? null : Number(event.target.value))} /><em>{unit}</em></div></label>;
  const warnings = [
    selectedGpus.length === 0 ? t.noGpu : null,
    vendors.size > 1 ? t.mixed : null,
    plan.hostEnvironmentId === "windowsDesktop" && (plan.softwareId === "vllm" || plan.softwareId === "sglang") ? t.windowsRuntime : null,
    optimization.experimental ? t.experimental : null,
    Object.values(metrics.compatibility.vendorStatuses).some(status => status === "experimental") ? t.experimentalRuntime : null,
    !metrics.compatibility.softwareSupported || !metrics.compatibility.optimizationSupported ? t.incompatible : null,
    metrics.systemRequirements.fullLengthGpuSlots.status === "fail" ? t.slotWarn : null,
  ].filter((value): value is string => Boolean(value));

  return (
    <main className="toolkitPage systemPage">
      <section className="subappHero"><span className="eyebrow">{t.eyebrow}</span><h1>{t.title}</h1><p>{t.intro}</p><div className="heroActions"><Link className="secondary linkButton" href="/planner">{t.planner}</Link><Link className="primary linkButton" href="/tools/deploy">{t.deploy}</Link></div></section>
      <div className="systemLayout">
        <section className="toolkitCard systemInputs"><div className="sectionHeading"><div><span>01</span><h2>{t.inputs}</h2></div></div>{input("ramGb", t.ram, "GB")}{input("freeStorageGb", t.storage, "GB")}{input("psuWatts", t.psu, "W")}{input("hostPeakWatts", t.hostPeak, "W")}{input("fullLengthGpuSlots", t.slots, t.slotUnit)}<label><span>{t.headroom}</span><div className="unitInput"><input type="number" min="0" max="80" value={profile.psuHeadroomPct} onChange={event => updateProfile("psuHeadroomPct", Number(event.target.value))} /><em>%</em></div></label></section>
        <section className="systemSummary toolkitCard"><span>{model.name}</span><h2>{metrics.requiredVramGb.toFixed(1)} GB VRAM</h2><p>{selectedGpus.length} GPU · {metrics.maxGpuWatts} W {t.maxBoardPower} · {software.name}</p><div className={`statusBadge ${metrics.fitsGpuPool ? "pass" : "fail"}`}>{metrics.fitsGpuPool ? t.pass : t.fail}</div></section>
      </div>
      <section className="toolkitSection"><div className="sectionHeading"><div><span>02</span><h2>{t.results}</h2></div></div><div className="requirementsGrid"><RequirementCard title={t.psu} unit="W" check={metrics.systemRequirements.psuWatts} formula={t.psuFormula} locale={locale} /><RequirementCard title={t.ram} unit="GB" check={metrics.systemRequirements.ramGb} formula={t.ramFormula} locale={locale} /><RequirementCard title={t.storage} unit="GB" check={metrics.systemRequirements.storageGb} formula={t.storageFormula} locale={locale} /><RequirementCard title={t.slots} unit="" check={metrics.systemRequirements.fullLengthGpuSlots} formula={t.slotsFormula} locale={locale} /></div></section>
      <section className="toolkitCard systemWarnings"><div className="sectionHeading"><div><span>03</span><h2>{t.warnings}</h2></div></div>{warnings.length ? <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul> : <p className="good">✓ {t.noWarnings}</p>}</section>
      <p className="methodCaveat">{t.caveat}</p>
    </main>
  );
}
