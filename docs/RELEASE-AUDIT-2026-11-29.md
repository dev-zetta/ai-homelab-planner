# AI Homelab Toolkit 1.1.0 release audit

**November 29, 2026 · 60/100 · Hold public release.** The eight documented product routes are implemented. The current code builds for Cloudflare Workers and Tauri, and the main browser workflows work against both compiled frontends. Saved-workspace recovery, deployment recipe accuracy, dependency updates, and distribution still need release work.

**Revision reviewed:** `b718ccb474009c18a6ee9e44f7f53c8cff21feca` on `main`. The checkout started clean. The npm package, Tauri config, and Rust crate all declare `1.1.0`. The checkout contains six commits and has no configured Git remote or release tags. The existing Sites deployment succeeded as version 2 under custom access. Its source SHA is `de74e926b362815d5259a7aa89292606a80a49d2`, which is absent from this checkout. [Hosted Site](https://ai-homelab-planner.grs-crypton.chatgpt.site) · [npm package](../package.json) · [Tauri configuration](../src-tauri/tauri.conf.json)

## Feature progress

| Feature | Evidence and remaining limits |
| --- | --- |
| Dashboard and shared shell | All eight routes loaded and showed autosave. Navigation worked at a 390 px viewport. The Linux package rendered the native dashboard with the shared shell. |
| Hardware planner and saved plans | Browser checks covered GPU selection, model changes, reload, named-plan CRUD, and Czech language persistence. The calculation suite checks memory, GPU power, energy, and cost. Identical physical GPUs currently collapse into one catalog selection. |
| Plan comparison | Browser and component checks covered persisted selection and independent comparison currency. Calculation tests check known purchase subtotals and unknown prices. |
| GPU and model catalogs | The snapshot has 173 GPUs and 24 price estimates. GPU filtering and persistence passed after initialization. A component test transfers a model into the planner. A controlled browser probe reproduced a lost first search before hydration. |
| System Check | Automated checks covered PSU, RAM, free storage, full-length slots, rounding, and unknown inputs. Results are estimates from manually entered capacity. |
| Deployment recipes | Browser checks covered a llama.cpp Compose download, LAN guidance, and a disabled MoA recipe. Docker Compose validated two additional generated configurations. Image startup and inference remain unverified. |
| Resources, localization, and backups | Browser checks covered resource favorites, locale switching, v1 import, v2 export, a successful full restore, and rejection of malformed backups. Failure injection and a legacy migration probe exposed the recovery issues below. |

[Feature guide](FEATURES.md) · [Unit tests](../tests/core.test.ts) · [Component tests](../tests/components.test.tsx) · [Browser tests](../tests/browser/toolkit.spec.ts)

## Resolve before public release

### P1 · Commit saved workspaces atomically

The restore validates the entire document and then updates the in-memory state. Persistence writes the draft, library, and preferences to separate storage keys in sequence. A simulated quota failure on the library write returned failure but left the restored model on disk alongside the previous preferences. The next launch reads that mixed snapshot. The same writer serves regular autosave. Store the current workspace in one versioned record or use a transaction. Add a legacy migration and test interrupted writes, storage quota errors, and successful retry. [Restore](../components/toolkit-provider.tsx#L304) · [Persistence](../lib/storage.ts#L582)

### P1 · Make generated recipes match what the user can deploy

- **Gated models.** The generator accepts a syntactically valid Hugging Face ID. It successfully generated a vLLM recipe for Gemma 3 27B IT even though the model requires accepting access conditions before downloading files. The tool describes automatic recipes as public-only. Track gated access explicitly and stop generation or mark manual setup as required before showing the recipe. [Recipe validation](../lib/deployment-recipes.ts#L690) · [Recipe guidance](../lib/deployment-recipes.ts#L759) · [Gemma model card](https://huggingface.co/google/gemma-3-27b-it#access-gemma-on-hugging-face)
- **Memory fit.** Qwen3 32B at 4K context estimated **20.88 GB at Q4** and **71.89 GB at FP16** against **23 GB usable** on one RTX 3090. vLLM and SGLang each emitted identical CLI and Compose output for both plans, with an existing checkpoint-precision warning. Show fit for the actual checkpoint or withhold the fit claim until a validated checkpoint and precision are selected. Check declared runtime/vendor support against pinned image versions and record one successful inference per combination retained at launch. [Recipe images](../lib/deployment-recipes.ts#L72) · [Hugging Face commands](../lib/deployment-recipes.ts#L427) · [Precision warning](../lib/deployment-recipes.ts#L765)

### P1 · Update release dependencies and test the compiled artifact in CI

The lockfile uses Next.js `15.5.25`, Vinext `0.0.18`, and `@vitejs/plugin-rsc` `0.5.34`. All predate published fixes in their respective release lines. This checkout uses Next.js for the desktop static export and Vinext for the hosted Worker. The reviewed app source contains no inline Server Actions or inline cache functions required by the cited Vinext issue. The public Worker does carry an unused image optimization endpoint implemented through Vinext. Upgrade the lockfile to supported patched versions, remove the unused Worker image path and binding, and run smoke tests against the built Worker in CI. [Locked versions](../package-lock.json#L2486) · [Worker handler](../worker/index.ts#L22) · [CI workflow](../.github/workflows/ci.yml#L48) · [Next.js security release](https://nextjs.org/blog/november-2026-security-release) · [Vinext advisory](https://github.com/cloudflare/vinext/security/advisories/GHSA-8969-277p-8rrm)

### P1 · Establish a traceable release and package the data notices

- **Web delivery.** Identify the release repository and destination. Record the candidate commit, run the production smoke suite on that deployed candidate, and record the prior deployment to use for rollback. The existing Sites deployment supplies metadata for a different source revision. [Cloudflare deployment guide](../README.md#deploy-to-cloudflare-workers) · [Sites project manifest](../.openai/hosting.json)
- **Desktop delivery.** The tag workflow builds unsigned packages, stores them for 14 days, and has no publication step. Decide which platforms ship, verify their release builds and installation flows, and supply durable artifacts and checksums with signing appropriate to each distribution channel. The local unsigned debug Debian package demonstrated Linux startup only. Windows and macOS packages, native dialogs, backup portability, offline native startup, and quit/relaunch persistence still need acceptance. [Desktop workflow](../.github/workflows/desktop.yml#L68) · [Desktop acceptance](DESKTOP.md#desktop-acceptance-checklist)
- **Data redistribution.** The source tree contains a GPU database attribution notice with a link to Apache-2.0. The audited compiled output and Debian package contained no copy of the third-party license or notice. Bundle the terms and applicable attribution with web and desktop distributions. Declare the application’s own license or distribution terms if the source will be published. [GPU data notice](../data/NOTICE.md) · [Upstream GPU dataset](https://github.com/RightNow-AI/RightNow-GPU-Database) · [Apache-2.0 redistribution terms](https://www.apache.org/licenses/LICENSE-2.0.html#redistribution)

## High-value fixes

| Priority | Finding | Acceptance |
| --- | --- | --- |
| P2 | **First interaction can be lost.** Delaying the static JavaScript left the GPU search and planner model selector enabled. Initialization erased a typed `RTX 3090` query and reverted a Qwen3 32B selection to the default 8B model. Both actions worked after hydration. | Keep persisted controls unavailable until state initializes or preserve early edits. Add a delayed-load browser check. [Provider](../components/toolkit-provider.tsx#L119) · [GPU search](../app/catalog/gpus/page.tsx#L94) · [Planner selector](../app/planner/legacy-planner.tsx#L176) |
| P2 | **Legacy favorites can return after deletion.** With one legacy favorite, removing it saved an empty current list. Reload imported the old favorite again. | Only migrate when there is no current preference record. Verify that an intentionally empty list survives reload and backup restore. [Legacy migration](../components/toolkit-provider.tsx#L119) |
| P2 | **GPU count and purchase advice are limited by catalog identity.** Selecting the same GPU toggles it off, and import/calculation deduplicates IDs. The next-GPU recommendation can point to a selected card and compares its price to the full budget. | Make the one-of-each-card limit clear or support card quantities. Filter upgrade candidates using the remaining budget and surface unknown prices. [GPU selection and recommendation](../app/planner/legacy-planner.tsx#L133) · [Calculation](../lib/calculations.ts#L168) |
| P2 | **Single-plan imports accept unrelated or future envelopes.** A fixture with a foreign kind and schema version `9000` was accepted and normalized to v2. | Validate recognized envelopes strictly and keep documented legacy files on their own compatibility path. [Plan import](../lib/storage.ts#L483) |
| P2 | **Live-feed and freshness indicators need tighter handling.** One failed model request discards the entire live batch. The exchange feed can report live while some currencies remain bundled. GPU pricing and resource checks are dated September 3. | Merge successful model responses, validate rates per currency, and refresh or date-stamp representative prices before marketing them as current. [Optional feeds](../components/toolkit-provider.tsx#L161) · [Snapshot dates](../README.md#data-snapshots) |
| P2 | **The documented Rust minimum disagrees with the lockfile.** The resolved Linux dependency graph includes crates requiring Rust 1.88. The crate and desktop guide state 1.77.2. | Update the documented minimum and build metadata to match the supported, tested toolchain. [Crate manifest](../src-tauri/Cargo.toml#L6) · [Prerequisites](DESKTOP.md#prerequisites) |

## Verification record

| Check | Result |
| --- | --- |
| Clean lockfile install and TypeScript | Pass. Installed 308 npm packages in a clean snapshot with Node 24.14.0. `npm run typecheck` passed. |
| Vitest | **21/21 passed** across core and component tests. The project has no configured standalone lint or coverage command. |
| Development Chromium | Initial run **5/6** with a first-input catalog failure. The catalog scenario passed on all three targeted repeats. A full rerun was **5/6** with a planner selection reverting after reload. Controlled static-export checks reproduced both lost edits. |
| Production Worker | `npm run build` passed with Vinext sourcemap and chunk warnings. **6/6 passed** against the built Worker in local Wrangler. Wrangler logged one broken pipe during the suite. |
| Desktop frontend | All eight routes exported. **6/6 passed** in Chromium while serving the static output. |
| Native Linux | `cargo check --locked` passed with Rust 1.93.1. An unsigned x64 debug Debian package built, extracted, and rendered the dashboard on a temporary virtual desktop using WebKitGTK 2.52.6. |
| Recipe and persistence probes | Docker Compose `config --quiet` accepted both inspected files. Direct and browser probes reproduced the behavior in the findings above. GPU workloads and external model downloads were outside those checks. |
| External release evidence | Sites metadata shows an older deployment. Hosted acceptance for the audited SHA, hosted CI results, the Windows/macOS matrix, and release signing are still open. |

## Suggested release order

1. Fix workspace commits, initial input handling, and recipe gating. Confirm the published feature claims match what is exercised. Update the release dependencies and package the data notices.
2. Run the eight-route browser suite and failure-path tests on the exact web candidate, publish a restricted release candidate, and exercise rollback before widening access.
3. Verify each desktop installer on its supported platform, including offline launch and JSON backup migration. Publish desktop after the selected targets have recorded acceptance.
