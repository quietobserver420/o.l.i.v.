# O.L.I.V. — Master Architecture & Execution Roadmap Summary (v3.4)

> **Authoritative Source:** `App plan 3.4 — O.L.I.V. Master Architecture & Execution Plan`
> **Repository:** `quietobserver420/o.l.i.v.` (Sydney Cloud Run service `oliv-omni`, `australia-southeast1`)
> **Isolation Law:** Zero-Touch Upstream Isolation (`src/oliv/`, `server/oliv/`, and `public/oliv/` ONLY — zero edits to tracked upstream files including `src/` core views/renderers, `server/providers/gemini.js`, `Dockerfile`, or root configs; all Cesium calls routed strictly through `__olivRenderBridge` with zero per-frame allocations).

---

## Two-Tier Sovereign Build Order (Core Planetary First — Personal & Edge Deferred)

### Priority Tier 1 — Core Planetary Intelligence Vision (Completed Spine + Active Polish + Planned Phases 3B–4)

1. **Stage 1 & Stage 1.5 (COMPLETE — LIVE):**
   - Zero-Touch upstream isolation (`viteOlivPlugin.mjs`, `boot.js`, `mobileUx.js`), Phoenix brand pack, Carto CDN tile fallback, keyless Open Waters AIS (`openwaters.io`), `adsb.fi` / `adsb.lol` flight failover, CelesTrak 403 mirror bridge, Sydney Cloud Run (`oliv-omni`) fail-closed `OLIV_ACCESS_KEY` HKDF cookie gate (`cloudAuthGate.mjs`), Upstash Redis `oliv:cache:*` / `oliv:ratelimit:*`, `olivVault` IndexedDB, Field Pins, and standalone Android WebAPK PWA.

2. **Stages 2.0–2.4 (COMPLETE — Commit `86383d5c`):**
   - Untouched Ophis v12 bytecode in sterile Node VM (`106,170` randomized op checks, `0` diffs), dual Vortex `±0.1` modes (`V12_LEGACY_IEEE754` vs `EXACT_INTEGER_TENTHS` `24/24`), 631-MSRF 6-filter hierarchy, GameSeer 285, IsoLinear, 4-Leg, 3-Layer `.oph` containers, and `A-Seq` O(1) CEP.
   - 9-corpus multi-domain Discovery -> Locked Holdout lab (`166` pre-registered protocols, `121` global simultaneous `BH-FDR` arms, `0-ULP` future-scramble invariance across 11 engines).
   - Sealed `8` disjoint Canonical Production Engines (`ENG_01..ENG_08`) in `server/oliv/ophis/data/stage24_sealed_production_manifest.json` and stateless cold-start `csep532_live_seed.json`.

3. **Stage 3.0 Final (COMPLETE & LIVE ON SYDNEY CLOUD RUN — Commit `b47705bc`):**
   - Stateless production seeds under `server/oliv/ophis/data/` (`stage24_sealed_production_manifest.json`, `csep532_live_seed.json`, `sports_team_state_seed.json` covering 181 clubs across `AFL [18]`, `AFLW [18]`, `NRL [17]`, `NFL [32]`, `Euro-5 [96]`, and `csep532_infra_index.json`), combined strictly `< 600 KB`.
   - Context-Aware Situation Math Router (`situationMathRouter.mjs`) enforcing the Zero LLM Mental Math Law across 4 planetary regimes with explicit epistemic tags (`VERIFIED_TELEMETRY`, `VERIFIED_CORE`, `EXPERIMENTAL_OPT_IN`, `VERIFIED_ARITHMETIC_IDENTITY`, `COMPETING_HYPOTHESIS`, `QUARANTINED_NOISE`).
   - Online mathematical risk laws (`onlineRiskLaws.mjs`): Logit-Offset Ville Martingale `e-Process` (`M_t >= 20.0` promotion, `M_t <= 0.05` `REGIME_DECAY_QUARANTINE`, `E_H0[LR] === 1.000000`, `ΔlogM === 0` on `PUSH`), Baker-McHale (2013) Uncertainty-Shrunk `0.25x` Kelly (`μ_EV <= 0 -> 0` first gate, `<= 3.0u` single-match cap), and Vovk-Shafer Split Conformal `80%/90%` bands with non-negative game-total clipping.
   - Authenticated `/api/oliv/chronos/*` API spine, zero-touch `/api/gemini/chat` deterministic grounding middleware, and closed-boot 4-tab `Chronos & Ophis Studio` HUD (`src/oliv/chronosStudio.js`).

4. **[x] Stage 3.0.1 (COMPLETE & LIVE ON SYDNEY CLOUD RUN — Commit `0dd132f2`):**
   - [x] **Tab 3 Seed Hydration, Named Tectonic Regions & 3D Label De-Cluttering:** Real numeric `b(t)` and `ETAS` values (zero `n/a`) on all active CSEP cells, exact antimeridian-safe submarine-cable polyline segment intersection + `±1.5°` coastal shaking/tsunami buffer (`Cell + Coastal Zone`) for dams/data centers/military across both per-cell cards and top summary banner, deterministic regional names across all 532 active cells (`csepTectonicRegions.mjs`), and GPU-side `scaleByDistance` / `distanceDisplayCondition` merged regional 3D labels via `__olivRenderBridge`.
   - [x] **Mobile `390px` Word-Wrap, Opaque Sticky Header Seal, Full-Width Selects & Plain-English Helpers:** Opaque `#060b14` sticky header + tab bar, zero horizontal overflow (`scrollWidth <= clientWidth` across all 4 open tabs at `390x844`), single-column stacked form grids `<= 540px`, dynamic upcoming UTC Tab 2 `Match Date`, and concise plain-English helper subtitles on Tabs 1–4.
   - [x] **Dormant Hypothesis Vault Reframing (Backward-Compatible):** Tab 4 reframed as `4 · Scriptorium & Dormant Vault` (`DORMANT HYPOTHESIS VAULT — AWAITING CO-FACTORS`) with explicit badges (`DORMANT_STANDALONE · AWAITING_COFACTORS`, `SUBSUMED_BY_BARTELS_27D`, `DATA_GUARD_ACTIVE`) and per-entry Phase 3B/4 physical co-factor re-test notes while preserving the `necropolis` JSON alias and strict `VERIFIED_CORE` standalone gate.
   - [x] **1-Tap `Lock to Scriptorium (SHA-256)`, Multi-Engine Diagnostic Leaderboard & v3.0.1 Export:** 1-tap `Lock to Scriptorium (SHA-256)` buttons across Tabs 1–3 enforcing `createdAt < targetWindowStart`, live `ENG_01..ENG_08` + `EXPERIMENTAL_OPT_IN`/.oph Diagnostic Leaderboard, optional closing-odds/line CLV grading, and `schemaVersion: "3.0.1"` JSON export with full `telemetrySnapshot`.
   - [x] **On-Demand Full Takeoff Flight Trails & Full Departure Ship Wakes:** Authenticated `/api/oliv/tracks/aircraft` and `/api/oliv/tracks/vessel` endpoints with `AbortSignal.timeout(4500)`, bounded `<= 256` entries / `<= 12 MB` / `15 min` TTL LRU cache, boolean `providerKeysConfigured` in `/api/oliv/chronos/health`, and pre-allocated render-bridge buffers (`src/oliv/craftTrails.mjs`).
   - [x] **Hidable, Categorized & Zoom-Clustered Field Pins:** 1-tap `Show / Hide All Pins` toggle in Field Pins drawer, Tap-on-Map popover, and `O.L.I.V. Sovereign Command` menu (persisted in `olivVault` + `localStorage`), 5 Pin Categories (`SA Regional`, `Geology & Resources`, `Anomalies`, `Personal`, `General`) with lossless migration, and camera-altitude spatial clustering via `__olivRenderBridge`.
   - [x] **3-State Free-Explore Live GPS Button:** Tap 1 `LIVE_FREE_EXPLORE` -> Tap 2 `LIVE_FOLLOW_LOCK` (`>= 18px` drag-to-unlock) -> Tap 3 `GPS_OFF`.

5. **Stage 3.0.2-RC1 (ACTIVE PRE-PRODUCTION MICRO-POLISH GATE — `[skip ci]` DRY-RUN):**
   - [ ] **Interactive 3D `CSEP-532` Stress-Tile Picking & Floating Tectonic Stress Dossier Card:** Authorized render-bridge picking across all rendered stress polygons, center dots, and regional cluster badges opening a mobile-safe floating Dossier Card with Region Name, Cell `#ID`, RI Gain tier badge (`4.78x` / `4.14x` / `1.66x`), merged regional quick cell selector pills, hydrated `b(t)` & `ETAS`, `Cell + Coastal Zone` infra counts, `Zoom to Cell`, 1-tap `Lock to Scriptorium (SHA-256)` (toast + reactive Tab 4 update), `Open in Tab 3`, and `Close (×)`.
   - [ ] **Multi-Source Full Flight Trails & Departure-Airport Origin Arcs:** Tier 1A `adsb.fi` / `adsb.lol` tar1090 `trace_recent` + `trace_full` current-leg slicing (`alt === "ground"` turnaround / `> 25 min` gap split), Tier 1B OpenSky OAuth2 denser-leg merge, expanded rolling ADS-B ring buffer within `<= 12 MB` budget, honest `TAKEOFF` (`<= 1500 ft` or `onGround`) vs `TRACK START · FLxxx / xxxx ft` gating, and dashed geodesic departure-airport origin arcs (`<ORIGIN> DEP` -> `TRACK START`) via OurAirports lookup.
   - [ ] **Extended Anchored Vessel History, Jitter Filtering, Port-Berth Label De-Cluttering & Single-Slot HUD Toasts:** `72h–168h` Open Waters anchored vessel lookback, `< 80 m` anchor-swing jitter suppression (`< 300 m` displacement -> offset `ANCHORED` badge without hull spike), zero-allocation stationary port-berth vessel label de-cluttering, and single-slot non-overlapping `#global-loading-status` / `#oliv-hud-toast` rendering.
   - [ ] **Altitude-Scaled (`NearFarScalar`) GPS & Field Pin Cluster Markers:** `NearFarScalar` (`scaleByDistance`) scaling GPS and Field Pin / Cluster markers (`22–26 px` at `<= 15 km` down to `8–10 px` at `>= 2,500 km`), cluster bounding-radius tap-to-zoom, and high-contrast active vs hidden Field Pin category chips.
   - [ ] **Built-In WebAPK `Provider & Feed Diagnostics` Modal:** In-app modal (Sovereign Command + Tab 4) backed by `/api/oliv/chronos/health` + `/api/oliv/diagnostics/ping` showing 12 boolean Cloud Run key flags (zero secret leakage) and 1-tap `Run Live Feed Check` across 5 live feeds (`adsb.fi`, OpenSky OAuth2, Open Waters AIS, USGS/NOAA CSEP, Upstash Redis).
   - [ ] **Studio Flex Scroll Seal, `QUIET` G2+ Guard, `Void Pending`, Compact 9-Row Leaderboard & `DHV-01..09` Word-Wrap:** Strictly clipped scroll body below non-scrolling flex header + tab bar (zero textarea bleed), muted 2-tap `G2+ Quiet (0.00) — Lock Baseline Check`, compact 9-row responsive leaderboard table (`Engine`, `Pend`, `W-L-P`, `CLV%`, `M_t`, `State`), pre-window-guarded `Void Pending` button, and clean `DHV-01..09` headings with zero mid-syllable character chops.

---

## 8-Tool Sovereign Open-Source Expansion Stack (Phases 3B–4)

| # | Open-Source Tool | Role in O.L.I.V. Architecture | Target Phase |
| :-: | :--- | :--- | :---: |
| 1 | `uber/h3-js` | Hierarchical hexagonal global spatial grid replacing flat square cells for multi-resolution anomaly, fault, and infrastructure fusion. | Phase 3B.1 |
| 2 | `docling-project/docling` | Layout-aware table, chart, and antiquarian PDF ingestion across the 5 core Google Drive research vaults. | Phase 3B.1 |
| 3 | `protomaps/PMTiles` + `duckdb/duckdb-wasm` | Serverless single-file vector tile archives & in-browser analytical SQL queries over multi-million-row historical catalogs without backend database bloat. | Phase 3B.1 |
| 4 | `unclecode/crawl4ai` + `obspy/obspy` | Structured autonomous anomaly web extraction (paired with Gemini Spark) and FDSN seismic waveform/spectral verification. | Phase 3B.2 |
| 5 | `graphology/graphology` + `jacomyal/sigma.js` (v4) | Self-hosted WebGL Object Ontology & Entity Link Graph drawer (`0x0` boot-hidden) mapping people, organizations, sites, vessels, and historical nodes. | Phase 3B.3 |
| 6 | `TDAmeritrade/stumpy` + `NVIDIA/earth2studio` | Matrix-profile motif/precursor discovery (including volcanic unrest `ENG_09` candidate) and AI global weather/atmospheric ensemble backtesting. | Phase 4.1 |
| 7 | `visgl/deck.gl` + `patriciogonzalezvivo/glslCanvas` | High-density GPU instanced overlays for atmospheric electric/ionospheric shells, telluric anomalies, Doppler radar, lightning, and marine currents. | Phase 4.2 |
| 8 | Mobile WebRTC + `DeviceOrientation` Sky-AR | Client-side rear-camera + compass/gyroscope 3D sky & horizon AR projection (`O.L.I.V. Sky-AR Lens`) for aircraft, satellites, and celestial arcs. | Phase 4.3 |

---

## Planned Core Planetary Phases (Strictly Gated After Stage 3.0.2)

### Phase 3B — Archives, Simulacrum, Emergency Pager OSINT & Ontology Graph
- **Phase 3B.1 — H3 Planetary Grid, Docling Ingest & PMTiles / DuckDB-Wasm Streaming:** Incremental Colab Ultra delta ingest across the 5 core planetary Google Drive vaults (`archaix`, `Archaix Research Ingest`, `Ophis`, `PSYFR`, `My predictions data`), H3 hex-indexed spatial joins, and serverless PMTiles + DuckDB-Wasm browser streaming.
- **Phase 3B.2 — 4D Simulacrum Scrubber, Auto-Drafted 3D Stories, Public Emergency OSINT & Anomaly Hunter:** `vis-timeline` 4D cycle/reset scrubber, Pending Story Drafts approval queue for auto-drafted 3D Stories, public SAGRN/CFS/MFS/SES/SAAS emergency web pager OSINT with instanced `.glb` craft models, and Crawl4AI + Gemini Spark + ObsPy FDSN autonomous anomaly hunter with strict epistemic labels.
- **Phase 3B.3 — Self-Hosted WebGL Object Ontology Link Drawer:** Boot-hidden (`0x0`) Graphology + Sigma.js v4 WebGL relationship explorer linking entities, infrastructure, historical reset nodes, and live telemetry pins.

### Phase 4 — Atmospheric Electric Grid, AI Weather/Volcanic Precursors, Bullion DCA & Sky-AR
- **Phase 4.1 — Offline Precursor & AI Weather Backtest Lab:** STUMPY matrix-profile precursor discovery + Earth2Studio atmospheric/barometric backtest harness + Volcanic Unrest Precursor Engine (`ENG_09` candidate, strictly subject to Discovery -> Locked Holdout & BH-FDR gates before live promotion).
- **Phase 4.2 — Live Regional Weather, Marine, Ionospheric/Telluric Grid & Market DCA Streams:** BoM Adelaide (Buckland Park) Doppler Radar, Himawari-9 satellite imagery, live lightning strikes, Open Waters Tides & Currents, Open-Meteo Marine, NOAA DART tsunami buoys, `glslCanvas` + `deck.gl` ionospheric/TEC/Schumann/INTERMAGNET/telluric overlays, and live AUD/USD Bullion, ASX/US resource equities, and crypto feeds driving the Hurst Weekly Tranche DCA gauge.
- **Phase 4.3 — `O.L.I.V. Sky-AR Lens`:** Mobile rear-camera + compass/gyroscope horizon-aligned 3D AR mode projecting live overhead flights, satellites, and solar/lunar vectors on S26 Ultra.

---

### Priority Tier 2 — Strictly Deferred Personal, Business & Regional Edge Extensions (Phases 5–6 ONLY)

Executed **strictly last**, only after Priority Tier 1 Core Planetary Intelligence Vision (Phases 3B–4) is complete, verified, and live:

- **Phase 5 (Deferred):** South Australia Regional Logistics & 2D Drive Console (`src/oliv/drive/`: 1-tap 3D Cesium <-> 2D MapLibre GL dark-vector switch, offline SA Valhalla/GraphHopper routing across Adelaide Plains/Barossa/Womma Rd, Adelaide Metro GTFS-RT + ARTC mainline rail splines, live SA Waze hazard OSINT via Upstash Redis).
- **Phase 6 (Deferred):** Mallala 1,100 m² Property 3D Digital Twin (`public/oliv/tilesets/`), Plant-Microbial Fuel Cell (PMFC) bio-electric telemetry, local RTL-SDR POCSAG CFS/utility pager (`pocsag-pilemaster`), ARTC passing-train acoustic/RF timestamps, Broadcast Remote ID, camera-free WiFi CSI spatial radar (`RuView`), Omi DevKit 2 dual-phone Bluetooth relay, `Selwood Solutions` business PREPS presets, Proton Mail anomaly webhooks, and 55" 4K TV Unattended Workshop Command Mode.
