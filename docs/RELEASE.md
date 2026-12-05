# AI Homelab Toolkit release runbook

## Prepare the candidate

Record the Git repository, candidate SHA, version tag, and release destination. For a hosted web release, also record the previous deployment and its source SHA. Use the exact candidate for all release checks.

Run these checks in order with Node.js 22.12 or a newer supported LTS release. When building in one checkout, Vinext and Next.js both write generated route types under `.next`.

```bash
npm ci
npm run typecheck
npm test
npm run test:browser
npm run build
npm run test:browser:worker
npm run desktop:web:build
npm run test:browser:desktop
npm run desktop:check
```

Record the results and keep the built Worker and static frontend with the candidate SHA. The third-party GPU data notice is available at `/licenses/rightnow-gpu-database.txt` and ships as a desktop installer resource.

## Hosted web release

Follow this section when updating the hosted browser edition. The desktop app can ship independently through GitHub Releases.

1. Choose the maintainer-authorized staging Worker or restricted Sites destination. For a new Cloudflare staging Worker, deploy the 1.0.0 baseline on the separate Worker with `workers_dev` and `preview_urls` disabled. Set up Cloudflare Access on the staging hostname before making it reachable. In a signed-out browser, confirm the hostname requires authorization before testing either application version. [Cloudflare version URL settings](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/#enable-or-disable-version-urls)
2. Download the successful candidate CI run's `staging-worker-<sha>` artifact. Check `source-sha.txt` and run `sha256sum --check SHA256SUMS` before extracting the archive. Upload the candidate with `wrangler versions upload --config dist/server/staging.wrangler.json` from the extracted artifact, record the version ID, and deploy that version on the protected staging Worker. For Sites, save the exact candidate SHA and archive to the selected project, then deploy using the staging project's audience.
3. Verify the restricted candidate from a new browser profile. For the Cloudflare Worker, run `npm run test:browser:worker` with the staging origin in `AI_HOMELAB_BROWSER_URL`, the saved authorized session in `AI_HOMELAB_BROWSER_STORAGE_STATE`, and the archive's full source SHA in `AI_HOMELAB_EXPECTED_RELEASE_SHA`. The suite checks that signed-out requests to the app and release marker receive an access challenge, then compares the served `/release.json` with the expected SHA and package version. A failed release check stops the suite. The browser checks cover all eight routes, planner persistence, the Czech UI, backup import and export, and the bundled data notice. For a restricted Sites deployment, record the saved version's source SHA in Sites and run the browser checks without the Worker marker check. Save the session to a temporary file outside the checkout before creating any plans. Authenticated runs disable traces and screenshots.
4. Rehearse rollback in the restricted environment. Keep the staging origin fixed throughout. Record the candidate and prior staging versions, restore the prior version, and confirm the original draft opens. Redeploy the candidate and repeat the smoke check, including restoration of its full backup. Record the version intended for production rollback before widening access.
5. Promote the verified candidate and compare the production `/release.json` with the verified source SHA. For a Cloudflare Worker, inspect `wrangler deployments status` after promotion and use `wrangler rollback <known-version-id>` if reverting. For a Sites build, record the deployed version and its source in Sites, and redeploy the recorded prior saved version with its established audience if reverting. Workspaces remain local to their browser origin, so an origin change requires a JSON backup transfer.

The linked Sites rollback target is saved version 2, running the 1.0.0 planner from `de74e926b362815d5259a7aa89292606a80a49d2`. Before updating, save the draft and download a JSON plan from that version. After rolling back, confirm that the original saved draft appears on the same origin. After redeploying 1.1.0, check import of the original JSON plan and restore of a 1.1.0 full backup. The original plan format holds a model size, so the new planner matches it to the closest catalog model. The retired Tesla M60 and K80 selections remain in the original data and are omitted from migrated plans.

## Inference acceptance

Run the v1.1.0 check script from the current checkout. It needs Python 3.8 or later and local Docker Engine with Docker Compose on Linux. For NVIDIA it also needs the NVIDIA driver, `nvidia-smi`, and NVIDIA Container Toolkit. For AMD it needs a ROCm-capable GPU and kernel driver. The script pulls the pinned images and checkpoints and uses `curl` to fetch the checksum-verified GGUF. You can reuse an existing copy of that file with `--gguf /absolute/path/to/model.gguf`.

```bash
python3 scripts/check-inference.py
```

The script runs the matching vendor checks sequentially and runs both sets if both vendors are detected. Use `--vendor nvidia` or `--vendor amd` to restrict the run to one installed vendor. The bundled Compose snapshot was generated from the v1.1.0 recipe generator at the recorded release SHA. It uses Qwen3 4B at 4K context and one GPU per check. The script binds to the generated loopback ports and removes each test project's containers and disposable model volumes when the check ends.

Each run prints the path to its `report.json` under `test-results/inference-v1.1.0-*`. It records the detected PCI hardware, image and model identifiers, HTTP status, GPU evidence, and pass or fail for each combination. The same directory holds the requests, responses, and command and container logs. A response without GPU evidence fails the check.

Copy the printed `test-results/inference-v1.1.0-*.zip` file to share the report, Compose files, requests, responses, and logs in one archive. The script creates it for passing, failing, and interrupted runs. Model weights stay out of the archive. Exit status 1 indicates a failed check, a blocked prerequisite, or an archive write failure. An interrupted run exits with status 130.

### Manual inference checks

Use a Linux host with the matching GPU and vendor container runtime. Select an actual GPU and a small compatible checkpoint in the planner. For llama.cpp, supply the absolute path to a supported GGUF file. For Ollama, use the exact public registry tag. For vLLM or SGLang, use a public pinned checkpoint such as Qwen3 4B when its weight and runtime requirements fit the host.

Save the generated Compose file in a fresh test directory as `compose.yaml`, leave the host binding at loopback, and use a fresh Compose project name. Check the configuration, start the service, and use the generated model-pull command for Ollama when needed:

```bash
docker compose --project-name homelab-rc config --quiet
docker compose --project-name homelab-rc up -d
docker compose --project-name homelab-rc ps
```

Send one local text-generation request. llama.cpp, vLLM, and SGLang expose `/v1/chat/completions` on their generated endpoint. Ollama exposes `/api/generate`. Record the candidate SHA, image digest, GPU and driver, checkpoint and revision, and an HTTP success with a nonempty response. Record failures explicitly, including a health check failure or a startup issue before inference. Stop the test project when finished.

| Template | Verified locally | Pending hardware |
| --- | --- | --- |
| llama.cpp | Intel SYCL | NVIDIA CUDA, AMD ROCm |
| Ollama | | NVIDIA CUDA, AMD ROCm |
| vLLM | Intel XPU | NVIDIA CUDA, AMD ROCm |
| SGLang | | NVIDIA CUDA |

A successful test requires a real inference for each advertised combination. CI currently verifies generated output and browser interactions. Manifest availability and Compose parsing establish different parts of the deployment path.

On November 29, 2026, both Intel recipes returned a completed chat response on a 32 GB Arc Pro B70 (PCI ID `8086:e223`) with the Linux `xe` driver. The llama.cpp recipe used the Qwen3 4B Instruct 2507 Q4_K_M GGUF with SHA-256 `85e4a5b7b8ef0e48af0e8658f5aaab9c2324c76c1641493f4d1e25fce54b18b9`. Its log showed model layers assigned to SYCL and a CPU fallback for one flash-attention operation. The vLLM XPU recipe used the catalog's BF16 checkpoint revision `cdbee75f17c01a7cc42f958dc650907174af0554` at 4,000 context tokens. The image's default GPU memory allocation exceeded the reported free memory on this host. The recipe's 85% allocation allowed the server to start and complete inference. [Intel device specifications](https://www.intel.com/content/www/us/en/products/sku/245797/intel-arc-pro-b70-graphics/specifications.html)

## Desktop distribution

The desktop workflow targets Linux x64 Debian and AppImage, Windows x64 NSIS, and macOS Intel and Apple Silicon DMGs. Its default runs build unsigned test artifacts. Windows runs the installer on its hosted runner, and both macOS runners mount the DMG and copy the app on the matching architecture. The checks compare the installed GPU data notice with the repository copy. To create a draft, run the workflow from the tag that matches the application version with `release_candidate` selected. Windows and macOS platform signing are enabled by default for release drafts. Clear `sign_windows` or `sign_macos` for an approved unsigned release and disclose that status in the release notes. The native installation checks run in either case.

The draft receives versioned installers, a `release.json` file with the version, tag, and source SHA, the public signing key, `SHA256SUMS`, and its detached signature. CI downloads the draft assets and compares them byte for byte with the build files, then checks that the source tag still points to the build commit.

Configure the GitHub Actions secrets for each enabled platform signature. The release checksum signature is required for every draft.

| Target | Secrets |
| --- | --- |
| Windows Authenticode | `WINDOWS_CERTIFICATE` (base64 PKCS#12) and `WINDOWS_CERTIFICATE_PASSWORD` |
| Developer ID and Apple notarization | `APPLE_CERTIFICATE` (base64 PKCS#12), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), and `APPLE_TEAM_ID` |
| Release checksum signature | `RELEASE_GPG_KEY` (armored secret signing subkey with its public primary key) and `RELEASE_GPG_PASSPHRASE` |

After Apple Developer Program enrollment is active, the Account Holder can issue the Developer ID Application certificate. Export that certificate with its private key from the originating keychain to the password-protected PKCS#12 used by CI. The workflow signs the app and DMG, submits the DMG to Apple, and validates the stapled ticket on the file destined for GitHub Releases. [Apple enrollment](https://developer.apple.com/programs/enroll/) · [Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) · [Apple distribution guidance](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)

The checksum signing key has primary fingerprint `451C CE18 F782 F690 E3CF D169 ECC4 26B5 36DE 1BA7`. Before signing, the workflow checks that each platform contributed its expected versioned installers. It selects the signing subkey through the checked-in public key and includes the release metadata and public key in the signed checksum manifest. Verify the key against the independently published fingerprint, then run `gpg --verify SHA256SUMS.asc SHA256SUMS` and `sha256sum --check --strict SHA256SUMS` from the download directory. Compare the source SHA in `release.json` with the tagged commit. If releasing the hosted web edition from the same commit, also compare it with the verified Worker's release marker. [Release signing public key](../public/keys/ai-homelab-toolkit-release.asc)

Complete the [desktop acceptance checks](DESKTOP.md#desktop-acceptance-checklist) from the signed draft on each platform, including offline startup, native backup and restore, persistence on relaunch, and install behavior. Record which artifacts and operating systems passed. The `signed-desktop-<sha>-<attempt>` artifact preserves the assembled files for 14 days, including when transfer to the draft fails. Use this copy to recover the exact files for that attempt and repeat the draft download and checksum checks before acceptance.

When the source repository is private, publish the accepted files at the authorized public installer destination. Download the complete file set from that destination without an authenticated session and repeat the signature, checksum, and source SHA checks. Declare the application's own distribution terms before distributing its source. [GitHub Releases access](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)

## Local verification on November 29, 2026

The 1.1.0 release changes passed TypeScript checking, 30 Vitest tests, and seven Chromium workflows against the development server, local production Worker, and exported desktop frontend. The npm registry audit reported zero advisories after pinning the patched transitive `fflate` version. Both GitHub Actions workflows passed actionlint. All nine generated recipes passed Docker Compose configuration validation. The Worker passed a Wrangler deployment dry run and the Sites packager produced a candidate archive. The browser suite also passed when the local Worker was placed behind a cookie-protected test proxy. [fflate advisory](https://github.com/advisories/GHSA-px8p-9vwx-vf98)

The unsigned Linux x64 Debian and AppImage release packages both launched with networking disabled. The extracted Debian package also passed native planner navigation, locale persistence across quit and relaunch, and a JSON backup export and restore through the native file dialogs. Both Linux packages carry the bundled GPU data notice. Their SHA-256 manifest passed a signing and verification exercise with a temporary key.

RustSec reported zero vulnerabilities after updating `cookie` to 0.18.3, `url` to 2.5.9, `rustix` to 1.1.6, and `tokio` to 1.53.3. Maintenance warnings and a GLib 0.18 iterator soundness warning remain in the Tauri desktop dependency graph. The GLib fix starts on the 0.20 series, while the Linux GTK3 stack resolves 0.18. [RustSec audit tool](https://rustsec.org/) · [GLib advisory](https://rustsec.org/advisories/RUSTSEC-2024-0429.html)

The hosted deployment and rollback rehearsal, seven NVIDIA and AMD inference combinations, and platform code signing were pending at this checkpoint. Record their status when publishing the corresponding edition or claiming runtime validation.
