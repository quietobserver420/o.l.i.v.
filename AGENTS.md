# O.L.I.V. (Omni Live Intelligence View) — Agent Charter & Architecture Guide (v3.2)

> **Master Plan Reference:** `App plan 3.0` (Master Architecture & Execution Plan v3.2)
> **Repository:** `quietobserver420/o.l.i.v.` (fork of `bilawalsidhu/gods-eye-view`, caught up to `v0.4.0+`)
> **Node Runtime Requirement (`package.json` `engines.node`):** `>=24.14.0 <25 || >=26 <27` — verify `node -v` satisfies this before running any build, doctor, or test command.

---

## 1. Core Stack & Repository Reality

- **Upstream Base (`bilawalsidhu/gods-eye-view` v0.4.0+):** ES Modules + CesiumJS (WGS84 3D Globe & Google/Ion Photorealistic 3D Tiles) + Vite 6 + Vue 3 / Pinia / `vue-i18n` view layer + Node 24/26 provider middleware (`server/providers/*`, including `server/providers/gemini.js`) + ~40-tool MCP server (`npm run mcp`) + persistent `.gev-cache/` and `.gev-logs/`.
- **Isolated O.L.I.V. Extension Stack:** Vanilla ES Modules (`src/oliv/`), Node provider plugins (`server/oliv/`), custom WebGL/GLSL shaders (`glslCanvas`), 4D chronology (`vis-timeline`), isolated 2D SA Drive Console (`MapLibre GL JS`), static spatial assets (`public/oliv/`), and containerized Python / Go / Rust / C++ microservices.
- **Compute & Deployment Topology (Zero Hetzner Dependency):**
  - **Agentic Hub:** Google Antigravity (`quietobserver420/o.l.i.v.` + Google Drive vaults `App plan 3.0`, `Ophis`, `PSYFR`).
  - **Staging Preview:** Onshore Canberra GitHub Codespace (4-core / 16GB RAM, port `4173`, `GEV_ALLOWED_HOSTS` / `CODESPACES=true` proxy gate active).
  - **Production Host:** Google Cloud Run (`australia-southeast1` Sydney, scale-to-zero, `Dockerfile.cloudrun` -> `node server/oliv/cloudrunServer.mjs` on `0.0.0.0:${PORT:-8080}`, ephemeral `/tmp` runtime caches/logs, fail-closed `OLIV_ACCESS_KEY` HTTP + WebSocket HMAC cookie gate).
  - **Archive & GPU Pipelines:** 5TB Google Drive + Google Colab Ultra (GPU) + Gemini Notebook.
  - **Edge / Mobile / Command Hardware:** Galaxy S26 Ultra (primary authenticated standalone PWA), Galaxy S24 Ultra (Omi DevKit 2 Deepgram Bluetooth relay), Surface Pro 9 (`ollama` offline failover + desktop QA), Kogan 55" 4K TV (Unattended Command Mode), RTL-SDR.

---

## 2. 3-Stage Build Discipline (Infrastructure First)

All engineering work on O.L.I.V. MUST follow the strict 3-Stage progression. Do **not** build later-stage modules until the active stage's verification gates pass cleanly.

1. **Stage 1 — Sovereign Infrastructure & Sync Spine (Phases 1–2):**
   - Root `AGENTS.md` + live starred repo registry (`quietobserver420`).
   - Zero-Touch Upstream Isolation via `src/oliv/viteOlivPlugin.mjs`, `src/oliv/boot.js`, and `src/oliv/mobileUx.js` (rebrand `GOD'S EYE` + `VIEW` -> `O.L.I.V.` + `OMNI`, `GEV CHAT` / `Ask GEV` -> `O.L.I.V. CHAT` / `Ask O.L.I.V.`, Stories `O.L.I.V. · Scene`, authenticated standalone PWA manifest/icons/network-only SW, mobile `< 768px` HUD/modal/orbital decluttering, and Carto CDN tile fallback replacing 403 volunteer `tile.openstreetmap.org`).
   - Cloud Run & Codespace admission (`server/oliv/cloudrunServer.mjs`, `server/oliv/cloudAuthGate.mjs`, `build/allowedHosts.js`, `src/localRequestGate.mjs`, `server/providers/gemini/request.js`) authenticating both HTTP and WebSocket `Upgrade` handshakes with stateless 90-day `HttpOnly` HMAC `oliv_session` cookies while keeping strict local-only security outside Codespaces/Cloud Run.
   - Gemini-first wiring & Runtime Key Bridge (`server/oliv/geminiHudSummary.mjs`, `server/oliv/runtimeKeyBridge.mjs`): `O.L.I.V. CHAT` `/api/gemini/chat`, Gemini Live `/api/gemini/token`, Gemini 5-word HUD summary fallback with 2026 `AQ.` Auth Key sanitization (`x-goog-api-key` on `generativelanguage.googleapis.com`), zero server-secret exposure in client bundles, CSP-safe `<meta>` injection for domain-restricted `CESIUM_ION_TOKEN`/`GOOGLE_MAPS_API_KEY`, `FIRMS_MAP_KEY` & optional Upstash Redis (`server/oliv/upstashCache.mjs`) capability reporting, and read-only Cloud Run `POWER UP` status.
   - Sovereign baseline live feeds: keyless Open Waters AIS (`server/oliv/openWatersAis.mjs`, `openwaters.io`, optional `OPENWATERS_API_KEY`) replacing `aisstream.io`, plus 3.5s resilient OpenSky -> `adsb.fi` (`<= 1 req/s`, 60s `4xx`/`429` circuit breaker) -> `adsb.lol` (`>= 2s`, 15s `429` cooldown) flight fallback (zero deprecated `airplanes.live`) and bounded GDELT/Google News regional briefings (`server/oliv/resilientProxies.mjs`).
   - Gated 48-hour upstream sync workflow (`.github/workflows/upstream-sync.yml`): gated Pull Requests only, immutable pre-sync backup tags, explicit sovereign-path protection (`Dockerfile.cloudrun`, `AGENTS.md`, `src/oliv/`, `server/oliv/`, `public/oliv/`), never force-pushing or auto-merging `main`.
2. **Stage 2 — Deterministic Headless Math & Backtest Core (Phase 3A):**
   - Port all 19 genuine Ophis v12 source files (`src/oliv/ophis/`), Context-Aware Situation Math Router (`src/oliv/mathRouter.js`), PSYFR 3.0 Dual-Track Matrix (`src/oliv/psyfr/`), Null-Hypothesis Saturation Guard, and historical backtesting against `My predictions data` before attaching heavy 3D visuals.
3. **Stage 3 — Modular Archive, Anomaly, Sensor & Logistics Plug-Ins (Phases 3B–6):**
   - Mount the 6 Google Drive vault delta-ingest pipelines, Simulacrum & Strange Anomaly Surveillance Engine, 4D atmospheric electric & ground/crustal telemetry, bullion/market cycle harmonics, South Australia 2D Drive Console, and Mallala 1,100 m² Digital Twin / RF / bio-electric edge feeds as isolated modules that can never crash the base globe.

---

## 3. Five-Stage `morluto/rea` Engineering & Reverse-Engineering Workflow

Every audit, integration, bug fix, or upstream sync follows the 5-stage evidence-driven workflow inspired by [`morluto/rea`](https://github.com/morluto/rea):

1. **Stage 1 — Target Routing & Static Inventory:** Route the target first (JS/ES module graph, Vite config, provider middleware, native/archive artifact). Audit exact files, imports, exports, package boundaries, and `engines.node` before modifying anything.
2. **Stage 2 — Feature & Control-Flow Tracing:** Trace the target feature end-to-end across client views, state stores, proxy routes, auth/origin gates, and external upstreams to locate minimal, high-leverage integration points.
3. **Stage 3 — Runtime Observation & Static/Runtime Reconciliation:** Reconcile static code against observed runtime behavior (HTTP status codes, `X-Forwarded-*` headers, CSP directives, tile requests, timeouts). Never guess when a targeted probe or unit test can prove behavior.
4. **Stage 4 — Residual Unknowns & Finding Ledger:** Record verified facts, search boundaries, limitations, and unresolved unknowns explicitly. Maintain strict epistemic separation: **Verified Telemetry**, **Mathematical Cycle Match**, **Competing Hypothesis**, and **Speculation**.
5. **Stage 5 — Isolated Implementation & Verification:** Implement changes cleanly inside O.L.I.V.'s isolated namespaces, keeping observed upstream behavior separate from custom extensions, and verify zero regressions with `npm run doctor`, `npm run format:check`, `npm run check:boundaries`, `npm run build`, and `npm test`.

---

## 4. Zero-Touch Upstream Isolation Law

To preserve 100% compatibility with upstream's 5,600+ unit tests and conflict-free gated upstream syncs from `bilawalsidhu/gods-eye-view:main`:

1. **Isolated O.L.I.V. Namespaces Only:**
   - Frontend plugins, UI drawers, shaders, math engines, and runtime hooks live in `src/oliv/`.
   - Backend API routes, Cloud Run server/auth gates, resilient proxy wrappers, Open Waters AIS relay, runtime key bridge, Gemini HUD fallback, and ingest watchers live in `server/oliv/`.
   - Static custom assets (PWA manifest/icons, CZML archives, Mallala 3D Tilesets) live in `public/oliv/`.
   - Custom geospatial datasets integrate via upstream's **Data Library** manifest system (`src/library/entries/*.json` + `src/library/catalog.js` + `src/library/ledger.json`), **Director v5 Data Packs** (`public/scene-assets/`), or local GeoJSON/KML/KMZ/GPX drag-and-drop without modifying core upstream layer engines.
2. **Minimal Upstream Hooks (1–2 Lines Max):**
   - Never scatter direct edits across tracked upstream `src/`, `server/providers/`, `index.html`, `public/manifest.webmanifest`, or `node_modules/`.
   - Register O.L.I.V. transforms and server plugins through a minimal hook in `vite.config.js` (`withOlivConfig` from `server/oliv/viteConfig.mjs`).
   - Keep security/gate hooks in `build/allowedHosts.js`, `src/localRequestGate.mjs`, and `server/providers/gemini/request.js` minimal, pure, and strictly scoped to Codespaces and verified Cloud Run sessions so all upstream local-only security invariants and unit tests stay green.
3. **Upstream Repository Guardrails (Enforced by CI):**
   - **No Node Builtins or Server Imports in `src/`:** `scripts/check-import-directions.mjs` and `src/browserModuleBoundary.test.mjs` fail if any file under `src/` imports `node:*`, Node builtins, or `server/*`. `src/oliv/viteOlivPlugin.mjs`, `src/oliv/boot.js`, and `src/oliv/mobileUx.js` MUST remain 100% pure JS without Node builtins.
   - **Package Boundary Ownership:** `scripts/check-package-boundaries.mjs` verifies every subpath in `package.json` `exports` against `scripts/package-boundaries.json`. Never import `src/oliv/` or `server/oliv/` from exported upstream package groups (fork-only additions belong in gitignored `scripts/package-boundaries.local.json`).
   - **Auto-Discovered Prettier Formatting:** `scripts/format.mjs` automatically discovers all runtime `.js`, `.mjs`, `.cjs`, and `.vue` files under `src/` and `server/` (excluding `*.test.mjs`). Always run `npm run format:check` (or `npm run format`) before committing.
   - **Unit Test Discovery:** `scripts/run-unit-tests.mjs` and `src/tooling/unitTestRunner.test.mjs` require every `*.test.mjs` in the repository to reside under `src/` or `server/`.
   - **Secrets & Git Safety:** Never commit `.env`, `.env.*`, tokens, or credentials. Never force-push `main` or auto-merge upstream sync PRs.

---

## 5. Custom O.L.I.V. Modules (Modules A–G)

| Module | Target Path(s) | Core Capabilities |
| :--- | :--- | :--- |
| **Module A — Ophis v12 Core & Context-Aware Situation Math Router** | `src/oliv/ophis/`, `src/oliv/mathRouter.js` | Exact 19-file Ophis v12 port (`OPH_PI=3.14`, `OPH_PHI=1.61803398875`, `OPH_CRV=5.08`, `OPH_HEP=7.01`, 16 operations, 6 MSRF filters, Z-Date Inversion, PREPS). Enforces **Zero LLM Mental Math Law**, automatic Objective Macro / Geodetic Venue Dual-Track / Subjective PREPS routing, proleptic Julian/Gregorian + true local astronomical sunset, and Monte Carlo Null-Hypothesis Saturation Guard (`Signal / (Noise + 1)`). |
| **Module B — PSYFR 3.0 Matrix & 7-Domain Event Predictor** | `src/oliv/psyfr/`, `src/oliv/predictions/`, `src/oliv/backtest/` | Dual-Track Polarity (`V+`/`V-`) with 2–3 X-date saturation cap, Inverse Convergence (`V+ ∩ V-`), Protocol Prime, Geodetic Venue Anchoring, 16-Point Matrix, Bernays Effect divergence flags, 4-Leg IsoLinear repeating-Y, GameSeer `.oph` containers, Rules 54–69, 7-Domain forecasting (World/Geopolitical, Weather/Climate, Seismic/Volcanic, Solar/Ionospheric, Biological/Ecological, Financial/Bullion/Crypto, Scheduled Contests/Selwood Solutions) graded against `My predictions data`. |
| **Module C — Simulacrum Construct & Strange Anomaly Surveillance** | `src/oliv/simulacrum/`, `src/oliv/timeline/`, `server/oliv/anomalies/` | 4D `vis-timeline` + `astropy` cycle scrubber (138yr Phoenix, 792yr Nemesis, 552/1,656yr harmonics, Vapor Canopy epochs, 223mo Saros / 19yr Metonic, 54yr Kondratiev, 8.61yr π harmonics, 0.360 grids), 3D Resonance Nodes, AIX collective synchronization deconstructor with strict epistemic tags, and autonomous `Scrapegraph-ai` + Gemini Spark anomaly hunter (sky/TLE/radar/UAP, high-pressure biological/megafauna, subterranean/megalithic/OOPArt). |
| **Module D — Atmospheric Electric Grid, Solar Physics & Crustal Tomography** | `src/oliv/earthgrid/`, `src/oliv/shaders/`, `server/oliv/solar/` | `sunpy` + `ndcube` + `glslCanvas` 4D Total Electron Content (TEC), magnetopause standoff, solar wind, Schumann Resonance (7.83 Hz + harmonics) / VLF-ELF spikes, GNSS jamming/scintillation correlation, INTERMAGNET magnetometers (geomagnetic jerks, SAA drift), telluric currents, fault-zone FIRMS thermal precursors, and antipodal shock vectors. |
| **Module E — Bullion, Equities & Crypto Cycle Harmonics** | `server/oliv/markets/` | Live AUD/USD Gold & Silver spot (ABC Bullion accumulation), ASX/US resource equities (Superhero watchlist + SA geology layers), and crypto liquidity (`BTC`, `ETH`, `XRP`) mapped against Kondratiev, π-harmonic, and Subjective Ophis Z-dates. |
| **Module F — South Australia Regional Logistics & 2D Drive Console** | `src/oliv/drive/`, `server/oliv/waze/` | 1-Tap Cesium 3D -> MapLibre GL 2D dark-vector switch (`maplibre-gl-directions`) on S26 Ultra; offline-capable SA OSM routing (`valhalla` / `graphhopper`) across Mallala, Balaklava, Two Wells, Gawler, Port Wakefield, Bowmans, Barossa Valley, and Womma Rd (Edinburgh North); live SA Waze hazard OSINT via Upstash Redis. |
| **Module G — Mallala Digital Twin, Bio-Electric/RF Sensors, Omi & 4K TV** | `public/oliv/tilesets/`, `server/oliv/edge/` | Geodetically anchored 1,100 m² Mallala 3D Tileset (`CesiumGS/3d-tiles-tools`: 6m×12m X1C workshop shed, 6m×3m trampoline-arch shaded enclosure, 15m×2.5m 8-tree orchard, 14m×4m front garden bed, coop, preparedness inventory, PMFC bio-electric sensors), SA CFS/utility POCSAG pager pins (`pocsag-pilemaster`), camera-free WiFi CSI radar (`RuView`), Omi DevKit 2 S24->S26 Deepgram voice pinning, Proton Mail anomaly webhooks, and Kogan 55" 4K TV Unattended Command Mode. |

---

## 6. Six Personal Google Drive Vaults & Incremental Delta Ingest

An Incremental Delta Ingest Watcher (`server/oliv/ingestWatcher.js` + Google Colab Ultra GPU runner) tracks Google Drive file hashes and `modifiedTime` timestamps so only newly added or modified files are processed across the ~5TB archive:

| # | Google Drive Vault | Core Contents | O.L.I.V. Pipeline & Role |
| :-: | :--- | :--- | :--- |
| 1 | `archaix` | Primary historical corpus (`CHRONICON`, *337 Archaix Charts*, *Simulated Reality Ecosphere*, *Nemesis Simulation*, course dossiers, antiquarian PDFs). | Batch + delta (`OCRmyPDF` -> `llama_index` -> `glue` -> `geopandas`) -> `public/oliv/historical_nodes.czml` 3D pins + primary-source RAG citations in `O.L.I.V. CHAT`. |
| 2 | `Archaix Research Ingest` | Active drop-zone, newly collected antiquarian texts, Gemini Spark 20-part deep-search dossiers. | Live auto-ingest inbox extracting dates, geodetic coordinates, high-pressure biology notes, and cycle intervals into the `archaix` vector store and CZML layer. |
| 3 | `Ophis` | 19 genuine unzipped Ophis v12 JS/CSS/HTML files, ephemeris/eclipse catalogs, saved `.oph` containers. | Canonical executable v12 source feeding `src/oliv/ophis/` and auto-syncing saved `.oph` Iso-Event files into the timeline drawer. |
| 4 | `PSYFR` | Methodology specs, 69-rule calibration registry, archived community HTML logs (`messages*.html`). | Calibration rulebook & hypothesis vault parsing structured rule cards while tagging verified deterministic math separately from community speculation. |
| 5 | `My predictions data` | Personal forecast runs, weekly fixture sheets, market/event projections, `.odt`/`.csv` scorecards. | Feeds `src/oliv/backtest/` accuracy ledger grading predictions against historical/live outcomes by domain to calibrate rule weights. |
| 6 | `Random Data` | Consolidated *Random Data 1 & 2* vault (SA goldfields/geology, Lake Eyre/regional maps, wild edibles/permaculture, off-grid engineering, plus private household files). | Strict **`.olivignore` subfolder allowlist** indexing SA geology, hydrology, permaculture, and DIY engineering onto the globe while completely excluding private personal/admin files. |

---

## 7. Live Starred Repository Registry (`quietobserver420`)

> **Source:** `https://api.github.com/users/quietobserver420/starred?per_page=100`
> **Last Synced:** 2026-12-03 (23 live repositories)
> **Refresh Command:** `gh api "users/quietobserver420/starred?per_page=100" --paginate --jq '.[] | "\(.full_name) | \(.language // "N/A") | \(.stargazers_count)★ | \(.html_url)"'`

| Category | Repository | Language | Stars | Target O.L.I.V. Path & Integration Role |
| :--- | :--- | :--- | ---: | :--- |
| **1. Core Engine & Agent Protocol** | [`bilawalsidhu/gods-eye-view`](https://github.com/bilawalsidhu/gods-eye-view) | JavaScript | 67,959 | Upstream base (`upstream/main` -> `.github/workflows/upstream-sync.yml`): CesiumJS 3D globe, 30+ OSINT layers, HUD, Voice/Chat, Data Library, ~40-tool MCP server. |
| | [`morluto/rea`](https://github.com/morluto/rea) | TypeScript | 488,150 | Root `AGENTS.md`: 5-stage evidence-driven *Reverse Engineer Anything* audit & verification workflow. |
| **2. 3D Geometry & Shaders** | [`CesiumGS/3d-tiles-tools`](https://github.com/CesiumGS/3d-tiles-tools) | TypeScript | 549 | `public/oliv/tilesets/` (Module G): Converts Mallala property CAD/3D meshes (shed, enclosure, orchard, beds) into optimized 3D Tilesets. |
| | [`patriciogonzalezvivo/glslCanvas`](https://github.com/patriciogonzalezvivo/glslCanvas) | JavaScript | 2,294 | `src/oliv/shaders/` (Module D): Custom WebGL/GLSL shaders for atmospheric electric grid, Schumann resonance, and resonance pulse overlays. |
| **3. Chronology, Archive & Ophis** | [`visjs/vis-timeline`](https://github.com/visjs/vis-timeline) | JavaScript | 2,587 | `src/oliv/timeline/` (Modules A–C): Interactive 4D chronological & Simulacrum cycle scrubber synced with Ophis v12 and PSYFR 3.0. |
| | [`ocrmypdf/OCRmyPDF`](https://github.com/ocrmypdf/OCRmyPDF) | Python | 35,465 | Colab Ultra / `server/oliv/ingestWatcher.js`: Adds searchable OCR text layers to scanned antiquarian PDFs across Google Drive vaults. |
| | [`run-llama/llama_index`](https://github.com/run-llama/llama_index) | Python | 53,122 | Colab Ultra / `server/oliv/ingestWatcher.js`: Vector-indexes `archaix`, `Archaix Research Ingest`, `Ophis`, `PSYFR`, and allowlisted `Random Data` for RAG. |
| | [`geopandas/geopandas`](https://github.com/geopandas/geopandas) | Python | 5,321 | Colab Ultra / `public/oliv/`: Transforms extracted cataclysm, megalithic, anomaly, and SA geological coordinates into `.czml` / `.geojson`. |
| | [`glue-viz/glue`](https://github.com/glue-viz/glue) | Python | 792 | Colab Ultra / `src/oliv/backtest/`: Multi-dataset linked correlation isolating overlaps across seismic, atmospheric, biological, and cycle datasets. |
| **4. Space, Solar & Ephemeris** | [`sunpy/sunpy`](https://github.com/sunpy/sunpy) | Python | 1,054 | `server/oliv/solar/` (Module D): Streams live solar flare, CME, solar wind, and Total Electron Content (TEC) telemetry. |
| | [`sunpy/ndcube`](https://github.com/sunpy/ndcube) | Python | 51 | `server/oliv/solar/` (Module D): Coordinate-aware 4D ionospheric and magnetospheric shell array structures. |
| | [`astropy/astropy`](https://github.com/astropy/astropy) | Python | 5,443 | `src/oliv/ophis/` & `server/oliv/solar/` (Modules A, C): High-precision ephemeris math, Saros/Metonic eclipse corridors, and true local astronomical sunset boundaries. |
| **5. Regional Nav & Road OSINT** | [`maplibre/maplibre-gl-directions`](https://github.com/maplibre/maplibre-gl-directions) | TypeScript | 176 | `src/oliv/drive/` (Module F): Turn-by-turn routing overlay inside the isolated 2D South Australia Drive Console. |
| | [`valhalla/valhalla`](https://github.com/valhalla/valhalla) | C++ | 6,511 | Sidecar / `src/oliv/drive/` (Module F): Primary offline/containerized OpenStreetMap routing engine compiled for South Australia. |
| | [`graphhopper/graphhopper`](https://github.com/graphhopper/graphhopper) | Java | 6,844 | Sidecar / `src/oliv/drive/` (Module F): Secondary lightweight routing engine supporting custom vehicle and trailer profiles. |
| | [`jasperan/waze-osint-tracker`](https://github.com/jasperan/waze-osint-tracker) | Python | 4 | `server/oliv/waze/` (Module F): Near-real-time Waze road event extractor and visualizer feeding SA Drive & 3D Globe modes. |
| | [`ArgeliusLabs/waze_osint`](https://github.com/ArgeliusLabs/waze_osint) | Python | 7 | `server/oliv/waze/` (Module F): Direct Waze API query module polling localized SA police, accident, and road hazard alerts into Upstash Redis. |
| **6. RF, Hardware & Spatial Radar** | [`descensus/pocsag-pilemaster`](https://github.com/descensus/pocsag-pilemaster) | Go | 3 | `server/oliv/edge/` (Module G): Filters RTL-SDR + `multimon-ng` SA CFS, emergency, and utility POCSAG pager messages into MQTT map pins. |
| | [`ruvnet/RuView`](https://github.com/ruvnet/RuView) | Rust | 105,949 | `server/oliv/edge/` (Module G): Converts workshop and home WiFi CSI fluctuations into camera-free presence and perimeter telemetry. |
| **7. Markets, Scrapers & Local AI** | [`ranaroussi/yfinance`](https://github.com/ranaroussi/yfinance) | Python | 26,080 | `server/oliv/markets/` (Module E): Streams Gold/Silver bullion spot, ASX/US resource equities, and macro/crypto tickers. |
| | [`ScrapeGraphAI/Scrapegraph-ai`](https://github.com/ScrapeGraphAI/Scrapegraph-ai) | Python | 33,045 | `server/oliv/anomalies/` (Module C): Autonomous AI scraper hunting global geophysical, atmospheric, biological, and archaeological anomalies. |
| | [`ollama/ollama`](https://github.com/ollama/ollama) | Go | 188,991 | Surface Pro 9 edge runtime: Sovereign local LLM inference engine for zero-network offline failover. |
| | [`ollama/ollama-python`](https://github.com/ollama/ollama-python) | Python | 10,758 | Surface Pro 9 / Colab sidecars: Python client library bridging local `ollama` models with O.L.I.V. archival and anomaly pipelines. |

---

## 8. Verification Commands (Required Before Pushing)

```bash
node -v                   # Must satisfy >=24.14.0 <25 || >=26 <27
npm ci
npm run doctor
npm run format:check      # Run `npm run format` if new runtime files need formatting
npm run check:boundaries
npm run build
npm test
```
