# SciVision (SV)

**Explore. Visualise. Understand.**

SciVision is an evidence-backed scientific research and visualisation platform built on a unified **React 19 + TypeScript + Vite + Express 4** stack. It routes open-ended questions across biology, genetics, neuroscience, microbiology, chemistry, physics, materials science, engineering, astronomy, earth science, climate science, mathematics, and interdisciplinary fields to live public scientific repositories—without substituting fabricated data when upstream services are unavailable.

> **Architecture note:** This repository runs a TypeScript/Express backend (`server.ts` + `server/`) alongside the React/Vite frontend (`src/`). There is **no Python/FastAPI backend** in this workspace. In **Settings**, you may optionally configure an external FastAPI base URL if you separately host one implementing the same `/api/*` contract.

---

## Workspaces

1. **Home** — Research launchpad, workspace directory, discipline index, and recent/saved dossier links.
2. **Universal Research** — Open-ended inquiry console with automatic discipline classification, routing self-audit (`auditAndCorrectRouting`), `NEEDS_INPUT` clarification flow, validation report, Recharts visualisations, structured CSV-exportable tables, and peer-reviewed reference cards.
3. **Climate Research** — Interactive 3D Earth globe (Three.js + WebGL with automatic 2D Canvas fallback), live city geocoding, current/hourly weather model estimates, global 84-point atmospheric grid, RainViewer composite radar frames, IMD INSAT-3D/3DR quick-look satellite imagery viewer, and historical ERA5 archive time series. Strictly separates `OBSERVED`, `MODELLED`, and `FORECAST` data classes.
4. **Space Research** — Live NASA Exoplanet Archive TAP queries with orbital schematic telemetry, planetary comparison scatter plots, and CSV dataset export.
5. **Reference Research** — Dedicated scholarly literature search across OpenAlex, PubMed, Europe PMC, Crossref, and arXiv with APA/BibTeX copy tools and saved bookmarking.
6. **History** — Searchable local archive of completed research dossiers.
7. **Saved Research** — Bookmarked dossiers, references, datasets, and charts stored in `localStorage`.
8. **Settings** — Live backend health & cache diagnostics, optional external `/api` endpoint override, default provider toggles, citation format, and JSON backup/export.

---

## Repository Layout

```text
.
├── index.html
├── package.json
├── server.ts                  # Express server, API routes, Vite dev middleware
├── server/
│   ├── cache.ts               # TTL response cache & fetch-with-retry utility
│   ├── climateLive.ts         # Geocoding, live/grid weather, RainViewer, IMD INSAT proxy
│   ├── gemini.ts              # Optional Gemini synthesis (disabled if GEMINI_API_KEY unset)
│   ├── providers.ts           # 9 research providers + discipline routing heuristic
│   ├── types.ts               # Shared backend response & schema types
│   └── validation.ts          # Routing audit, NEEDS_INPUT, unit conversion, deduplication
├── src/
│   ├── App.tsx                # Workspace shell, persistence, AbortController wiring
│   ├── components/            # Workspaces, 3D globe, 2D fallback, charts, satellite panel
│   ├── hooks/useSciVisionStore.ts
│   ├── services/api.ts        # Typed API client with AbortSignal & CSV/citation helpers
│   ├── types/scivision.ts
│   └── utils/climateAdapters.ts
├── tests/scivision.test.ts    # Node built-in test runner unit tests
├── vite.config.ts
└── tsconfig.json
```

---

## Scientific Data Providers & Honest Access Notes

| Provider | Role | Notes / Limitations |
| --- | --- | --- |
| **OpenAlex** | Multidisciplinary scholarly works | Public API; citations & DOIs when indexed |
| **PubMed / NCBI** | Biomedical & life sciences literature | Public E-utilities |
| **Europe PMC** | Open-access biomedical literature | Public REST API |
| **Crossref** | DOI metadata & bibliographic records | Fuzzy matching can return loose hits for nonsense queries |
| **arXiv** | Physics, math, CS, astro & engineering preprints | Public Atom feed |
| **PubChem PUG REST** | Chemical compound properties | Queried for chemistry topics (skipped for materials queries) |
| **UniProtKB** | Reviewed protein entries | Queried for genetics/protein/enzyme topics |
| **NASA Exoplanet Archive (TAP)** | Confirmed exoplanet catalog | Live Caltech/IPAC TAP service |
| **Open-Meteo ERA5** | Historical climate reanalysis | Reanalysis archive (modelled, not raw station gauges) |
| **Open-Meteo Geocoding** | Location search for Climate Research | Public city/coordinate lookup |
| **Open-Meteo Current + Hourly + 84-pt Grid** | Live atmospheric conditions & global field | ~15-min **model estimate** (`interval: 900`), not direct station observation |
| **RainViewer** | Global composite precipitation radar | `radar.past` frames live; `nowcast` and `satellite.infrared` may be empty depending on feed |
| **IMD INSAT-3D / 3DR** | Geostationary quick-look JPEGs (`TIR-1`, `WV`, `VIS`) | Allowlisted server proxy to `mausam.imd.gov.in`; quick-look imagery only (not calibrated radiance). **ISRO MOSDAC** requires account authentication for HDF5/GeoTIFF. **INSAT-3DS** public URL returned HTTP 404 when probed. |
| **Optional Gemini Synthesis** | Narrative synthesis layer | Requires `GEMINI_API_KEY` environment variable; skipped transparently when unset |

---

## Environment Configuration

Copy `.env.example` to `.env` if you want to configure optional variables:

- `GEMINI_API_KEY` *(optional)* — Enables Gemini-assisted narrative synthesis on research responses. Without it, SciVision operates directly on live provider records and deterministic synthesis.
- `APP_URL` *(optional)* — Base URL of the deployed application.

Never commit `.env` files or expose API keys in client-side code.

---

## Running Locally (Windows PowerShell)

**Prerequisites:** Node.js 20+ (tested on Node v22) and npm.

```powershell
# 1. Install dependencies
npm install

# 2. (Optional) Create local environment file
Copy-Item .env.example .env

# 3. Run the development server (Express API + Vite frontend on http://localhost:3000)
npm run dev
```

### Verification & Production Build Commands (Windows PowerShell)

```powershell
# Run unit tests
npm test

# Type-check with TypeScript
npm run lint

# Build production frontend bundle
npm run build
```

For production serving after `npm run build`, run `npm start` (note: `package.json` uses `"start": "node server.ts"`, which requires a Node runtime with native TypeScript execution or running via `npx tsx server.ts`).

---

## Security & Reliability Practices

- **Strict server-side proxying:** Satellite image proxy only accepts allowlisted `IMD_INSAT_PRODUCTS` keys targeting `https://mausam.imd.gov.in/Satellite/*.jpg`.
- **Host validation:** RainViewer tile hosts are validated strictly against `https://*.rainviewer.com`.
- **Input validation:** API request payloads are validated with Zod (whitespace-only research queries rejected with HTTP `400`).
- **Location honesty:** Switching climate locations clears previous location readings immediately so stale coordinates never appear under a new heading.
- **CSV safety:** Exported CSV files neutralize spreadsheet formula prefixes.
- **Request cancellation:** Superseded searches, climate fetches, and exoplanet queries are aborted via `AbortController`.
