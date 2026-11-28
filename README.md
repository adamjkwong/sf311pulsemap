# SF 311 Neighborhood Pulse Map

A fast, mobile-first, open-source interactive map visualizing San Francisco 311 service requests. Opens immediately onto the freshest 72 hours of reported incidents via static pre-built snapshots, scales smoothly across 30-day rollups with Web Worker GeoJSON clustering, and supports live DataSF Socrata lookbacks for custom historical ranges beyond 30 days.

All issue submissions remain strictly external via official SF.gov intake links — zero local database writes, zero user accounts, and zero required map tokens.

## Features

- **Instant Map-First Load:** Pre-synced `public/data/latest-72h.json` renders thousands of recent SF 311 cases in milliseconds with MapLibre GL JS + free CARTO Positron & Dark Matter vector basemaps.
- **Hybrid Freshness Pipeline:**
  - **Hourly sync (`latest-72h.json`)** for real-time neighborhood pulse.
  - **Daily rollup (`rolling-30d.json`)** for instant 7d and 30d exploration without API throttling.
  - **Live DataSF Socrata fallback** for custom date ranges beyond 30 days.
- **High-Signal Category Filtering:** Multi-select filters normalizing both current and legacy DataSF schemas into 6 color-coded groups (Abandoned Vehicles; Drains, Sewers & Street Hazards; Street & Sidewalk Cleaning; Blocked Sidewalks, Bikes & Curbs; Trees, Lights & Signals; All Other 311 Issues).
- **Pins & Heatmap Modes:** 60fps clustered pins (with pulsing rings for open cases reported in the last 6 hours) plus a density heatmap toggle.
- **Address, Intersection & Neighborhood Search:** Instant local neighborhood/case matching plus OpenStreetMap Nominatim SF-bounded address lookup and a **Locate Me** GPS button.
- **Pin Inspection Drawer & Deep Links:** Responsive right panel (desktop) / bottom sheet (mobile) with agency badge, relative age, status notes, optional photo link, copyable case ID, shareable `?case=` URL, and external link to `sf311.org/track-case`.
- **Official SF.gov Report Handoff:** Floating CTA modal routing directly to official SF.gov reporting flows.
- **System-Aware Light & Dark Mode:** Follows OS color scheme automatically with an optional persistent override.

## Stack

- **Framework:** Next.js 15 (App Router, `output: 'export'`) + TypeScript
- **Styling:** Tailwind CSS v4 + modern CSS (`color-scheme`, `light-dark()`, native `<dialog>`)
- **Mapping:** MapLibre GL JS v5 + CARTO Positron / Dark Matter free vector styles
- **Data Pipeline:** Zero-dependency Python 3 (`scripts/ingest_311.py`) + GitHub Actions (`.github/workflows/sync-311.yml`)
- **Hosting:** Static export (`out/`) ready for Cloudflare Pages

## Local Development

### 1. Install dependencies

```bash
npm install
```

### 2. Configure optional environment variables

Copy `.env.example` to `.env.local` (never commit `.env.local`):

```bash
cp .env.example .env.local
```

| Variable | Required | Description |
| --- | --- | --- |
| `SOCRATA_APP_TOKEN` | No | Optional DataSF Socrata app token for higher ingestion rate limits in `scripts/ingest_311.py`. |
| `NEXT_PUBLIC_BUYMEACOFFEE_URL` | No | Support link displayed in the top bar and info modal (defaults to `https://buymeacoffee.com/`). |
| `NEXT_PUBLIC_SOCRATA_APP_TOKEN` | No | Optional public app token for client-side >30d historical lookbacks. |

### 3. Sync fresh SF 311 data snapshots

```bash
# Latest 72 hours (~3,000–5,000 cases, ~400 KB)
npm run sync:72h

# Rolling 30-day rollup (~65,000–80,000 cases)
npm run sync:30d

# Sync both snapshots + meta.json
npm run sync:all
```

### 4. Run unit tests & dev server

```bash
# Run Python ingestion unit tests
npm run test:py

# Start Next.js dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Build static export (`out/`)

```bash
npm run build
```

## GitHub Actions Setup (Automated Hourly & Daily Syncs)

The workflow in [`.github/workflows/sync-311.yml`](.github/workflows/sync-311.yml) runs:
- **Hourly (`0 * * * *`)**: refreshes `public/data/latest-72h.json` and `public/data/meta.json`.
- **Daily (`30 17 * * *` UTC / ~10:30 AM PT)**: refreshes both `latest-72h.json` and `rolling-30d.json`.
- **Manual (`workflow_dispatch`)**: choose `72h`, `30d`, or `all` on demand.

To avoid anonymous Socrata throttling:
1. Request a free App Token at [DataSF](https://data.sfgov.org/profile/edit/developer_settings).
2. In your GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret**.
3. Add `SOCRATA_APP_TOKEN` with your token value.
4. Ensure **Settings → Actions → General → Workflow permissions** allows **Read and write permissions** so the workflow can commit updated JSON snapshots.

> Commits include `[skip ci]` by default. If you want Cloudflare Pages to automatically redeploy after every hourly data commit, either remove `[skip ci]` from `.github/workflows/sync-311.yml` or trigger a Cloudflare Pages Deploy Hook from the workflow.

## Cloudflare Pages Deployment

1. Connect this GitHub repository in the **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Use the following build settings:
   - **Framework preset:** `Next.js (Static HTML Export)`
   - **Build command:** `npm run build`
   - **Build output directory:** `out`
   - **Node version (`NODE_VERSION`):** `20` (or `22`)
3. Optionally configure `NEXT_PUBLIC_BUYMEACOFFEE_URL` under **Environment variables**.
4. Deploy! `public/_headers` configures smart edge caching for `latest-72h.json`, `rolling-30d.json`, `meta.json`, and immutable Next.js bundles.

## Data Source & License

Data is sourced from [DataSF 311 Cases (`vw6y-z8j6`)](https://data.sfgov.org/City-Infrastructure/311-Cases/vw6y-z8j6), published by the City and County of San Francisco under the Open Data Commons Public Domain Dedication and License (PDDL). Map tiles © OpenStreetMap contributors & CARTO.
