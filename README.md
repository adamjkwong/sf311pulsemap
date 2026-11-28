# SF 311 Pulse Map

**Live Map:** [https://sf311pulsemap.pages.dev](https://sf311pulsemap.pages.dev)  
**Civic Analytics & Neighborhood Scorecard:** [https://sf311pulsemap.pages.dev/analytics](https://sf311pulsemap.pages.dev/analytics)

A fast, mobile-first, open-source interactive map and civic analytics portal visualizing San Francisco 311 service requests in real time. Fuses San Francisco's live Open311 v2 stream (updated to the minute, with submitted photos) on top of pre-built 72-hour and 30-day DataSF snapshots, plus live browser-side DataSF Socrata queries for custom historical ranges beyond 30 days.

All issue submissions remain strictly external via official SF.gov intake links — zero local database writes, zero user accounts, and zero required map tokens.

## Features

- **Real-Time 3-Tier Freshness Pipeline:**
  - **Live Stream (Seconds–Minutes Old):** Pulls newly filed reports directly in the browser from San Francisco's public Open311 v2 feed (`https://mobile311.sfgov.org/open311/v2/requests.json`, auto-refreshing every 90 seconds + on-demand refresh button) and merges live updates into the hourly `latest-72h.json` snapshot.
  - **Daily Historical Rollup (`rolling-30d.json`):** Pre-built compressed 30-day DataSF snapshot (~72k cases) for instant 7d and 30d filtering without throttling.
  - **Deep Historical Fallback (>30d):** Queries DataSF's Socrata API directly from the browser for custom calendar windows beyond 30 days.
- **Per-Case Live Timestamps & Latest Feed:** Every pin, hover preview, and Case Drawer shows live-ticking relative age (e.g., *"Posted 14 minutes ago"*) paired with the exact San Francisco local timestamp (*"Posted at 7:21 PM PST on Nov 27, 2026"*), plus a **Latest Feed** tab inside the Neighborhood Pulse panel.
- **High-Signal Category Filtering:** Multi-select color-coded pills normalizing live Open311, current Verint DataSF, and legacy SF311 taxonomies into 6 readable groups:
  1. Abandoned Vehicles
  2. Drains, Sewers & Street Hazards
  3. Street & Sidewalk Cleaning
  4. Blocked Sidewalks, Bikes & Curbs
  5. Trees, Lights & Signals
  6. All Other 311 Issues
- **60fps Clustering & Heatmap Mode:** Native MapLibre GL JS Web Worker GeoJSON clustering with fresh-incident (<6h open) pulse halos and a density heatmap toggle.
- **Address, Intersection & Neighborhood Search:** Instant local neighborhood/case matching, free OpenStreetMap Nominatim SF-bounded address lookup, and a **Locate Me** GPS button.
- **Pin Inspection Drawer & Deep Links:** Responsive right panel (desktop) / swipeable bottom sheet (mobile) with agency badge, photo previews, copyable case ID, shareable `?case=` deep links, and external tracking via `sf311.org/track-case`.
- **Official SF.gov Report Handoff:** Floating CTA modal routing directly to official SF.gov reporting channels.
- **System-Aware Light & Dark Mode:** Follows OS preference automatically using CARTO Positron (light) and CARTO Dark Matter (dark), with an optional override toggle.

## Stack

- **Framework:** Next.js 15 (App Router, `output: 'export'`) + TypeScript
- **Styling:** Tailwind CSS v4 + modern CSS (`color-scheme`, `light-dark()`, native `<dialog>`)
- **Mapping:** MapLibre GL JS v5 + CARTO Positron / Dark Matter free vector styles
- **Data Pipeline:** Zero-dependency Python 3 (`scripts/ingest_311.py`) + GitHub Actions (`.github/workflows/sync-311.yml`)
- **Hosting:** Static export (`out/`) deployed on [Cloudflare Pages](https://sf311pulsemap.pages.dev)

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
| `NEXT_PUBLIC_BUYMEACOFFEE_URL` | No | Support link displayed in the top bar and About modal (defaults to `https://buymeacoffee.com/coffeebytefin`). |
| `NEXT_PUBLIC_SOCRATA_APP_TOKEN` | No | Optional public app token for client-side >30d historical lookbacks. |

### 3. Sync fresh SF 311 data snapshots

```bash
# Latest 72 hours (DataSF + real-time Open311 merge)
npm run sync:72h

# Rolling 30-day DataSF rollup
npm run sync:30d

# Sync both snapshots + meta.json
npm run sync:all
```

### 4. Run tests, dev server, & static build

```bash
npm run test:py    # Run Python ingestion unit tests
npm run dev        # Start Next.js dev server at http://localhost:3000
npm run build      # Export static bundle into out/
npm run deploy     # Build & deploy out/ to Cloudflare Pages
```

## GitHub Actions Setup (Automated Hourly & Daily Syncs)

The workflow in [`.github/workflows/sync-311.yml`](.github/workflows/sync-311.yml) runs:
- **Hourly (`0 * * * *`)**: refreshes `public/data/latest-72h.json` (DataSF + live Open311 merge) and `public/data/meta.json`.
- **Daily (`30 17 * * *` UTC / ~10:30 AM PT)**: refreshes both `latest-72h.json` and `rolling-30d.json`.
- **Manual (`workflow_dispatch`)**: choose `72h`, `30d`, or `all` on demand.

To raise DataSF's API rate limit ceiling:
1. Create a free App Token in [DataSF Developer Settings](https://data.sfgov.org/profile/edit/developer_settings).
2. Add `SOCRATA_APP_TOKEN` under **Settings → Secrets and variables → Actions → Repository secrets**.
3. Ensure **Settings → Actions → General → Workflow permissions** allows **Read and write permissions**.

## Cloudflare Pages Deployment

Live production deployment: **[https://sf311pulsemap.pages.dev](https://sf311pulsemap.pages.dev)**

To deploy updates from CLI:
```bash
npm run deploy
```

Or connect this GitHub repo in **Cloudflare Dashboard → Workers & Pages → Pages → Connect to Git**:
- **Build command:** `npm run build`
- **Build output directory:** `out`
- **Node version (`NODE_VERSION`):** `22`

## Privacy, Open Data & Support

- **Public Open Data Only:** All case data is sourced from the City and County of San Francisco's public [SF Open311 v2 API](https://mobile311.sfgov.org/open311/v2/requests.json) and [DataSF 311 Cases (`vw6y-z8j6`)](https://data.sfgov.org/City-Infrastructure/311-Cases/vw6y-z8j6) under PDDL. Sensitive Open311 form attributes (such as license plates) are explicitly excluded during ingestion and client parsing.
- **Map Tiles:** © OpenStreetMap contributors & CARTO.
- **Support the Project:** [Buy Me a Coffee](https://buymeacoffee.com/coffeebytefin)
