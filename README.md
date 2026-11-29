# AI Homelab Toolkit

AI Homelab Toolkit is a local-first suite for planning private AI hardware and turning a plan into a reviewable deployment recipe. It estimates model memory, GPU fit, power, purchase cost, annual energy use, and host-system requirements without requiring an account or backend.

The interface defaults to English and has complete Czech localization. The same codebase runs as a web application on Cloudflare Workers or as a standalone Tauri 2 desktop application.

> GPU prices, performance scores, compatibility labels, power use, and sizing results are planning estimates. Verify a complete build with the hardware, model, and runtime vendors before purchasing or deploying it.

## What is included

- A persistent dashboard with the current draft, recent named plans, warnings, data freshness, and quick actions.
- The full planner with Dense, Mixture-of-Experts (MoE), and Mixture-of-Agents (MoA) profiles; Q4/Q5/Q8/FP16 estimates; host VRAM reservations; five runtime profiles; and current optimizations.
- Side-by-side comparison of two to four saved plans, with currency normalization and explicit unknown-price accounting.
- Searchable GPU and model catalogs that work from bundled snapshots when the optional live feeds are unavailable.
- A System Check for RAM, free storage, PSU capacity, and full-length GPU slots.
- Safe, copy-only Docker CLI and Compose recipes for llama.cpp, Ollama, vLLM, and SGLang.
- A curated bilingual directory of local-AI applications, documentation, compatibility guides, benchmarks, monitoring tools, and deployment resources.
- Automatic local persistence, versioned plan import/export, and full-workspace backup and restore.
- Responsive desktop and mobile navigation, including active-route state, autosave status, locale controls, plan-library access, and data tools.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Dashboard for resuming the draft, reviewing warnings and recent plans, and checking data freshness. |
| `/planner` | Build the current model, runtime, optimization, GPU, workload, cost, and host-environment plan. |
| `/compare` | Select and compare two to four named plans. |
| `/catalog/gpus` | Search, filter, sort, inspect, and compare the bundled GPU catalog. |
| `/catalog/models` | Explore model metadata and Q4/Q5/Q8/FP16 memory estimates against the current GPU pool. |
| `/tools/system` | Compare measured host capacity with estimated RAM, storage, PSU, and slot requirements. |
| `/tools/deploy` | Generate validated Docker CLI and Compose output from the current draft. |
| `/resources` | Search, filter, and favorite curated local-AI resources. |

See the [feature and data guide](docs/FEATURES.md) for calculations, compatibility behavior, storage schemas, migration, backup, and catalog maintenance.

## Web development

### Prerequisites

- Node.js 22.12 or a newer supported LTS release
- npm

Install the locked dependencies:

```bash
npm ci
```

Start the development server:

```bash
npm run dev
```

Open the URL printed in the terminal, normally `http://localhost:3000`.

### Verification and production build

```bash
npm run typecheck
npm test
npm run test:browser
npm run build
npm run test:browser:worker
```

`npm test` runs the Vitest unit and component suite. The Playwright suite runs against the development server, the built Cloudflare Worker, or the exported desktop frontend. Install Chromium with `npm exec -- playwright install chromium` if needed. `npm run build` produces the Worker that `npm run test:browser:worker` exercises through local Wrangler.

### Deploy to Cloudflare Workers

The Worker entry point and static assets are configured in `wrangler.jsonc`. Use the [release runbook](docs/RELEASE.md) to verify a restricted candidate and record its rollback version before public deployment.

```bash
npx wrangler login
npx wrangler whoami
npm run deploy
```

For non-interactive CI, provide `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The API token needs permission to edit Cloudflare Workers. Deployment does not add a database or server-side account system; plans remain in the user's local application storage.

## Standalone desktop application

The desktop target uses Tauri 2 and a conditional Next.js static export. After installing the platform prerequisites described in [Desktop builds](docs/DESKTOP.md):

```bash
npm ci
npm run desktop:dev
```

Useful desktop commands are:

| Command | Result |
| --- | --- |
| `npm run desktop:web:build` | Build the static frontend into `out/`. |
| `npm run desktop:check` | Run `cargo check` for the Tauri shell. |
| `npm run desktop:build` | Build platform installers under `src-tauri/target/release/bundle/`. |

The browser and desktop application deliberately use separate local storage. Move data between them with the JSON full-backup export and restore actions.

## Local data, privacy, and offline behavior

Every draft setting, named plan, catalog filter, comparison selection, system input, recipe draft, favorite, and locale choice is saved locally. Plan files and full backups are validated in the application before state is replaced. Clearing application/site data, using a different browser profile or origin, or uninstalling without retaining application data can remove that local state, so export a full backup for portability.

Core calculations and both catalogs are bundled. The desktop application can start and remain useful offline; a hosted browser must still be able to load the application assets. When online, the application requests only public exchange-rate data from Frankfurter and public model metadata from Hugging Face. Plan contents are never included in those requests, and bundled fallbacks are used if either feed fails.

External resource links open with `noopener`/`noreferrer` in the web build and through Tauri's scoped opener in the desktop build. There are no affiliate links or user-submitted URLs.

## Data snapshots

- The GPU catalog contains 173 suitable NVIDIA, AMD, and Intel cards normalized from the [RightNow GPU Database](https://github.com/RightNow-AI/RightNow-GPU-Database) at pinned revision `dfb3c9a54b092ad78681abb5a044e146398092a2`. Attribution is in [`data/NOTICE.md`](data/NOTICE.md).
- The model catalog favors widely used 2024–2026 checkpoints and includes explicit MoA capacity-planning presets. Bundled popularity values are replaced with public Hugging Face metadata when available.
- The bundled exchange-rate fallback is dated September 2, 2026.
- All 28 resource-directory entries are stamped as verified on September 3, 2026.

Rebuild the local-AI-focused GPU subset from its pinned upstream revision with:

```bash
npm run data:gpus
```

To use an already downloaded upstream JSON file, run `node scripts/update-gpu-database.mjs --input /path/to/all-gpus.json`.

## Project layout

```text
app/                    App Router pages, planner data, catalogs, and localization
components/             Shared application provider and persistent shell
data/                   Bundled GPU snapshot and third-party data notice
docs/                   Feature/data and desktop build guides
lib/                    Calculations, schemas, storage, recipes, and platform adapter
scripts/                GPU database update tooling
src-tauri/              Tauri configuration, Rust shell, capabilities, and icons
tests/                  Unit, component, and browser smoke tests
worker/                 Cloudflare Worker entry point
.github/workflows/      Web/desktop CI and unsigned packaging workflows
```

## Further documentation

- [Feature, calculation, storage, and data guide](docs/FEATURES.md)
- [Tauri desktop development and distribution guide](docs/DESKTOP.md)
- [Release runbook](docs/RELEASE.md)
