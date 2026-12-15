# O.L.I.V. — Master Architecture & Execution Roadmap Summary (v3.4)

> **Source Alignment:** `App plan 3.4 — O.L.I.V. Master Architecture & Execution Plan`
> **Isolation Law:** Zero-Touch Upstream Isolation (`src/oliv/`, `server/oliv/`, and `public/oliv/` ONLY — zero edits to tracked upstream files including `server/providers/gemini.js`, `Dockerfile`, or root configs).

---

## Two-Tier Sovereign Build Order (Core Planetary First — Personal & Edge Deferred)

### Priority Tier 1 — Core Planetary Intelligence Vision (Active Build & Live Production Spine)

1. **Stage 1 & Stage 1.5 (COMPLETE):**
   - Zero-Touch upstream isolation (`viteOlivPlugin.mjs`, `boot.js`, `mobileUx.js`), Phoenix brand pack, Carto CDN tile fallback, keyless Open Waters AIS, `adsb.fi` / `adsb.lol` flight failover, CelesTrak 403 mirror bridge, Sydney Cloud Run (`oliv-omni`, `australia-southeast1`) fail-closed `OLIV_ACCESS_KEY` HKDF cookie gate (`cloudAuthGate.mjs`), Upstash Redis `oliv:cache:*` / `oliv:ratelimit:*`, `olivVault` IndexedDB, Field Pins, and standalone Android WebAPK PWA.
2. **Stages 2.0–2.4 (COMPLETE — Commit `86383d5c`):**
   - Untouched Ophis v12 bytecode in sterile Node VM (`106,170` randomized op checks, `0` diffs), dual Vortex `±0.1` modes (`V12_LEGACY_IEEE754` vs `EXACT_INTEGER_TENTHS` `24/24`), 631-MSRF 6-filter hierarchy, GameSeer 285, IsoLinear, 4-Leg, 3-Layer `.oph` containers, and `A-Seq` $O(1)$ CEP.
   - 9-corpus multi-domain Discovery -> Locked Holdout lab (`166` pre-registered protocols, `121` global simultaneous `BH-FDR` arms, `0-ULP` future-scramble invariance across 11 engines), purging falsified hypotheses into `Necropolis` (Rule 54 `2–3` X-date cap, daily MLB, Landscheidt SSB Jerk, Nelson 8-planet aspects, local-fault day-count piggybacks, storm-to-quake coupling, Gann/ZigZag date-sniping, GFZ Hydrogen piggyback, and uncleaned Stage 2.2 NRL `N=84`).
   - Sealed `8` disjoint Canonical Production Engines (`ENG_01..ENG_08`) in `server/oliv/ophis/data/stage24_sealed_production_manifest.json` (`46.8 KB`) and stateless `4.93 ms` cold-start `server/oliv/ophis/data/csep532_live_seed.json` (`227.6 KB`).
3. **Stage 3.0-RC1 -> Stage 3.0 Final (ACTIVE GATE):**
   - **Stateless Production Seeds (`server/oliv/ophis/data/`):** `stage24_sealed_production_manifest.json`, `csep532_live_seed.json`, `sports_team_state_seed.json` (`< 180 KB`, 181 clubs across `AFL [18]`, `AFLW [18]`, `NRL [17]`, `NFL [32]`, `Euro-5 [96]`), and `csep532_infra_index.json` (O.L.I.V. critical infrastructure counts across all 532 active tectonic cells).
   - **Context-Aware Situation Math Router (`server/oliv/ophis/situationMathRouter.mjs`):** Zero LLM Mental Math Law routing deterministically across 4 planetary regimes (`REGIME_1_CHRONICON_MACRO`, `REGIME_2_CSEP_GEOPHYSICS_SPACE`, `REGIME_3_WEEKLY_SPORTS_CLV`, `REGIME_4_MACRO_DCA_AND_OPERATOR`) with explicit epistemic badges (`VERIFIED_TELEMETRY`, `VERIFIED_CORE`, `EXPERIMENTAL_OPT_IN`, `VERIFIED_ARITHMETIC_IDENTITY`, `COMPETING_HYPOTHESIS`, `QUARANTINED_NOISE`).
   - **Online Runtime Mathematical Laws (`server/oliv/ophis/onlineRiskLaws.mjs`):**
     - Logit-Offset Ville Martingale `e-Process` (`M_t >= 20.0` promotion, `M_t <= 0.05` `REGIME_DECAY_QUARANTINE`, `E_H0[LR] === 1.000000`, `ΔlogM === 0` on `PUSH`).
     - Baker-McHale (2013) Uncertainty-Shrunk `0.25x` Kelly with strict `μ_EV <= 0 -> 0` first gate and `<= 3.0u` single-match stake cap.
     - Vovk-Shafer Finite-Sample Split Conformal `80%/90%` intervals with `Math.max(0, ŷ_total - q_(1-α))` non-negative total clipping.
   - **Authenticated `/api/oliv/chronos/*` Spine & Sovereign `Chronos & Ophis Studio` HUD (`src/oliv/chronosStudio.js`):** Closed-boot 4-tab drawer launched from Top-Left Phoenix Command Menu and mobile `Tools` tab; 3-Layer `.oph` Vault & Z-Inversion, 181-Club Sports/Totals/4-Way CLV Desk (server-cached Squiggle AFL proxy, zero browser Squiggle calls), 3D `CSEP-532` Stress-Cell flight & critical-infrastructure fusion + `G2+` Bartels + `A-Seq` + Chronicon + Hurst Weekly DCA, and WebCrypto `SHA-256` `Scriptorium / Necropolis` Forward Ledger.
   - **RC1 Pre-Production Dry-Run (`[skip ci]`):** Pre-built `NODE_ENV=production` + `OLIV_STATELESS_NO_CACHE=1` Cloud Run simulation and real headless Chrome `390x844` + `1440x900` collision & E2E verification before Stage 3.0 Final Sydney Cloud Run promotion.
4. **Phase 3B (NEXT CORE PLANETARY PHASE — HOOKS READY):**
   - 6-folder Google Drive Colab Ultra incremental delta ingest (`archaix`, `Archaix Research Ingest`, `Ophis`, `PSYFR`, `My predictions data`, allowlisted `Random Data`), 4D Simulacrum / Vapor Canopy / Pre-Canopy Biosphere & Reset Scrubber (`vis-timeline`), AIX Synchronization Deconstructor, and Autonomous Strange Anomaly Hunter (`Scrapegraph-ai` + Gemini Spark -> 3D sky/biological/megalithic anomaly pins).
5. **Phase 4 (FINAL CORE PLANETARY PHASE — HOOKS READY):**
   - 4D Atmospheric Electric & Ionospheric Shell (`sunpy` + `ndcube` + `glslCanvas` TEC, magnetopause standoff, Schumann 7.83 Hz + harmonics / VLF-ELF, GNSS scintillation), Ground/Telluric/Crustal Tomography (INTERMAGNET jerks & South Atlantic Anomaly, telluric currents, fault-zone FIRMS thermal precursors), and Live Bullion/Resource/Crypto feeds feeding the Hurst Weekly Tranche DCA gauge.

---

### Priority Tier 2 — Strictly Deferred Personal, Business & Regional Edge Extensions (Phases 5–6 ONLY)

Executed **strictly last**, only after Priority Tier 1 Core Planetary Intelligence Vision is 100% complete, verified, and live:

- **Phase 5 (Deferred):** South Australia Regional Logistics & 2D Drive Console (`src/oliv/drive/`: 1-tap 3D Cesium <-> 2D MapLibre GL dark-vector switch, offline SA Valhalla/GraphHopper routing across Adelaide Plains/Barossa/Womma Rd, live SA Waze hazard OSINT via Upstash Redis).
- **Phase 6 (Deferred):** Mallala 1,100 m² Property 3D Digital Twin (`public/oliv/tilesets/`), Plant-Microbial Fuel Cell (PMFC) bio-electric telemetry, local RTL-SDR POCSAG CFS/utility pager (`pocsag-pilemaster`), camera-free WiFi CSI spatial radar (`RuView`), Omi DevKit 2 dual-phone relay, `Selwood Solutions` business PREPS presets, personal domain/Proton Mail webhooks, and 55" 4K TV Unattended Workshop Command Mode.
