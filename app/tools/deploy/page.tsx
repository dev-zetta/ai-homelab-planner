"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useToolkit } from "../../../components/toolkit-provider";
import { generateDeploymentRecipe } from "../../../lib/deployment-recipes";
import { saveTextDocument } from "../../../lib/platform";
import type { DeploymentDraftV1, RecipeRuntime } from "../../../lib/toolkit-types";
import { modelCatalogProfiles } from "../../model-catalog-data";
import { softwareOptions } from "../../planner-data";

const copy = {
  en: {
    checkpointWeights: "Pinned checkpoint weights",
    availableGpu: "Usable GPU memory",
    eyebrow: "SAFE, COPY-ONLY OUTPUT", title: "Generate a deployment recipe.", intro: "Create a reviewed Docker CLI command and Compose file from the current draft. The toolkit never executes commands or asks for secrets.",
    inputs: "Recipe inputs", runtime: "Runtime", model: "Derived model", context: "Derived context", gpus: "Derived GPU count", tp: "Tensor parallelism", gguf: "Absolute GGUF path", ollama: "Ollama tag", lan: "Allow LAN access", localOnly: "Bound to 127.0.0.1 by default", lanWarning: "LAN mode binds to 0.0.0.0. Add authentication, firewall rules, and TLS before exposing it beyond a trusted network.", generate: "Generated output", command: "Docker CLI", compose: "Compose YAML", copy: "Copy", copied: "Copied", download: "Download Compose", unavailable: "A safe automatic recipe cannot be generated yet.", issues: "Resolve these items", warnings: "Warnings", prerequisites: "Prerequisites", endpoint: "Endpoint", image: "Container image", followUp: "Follow-up command", safety: "Commands are shown for review only. Values are validated before interpolation; no command is executed by this application.", planner: "Adjust current plan", publicOnly: "Public checkpoints only; gated model authentication is intentionally outside the generator.",
  },
  cs: {
    checkpointWeights: "Váhy připnutého checkpointu",
    availableGpu: "Použitelná paměť GPU",
    eyebrow: "BEZPEČNÝ VÝSTUP POUZE KE KOPÍROVÁNÍ", title: "Vytvořte recept nasazení.", intro: "Vytvořte kontrolovatelný Docker CLI příkaz a Compose soubor z aktuálního konceptu. Nástroj nikdy nespouští příkazy ani nepožaduje tajné údaje.",
    inputs: "Vstupy receptu", runtime: "Runtime", model: "Odvozený model", context: "Odvozený kontext", gpus: "Odvozený počet GPU", tp: "Tensorový paralelismus", gguf: "Absolutní cesta GGUF", ollama: "Ollama tag", lan: "Povolit přístup z LAN", localOnly: "Ve výchozím stavu pouze 127.0.0.1", lanWarning: "Režim LAN naslouchá na 0.0.0.0. Před přístupem mimo důvěryhodnou síť přidejte autentizaci, firewall a TLS.", generate: "Vytvořený výstup", command: "Docker CLI", compose: "Compose YAML", copy: "Kopírovat", copied: "Zkopírováno", download: "Stáhnout Compose", unavailable: "Bezpečný automatický recept zatím nelze vytvořit.", issues: "Vyřešte tyto položky", warnings: "Upozornění", prerequisites: "Požadavky", endpoint: "Adresa", image: "Kontejnerový obraz", followUp: "Následný příkaz", safety: "Příkazy jsou pouze ke kontrole. Hodnoty se před vložením ověřují a aplikace žádný příkaz nespouští.", planner: "Upravit aktuální plán", publicOnly: "Pouze veřejné checkpointy; autentizace uzavřených modelů je záměrně mimo generátor.",
  },
};

export default function DeployPage() {
  const { locale, plan, preferences, updatePreferences, updatePlan } = useToolkit();
  const t = copy[locale];
  const persisted = preferences.deploymentDraft;
  const [copied, setCopied] = useState<"cli" | "compose" | null>(null);
  const selectedModel = modelCatalogProfiles.find(model => model.id === plan.modelId) ?? modelCatalogProfiles[0];
  const preferredRuntime: RecipeRuntime = plan.softwareId === "transformers" ? persisted.runtime : plan.softwareId;
  const gpuCount = Math.max(1, plan.selected.length);
  const draft: DeploymentDraftV1 = {
    ...persisted,
    runtime: preferredRuntime,
    modelId: plan.modelId,
    contextK: plan.contextK,
    gpuCount,
    tensorParallel: preferredRuntime === "vllm" || preferredRuntime === "sglang" ? gpuCount : 1,
  };
  const updateDraft = (patch: Partial<DeploymentDraftV1>) => updatePreferences({ deploymentDraft: { ...draft, ...patch } });
  const result = useMemo(() => generateDeploymentRecipe(plan, draft, locale), [draft, locale, plan]);

  const copyText = async (kind: "cli" | "compose", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  return (
    <main className="toolkitPage deployPage">
      <section className="subappHero"><span className="eyebrow">{t.eyebrow}</span><h1>{t.title}</h1><p>{t.intro}</p><div className="heroActions"><Link className="secondary linkButton" href="/planner">{t.planner}</Link></div></section>
      <div className="deployLayout">
        <section className="toolkitCard recipeInputs"><div className="sectionHeading"><div><span>01</span><h2>{t.inputs}</h2></div></div>
          <label><span>{t.runtime}</span><select value={draft.runtime} onChange={event => { const runtime = event.target.value as RecipeRuntime; updatePlan({ softwareId: runtime }); updateDraft({ runtime, tensorParallel: runtime === "vllm" || runtime === "sglang" ? gpuCount : 1 }); }}>{softwareOptions.filter(option => option.id !== "transformers").map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
          <label><span>{t.model}</span><input value={selectedModel.name} readOnly /></label>
          <div className="derivedInputs"><label><span>{t.context}</span><input value={`${plan.contextK}K`} readOnly /></label><label><span>{t.gpus}</span><input value={plan.selected.length} readOnly /></label></div>
          {(draft.runtime === "vllm" || draft.runtime === "sglang") && <label><span>{t.tp}</span><input type="number" min="1" max={gpuCount} value={draft.tensorParallel} readOnly /></label>}
          {draft.runtime === "llamaCpp" && <label><span>{t.gguf}</span><input value={draft.ggufPath} onChange={event => updateDraft({ ggufPath: event.target.value })} placeholder="/srv/models/model-q4.gguf" autoComplete="off" /></label>}
          {draft.runtime === "ollama" && <label><span>{t.ollama}</span><input value={draft.ollamaTag} onChange={event => updateDraft({ ollamaTag: event.target.value })} placeholder={selectedModel.ollamaTag ?? "model:variant"} autoComplete="off" /></label>}
          <label className="lanToggle"><input type="checkbox" checked={draft.bindHost === "0.0.0.0"} onChange={event => updateDraft({ bindHost: event.target.checked ? "0.0.0.0" : "127.0.0.1" })} /><span><b>{t.lan}</b><small>{draft.bindHost === "0.0.0.0" ? t.lanWarning : t.localOnly}</small></span></label>
          {(draft.runtime === "vllm" || draft.runtime === "sglang") && <p className="panelNote">{t.publicOnly}</p>}
        </section>

        <section className="recipeOutput"><div className="sectionHeading"><div><span>02</span><h2>{t.generate}</h2></div></div>
          {!result.ok ? <div className="recipeUnavailable"><strong>{t.unavailable}</strong><h3>{t.issues}</h3><ul>{result.issues.map(issue => <li key={`${issue.field}-${issue.code}`}>{issue.message}</li>)}</ul></div> : <>
            <div className="recipeSummary"><span><small>{t.endpoint}</small><b>{result.recipe.endpoint}</b></span><span><small>{t.image}</small><b>{result.recipe.image}</b></span></div>
            {result.recipe.checkpoint && <div className="recipeSummary">
              <span><small>{t.checkpointWeights}</small><b>{result.recipe.checkpoint.weightsGiB.toFixed(1)} GiB · {result.recipe.checkpoint.precision}</b></span>
              <span><small>{t.availableGpu}</small><b>{result.recipe.checkpoint.usableGpuGiB.toFixed(1)} GiB</b></span>
            </div>}
            {result.warnings.length > 0 && <div className="recipeWarnings"><h3>{t.warnings}</h3><ul>{result.warnings.map(item => <li key={item.code}>{item.message}</li>)}</ul></div>}
            <div className="codePanel"><div><b>{t.command}</b><button type="button" onClick={() => copyText("cli", result.recipe.cli)}>{copied === "cli" ? t.copied : t.copy}</button></div><pre><code>{result.recipe.cli}</code></pre></div>
            <div className="codePanel"><div><b>{t.compose}</b><span><button type="button" onClick={() => copyText("compose", result.recipe.compose)}>{copied === "compose" ? t.copied : t.copy}</button><button type="button" onClick={() => void saveTextDocument({ suggestedName: "compose.ai-homelab.yml", contents: result.recipe.compose, mimeType: "application/yaml", extensions: ["yml", "yaml"] })}>{t.download}</button></span></div><pre><code>{result.recipe.compose}</code></pre></div>
            {result.recipe.followUpCommands.map(command => <div className="codePanel compactCode" key={command}><div><b>{t.followUp}</b><button type="button" onClick={() => copyText("cli", command)}>{t.copy}</button></div><pre><code>{command}</code></pre></div>)}
            <div className="prerequisites"><h3>{t.prerequisites}</h3><ul>{result.recipe.prerequisites.map(item => <li key={item.code}>{item.message}</li>)}</ul></div>
          </>}
          <p className="methodCaveat">{t.safety}</p>
        </section>
      </div>
    </main>
  );
}
