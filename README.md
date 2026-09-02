# AI Homelab Planner

AI Homelab Planner is an interactive tool for designing a private AI compute setup. It compares GPUs, estimates model VRAM requirements, and calculates purchase, power, and annual operating costs.

English is the default interface language. Czech is also available from the language switcher in the header.

## Features

- Compare owned, candidate, and archived GPUs.
- Estimate whether a quantized model fits on one GPU or requires sharding.
- Model upgrade budgets, daily runtime, electricity use, and annual cost.
- Get a GPU recommendation based on budget, VRAM, performance, and power use.
- Save plans in the browser and export them as JSON.
- Keep planning data private: saved scenarios remain in browser `localStorage`.

> [!NOTE]
> GPU prices and performance scores are illustrative estimates, not live retailer prices or benchmark results.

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
  layout.tsx       Root layout and English metadata
  locales.ts       English and Czech interface copy
  page.tsx         Planner UI and calculations
  globals.css      Application styles
worker/
  index.ts         Cloudflare Worker entry point
vite.config.ts     Vinext and Cloudflare Vite configuration
wrangler.jsonc     Cloudflare Worker configuration
```

## Data and privacy

Plans are saved under `ai-homelab-plan` in browser `localStorage`; the selected interface language is saved separately under `ai-homelab-locale`. Exporting a plan creates a local JSON download. The application does not send saved scenarios to a server.
