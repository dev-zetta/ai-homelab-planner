# Feature and data guide

This guide describes the application behavior, calculation methodology, local storage formats, import and backup compatibility, deployment safeguards, and bundled-data maintenance.

## Shared application shell

Every route is mounted under one client-side provider and persistent responsive header. The provider owns the current workspace, named plans, preferences, exchange rates, and optional Hugging Face metadata. Navigation does not discard the current draft.

The header provides:

- active-route navigation for all eight routes;
- autosave status;
- English/Czech locale switching;
- a named-plan library with save, load, rename, duplicate, compare, export, and delete actions; and
- plan import/export plus full-backup export/restore.

Below 760 px, route navigation moves into an accessible drawer. English is the default for a new profile, and the selected locale applies across the shared shell and all sub-applications.

## Dashboard (`/`)

The dashboard summarizes the current model, selected GPU count, usable and required VRAM, memory fit, known purchase subtotal, unknown prices, and readiness. It also shows:

- up to four most recently updated named plans, with load, duplicate, compare, and export actions;
- warnings for a missing GPU, failed memory fit, unknown prices, incompatible or experimental selections, and incomplete system inputs;
- links to every toolkit section;
- live-versus-fallback status for exchange rates and model popularity;
- the bundled GPU catalog revision and entry count; and
- four featured resources.

“New draft” requires confirmation and resets only the current plan to neutral defaults. Planner filter preferences and named plans are not deleted.

## Planner (`/planner`)

The planner retains the original hardware-sizing workflow while sharing state with every other route. A plan includes:

- GPU pool and searchable planner filters;
- model, quantization, and context;
- runtime and optimization;
- headless Linux, Linux desktop, or Windows desktop memory reservation;
- workload, active hours, electricity price, currency, and purchase budget; and
- nullable system capacity inputs.

Model profiles are labeled as Dense, MoE, or MoA. MoE memory includes all checkpoint weights even though only some experts may execute for each token. The bundled MoA entries are capacity-planning presets for several complete resident agents, not downloadable checkpoints.

The planner also renders a recommended controller/worker topology from the selected pool. Its next-GPU suggestion ranks compatible candidates within the remaining budget using relative score, usable VRAM, power efficiency, and reviewed purchase price. When part of the current GPU cost is unknown, the remaining budget is also unknown.

Named plans remain linked when loaded. Draft changes update the active saved plan and its `updatedAt` timestamp in the same write. Starting a new draft or importing a plan clears the active-plan link. Use the selected GPU quantity controls when a build includes several identical cards.

## Plan comparison (`/compare`)

Select two to four named plans. The comparison includes model, quantization, context, runtime and optimization, GPU list, usable/required VRAM, single-GPU or pooled fit, performance index, purchase subtotal, estimated/maximum power, annual energy and energy cost, budget delta, and System Check status.

The comparison currency is a separate persisted preference, so changing it does not edit the current draft or an active named plan. Stored CZK values are converted with the provider's live Frankfurter rates or bundled fallback. GPUs without a reviewed price are never treated as a known zero-cost item: the table displays the known subtotal and an unknown-item count separately, and the budget delta stays unknown until every price is known.

Comparison membership is persistent. Each compared plan can be loaded, duplicated, exported, or removed from the comparison.

## GPU catalog (`/catalog/gpus`)

The GPU explorer searches names, vendors, architecture, memory type, and bus. Filters cover vendor, segment, minimum VRAM, release year, minimum bandwidth, maximum estimated LLM power, maximum board power, and whether a reviewed price exists. Results can be sorted by score, release, VRAM, bandwidth, estimated power, maximum power, or reviewed price.

Up to four cards can be held in the persistent comparison tray. Its scrollable side-by-side table compares vendor, segment, release, architecture, memory, bandwidth, bus, estimated/maximum power, reviewed price, score, and currently usable VRAM. The specification panel shows the normalized hardware fields, localized planning note, workload-adjusted power, reviewed price state, and upstream specification link. “Add to planner” appends the card to the draft without duplicating an existing selection and opens `/planner`.

### GPU data provenance

`data/gpus.json` is a versioned subset of the [RightNow GPU Database](https://github.com/RightNow-AI/RightNow-GPU-Database), pinned to revision `dfb3c9a54b092ad78681abb5a044e146398092a2`. Its Apache-2.0 attribution is recorded in `data/NOTICE.md`.

The generated catalog currently contains 173 desktop/workstation/datacenter NVIDIA, AMD, and Intel cards suitable for local inference. It generally requires at least 8 GB of dedicated VRAM, a PCIe interface, usable bandwidth and board-power data, and a 2020-or-newer release. A small exception list retains still-useful older accelerators. Mobile, embedded, integrated, mining, prototype, SXM, and duplicate variants are excluded.

Architecture, memory, bus, release, bandwidth, and board-power fields come from the normalized upstream snapshot. Price, local-LLM workload power, score, prevalence tier, and localized notes are project-maintained estimates. A missing reviewed price stays `null`.

Rebuild from the pinned source with `npm run data:gpus`, or process a downloaded source file with:

```bash
node scripts/update-gpu-database.mjs --input /path/to/all-gpus.json
```

Review `data/NOTICE.md`, the generated metadata, all inferred values, and `npm test` before accepting a data update.

## Model catalog (`/catalog/models`)

The model explorer searches model names, Hugging Face IDs, architectures, licenses, modalities, and localized use cases. It filters by architecture, minimum parameters, minimum supported context, release year, text/image modality, license, and maximum Q4 memory requirement; sorting is available by popularity, release, or parameters.

Every card includes sourced license information, modalities, use cases, a model-card/source link, deployment guidance, and an Ollama tag when one is known. It shows Q4, Q5, Q8, and FP16 weight-plus-context estimates against the usable VRAM in the current GPU pool. “Use in planner” selects the model, clamps the draft context to its supported maximum, and opens `/planner`.

The curated snapshot favors widely used releases from 2024–2026. Public Hugging Face download metadata changes the popularity ordering when the request succeeds; bundled counts remain available offline. A model's presence in the catalog is not a license grant or a guarantee that every runtime supports it.

## Calculation methodology

All results are estimates implemented in `lib/calculations.ts`.

### Model memory and fit

- Weight memory in GB: `total parameters (billions) × selected bytes per parameter × 1.08`.
- Context/KV memory in GB: `model KV coefficient × context in thousands × optimization KV multiplier`.
- Required VRAM: weight memory plus context/KV memory.
- Usable VRAM: for every selected GPU, physical VRAM minus the host reserve, floored at zero, then summed.

The quantization approximations are 0.56 byte/parameter for Q4, 0.69 for Q5, 1.06 for Q8, and 2 for FP16. The additional 8% weight factor accounts for planning overhead. Host reserves are 1 GB per GPU for headless Linux, 2 GB for a Linux desktop, and 3 GB for a Windows desktop.

The result distinguishes fitting one GPU from fitting only the combined pool. A pooled fit is a capacity signal, not proof that the chosen runtime can shard that model efficiently.

The comparison performance index starts with the sum of the selected GPUs' maintained relative scores, then applies the workload, runtime, and optimization performance multipliers. It is useful for comparing plans inside this catalog but is not a tokens-per-second prediction or a substitute for a benchmark on the intended software stack.

### GPU power, energy, and cost

The toolkit keeps two power figures:

- estimated active-workload power, used for annual energy and cost; and
- maximum board power, retained as the worst-case GPU-only scenario.

Interactive LLM inference starts from each card's maintained `llmInferenceWatts` estimate and adjusts it for runtime, active model parameters, and context, capped at maximum board power. Training uses 90% of maximum board power, image generation 88%, and mixed development 45%.

Annual GPU energy is `estimated watts ÷ 1000 × active hours per day × 365`. Annual energy cost multiplies that result by the entered CZK/kWh price. CPU, system memory, storage, fans, PSU losses, and power used outside the configured active hours are not included.

Purchase totals sum only reviewed GPU prices. Unknown prices are counted and displayed separately. Currency conversion uses public Frankfurter rates when available and the bundled September 2, 2026 fallback otherwise.

### System Check formulas

Inputs for installed RAM, free model storage, PSU rating, non-GPU host peak power, and full-length GPU slots are nullable. A missing measured input produces `unknown`, not a pass or failure. PSU headroom is the only prefilled host value and defaults to 20%.

- Required PSU: `(sum of maximum GPU board power + non-GPU host peak) ÷ (1 − headroom)`, rounded up to 50 W. It remains unknown until host peak power is entered.
- Required RAM: `16 GB + 120% × max(required model VRAM − usable GPU VRAM, 0)`, rounded up to 8 GB.
- Required storage: `quantized model weight size × 1.25 + 10 GB`, rounded up to 10 GB.
- Required full-length slots: one per selected GPU.

Warnings also cover a missing GPU, insufficient slots, mixed-vendor pools, incompatible runtime/vendor/optimization selections, native Windows combinations the generator does not support, and experimental optimizations.

These checks do not certify motherboard PCIe lanes, chassis clearance, cooling, airflow, cabling, connectors, transient response, circuit capacity, or electrical safety.

## Deployment recipes (`/tools/deploy`)

The recipe generator derives the model, context, selected GPU count, and runtime from the draft. It emits a copyable `docker run` command and downloadable Compose YAML; it never executes either.

Supported automatic container combinations are deliberately conservative:

| Runtime | NVIDIA | AMD | Intel |
| --- | --- | --- | --- |
| llama.cpp | Yes | Yes | Yes |
| Ollama | Yes | Yes | No automatic recipe |
| vLLM | Yes | Yes | Yes |
| SGLang | Yes | No automatic recipe | No automatic recipe |

Automatic recipes target native Linux Docker hosts. Windows plans are rejected because a working WSL2/container backend is not represented by the current schema; native Windows runtimes remain a manual option. Mixed-vendor pools and MoA presets are also rejected with an explanation.

llama.cpp requires an explicit traversal-free absolute Linux path ending in `.gguf`. Ollama uses a known catalog tag or requires an exact tag. vLLM and SGLang use a verified public Hugging Face revision. The generator rejects gated checkpoints and checkpoint weights that exceed the selected GPUs' usable memory. The pinned checkpoint determines precision. The weight comparison excludes context, runtime buffers, and sharding overhead. The model metadata snapshot records its verification date in [hugging-face-checkpoints.json](../data/hugging-face-checkpoints.json).

Every template pins its container image by OCI digest. GPU count and tensor parallelism are constrained to the current plan. Review device mapping and runtime support for the deployment host before use.

All user-controlled shell and YAML values are validated and escaped before rendering. The default host binding is `127.0.0.1`. Opting into `0.0.0.0` shows a warning to add authentication, firewall rules, and TLS before exposing the endpoint beyond a trusted network. Always inspect generated commands, image tags, device mappings, model licenses, and runtime documentation before use.

## Resources (`/resources`)

The bundled bilingual directory contains 28 stable entries across applications/runtimes, models/formats, hardware compatibility, benchmarks/monitoring, and deployment/operation. Search covers title, owner, localized description, category, type, tags, platforms, and vendors. Filters include category, platform, vendor, official/community source type, and favorites-only.

Each record has a stable ID, HTTPS URL, category, type, bilingual description, owner, official/community status, platforms, vendors, tags, featured flag, and `lastVerifiedAt`. The current set is stamped September 3, 2026, uses official documentation wherever available, and contains no affiliate or user-submitted links.

To maintain the directory:

1. Edit `app/resources/resource-data.ts` and keep IDs stable once published.
2. Prefer the official project or vendor documentation URL. Use a community source only when it is the authoritative home of that community project or dataset.
3. Check that every URL is HTTPS, relevant, non-affiliate, and reachable; review both English and Czech descriptions.
4. Update `lastVerifiedAt` only after checking the entry.
5. Run `npm test`; the integrity test checks unique IDs, safe URLs, bilingual copy, and the pinned verification date.

## Versioned local state

The application uses browser/Tauri webview `localStorage`; no backend receives the state.

| Key | Current content |
| --- | --- |
| `ai-homelab-workspace-v1` | One versioned record containing the workspace, named plans, and preferences. |

On first load, the app can migrate the earlier split records `ai-homelab-plan`, `ai-homelab-plans-v2`, and `ai-homelab-preferences-v1`. It can also read the older named-plan library and standalone locale. Standalone favorites are migrated only when there is no preferences record. Earlier keys are retained for recovery. Rolling back to a build that uses those keys will show the pre-migration state. Export a full backup to carry newer work across versions that support backup import.

### Schema summary

- `PlanStateV2` stores selected GPUs, model, quantization, context, software, optimization, host environment, currency, active hours, electricity price, budget, workload, fit filter, and `SystemProfile`.
- `SystemProfile` stores nullable RAM, free storage, PSU, host peak, and slot measurements plus PSU headroom.
- `SavedPlanV2` adds stable ID, name, creation/update timestamps, and a v2 plan.
- `AppPreferencesV1` stores locale, comparison currency, resource favorites, plan/GPU comparison selections, all catalog and resource filters, and deployment draft inputs.
- Compatibility values are `official`, `community`, `experimental`, `unsupported`, or `unknown`; requirement checks are `pass`, `fail`, or `unknown`.

Storage hydration normalizes ranges, removes unknown catalog IDs, and limits comparison lists to four. The app reports unavailable or unreadable storage and preserves the original record for recovery. Workspace controls become available after initialization.

## Plan files and full backups

The header's **Data** menu contains four operations:

- **Export current plan** writes an `ai-homelab-plan` schema-v2 JSON envelope with the plan and calculated comparison totals.
- **Import plan** accepts current v2 files plus v1 and legacy planner formats, normalizes them into a v2 draft, and leaves the named-plan library intact.
- **Export full backup** writes an `ai-homelab-backup` schema-v1 envelope containing the workspace, named plans, and preferences; resource favorites are included in `preferences.favoriteResourceIds`.
- **Restore full backup** validates the complete document, asks for confirmation, and writes the full replacement in one operation. If storage rejects the write, the current workspace stays intact and the user can retry.

Files are limited to 5 MB by the application adapter. In a browser they use a file picker/download; in Tauri they use scoped native open/save dialogs and immediate text-file access.

Browser storage is separated by origin/profile, and desktop webview storage is separate from browser storage. Full-backup export and restore is the supported portability mechanism between installations.

## Privacy and optional network requests

The application makes no telemetry, account, or plan-sync request. When connectivity exists, the shared provider may request:

- current CZK-based EUR, USD, GBP, and PLN exchange rates from `https://api.frankfurter.dev`; and
- public download/last-modified metadata for catalog checkpoints from `https://huggingface.co/api/models/...`.

These requests contain public catalog identifiers only, never the selected GPUs, budget, electricity price, system profile, named plans, or imported files. Failure leaves the bundled snapshots active. Resource and specification pages are opened only when the user activates their links.
