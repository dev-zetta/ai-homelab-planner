export type ResourceLocale = "en" | "cs";

export type ResourceCategoryId =
  | "apps-runtimes"
  | "models-formats"
  | "hardware-compatibility"
  | "benchmark-monitor"
  | "deploy-operate";

export type ResourceKind =
  | "application"
  | "runtime"
  | "catalog"
  | "format"
  | "guide"
  | "compatibility"
  | "benchmark"
  | "monitoring"
  | "deployment"
  | "networking";

export type ResourceStatus = "official" | "community";
export type ResourcePlatform = "Web" | "Linux" | "Windows" | "macOS";
export type ResourceVendor = "Vendor neutral" | "NVIDIA" | "AMD" | "Intel" | "Apple" | "CPU";

export type LocalizedResourceText = Record<ResourceLocale, string>;

export type ResourceCategory = {
  id: ResourceCategoryId;
  label: LocalizedResourceText;
  description: LocalizedResourceText;
};

export type Resource = {
  id: string;
  title: string;
  url: string;
  category: ResourceCategoryId;
  kind: ResourceKind;
  description: LocalizedResourceText;
  owner: string;
  status: ResourceStatus;
  platforms: ResourcePlatform[];
  vendors: ResourceVendor[];
  tags: string[];
  featured: boolean;
  lastVerifiedAt: "2026-09-03";
};

/** Public schema name used by the toolkit data layer. */
export type ResourceLink = Resource;

export const resourceCategories: ResourceCategory[] = [
  {
    id: "apps-runtimes",
    label: { en: "Apps & runtimes", cs: "Aplikace a runtime" },
    description: {
      en: "Run, serve, and use local models.",
      cs: "Spouštění, poskytování a používání lokálních modelů.",
    },
  },
  {
    id: "models-formats",
    label: { en: "Models & formats", cs: "Modely a formáty" },
    description: {
      en: "Find models and understand their metadata and quantizations.",
      cs: "Vyhledávání modelů a porozumění jejich metadatům a kvantizacím.",
    },
  },
  {
    id: "hardware-compatibility",
    label: { en: "Hardware compatibility", cs: "Kompatibilita hardwaru" },
    description: {
      en: "Check current vendor and runtime support before buying hardware.",
      cs: "Ověření aktuální podpory výrobců a runtime před nákupem hardwaru.",
    },
  },
  {
    id: "benchmark-monitor",
    label: { en: "Benchmark & monitor", cs: "Benchmarky a monitoring" },
    description: {
      en: "Measure throughput, utilization, memory, temperature, and power.",
      cs: "Měření propustnosti, vytížení, paměti, teploty a spotřeby.",
    },
  },
  {
    id: "deploy-operate",
    label: { en: "Deploy & operate", cs: "Nasazení a provoz" },
    description: {
      en: "Containerize services and reach a homelab safely.",
      cs: "Kontejnerizace služeb a bezpečný přístup k homelabu.",
    },
  },
];

export const resources: Resource[] = [
  {
    id: "llama-cpp",
    title: "llama.cpp",
    url: "https://github.com/ggml-org/llama.cpp",
    category: "apps-runtimes",
    kind: "runtime",
    description: {
      en: "Portable C/C++ inference engine for GGUF models with CPU and multiple GPU backends.",
      cs: "Přenosný inferenční engine v C/C++ pro modely GGUF s podporou CPU a několika GPU backendů.",
    },
    owner: "ggml-org",
    status: "official",
    platforms: ["Linux", "Windows", "macOS"],
    vendors: ["NVIDIA", "AMD", "Intel", "Apple", "CPU"],
    tags: ["GGUF", "CUDA", "HIP", "Vulkan", "Metal", "SYCL"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "ollama",
    title: "Ollama",
    url: "https://docs.ollama.com/",
    category: "apps-runtimes",
    kind: "runtime",
    description: {
      en: "Local model runner and API with straightforward model installation and lifecycle management.",
      cs: "Lokální runtime a API se snadnou instalací modelů a správou jejich životního cyklu.",
    },
    owner: "Ollama",
    status: "official",
    platforms: ["Linux", "Windows", "macOS"],
    vendors: ["NVIDIA", "AMD", "Apple", "CPU"],
    tags: ["API", "GGUF", "CLI", "model management"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "lm-studio",
    title: "LM Studio",
    url: "https://lmstudio.ai/docs/app",
    category: "apps-runtimes",
    kind: "application",
    description: {
      en: "Desktop application for discovering, downloading, chatting with, and serving local models.",
      cs: "Desktopová aplikace pro vyhledávání, stahování, chatování a poskytování lokálních modelů.",
    },
    owner: "LM Studio",
    status: "official",
    platforms: ["Linux", "Windows", "macOS"],
    vendors: ["NVIDIA", "AMD", "Intel", "Apple", "CPU"],
    tags: ["desktop", "GGUF", "MLX", "local server", "GUI"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "open-webui",
    title: "Open WebUI",
    url: "https://docs.openwebui.com/",
    category: "apps-runtimes",
    kind: "application",
    description: {
      en: "Self-hosted, browser-based interface for Ollama and OpenAI-compatible model servers.",
      cs: "Self-hostované webové rozhraní pro Ollama a modelové servery kompatibilní s OpenAI API.",
    },
    owner: "Open WebUI",
    status: "official",
    platforms: ["Web", "Linux", "Windows", "macOS"],
    vendors: ["Vendor neutral"],
    tags: ["web UI", "self-hosted", "RAG", "multi-user"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "jan",
    title: "Jan",
    url: "https://jan.ai/docs/",
    category: "apps-runtimes",
    kind: "application",
    description: {
      en: "Open-source desktop client for private local chat and compatible model providers.",
      cs: "Open-source desktopový klient pro soukromý lokální chat a kompatibilní poskytovatele modelů.",
    },
    owner: "Jan",
    status: "official",
    platforms: ["Linux", "Windows", "macOS"],
    vendors: ["NVIDIA", "AMD", "Intel", "Apple", "CPU"],
    tags: ["desktop", "offline", "open source", "GUI"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "vllm",
    title: "vLLM",
    url: "https://docs.vllm.ai/",
    category: "apps-runtimes",
    kind: "runtime",
    description: {
      en: "High-throughput inference and OpenAI-compatible serving for production-oriented workloads.",
      cs: "Vysoce propustná inference a server kompatibilní s OpenAI API pro produkční zátěž.",
    },
    owner: "vLLM project",
    status: "official",
    platforms: ["Linux", "macOS"],
    vendors: ["NVIDIA", "AMD", "Intel", "Apple", "CPU"],
    tags: ["serving", "throughput", "multi-GPU", "API"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "sglang",
    title: "SGLang",
    url: "https://docs.sglang.io/",
    category: "apps-runtimes",
    kind: "runtime",
    description: {
      en: "High-performance serving framework for generative models, structured output, and agentic workloads.",
      cs: "Výkonný serving framework pro generativní modely, strukturovaný výstup a agentní úlohy.",
    },
    owner: "SGLang project",
    status: "official",
    platforms: ["Linux"],
    vendors: ["NVIDIA", "AMD", "Intel"],
    tags: ["serving", "RadixAttention", "agents", "multi-GPU"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "anythingllm",
    title: "AnythingLLM",
    url: "https://docs.anythingllm.com/",
    category: "apps-runtimes",
    kind: "application",
    description: {
      en: "Desktop and self-hosted workspace for local document chat, RAG, and agent workflows.",
      cs: "Desktopový a self-hostovaný pracovní prostor pro lokální chat s dokumenty, RAG a agenty.",
    },
    owner: "Mintplex Labs",
    status: "official",
    platforms: ["Web", "Linux", "Windows", "macOS"],
    vendors: ["Vendor neutral"],
    tags: ["RAG", "documents", "agents", "self-hosted"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "hugging-face-models",
    title: "Hugging Face model catalog",
    url: "https://huggingface.co/models?pipeline_tag=text-generation&sort=trending",
    category: "models-formats",
    kind: "catalog",
    description: {
      en: "Browse trending text-generation checkpoints, model cards, files, licenses, and community artifacts.",
      cs: "Procházení trendujících textových checkpointů, model cards, souborů, licencí a komunitních artefaktů.",
    },
    owner: "Hugging Face",
    status: "official",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["models", "checkpoints", "safetensors", "discovery"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "hugging-face-gguf-guide",
    title: "Hugging Face GGUF guide",
    url: "https://huggingface.co/docs/hub/gguf",
    category: "models-formats",
    kind: "format",
    description: {
      en: "Reference for GGUF metadata, tensor inspection, quantization types, and compatible tools.",
      cs: "Přehled metadat GGUF, kontroly tensorů, typů kvantizace a kompatibilních nástrojů.",
    },
    owner: "Hugging Face",
    status: "official",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["GGUF", "quantization", "metadata", "format"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "hugging-face-gguf-models",
    title: "GGUF models on Hugging Face",
    url: "https://huggingface.co/models?library=gguf",
    category: "models-formats",
    kind: "catalog",
    description: {
      en: "Search the Hub specifically for downloadable GGUF model repositories and quantizations.",
      cs: "Vyhledávání repozitářů modelů a kvantizací GGUF ke stažení přímo na Hubu.",
    },
    owner: "Hugging Face",
    status: "official",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["GGUF", "models", "download", "quantization"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "ollama-library",
    title: "Ollama model library",
    url: "https://ollama.com/library",
    category: "models-formats",
    kind: "catalog",
    description: {
      en: "Curated model tags and variants that can be pulled and run directly with Ollama.",
      cs: "Kurátorované modelové tagy a varianty, které lze přímo stáhnout a spustit v Ollama.",
    },
    owner: "Ollama",
    status: "official",
    platforms: ["Web", "Linux", "Windows", "macOS"],
    vendors: ["Vendor neutral"],
    tags: ["models", "Ollama", "tags", "download"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "hugging-face-model-cards",
    title: "Hugging Face model cards",
    url: "https://huggingface.co/docs/hub/model-cards",
    category: "models-formats",
    kind: "guide",
    description: {
      en: "Understand model metadata, intended uses, limitations, licenses, datasets, and evaluation results.",
      cs: "Vysvětlení metadat modelu, zamýšleného použití, omezení, licencí, datasetů a výsledků evaluace.",
    },
    owner: "Hugging Face",
    status: "official",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["metadata", "license", "evaluation", "responsible AI"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "nvidia-cuda-gpus",
    title: "CUDA GPU compute capability",
    url: "https://developer.nvidia.com/cuda/gpus",
    category: "hardware-compatibility",
    kind: "compatibility",
    description: {
      en: "Official mapping of NVIDIA GPU models to CUDA compute capabilities and architecture generations.",
      cs: "Oficiální přiřazení modelů GPU NVIDIA ke schopnostem CUDA a generacím architektur.",
    },
    owner: "NVIDIA",
    status: "official",
    platforms: ["Web", "Linux", "Windows"],
    vendors: ["NVIDIA"],
    tags: ["CUDA", "compute capability", "drivers", "GPU"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "amd-rocm-system-requirements",
    title: "ROCm system requirements",
    url: "https://rocm.docs.amd.com/projects/install-on-linux/en/latest/reference/system-requirements.html",
    category: "hardware-compatibility",
    kind: "compatibility",
    description: {
      en: "Current official AMD GPU, operating-system, kernel, and platform support tables for ROCm on Linux.",
      cs: "Aktuální oficiální tabulky podpory GPU AMD, operačních systémů, kernelů a platforem pro ROCm na Linuxu.",
    },
    owner: "AMD",
    status: "official",
    platforms: ["Web", "Linux"],
    vendors: ["AMD"],
    tags: ["ROCm", "Linux", "support matrix", "drivers"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "intel-llama-cpp-sycl",
    title: "Run LLMs on Intel GPUs with llama.cpp",
    url: "https://www.intel.com/content/www/us/en/developer/articles/technical/run-llms-on-gpus-using-llama-cpp.html",
    category: "hardware-compatibility",
    kind: "guide",
    description: {
      en: "Intel's setup and verification guide for the llama.cpp SYCL backend on Arc, integrated, Flex, and Max GPUs.",
      cs: "Průvodce Intelu nastavením a ověřením SYCL backendu llama.cpp pro GPU Arc, integrované GPU, Flex a Max.",
    },
    owner: "Intel",
    status: "official",
    platforms: ["Web", "Linux", "Windows"],
    vendors: ["Intel"],
    tags: ["SYCL", "oneAPI", "Arc", "llama.cpp"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "vllm-gpu-installation",
    title: "vLLM GPU support matrix",
    url: "https://docs.vllm.ai/en/stable/getting_started/installation/gpu/",
    category: "hardware-compatibility",
    kind: "compatibility",
    description: {
      en: "Runtime-specific requirements and feature links for NVIDIA, AMD, Intel, and Apple GPU backends.",
      cs: "Požadavky runtime a odkazy na podporované funkce backendů GPU NVIDIA, AMD, Intel a Apple.",
    },
    owner: "vLLM project",
    status: "official",
    platforms: ["Web", "Linux", "macOS"],
    vendors: ["NVIDIA", "AMD", "Intel", "Apple"],
    tags: ["vLLM", "CUDA", "ROCm", "XPU", "Metal"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "hugging-face-hardware-fit",
    title: "Hugging Face hardware compatibility",
    url: "https://huggingface.co/docs/hub/en/hardware",
    category: "hardware-compatibility",
    kind: "guide",
    description: {
      en: "Guide to the Hub's saved-hardware and quantization-fit estimates for GGUF and MLX repositories.",
      cs: "Průvodce odhady vhodné kvantizace pro uložený hardware u repozitářů GGUF a MLX na Hubu.",
    },
    owner: "Hugging Face",
    status: "official",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["fit", "VRAM", "GGUF", "MLX"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "llama-bench",
    title: "llama-bench",
    url: "https://github.com/ggml-org/llama.cpp/tree/master/tools/llama-bench",
    category: "benchmark-monitor",
    kind: "benchmark",
    description: {
      en: "Official llama.cpp tool for repeatable prompt-processing and token-generation performance tests.",
      cs: "Oficiální nástroj llama.cpp pro opakovatelné testy zpracování promptu a generování tokenů.",
    },
    owner: "ggml-org",
    status: "official",
    platforms: ["Linux", "Windows", "macOS"],
    vendors: ["NVIDIA", "AMD", "Intel", "Apple", "CPU"],
    tags: ["benchmark", "tokens/s", "JSON", "GGUF"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "mlperf-inference",
    title: "MLPerf Inference",
    url: "https://docs.mlcommons.org/inference/",
    category: "benchmark-monitor",
    kind: "benchmark",
    description: {
      en: "Architecture-neutral inference benchmark definitions, scenarios, quality targets, and submitted results.",
      cs: "Architekturně neutrální definice benchmarků inference, scénáře, cíle kvality a zveřejněné výsledky.",
    },
    owner: "MLCommons",
    status: "official",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["benchmark", "inference", "latency", "throughput"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "nvidia-smi",
    title: "NVIDIA System Management Interface",
    url: "https://docs.nvidia.com/deploy/nvidia-smi/",
    category: "benchmark-monitor",
    kind: "monitoring",
    description: {
      en: "Command-line reference for NVIDIA utilization, VRAM, power, temperature, clocks, and processes.",
      cs: "Referenční příručka příkazového nástroje NVIDIA pro vytížení, VRAM, příkon, teplotu, takty a procesy.",
    },
    owner: "NVIDIA",
    status: "official",
    platforms: ["Linux", "Windows"],
    vendors: ["NVIDIA"],
    tags: ["nvidia-smi", "telemetry", "power", "VRAM"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "amd-smi",
    title: "AMD SMI",
    url: "https://rocm.docs.amd.com/projects/amdsmi/en/latest/how-to/amdsmi-cli-tool.html",
    category: "benchmark-monitor",
    kind: "monitoring",
    description: {
      en: "AMD's command-line tool for GPU metrics, processes, topology, power, temperature, and VRAM monitoring.",
      cs: "Příkazový nástroj AMD pro monitoring metrik GPU, procesů, topologie, příkonu, teploty a VRAM.",
    },
    owner: "AMD",
    status: "official",
    platforms: ["Linux"],
    vendors: ["AMD"],
    tags: ["amd-smi", "ROCm", "telemetry", "power", "VRAM"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "intel-xpu-manager",
    title: "Intel XPU Manager and XPU-SMI",
    url: "https://dgpu-docs.intel.com/driver/verification.html",
    category: "benchmark-monitor",
    kind: "monitoring",
    description: {
      en: "Official discovery, diagnostics, and telemetry commands for supported Intel data-center GPUs.",
      cs: "Oficiální příkazy pro detekci, diagnostiku a telemetrii podporovaných datacentrových GPU Intel.",
    },
    owner: "Intel",
    status: "official",
    platforms: ["Linux"],
    vendors: ["Intel"],
    tags: ["xpu-smi", "XPUM", "telemetry", "diagnostics"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "docker-compose",
    title: "Docker Compose",
    url: "https://docs.docker.com/compose/",
    category: "deploy-operate",
    kind: "deployment",
    description: {
      en: "Define and operate multi-container local-AI services with a versionable YAML configuration.",
      cs: "Definice a provoz více kontejnerů lokálních AI služeb pomocí verzovatelné konfigurace YAML.",
    },
    owner: "Docker",
    status: "official",
    platforms: ["Linux", "Windows", "macOS"],
    vendors: ["Vendor neutral"],
    tags: ["containers", "Compose", "YAML", "self-hosted"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "nvidia-container-toolkit",
    title: "NVIDIA Container Toolkit",
    url: "https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/",
    category: "deploy-operate",
    kind: "deployment",
    description: {
      en: "Configure supported container engines so Linux containers can access NVIDIA GPUs and driver capabilities.",
      cs: "Nastavení podporovaných kontejnerových enginů pro přístup linuxových kontejnerů ke GPU NVIDIA a ovladačům.",
    },
    owner: "NVIDIA",
    status: "official",
    platforms: ["Linux"],
    vendors: ["NVIDIA"],
    tags: ["containers", "CUDA", "Docker", "GPU passthrough"],
    featured: true,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "rocm-docker",
    title: "ROCm with Docker",
    url: "https://rocm.docs.amd.com/projects/install-on-linux/en/latest/how-to/docker.html",
    category: "deploy-operate",
    kind: "deployment",
    description: {
      en: "AMD's guidance for exposing ROCm-capable GPUs and required devices to Linux containers.",
      cs: "Průvodce AMD zpřístupněním GPU s podporou ROCm a potřebných zařízení linuxovým kontejnerům.",
    },
    owner: "AMD",
    status: "official",
    platforms: ["Linux"],
    vendors: ["AMD"],
    tags: ["containers", "ROCm", "Docker", "GPU passthrough"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "rightnow-gpu-database",
    title: "RightNow GPU Database",
    url: "https://github.com/RightNow-AI/RightNow-GPU-Database",
    category: "hardware-compatibility",
    kind: "catalog",
    description: {
      en: "Open GPU specification dataset used as the pinned upstream source for this toolkit's bundled hardware catalog.",
      cs: "Otevřená databáze specifikací GPU použitá jako připnutý zdroj přibaleného katalogu hardwaru v tomto nástroji.",
    },
    owner: "RightNow AI",
    status: "community",
    platforms: ["Web"],
    vendors: ["Vendor neutral"],
    tags: ["GPU database", "specifications", "open data", "catalog"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
  {
    id: "tailscale",
    title: "Tailscale knowledge base",
    url: "https://tailscale.com/kb/",
    category: "deploy-operate",
    kind: "networking",
    description: {
      en: "Documentation for encrypted private networking and controlled remote access to homelab services.",
      cs: "Dokumentace šifrované privátní sítě a řízeného vzdáleného přístupu ke službám v homelabu.",
    },
    owner: "Tailscale",
    status: "official",
    platforms: ["Web", "Linux", "Windows", "macOS"],
    vendors: ["Vendor neutral"],
    tags: ["networking", "VPN", "remote access", "security"],
    featured: false,
    lastVerifiedAt: "2026-09-03",
  },
];
