import { modelProfiles, type ModelProfile } from "./planner-data";
import type { Locale } from "./locales";

export type ModelCatalogProfile = ModelProfile & {
  license: string;
  licenseUrl: string;
  modalities: Array<"text" | "image">;
  useCases: Record<Locale, string[]>;
  ollamaTag?: string;
  deploymentHints: Record<Locale, string>;
};

type Metadata = Omit<ModelCatalogProfile, keyof ModelProfile>;

const genericMetadata: Metadata = {
  license: "See model card",
  licenseUrl: "https://huggingface.co/docs/hub/model-cards",
  modalities: ["text"],
  useCases: {
    en: ["chat", "reasoning", "local inference"],
    cs: ["chat", "uvažování", "lokální inference"],
  },
  deploymentHints: {
    en: "Check the model card and runtime release notes before deployment.",
    cs: "Před nasazením ověřte kartu modelu a poznámky k vydání runtime.",
  },
};

const metadata: Record<string, Partial<Metadata>> = {
  "qwen3-8b": { license: "Apache-2.0", ollamaTag: "qwen3:8b" },
  "qwen3-coder-30b": {
    license: "Apache-2.0",
    ollamaTag: "qwen3-coder:30b",
    useCases: { en: ["coding", "agents", "tool use"], cs: ["programování", "agenti", "nástroje"] },
  },
  "qwen3-6-35b": { license: "Apache-2.0", useCases: { en: ["reasoning", "chat", "agents"], cs: ["uvažování", "chat", "agenti"] } },
  "gpt-oss-20b": { license: "Apache-2.0", ollamaTag: "gpt-oss:20b" },
  "qwen3-4b-2507": { license: "Apache-2.0", ollamaTag: "qwen3:4b" },
  "glm-4-7-flash": { license: "MIT", useCases: { en: ["coding", "agents", "reasoning"], cs: ["programování", "agenti", "uvažování"] } },
  "gemma-4-26b": {
    license: "Gemma Terms",
    modalities: ["text", "image"],
    useCases: { en: ["vision", "chat", "reasoning"], cs: ["obraz", "chat", "uvažování"] },
  },
  "granite-4-1-8b": { license: "Apache-2.0", useCases: { en: ["RAG", "tool use", "enterprise"], cs: ["RAG", "nástroje", "podnikové použití"] } },
  "nemotron-3-5-30b": {
    license: "NVIDIA Open Model License",
    deploymentHints: {
      en: "Optimized NVIDIA formats may need recent CUDA and serving releases.",
      cs: "Optimalizované formáty NVIDIA mohou vyžadovat novější CUDA a runtime.",
    },
  },
  "qwen2-5-7b-instruct": { license: "Apache-2.0", ollamaTag: "qwen2.5:7b" },
  "llama-3-1-8b-instruct": { license: "Llama 3.1 Community", ollamaTag: "llama3.1:8b" },
  "qwen3-14b": { license: "Apache-2.0", ollamaTag: "qwen3:14b" },
  "qwen3-32b": { license: "Apache-2.0", ollamaTag: "qwen3:32b" },
  "gpt-oss-120b": { license: "Apache-2.0", ollamaTag: "gpt-oss:120b" },
  "deepseek-r1-distill-32b": { license: "MIT", ollamaTag: "deepseek-r1:32b" },
  "gemma-3-27b-it": { license: "Gemma Terms", modalities: ["text", "image"], ollamaTag: "gemma3:27b" },
  "phi-4": { license: "MIT", ollamaTag: "phi4:14b" },
  "llama-3-3-70b-instruct": { license: "Llama 3.3 Community", ollamaTag: "llama3.3:70b" },
  "qwen3-coder-next": {
    license: "Apache-2.0",
    useCases: { en: ["coding", "agents", "repositories"], cs: ["programování", "agenti", "repozitáře"] },
  },
  "together-moa-qwen3-4b-x3": {
    license: "Composite — verify each agent",
    licenseUrl: "https://github.com/togethercomputer/MoA",
    useCases: { en: ["research", "multi-agent", "evaluation"], cs: ["výzkum", "multi-agent", "hodnocení"] },
    deploymentHints: {
      en: "Manual orchestration only. Automatic single-model recipes are disabled.",
      cs: "Pouze ruční orchestrace. Automatické recepty pro jeden model jsou vypnuté.",
    },
  },
  "together-moa-qwen3-8b-x3": {
    license: "Composite — verify each agent",
    licenseUrl: "https://github.com/togethercomputer/MoA",
    useCases: { en: ["research", "multi-agent", "evaluation"], cs: ["výzkum", "multi-agent", "hodnocení"] },
    deploymentHints: {
      en: "Manual orchestration only. Automatic single-model recipes are disabled.",
      cs: "Pouze ruční orchestrace. Automatické recepty pro jeden model jsou vypnuté.",
    },
  },
};

export const modelCatalogProfiles: ModelCatalogProfile[] = modelProfiles.map(profile => {
  const extra = metadata[profile.id] ?? {};
  return {
    ...profile,
    ...genericMetadata,
    ...extra,
    licenseUrl: extra.licenseUrl ?? (profile.hfId ? `https://huggingface.co/${profile.hfId}` : genericMetadata.licenseUrl),
  };
});

export const quantizationProfiles = [
  { id: "q4", label: "Q4", bytesPerParameter: 0.56 },
  { id: "q5", label: "Q5", bytesPerParameter: 0.69 },
  { id: "q8", label: "Q8", bytesPerParameter: 1.06 },
  { id: "fp16", label: "FP16", bytesPerParameter: 2 },
] as const;
