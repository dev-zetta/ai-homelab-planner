# AI Homelab Planner

AI Homelab Planner is an interactive tool for designing a private AI compute setup. It compares GPUs, estimates model VRAM requirements, and calculates purchase, power, and annual operating costs.

English is the default interface language. Czech is also available from the language switcher in the header.

## Features

- Compare GPUs without any preselected hardware or user-specific catalog status.
- Search and filter a 173-card local-AI GPU database by vendor, segment, VRAM, and model fit.
- Estimate whether a quantized model fits on one GPU or requires sharding after OS and desktop VRAM reservations.
- Choose from recent popular Dense and MoE checkpoints ranked by live Hugging Face downloads, plus an explicitly modeled local Mixture-of-Agents preset.
- Compare llama.cpp, Ollama, vLLM, SGLang, and Transformers runtime profiles.
- Model Flash Attention, quantized KV cache, speculative decoding, and experimental TurboQuant scenarios.
- Convert all costs between CZK, EUR, USD, GBP, and PLN using live ECB-reference rates.
- Model upgrade budgets, daily runtime, realistic workload power, and annual cost.
- Get a GPU recommendation based on budget, VRAM, performance, and power use.
- Automatically save every planner setting and GPU catalog filter as the current browser-local draft.
- Create, rename, browse, reload, and delete multiple plans in the browser-local plan library.
- Export plans as JSON and import current or legacy plan files.
- Keep planning data private: saved scenarios remain in browser `localStorage`.

> [!NOTE]
> GPU prices, performance scores, and workload power are planning estimates, not live retailer prices or guaranteed benchmark results.

## Tech stack

- Next.js App Router and React
- TypeScript
- [Vinext](https://github.com/cloudflare/vinext) and Vite
- Cloudflare Workers

## Prerequisites

- Node.js 22 or newer
- npm
- A Cloudflare account for deployment

## Install

Clone the repository, enter the project directory, and install the locked dependencies:

```bash
npm ci
```

## Run locally

Start the development server with hot reload:

```bash
npm run dev
```

Open the local URL printed in the terminal, typically `http://localhost:3000`.

## Build

Create a production build:

```bash
npm run build
```

## Deploy to Cloudflare Workers

The project is configured for Cloudflare Workers in `wrangler.jsonc`.

1. Authenticate Wrangler once on your development machine:

   ```bash
   npx wrangler login
   ```

2. Confirm the active Cloudflare account:

   ```bash
   npx wrangler whoami
   ```

3. Build and deploy the Worker:

   ```bash
   npm run deploy
   ```

For CI, use `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` instead of interactive login. The token must have permission to edit Cloudflare Workers.

## Project structure

```text
app/
  gpu-database.ts  Typed adapter for the GPU catalog
  layout.tsx       Root layout and English metadata
  locales.ts       English and Czech interface copy
  page.tsx         Planner UI and calculations
  globals.css      Application styles
data/
  gpus.json        Versioned, machine-readable GPU database
  NOTICE.md        GPU data provenance and attribution
scripts/
  update-gpu-database.mjs  Rebuild the suitable-GPU subset
worker/
  index.ts         Cloudflare Worker entry point
vite.config.ts     Vinext and Cloudflare Vite configuration
wrangler.jsonc     Cloudflare Worker configuration
```

## Data and privacy

The current draft—including every planner input and the GPU search filters—is saved automatically under `ai-homelab-plan` in browser `localStorage`. Named plans are stored under `ai-homelab-plans-v1`, and the selected interface language is stored under `ai-homelab-locale`. Selecting a named plan makes it active, so later edits continue updating that plan automatically. A fresh browser starts with neutral defaults and no selected GPUs.

Exporting creates a local JSON file. Importing reads and validates that file entirely in the browser, accepts both the current versioned format and earlier exports, and immediately saves the result as the current draft. The application does not send saved scenarios to a server. Clearing site data, using private-browsing storage, or opening the app under a different browser profile or origin creates a separate empty library, so JSON export remains the portable backup option.

The browser fetches public model-ranking metadata from the [Hugging Face API](https://huggingface.co/models?pipeline_tag=text-generation&sort=downloads) and exchange rates from the [Frankfurter API](https://frankfurter.dev/). These requests do not include plan contents. If either service is unavailable, the planner uses its bundled September 2, 2026 snapshots.

## Model catalog and MoA accounting

The bundled model catalog was curated from Hugging Face's text-generation download ranking on September 2, 2026. It favors still-popular 2024-2026 releases from Qwen, Meta, OpenAI, Google, Microsoft, DeepSeek, IBM, NVIDIA, and Z.ai. Monthly checkpoint download counts refresh in the browser and determine the selector order.

Dense, Mixture-of-Experts (MoE), and Mixture-of-Agents (MoA) are labeled separately. MoE is one checkpoint: only some experts execute for each token, but every expert weight still has to be stored. MoA is an orchestration method in which multiple complete LLM agents produce and aggregate responses. The bundled **Local MoA · 3× Qwen3 4B** and **Local MoA · 3× Qwen3 8B** profiles are transparent capacity-planning presets inspired by [Together's reference MoA implementation](https://github.com/togethercomputer/MoA), not fictitious checkpoints. Their VRAM estimates assume three concurrently resident model copies and three KV caches. Sequential agent execution can reuse memory at the cost of latency, while a server that batches several agents through one shared checkpoint may need less weight memory.

VRAM figures are planning estimates. Weight memory is based on total parameter count and the selected quantization; context memory is estimated separately and adjusted by the selected optimization. Active MoE parameter counts affect the runtime profile but do not reduce the memory needed to store all model weights.

Fit checks use usable rather than physical VRAM. The host-environment presets conservatively reserve 1 GB per GPU for headless Linux, 2 GB for a Linux desktop, or 3 GB for a Windows desktop. The reserve represents the OS, display compositor, driver, and background applications; actual availability varies by machine and should be checked before purchasing hardware. Windows in particular uses a dynamic process memory budget that can change as background applications become active, as described in [Microsoft's residency documentation](https://learn.microsoft.com/en-us/windows/win32/direct3d12/residency). llama.cpp also reports backend buffers separately and its automatic fitting can deliberately retain free headroom; see the [llama.cpp VRAM discussion](https://github.com/ggml-org/llama.cpp/discussions/9784).

TurboQuant is presented as an experimental scenario based on the published 3.5-bit KV-cache result from [Google Research](https://research.google/blog/turboquant-redefining-ai-efficiency-with-extreme-compression/) and the [TurboQuant paper](https://arxiv.org/abs/2504.19874). Mainstream runtimes do not expose it as a standard portable option, so a dedicated or patched integration is still required.

## GPU database

The project uses a versioned local database at `data/gpus.json` rather than keeping hardware records inside the UI. The research found an existing generic source, the [RightNow GPU Database](https://github.com/RightNow-AI/RightNow-GPU-Database), with 2,824 NVIDIA, AMD, and Intel records under Apache-2.0. Consequently, no web scraper was added. Hardware fields were normalized from pinned revision [`dfb3c9a`](https://github.com/RightNow-AI/RightNow-GPU-Database/commit/dfb3c9a54b092ad78681abb5a044e146398092a2); provenance and upstream licensing are recorded in `data/NOTICE.md`.

The generated local catalog currently contains 173 cards: 96 NVIDIA, 65 AMD, and 12 Intel. Records need at least 8 GB of dedicated VRAM, a PCIe interface, memory-bandwidth and board-power data, and generally a 2020-or-newer release. Mobile, embedded, integrated, mining, OEM/prototype, SXM, and duplicate silicon variants are excluded. A narrow exception list retains older hardware that can still be useful for local inference, including the Tesla P40/V100/T4, Quadro/TITAN RTX, Radeon Instinct MI50/MI60, and Radeon VII.

Rebuild the database from the pinned upstream revision with:

```bash
npm run data:gpus
```

For an already downloaded upstream JSON file, avoid the network request with `node scripts/update-gpu-database.mjs --input /path/to/all-gpus.json`.

There is no authoritative public census of GPUs installed specifically for local AI. The `widelyUsed`, `notable`, and `specialist` fields therefore represent editorial consensus from repeated appearances in local-LLM builds, benchmark comparisons, and buyer guidance—not unit sales or active-install telemetry. Current comparisons consistently center on the RTX 3060 12 GB at entry level, RTX 4060 Ti 16 GB for efficient midrange capacity, RTX 3090 for used 24 GB value, RTX 4090 for high throughput, and RX 7900 XTX as the common 24 GB AMD alternative; see the [2025 LocalLLM.in comparison](https://localllm.in/blog/best-gpus-llm-inference-2025), [Hardware Corner benchmark selection](https://www.hardware-corner.net/gpu-ranking-local-llm/), and [Home GPU LLM leaderboard](https://awesomeagents.ai/leaderboards/home-gpu-llm-leaderboard/). The prevalence tier should be reviewed periodically as hardware and runtime support change.

Hardware fields include architecture, segment, release date, VRAM, memory type and bandwidth, board-power ceiling, PCIe interface, and the upstream specification URL. Manually reviewed cards retain their Czech price snapshot, workload power, performance, localized notes, and prevalence tier. Other catalog records use clearly labeled inferred power/performance values and a `null` price, so they remain searchable and selectable without inventing market data. Unknown prices are excluded from upgrade recommendations and called out in plan totals.

## Power estimates

The planner distinguishes approximate active-workload GPU power from maximum board power. Annual energy and cost use the workload estimate; the interface also shows the board-power total and its annual cost as a worst-case scenario. These figures cover the GPUs only—CPU, memory, fans, storage, PSU losses, and idle periods outside the selected active hours are not included.

For LLM inference, the baseline values approximate interactive quantized decoding and are adjusted for active model parameters, context length, and runtime. High-throughput runtimes receive a higher utilization factor. Training is estimated at 90% of maximum board power, image generation at 88%, and mixed development work at 45%. These are intentionally rounded planning values—not a substitute for measuring the actual machine at the wall.

The method reflects published measurements rather than treating TDP as normal consumption:

- The [ML.ENERGY benchmark](https://proceedings.neurips.cc/paper_files/paper/2025/file/9dc510e3d7b0b3b2a58ffed7a3ad6b0f-Paper-Datasets_and_Benchmarks_Track.pdf) finds that LLM decoding draws significantly less than GPU maximum power because it is typically limited by memory bandwidth, while diffusion workloads approach maximum power.
- A [llama.cpp MI50 report](https://github.com/ggml-org/llama.cpp/discussions/21060) records roughly 80–90 W during inference, with 160–180 W spikes under a 225 W configured limit.
- A controlled [RTX 3090 llama.cpp power-limit test](https://jeanfbrito.github.io/posts/rtx-3090-power-limit-sweet-spot/) measured about 333 W for a dense 27B model at the stock limit and 269 W for a 35B-A3B MoE at a 280 W limit, illustrating why model and configuration adjustments—and the maximum scenario—remain important.
- [TokenPowerBench](https://arxiv.org/abs/2512.03024) shows why model, prompt, inference engine, batch size, context, parallelism, and quantization all matter, so no single number can be exact.

Maximum values use vendor board-power specifications where available, including [AMD's 300 W MI50 rating](https://www.amd.com/en/support/downloads/drivers.html/accelerators/instinct/instinct-mi-series/instinct-mi50.html), [NVIDIA's 250 W Tesla V100 PCIe rating](https://images.nvidia.com/content/technologies/volta/pdf/tesla-volta-v100-datasheet-letter-fnl-web.pdf), and [Intel's 70 W Arc Pro B50 rating](https://www.intel.com/content/dam/www/central-libraries/us/en/documents/2026-03/datasheet-b50-gpu.pdf).
