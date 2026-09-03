# Tauri 2 desktop builds

AI Homelab Toolkit can be packaged as a standalone Tauri 2 application for Windows, Linux, and macOS. The desktop build uses the same React routes, calculations, catalogs, and browser-compatible local state as the web application.

## Architecture

`next.config.ts` enables `output: "export"`, unoptimized images, and trailing slashes only when `AI_HOMELAB_DESKTOP=1`. This produces route directories and bundled assets in `out/` for the Tauri webview. Normal `vinext build` and Cloudflare deployment remain unchanged.

Tauri runs one resizable 1440 × 960 window with a 760 × 600 minimum. The application identifier is `app.aihomelab.planner`, and the package version is `1.1.0`. `useHttpsScheme` is enabled for the production webview.

The setup follows the official [Tauri + Next.js integration guide](https://v2.tauri.app/start/frontend/nextjs/).

## Prerequisites

All platforms need:

- Node.js 22 or newer and npm;
- the Rust toolchain compatible with the crate's minimum Rust version, 1.77.2; and
- the current [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/).

On Ubuntu 22.04, the CI workflow installs:

```bash
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev \
  libappindicator3-dev \
  librsvg2-dev \
  patchelf \
  xdg-utils
```

Windows development requires the Microsoft C++ build tools and WebView2 tooling described in the Tauri prerequisites. macOS development requires Xcode Command Line Tools. Packaging must run on the target operating system (or use the provided GitHub Actions matrix).

Install JavaScript dependencies with:

```bash
npm ci
```

## Develop and verify

Start the Vinext development server and Tauri window together:

```bash
npm run desktop:dev
```

Build only the static frontend:

```bash
npm run desktop:web:build
```

The command sets `AI_HOMELAB_DESKTOP=1` through `cross-env` and writes `out/`. Confirm that every route has a corresponding exported directory and that local assets are present before packaging.

Check the Rust shell without bundling installers:

```bash
npm run desktop:check
```

For a full local verification, run:

```bash
git diff --check
npm run typecheck
npm test
npm run test:browser
npm run build
npm run desktop:web:build
npm run desktop:check
```

The browser smoke suite verifies routes and responsive behavior in Chromium. Installer launch, native file dialogs, external OS-browser opening, persistence across quit/relaunch, and offline startup still require acceptance testing on each target platform.

## Build installers

Build the native package for the current machine:

```bash
npm run desktop:build
```

The static frontend remains in `out/`. Rust build output and installers are written below:

```text
src-tauri/target/release/
src-tauri/target/release/bundle/
```

Cross-target builds may instead appear under `src-tauri/target/<rust-target>/release/bundle/`. `out/`, `.next/`, and `src-tauri/target/` are generated and ignored by Git.

## Windows WebView2 behavior

The Windows bundle uses Tauri's `downloadBootstrapper` WebView2 install mode with silent installation. The application itself and its catalogs are bundled, but the small Windows installer may need network access when the Microsoft Edge WebView2 Runtime is not already installed. An installed runtime is reused.

Test both cases before distribution: a current Windows machine with WebView2 already present, and a clean/offline machine. If offline installation is a product requirement, reassess the configured install mode and resulting installer size before release.

## Security boundary

The desktop shell intentionally exposes a narrow surface:

- registered plugins: opener, dialog, and filesystem;
- no shell or process plugin, command execution, updater, or unrestricted filesystem capability;
- the `main-capability` applies only to the `main` window;
- opener permission is limited to HTTPS URLs;
- dialog permission is limited to opening and saving; and
- text-file reads/writes are used immediately for paths selected through a native dialog.

External links are intercepted and sent to the system browser through the official [opener plugin](https://v2.tauri.app/plugin/opener/). Plan import/export and backup/restore use native dialogs. The application never executes generated deployment commands or requests model-service secrets.

The configured [Content Security Policy](https://v2.tauri.app/security/csp/) permits bundled application assets, Tauri IPC, asset URLs, the Frankfurter API, and Hugging Face. It blocks objects, embedding, arbitrary base URLs, and unlisted network destinations. The capability follows Tauri's [capabilities model](https://v2.tauri.app/security/capabilities/).

When changing plugins, API hosts, windows, or native file behavior, update both `src-tauri/tauri.conf.json` and `src-tauri/capabilities/main.json`, regenerate/check Tauri schemas as needed, and repeat the platform acceptance tests. Do not broaden the CSP or filesystem permissions merely to silence an error.

## Offline operation and local state

All routes, calculations, GPU/model data, and resource entries are part of the static export, so the desktop application starts without Frankfurter or Hugging Face. Failed live requests switch to bundled rates and model-popularity values. Followed documentation links and model/container downloads still require their own connectivity.

Tauri webview storage and normal browser storage are intentionally independent. Settings and named plans persist locally in the webview profile across normal quit/relaunch. Use **Data → Export full backup** and **Restore full backup** to move a workspace between the browser and desktop app or between machines. Test this round trip before upgrades or application-data cleanup.

## CI packaging

`.github/workflows/ci.yml` runs on pull requests and `main`. With Node 22 and stable Rust it runs unit/component tests, Playwright browser smoke tests, TypeScript checking, the Vinext web build, desktop static export, and `cargo check --locked` on Ubuntu 22.04.

`.github/workflows/desktop.yml` runs manually or for `v*` tags. It builds this unsigned matrix with the official Tauri action pattern:

| Target | Bundles |
| --- | --- |
| Windows x64 | NSIS |
| Ubuntu 22.04 x64 | Debian package and AppImage |
| macOS Apple Silicon | app bundle and DMG |
| macOS Intel | app bundle and DMG |

Artifacts are uploaded to the workflow run for 14 days. The workflow does not publish a GitHub release and the application has no updater.

## Signing and distribution

CI artifacts and default local builds are development artifacts until independently signed. Users may see Windows SmartScreen, macOS Gatekeeper, or Linux package-integrity warnings for unsigned files.

Production distribution requires platform-specific signing outside the current repository configuration:

- Windows: a suitable code-signing certificate and protected signing credentials;
- macOS: an Apple Developer ID certificate, hardened-runtime-compatible signing, notarization, and stapling; and
- Linux: the signing or repository metadata expected by the chosen distribution channel.

Never commit private keys, certificates, passwords, or signing tokens. Provide them through the CI secret mechanism for the target platform. Enabling signing, publishing releases, or adding an updater is intentionally outside the current project scope.

## Desktop acceptance checklist

Before sharing a build, verify on each target platform:

- every route and bundled asset loads online and offline;
- English/Czech switching and mobile/minimum-size navigation remain usable;
- all settings, filters, favorites, comparison lists, and named plans survive quit/relaunch;
- v1/legacy and v2 plan imports work;
- full-backup export and restore round-trip without partial replacement;
- JSON and Compose native open/save dialogs access only the selected path;
- external links open in the OS browser and do not navigate the application window;
- unsupported and MoA recipes stay disabled;
- LAN recipes show authentication, firewall, and TLS guidance; and
- the developer console reports no CSP violations for the two supported optional live feeds.
