import { gpuDatabase } from "../app/gpu-database";
import { modelCatalogProfiles } from "../app/model-catalog-data";
import type {
  GpuVendor,
  Locale,
  PlanStateV2,
  RecipeInput,
  RecipeInputField,
  RecipeRuntime,
  RecipeValidationIssue,
} from "./toolkit-types";

export type DeploymentRecipeMessages = Record<Locale, string>;

export interface DeploymentRecipeIssue extends RecipeValidationIssue {
  messages: DeploymentRecipeMessages;
}

export interface DeploymentRecipeNotice {
  code: string;
  message: string;
  messages: DeploymentRecipeMessages;
}

export interface DeploymentRecipe {
  runtime: RecipeRuntime;
  vendor: GpuVendor;
  modelId: string;
  modelName: string;
  modelReference: string;
  bindHost: "127.0.0.1" | "0.0.0.0";
  port: number;
  endpoint: string;
  image: string;
  cli: string;
  compose: string;
  followUpCommands: string[];
  prerequisites: DeploymentRecipeNotice[];
}

export type DeploymentRecipeResult =
  | {
    ok: true;
    valid: true;
    value: RecipeInput;
    recipe: DeploymentRecipe;
    issues: [];
    warnings: DeploymentRecipeNotice[];
  }
  | {
    ok: false;
    valid: false;
    value: null;
    recipe: null;
    issues: DeploymentRecipeIssue[];
    warnings: DeploymentRecipeNotice[];
  };

type NormalizedBindHost = DeploymentRecipe["bindHost"];

interface RuntimeSpec {
  image: string;
  port: number;
  serviceName: string;
  containerName: string;
}

const recipeRuntimes: readonly RecipeRuntime[] = ["llamaCpp", "ollama", "vllm", "sglang"];
const gpuById = new Map(gpuDatabase.map(gpu => [gpu.id, gpu]));
const modelById = new Map(modelCatalogProfiles.map(model => [model.id, model]));

const runtimeImages: Record<RecipeRuntime, Partial<Record<GpuVendor, string>>> = {
  llamaCpp: {
    NVIDIA: "ghcr.io/ggml-org/llama.cpp:server-cuda",
    AMD: "ghcr.io/ggml-org/llama.cpp:server-rocm",
    Intel: "ghcr.io/ggml-org/llama.cpp:server-intel",
  },
  ollama: {
    NVIDIA: "ollama/ollama:latest",
    AMD: "ollama/ollama:rocm",
  },
  vllm: {
    NVIDIA: "vllm/vllm-openai:latest",
    AMD: "vllm/vllm-openai-rocm:latest",
    Intel: "vllm/vllm-openai-xpu:latest",
  },
  sglang: {
    NVIDIA: "lmsysorg/sglang:latest-runtime",
  },
};

const runtimePorts: Record<RecipeRuntime, number> = {
  llamaCpp: 8080,
  ollama: 11434,
  vllm: 8000,
  sglang: 30000,
};

const runtimeNames: Record<RecipeRuntime, string> = {
  llamaCpp: "llama.cpp",
  ollama: "Ollama",
  vllm: "vLLM",
  sglang: "SGLang",
};

function localeOrEnglish(locale: Locale): Locale {
  return locale === "cs" ? "cs" : "en";
}

function issue(
  locale: Locale,
  field: RecipeInputField,
  code: string,
  messages: DeploymentRecipeMessages,
): DeploymentRecipeIssue {
  return { field, code, messages, message: messages[localeOrEnglish(locale)] };
}

function notice(locale: Locale, code: string, messages: DeploymentRecipeMessages): DeploymentRecipeNotice {
  return { code, messages, message: messages[localeOrEnglish(locale)] };
}

function isRecipeRuntime(value: unknown): value is RecipeRuntime {
  return typeof value === "string" && recipeRuntimes.includes(value as RecipeRuntime);
}

function normalizeBindHost(value: unknown): NormalizedBindHost | null {
  if (value === "localhost" || value === "127.0.0.1") return "127.0.0.1";
  if (value === "0.0.0.0") return "0.0.0.0";
  return null;
}

function finiteInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && Number.isInteger(value)
    && value >= minimum
    && value <= maximum;
}

function normalizeGgufPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (
    path.length === 0
    || path.length > 500
    || !path.startsWith("/")
    || !path.toLowerCase().endsWith(".gguf")
    || !/^\/[A-Za-z0-9._@+\/\- ]+$/.test(path)
    || path.split("/").includes("..")
  ) {
    return null;
  }
  return path;
}

function normalizeOllamaTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const tag = value.trim();
  if (
    tag.length === 0
    || tag.length > 200
    || tag.includes("//")
    || tag.split("/").includes("..")
    || !/^[A-Za-z0-9][A-Za-z0-9._/-]*(?::[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(tag)
  ) {
    return null;
  }
  return tag;
}

function isSafeHuggingFaceId(value: string): boolean {
  return value.length <= 200 && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(value);
}

/** Serialize one POSIX shell argument. No caller-supplied value is emitted without this step. */
function shellArgument(value: string): string {
  if (/^[A-Za-z0-9_./:=,@%+\-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

function shellCommand(arguments_: string[]): string {
  const rendered = arguments_.map(shellArgument);
  if (rendered.length <= 3) return rendered.join(" ");
  const continuation = " \\\n  ";
  return rendered.slice(0, 2).join(" ") + continuation + rendered.slice(2).join(continuation);
}

function yamlScalar(value: string): string {
  return JSON.stringify(value);
}

function yamlStringArray(values: string[]): string {
  return `[${values.map(yamlScalar).join(", ")}]`;
}

function visibleDeviceIds(gpuCount: number): string {
  return Array.from({ length: gpuCount }, (_, index) => String(index)).join(",");
}

function dockerGpuArguments(vendor: GpuVendor, gpuCount: number): string[] {
  if (vendor === "NVIDIA") return ["--gpus", String(gpuCount)];
  if (vendor === "AMD") {
    return [
      "--device", "/dev/kfd",
      "--device", "/dev/dri",
      "--group-add", "video",
      "--env", `HIP_VISIBLE_DEVICES=${visibleDeviceIds(gpuCount)}`,
    ];
  }
  return [
    "--device", "/dev/dri",
    "--group-add", "video",
    "--env", "ONEAPI_DEVICE_SELECTOR=level_zero:gpu",
    "--env", `ZE_AFFINITY_MASK=${visibleDeviceIds(gpuCount)}`,
  ];
}

function composeGpuLines(vendor: GpuVendor, gpuCount: number): string[] {
  if (vendor === "NVIDIA") {
    return [
      "    deploy:",
      "      resources:",
      "        reservations:",
      "          devices:",
      "            - driver: nvidia",
      `              count: ${gpuCount}`,
      "              capabilities: [\"gpu\"]",
    ];
  }
  if (vendor === "AMD") {
    return [
      "    devices:",
      `      - ${yamlScalar("/dev/kfd:/dev/kfd")}`,
      `      - ${yamlScalar("/dev/dri:/dev/dri")}`,
      `    group_add: ${yamlStringArray(["video"])}`,
    ];
  }
  return [
    "    devices:",
    `      - ${yamlScalar("/dev/dri:/dev/dri")}`,
    `    group_add: ${yamlStringArray(["video"])}`,
  ];
}

function composeGpuEnvironment(vendor: GpuVendor, gpuCount: number): Record<string, string> {
  if (vendor === "AMD") return { HIP_VISIBLE_DEVICES: visibleDeviceIds(gpuCount) };
  if (vendor === "Intel") {
    return {
      ONEAPI_DEVICE_SELECTOR: "level_zero:gpu",
      ZE_AFFINITY_MASK: visibleDeviceIds(gpuCount),
    };
  }
  return {};
}

function runtimeSpec(runtime: RecipeRuntime, vendor: GpuVendor): RuntimeSpec | null {
  const image = runtimeImages[runtime][vendor];
  if (!image) return null;
  const serviceName = runtime === "llamaCpp" ? "llama-cpp" : runtime;
  return {
    image,
    port: runtimePorts[runtime],
    serviceName,
    containerName: `ai-homelab-${serviceName}`,
  };
}

function vendorPrerequisite(locale: Locale, vendor: GpuVendor): DeploymentRecipeNotice {
  if (vendor === "NVIDIA") {
    return notice(locale, "nvidia_container_toolkit", {
      en: "Install a compatible NVIDIA driver and NVIDIA Container Toolkit before starting the container.",
      cs: "Před spuštěním kontejneru nainstalujte kompatibilní ovladač NVIDIA a NVIDIA Container Toolkit.",
    });
  }
  if (vendor === "AMD") {
    return notice(locale, "rocm_container_access", {
      en: "Install a compatible Linux ROCm driver and make /dev/kfd and /dev/dri available to Docker.",
      cs: "Nainstalujte kompatibilní linuxový ovladač ROCm a zpřístupněte Dockeru /dev/kfd a /dev/dri.",
    });
  }
  return notice(locale, "intel_container_access", {
    en: "Install a compatible Intel GPU/oneAPI driver and make /dev/dri available to Docker.",
    cs: "Nainstalujte kompatibilní ovladač Intel GPU/oneAPI a zpřístupněte Dockeru /dev/dri.",
  });
}

function basePrerequisites(locale: Locale, vendor: GpuVendor): DeploymentRecipeNotice[] {
  return [
    notice(locale, "docker_compose", {
      en: "Docker Engine with the Compose v2 plugin is required.",
      cs: "Je vyžadován Docker Engine s pluginem Compose v2.",
    }),
    vendorPrerequisite(locale, vendor),
  ];
}

function environmentLines(environment: Record<string, string>): string[] {
  const entries = Object.entries(environment);
  if (entries.length === 0) return [];
  return [
    "    environment:",
    ...entries.map(([key, value]) => `      ${key}: ${yamlScalar(value)}`),
  ];
}

function composeDocument(options: {
  spec: RuntimeSpec;
  bindHost: NormalizedBindHost;
  vendor: GpuVendor;
  gpuCount: number;
  command?: string[];
  environment?: Record<string, string>;
  volumes?: string[];
  namedVolumes?: string[];
  shmSize?: string;
}): string {
  const { spec } = options;
  const lines = [
    "services:",
    `  ${spec.serviceName}:`,
    `    image: ${yamlScalar(spec.image)}`,
    `    container_name: ${yamlScalar(spec.containerName)}`,
    "    restart: unless-stopped",
    "    ports:",
    `      - ${yamlScalar(`${options.bindHost}:${spec.port}:${spec.port}`)}`,
  ];

  if (options.shmSize) lines.push(`    shm_size: ${yamlScalar(options.shmSize)}`);
  if (options.volumes && options.volumes.length > 0) {
    lines.push("    volumes:", ...options.volumes.map(volume => `      - ${yamlScalar(volume)}`));
  }
  lines.push(...environmentLines({
    ...composeGpuEnvironment(options.vendor, options.gpuCount),
    ...(options.environment ?? {}),
  }));
  if (options.command) lines.push(`    command: ${yamlStringArray(options.command)}`);
  lines.push(...composeGpuLines(options.vendor, options.gpuCount));

  if (options.namedVolumes && options.namedVolumes.length > 0) {
    lines.push("volumes:", ...options.namedVolumes.map(volume => `  ${volume}:`));
  }
  return `${lines.join("\n")}\n`;
}

function llamaCppRecipe(
  spec: RuntimeSpec,
  bindHost: NormalizedBindHost,
  vendor: GpuVendor,
  gpuCount: number,
  contextTokens: number,
  ggufPath: string,
): Pick<DeploymentRecipe, "cli" | "compose" | "followUpCommands" | "modelReference"> {
  const command = [
    "--model", "/models/model.gguf",
    "--ctx-size", String(contextTokens),
    "--host", "0.0.0.0",
    "--port", String(spec.port),
    "--n-gpu-layers", "999",
    "--split-mode", "layer",
  ];
  const runArguments = [
    "docker", "run", "--detach", "--restart", "unless-stopped",
    "--name", spec.containerName,
    "--publish", `${bindHost}:${spec.port}:${spec.port}`,
    ...dockerGpuArguments(vendor, gpuCount),
    "--volume", `${ggufPath}:/models/model.gguf:ro`,
    spec.image,
    ...command,
  ];
  return {
    cli: shellCommand(runArguments),
    compose: composeDocument({
      spec,
      bindHost,
      vendor,
      gpuCount,
      command,
      volumes: [`${ggufPath}:/models/model.gguf:ro`],
    }),
    followUpCommands: [],
    modelReference: ggufPath,
  };
}

function ollamaRecipe(
  spec: RuntimeSpec,
  bindHost: NormalizedBindHost,
  vendor: GpuVendor,
  gpuCount: number,
  contextTokens: number,
  ollamaTag: string,
): Pick<DeploymentRecipe, "cli" | "compose" | "followUpCommands" | "modelReference"> {
  const environment = {
    OLLAMA_HOST: `0.0.0.0:${spec.port}`,
    OLLAMA_CONTEXT_LENGTH: String(contextTokens),
    ...(vendor === "AMD" ? { HIP_VISIBLE_DEVICES: visibleDeviceIds(gpuCount) } : {}),
  };
  const runArguments = [
    "docker", "run", "--detach", "--restart", "unless-stopped",
    "--name", spec.containerName,
    "--publish", `${bindHost}:${spec.port}:${spec.port}`,
    ...dockerGpuArguments(vendor, gpuCount),
    "--env", `OLLAMA_HOST=${environment.OLLAMA_HOST}`,
    "--env", `OLLAMA_CONTEXT_LENGTH=${contextTokens}`,
    "--volume", "ai-homelab-ollama-data:/root/.ollama",
    spec.image,
  ];
  const pullCommand = shellCommand(["docker", "exec", spec.containerName, "ollama", "pull", ollamaTag]);
  const composePullCommand = shellCommand(["docker", "compose", "exec", spec.serviceName, "ollama", "pull", ollamaTag]);
  return {
    cli: `${shellCommand(runArguments)}\n\n${pullCommand}`,
    compose: composeDocument({
      spec,
      bindHost,
      vendor,
      gpuCount,
      environment,
      volumes: ["ai-homelab-ollama-data:/root/.ollama"],
      namedVolumes: ["ai-homelab-ollama-data"],
    }),
    followUpCommands: [composePullCommand],
    modelReference: ollamaTag,
  };
}

function huggingFaceRecipe(
  runtime: "vllm" | "sglang",
  spec: RuntimeSpec,
  bindHost: NormalizedBindHost,
  vendor: GpuVendor,
  gpuCount: number,
  tensorParallel: number,
  contextTokens: number,
  huggingFaceId: string,
): Pick<DeploymentRecipe, "cli" | "compose" | "followUpCommands" | "modelReference"> {
  const command = runtime === "vllm"
    ? [
      "--model", huggingFaceId,
      "--host", "0.0.0.0",
      "--port", String(spec.port),
      "--max-model-len", String(contextTokens),
      "--tensor-parallel-size", String(tensorParallel),
    ]
    : [
      "python3", "-m", "sglang.launch_server",
      "--model-path", huggingFaceId,
      "--host", "0.0.0.0",
      "--port", String(spec.port),
      "--context-length", String(contextTokens),
      "--tp-size", String(tensorParallel),
    ];
  const environment = {
    ...(vendor === "AMD" ? { HIP_VISIBLE_DEVICES: visibleDeviceIds(gpuCount) } : {}),
    ...(vendor === "Intel" ? {
      ONEAPI_DEVICE_SELECTOR: "level_zero:gpu",
      ZE_AFFINITY_MASK: visibleDeviceIds(gpuCount),
    } : {}),
  };
  const runArguments = [
    "docker", "run", "--detach", "--restart", "unless-stopped",
    "--name", spec.containerName,
    "--publish", `${bindHost}:${spec.port}:${spec.port}`,
    "--shm-size", "8g",
    ...dockerGpuArguments(vendor, gpuCount),
    "--volume", "ai-homelab-hf-cache:/root/.cache/huggingface",
    spec.image,
    ...command,
  ];
  return {
    cli: shellCommand(runArguments),
    compose: composeDocument({
      spec,
      bindHost,
      vendor,
      gpuCount,
      command,
      environment,
      volumes: ["ai-homelab-hf-cache:/root/.cache/huggingface"],
      namedVolumes: ["ai-homelab-hf-cache"],
      shmSize: "8gb",
    }),
    followUpCommands: [],
    modelReference: huggingFaceId,
  };
}

function unsupportedVendorMessages(runtime: RecipeRuntime, vendor: GpuVendor): DeploymentRecipeMessages {
  if (runtime === "sglang" && vendor === "AMD") {
    return {
      en: "SGLang's current ROCm container images are tied to specific AMD architectures and ROCm releases. Select and audit an image manually; an automatic recipe would be unsafe.",
      cs: "Aktuální ROCm obrazy SGLang jsou vázané na konkrétní architektury AMD a verze ROCm. Obraz vyberte a ověřte ručně; automatický recept by nebyl bezpečný.",
    };
  }
  if (runtime === "sglang" && vendor === "Intel") {
    return {
      en: "SGLang has no verified generic Intel XPU container image for this automatic recipe. Use a documented hardware-specific installation instead.",
      cs: "SGLang nemá pro tento automatický recept ověřený obecný obraz pro Intel XPU. Použijte zdokumentovanou instalaci pro konkrétní hardware.",
    };
  }
  if (runtime === "ollama" && vendor === "Intel") {
    return {
      en: "Ollama's Intel GPU path is experimental and has no verified generic Intel container image. This generator will not silently fall back to CPU.",
      cs: "Podpora Intel GPU v Ollamě je experimentální a nemá ověřený obecný kontejnerový obraz. Generátor se proto bez upozornění nepřepne na CPU.",
    };
  }
  return {
    en: `${runtimeNames[runtime]} does not have a verified ${vendor} container recipe in this application.`,
    cs: `${runtimeNames[runtime]} nemá v této aplikaci ověřený kontejnerový recept pro GPU ${vendor}.`,
  };
}

/**
 * Generate Docker CLI and Compose recipes without reading browser or process state.
 * All catalog lookups and user-controlled values are validated before rendering.
 */
export function generateDeploymentRecipe(
  plan: PlanStateV2,
  input: RecipeInput,
  locale: Locale,
): DeploymentRecipeResult {
  const selectedLocale = localeOrEnglish(locale);
  const issues: DeploymentRecipeIssue[] = [];
  const warnings: DeploymentRecipeNotice[] = [];
  const raw = input && typeof input === "object"
    ? input as Partial<Record<RecipeInputField, unknown>>
    : {};

  const runtime = isRecipeRuntime(raw.runtime) ? raw.runtime : null;
  if (!runtime) {
    issues.push(issue(selectedLocale, "runtime", "unsupported_runtime", {
      en: "Choose llama.cpp, Ollama, vLLM, or SGLang.",
      cs: "Vyberte llama.cpp, Ollama, vLLM nebo SGLang.",
    }));
  }

  const bindHost = normalizeBindHost(raw.bindHost);
  if (!bindHost) {
    issues.push(issue(selectedLocale, "bindHost", "unsupported_bind_host", {
      en: "Use localhost or 127.0.0.1 for local access, or 0.0.0.0 to opt into LAN access.",
      cs: "Pro místní přístup použijte localhost nebo 127.0.0.1; adresou 0.0.0.0 výslovně povolíte přístup z LAN.",
    }));
  } else if (bindHost === "0.0.0.0") {
    warnings.push(notice(selectedLocale, "lan_exposure", {
      en: "This exposes the unauthenticated model API to the LAN. Add authentication and firewall rules before using it outside a trusted network.",
      cs: "Tímto zpřístupníte neověřené API modelu v síti LAN. Před použitím mimo důvěryhodnou síť přidejte autentizaci a pravidla firewallu.",
    }));
  }

  const modelId = typeof raw.modelId === "string" ? raw.modelId : "";
  const model = modelById.get(modelId) ?? null;
  if (!model) {
    issues.push(issue(selectedLocale, "modelId", "unknown_model", {
      en: "Choose a model from the current model catalog.",
      cs: "Vyberte model z aktuálního katalogu modelů.",
    }));
  } else if (model.architecture === "MoA") {
    issues.push(issue(selectedLocale, "modelId", "moa_requires_manual_orchestration", {
      en: "Mixture-of-Agents presets need several model servers plus an aggregation layer. A single-runtime recipe cannot deploy them safely; configure the orchestration manually.",
      cs: "Předvolby Mixture-of-Agents vyžadují několik modelových serverů a agregační vrstvu. Recept pro jediný runtime je nemůže bezpečně nasadit; orchestraci nastavte ručně.",
    }));
  }

  const maxContextK = model?.maxContextK ?? 1024;
  const contextK = finiteInteger(raw.contextK, 1, Math.min(1024, maxContextK)) ? raw.contextK : null;
  if (contextK === null) {
    issues.push(issue(selectedLocale, "contextK", "invalid_context", {
      en: model
        ? `Context must be a whole number from 1K through ${Math.min(1024, model.maxContextK)}K for this model.`
        : "Context must be a whole number from 1K through 1024K.",
      cs: model
        ? `Kontext musí být celé číslo od 1K do ${Math.min(1024, model.maxContextK)}K pro tento model.`
        : "Kontext musí být celé číslo od 1K do 1024K.",
    }));
  }

  const gpuCount = finiteInteger(raw.gpuCount, 1, 16) ? raw.gpuCount : null;
  if (gpuCount === null) {
    issues.push(issue(selectedLocale, "gpuCount", "invalid_gpu_count", {
      en: "GPU count must be a whole number from 1 through 16.",
      cs: "Počet GPU musí být celé číslo od 1 do 16.",
    }));
  }

  const tensorParallel = finiteInteger(raw.tensorParallel, 1, 16) ? raw.tensorParallel : null;
  if (tensorParallel === null) {
    issues.push(issue(selectedLocale, "tensorParallel", "invalid_tensor_parallel", {
      en: "Tensor parallelism must be a whole number from 1 through 16.",
      cs: "Tensorový paralelismus musí být celé číslo od 1 do 16.",
    }));
  } else if (gpuCount !== null && tensorParallel > gpuCount) {
    issues.push(issue(selectedLocale, "tensorParallel", "tensor_parallel_exceeds_gpu_count", {
      en: "Tensor parallelism cannot exceed the number of GPUs passed to the container.",
      cs: "Tensorový paralelismus nesmí překročit počet GPU předaných kontejneru.",
    }));
  } else if (runtime && (runtime === "llamaCpp" || runtime === "ollama") && tensorParallel !== 1) {
    issues.push(issue(selectedLocale, "tensorParallel", "runtime_does_not_use_tensor_parallel", {
      en: `${runtimeNames[runtime]} does not use this tensor-parallel setting; set it to 1.`,
      cs: `${runtimeNames[runtime]} toto nastavení tensorového paralelismu nepoužívá; nastavte hodnotu 1.`,
    }));
  }

  const selectedIds = Array.isArray(plan?.selected)
    ? [...new Set(plan.selected.filter((id): id is string => typeof id === "string"))]
    : [];
  const unknownGpuIds = selectedIds.filter(id => !gpuById.has(id));
  if (unknownGpuIds.length > 0) {
    issues.push(issue(selectedLocale, "gpuCount", "unknown_selected_gpu", {
      en: "The plan contains a GPU that is no longer present in the current catalog. Select the hardware again.",
      cs: "Plán obsahuje GPU, které už není v aktuálním katalogu. Vyberte hardware znovu.",
    }));
  }
  const selectedGpus = selectedIds.flatMap(id => {
    const gpu = gpuById.get(id);
    return gpu ? [gpu] : [];
  });
  if (selectedGpus.length === 0) {
    issues.push(issue(selectedLocale, "gpuCount", "gpu_selection_required", {
      en: "Select at least one GPU before generating a deployment recipe.",
      cs: "Před vytvořením receptu pro nasazení vyberte alespoň jednu GPU.",
    }));
  } else if (gpuCount !== null && gpuCount > selectedGpus.length) {
    issues.push(issue(selectedLocale, "gpuCount", "gpu_count_exceeds_plan", {
      en: `The recipe requests ${gpuCount} GPUs, but the plan contains only ${selectedGpus.length}.`,
      cs: `Recept požaduje ${gpuCount} GPU, ale plán obsahuje pouze ${selectedGpus.length}.`,
    }));
  }

  const vendors = [...new Set(selectedGpus.map(gpu => gpu.vendor as GpuVendor))];
  const vendor = vendors.length === 1 ? vendors[0] : null;
  if (vendors.length > 1) {
    issues.push(issue(selectedLocale, "gpuCount", "mixed_gpu_vendors", {
      en: "Automatic recipes require GPUs from one vendor. NVIDIA, AMD, and Intel use different container images and device runtimes.",
      cs: "Automatické recepty vyžadují GPU jednoho výrobce. NVIDIA, AMD a Intel používají odlišné kontejnerové obrazy a ovladače zařízení.",
    }));
  }

  if (plan?.hostEnvironmentId === "windowsDesktop") {
    issues.push(issue(selectedLocale, "runtime", "windows_container_backend_required", {
      en: "Automatic recipes currently target native Linux Docker hosts. Windows needs an explicitly configured WSL2/container backend that this plan does not describe; use a Linux host or configure the runtime manually. Native Ollama for Windows remains a manual option.",
      cs: "Automatické recepty nyní cílí na nativní linuxové hostitele Dockeru. Windows vyžaduje výslovně nastavený backend WSL2/kontejnerů, který tento plán nepopisuje; použijte Linux nebo runtime nastavte ručně. Nativní Ollama pro Windows zůstává ruční možností.",
    }));
  } else if (plan?.hostEnvironmentId !== "headlessLinux" && plan?.hostEnvironmentId !== "linuxDesktop") {
    issues.push(issue(selectedLocale, "runtime", "unsupported_host_environment", {
      en: "Choose a supported Linux host environment before generating a container recipe.",
      cs: "Před vytvořením kontejnerového receptu vyberte podporované linuxové hostitelské prostředí.",
    }));
  }

  const spec = runtime && vendor ? runtimeSpec(runtime, vendor) : null;
  if (runtime && vendor && !spec) {
    issues.push(issue(selectedLocale, "runtime", "unsupported_runtime_vendor", unsupportedVendorMessages(runtime, vendor)));
  }

  let ggufPath: string | null = null;
  if (runtime === "llamaCpp") {
    const rawPath = typeof raw.ggufPath === "string" ? raw.ggufPath.trim() : "";
    ggufPath = normalizeGgufPath(raw.ggufPath);
    if (!rawPath) {
      issues.push(issue(selectedLocale, "ggufPath", "gguf_path_required", {
        en: "llama.cpp needs the absolute path to a local GGUF file; the catalog cannot infer which quantized file you downloaded.",
        cs: "llama.cpp potřebuje absolutní cestu k místnímu souboru GGUF; katalog nedokáže určit, který kvantovaný soubor jste stáhli.",
      }));
    } else if (!ggufPath) {
      issues.push(issue(selectedLocale, "ggufPath", "unsafe_gguf_path", {
        en: "Use a traversal-free absolute Linux path ending in .gguf. Only letters, digits, spaces, '/', '.', '_', '@', '+', and '-' are allowed.",
        cs: "Použijte absolutní linuxovou cestu bez průchodu '..' zakončenou .gguf. Povolena jsou jen písmena bez diakritiky, číslice, mezery a znaky '/', '.', '_', '@', '+' a '-'.",
      }));
    }
  }

  let ollamaTag: string | null = null;
  if (runtime === "ollama") {
    const suppliedTag = typeof raw.ollamaTag === "string" ? raw.ollamaTag.trim() : "";
    const candidateTag = suppliedTag || model?.ollamaTag || "";
    ollamaTag = normalizeOllamaTag(candidateTag);
    if (!candidateTag) {
      issues.push(issue(selectedLocale, "ollamaTag", "ollama_tag_required", {
        en: "This catalog entry has no known Ollama tag. Enter an exact tag such as model:variant.",
        cs: "Tato položka katalogu nemá známý tag Ollama. Zadejte přesný tag, například model:varianta.",
      }));
    } else if (!ollamaTag) {
      issues.push(issue(selectedLocale, "ollamaTag", "unsafe_ollama_tag", {
        en: "Use a valid Ollama registry tag without whitespace, traversal segments, or shell metacharacters.",
        cs: "Použijte platný tag registru Ollama bez mezer, částí pro průchod cestou nebo shellových metaznaků.",
      }));
    }
  }

  let huggingFaceId: string | null = null;
  if (runtime === "vllm" || runtime === "sglang") {
    if (model?.hfId && isSafeHuggingFaceId(model.hfId)) {
      huggingFaceId = model.hfId;
    } else if (model && model.architecture !== "MoA") {
      issues.push(issue(selectedLocale, "modelId", "missing_hugging_face_id", {
        en: "This model has no validated Hugging Face repository identifier for the selected runtime.",
        cs: "Tento model nemá pro vybraný runtime ověřený identifikátor repozitáře Hugging Face.",
      }));
    }
  }

  if (
    issues.length > 0
    || !runtime
    || !bindHost
    || !model
    || !vendor
    || !spec
    || contextK === null
    || gpuCount === null
    || tensorParallel === null
  ) {
    return { ok: false, valid: false, value: null, recipe: null, issues, warnings };
  }

  const contextTokens = contextK * 1000;
  let generated: Pick<DeploymentRecipe, "cli" | "compose" | "followUpCommands" | "modelReference">;
  if (runtime === "llamaCpp" && ggufPath) {
    generated = llamaCppRecipe(spec, bindHost, vendor, gpuCount, contextTokens, ggufPath);
  } else if (runtime === "ollama" && ollamaTag) {
    generated = ollamaRecipe(spec, bindHost, vendor, gpuCount, contextTokens, ollamaTag);
  } else if ((runtime === "vllm" || runtime === "sglang") && huggingFaceId) {
    generated = huggingFaceRecipe(
      runtime,
      spec,
      bindHost,
      vendor,
      gpuCount,
      tensorParallel,
      contextTokens,
      huggingFaceId,
    );
  } else {
    // All missing references are reported above. This guard keeps the result total
    // if catalog data changes without a corresponding recipe update.
    return {
      ok: false,
      valid: false,
      value: null,
      recipe: null,
      issues: [issue(selectedLocale, "modelId", "model_reference_unavailable", {
        en: "No validated model reference is available for this recipe.",
        cs: "Pro tento recept není dostupný žádný ověřený odkaz na model.",
      })],
      warnings,
    };
  }

  const value: RecipeInput = {
    runtime,
    bindHost,
    modelId: model.id,
    contextK,
    gpuCount,
    tensorParallel,
    ...(ggufPath ? { ggufPath } : {}),
    ...(ollamaTag ? { ollamaTag } : {}),
  };
  const prerequisites = basePrerequisites(selectedLocale, vendor);
  if (runtime === "vllm" || runtime === "sglang") {
    prerequisites.push(notice(selectedLocale, "public_hugging_face_access", {
      en: "Automatic recipes cover public model repositories only. Handle gated-model authentication manually outside this generator and verify the model license.",
      cs: "Automatické recepty pokrývají pouze veřejné repozitáře modelů. Ověření pro uzavřené modely řešte ručně mimo tento generátor a zkontrolujte licenci.",
    }));
    warnings.push(notice(selectedLocale, "checkpoint_precision", {
      en: "The Hugging Face checkpoint controls the deployed precision. The planner's generic quantization estimate is not automatically converted into a runtime quantization flag.",
      cs: "Nasazenou přesnost určuje checkpoint na Hugging Face. Obecný odhad kvantizace z plánovače se automaticky nepřevádí na parametr runtime.",
    }));
  }

  return {
    ok: true,
    valid: true,
    value,
    recipe: {
      runtime,
      vendor,
      modelId: model.id,
      modelName: model.name,
      modelReference: generated.modelReference,
      bindHost,
      port: spec.port,
      endpoint: bindHost === "0.0.0.0"
        ? `http://<host-ip>:${spec.port}`
        : `http://127.0.0.1:${spec.port}`,
      image: spec.image,
      cli: generated.cli,
      compose: generated.compose,
      followUpCommands: generated.followUpCommands,
      prerequisites,
    },
    issues: [],
    warnings,
  };
}
