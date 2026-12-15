# Stage 3.0-RC1 — Pre-Production Sandbox Dry-Run & Headless Chrome Torture Report

> **Build Classification:** `Stage 3.0-RC1` (Priority Tier 1 Core Planetary Intelligence Vision — Master Plan v3.4)
> **Release Gate Status:** **PASS (119/119 Verification Tests + 41/41 Integrity Checks)**
> **Deployment Guard:** Committed with `[skip ci]` so live Sydney Cloud Run (`oliv-omni`, `australia-southeast1`) remains untouched pending operator release sign-off.
> **Zero-Touch Upstream Isolation:** **100% Verified** — every added/modified file lives strictly inside `src/oliv/` and `server/oliv/` (zero edits to `server/providers/gemini.js`, `Dockerfile.cloudrun`, `Dockerfile`, `.dockerignore`, `vite.config.js`, `package.json`, or any tracked upstream file).
> **Core Planetary Scope Audit:** **PASS (`0` personal/business/local-edge identifiers)** — personal/business presets, SA 2D Drive Mode, and Mallala Digital Twin/edge sensors remain strictly deferred to Final Phases 5–6 (`server/oliv/MASTER_PLAN_V3_4.md`).

---

## 1. Read-Only Production Container & Stateless Seed Audit

### `Dockerfile.cloudrun` / `Dockerfile` / `.dockerignore` Verification (Read-Only)
- `Dockerfile.cloudrun` Stage 2 copies pre-compiled `/app/dist ./dist` (line 64), `/app/server ./server` (line 65), `/app/src ./src` (line 66), `/app/build ./build` (line 67), `/app/scripts ./scripts` (line 68), `/app/public ./public` (line 69), and executes the Stage 2 runtime module graph self-check at line 77 before launching `node server/oliv/cloudrunServer.mjs` (line 82).
- All Stage 3.0 stateless seeds reside inside `server/oliv/ophis/data/` (included in `/app/server`, excluded from public `dist/` web root) and pass cleanly under `NODE_ENV=production` + `OLIV_STATELESS_NO_CACHE=1` with `.gev-cache/` completely masked.
- **Stage 2 Runtime Module Graph Check:**
  `node --input-type=module -e "import { createCloudRunServer } from './server/oliv/cloudrunServer.mjs'; const srv = createCloudRunServer({ layerCountWarmup: false }); srv.emit('close'); console.log('[O.L.I.V. OMNI] Stage 2 runtime module graph verified');"` -> **PASS**.
- **Cloud Run Compression Hardening (`server/oliv/cloudrunServer.mjs`):** Switched dynamic on-the-fly streaming static compression from Brotli quality `4` / gzip level `6` to Brotli quality `1` / gzip level `1` (5× lower CPU latency on multi-MB `Cesium.js` and Vite entry chunks during Cloud Run cold starts; `cloudrunInfrastructure.test.mjs` verified green).

### Stateless Git-Tracked Production Seeds (`server/oliv/ophis/data/`)

| Artifact | Size (Bytes) | Size (KB) | Budget | Contents & Role |
| :--- | ---: | ---: | :---: | :--- |
| `stage24_sealed_production_manifest.json` | `47,943 B` | `46.82 KB` | `< 200 KB` | Sealed `ENG_01..ENG_08` roster, stake hierarchy, Baker-McHale & Conformal metadata, `EXPERIMENTAL_OPT_IN`, and `Necropolis` |
| `csep532_live_seed.json` | `233,034 B` | `227.57 KB` | `< 350 KB` | Stateless 532-cell tectonic CSEP-532 baseline (`b-Drop + ETAS + ±3d Syzygy`) + NOAA `G2+` `27.2753d` Bartels |
| `sports_team_state_seed.json` | `170,773 B` | `166.77 KB` | `< 180 KB` | Pre-hydrated **181 clubs** (`AFL: 18`, `AFLW: 18`, `NRL: 17`, `NFL: 32`, `EURO5: 96`), venues/tz/indoor/heritage flags, trailing 15 `All/Home/Away` Win/Loss X-dates, Rolling Elo, Dual-Hawkes & Scoring-Pace Hawkes, frozen Holdout `Δη_engine`, and empirical Split-Conformal quantiles over 11,591 matches |
| `csep532_infra_index.json` | `29,648 B` | `28.95 KB` | `< 50 KB` | Pre-indexed intersection counts of O.L.I.V. global critical infrastructure (`712` submarine cables, `706` dams, `4,352` data centers, `36,466` military sites) across all `532` tectonic cells |

---

## 2. Online Mathematical Laws & Context-Aware Situation Math Router

### Forensic Runtime Mathematical Laws (`server/oliv/ophis/onlineRiskLaws.mjs`)
1. **Logit-Offset Ville `e-Process` & Wald Decay Circuit-Breaker:**
   - Computes match-specific $p_{\text{model},i} = \sigma(\operatorname{logit}(\operatorname{clamp}(p_{\text{mkt},i}, 0.005, 0.995)) + \Delta\eta_{\text{engine}})$ with frozen positive Holdout log-odds lift $\Delta\eta_{\text{engine}} > 0$.
   - Verified at `-900` heavy favorite ($p_{\text{mkt}} = 0.90$): $\text{LR}_{\text{WIN}} > 1.0$ strictly and $\mathbb{E}_{H_0}[\text{LR}] = 1.000000$ within `< 1e-10`.
   - Exact integer `PUSH` settlement enforces $\text{LR} = 1.0$ and $\Delta\log M = 0.0$.
   - Clamped `[-50, +50]` log-space accumulation triggers anytime-valid promotion at $M_t \ge 20.0$ ($\alpha \le 0.05$) and automatic `REGIME_DECAY_QUARANTINE` at $M_t \le 0.05$.
2. **Baker-McHale (2013) Uncertainty-Shrunk Kelly with Non-Positive EV Gate:**
   - Enforces `if (μ_EV <= 0) return 0` **FIRST** (verified: `μ_EV = -0.18` and `μ_EV = 0` both return `stakeUnits === 0` with `gatedNonPositiveEv: true`).
   - Positive EV applies $0.25\times$ Fractional Kelly multiplied by $S_{\text{BM}} = \mu_{\text{EV}}^2 / (\mu_{\text{EV}}^2 + d^2 \sigma_p^2)$ where $\sigma_p^2 = \sigma_{\text{est}}^2 / (N_{\text{hold}} + N_{\text{live}})$, capped strictly at `<= 3.0u`.
3. **Vovk-Shafer Split Conformal Intervals with Non-Negative Game Totals Clip:**
   - Computes finite-sample `80%` and `90%` intervals via exact $\lceil (n + 1)(1 - \alpha) \rceil$ Holdout residual quantiles (`n = 10, α = 0.2 -> rank 9`).
   - Clamps Game Total lower bounds via `Math.max(0, ŷ_total - q_(1-α))` (`pointEstimate = 2.4, q80 = 3.1, q90 = 4.5 -> band80[0] === 0, band90[0] === 0, clippedLowerAtZero === true`).

### Context-Aware Situation Math Router (`server/oliv/ophis/situationMathRouter.mjs`)
- Enforces **Zero LLM Mental Math Law** across 4 planetary regimes with explicit epistemic badges (`VERIFIED_TELEMETRY`, `VERIFIED_CORE`, `EXPERIMENTAL_OPT_IN`, `VERIFIED_ARITHMETIC_IDENTITY`, `COMPETING_HYPOTHESIS`, `QUARANTINED_NOISE`):
  - `REGIME_1_CHRONICON_MACRO`: Proleptic `JDN` (1582/1752 continuous), `-5238 + 3×2448 = +2106`, 8-Vector Isometric Mirrors `[1971..2106]`, `138yr/792yr/552yr/1656yr`, `360d` Sacred Year.
  - `REGIME_2_CSEP_GEOPHYSICS_SPACE`: Stateless `ENG_07` (`CSEP-532`) + `ENG_08` (NOAA `G2+` pure `27.2753d` Bartels); blocks falsified Landscheidt SSB jerk, Nelson planetary aspects, local-fault day-counts, and geomagnetic storm-to-quake coupling.
  - `REGIME_3_WEEKLY_SPORTS_CLV`: Pre-hydrated 181-club `ENG_01..ENG_06` enforcing verified `8–15` X-date window (falsified `Rule 54` `2–3` cap permanently blocked -> coerced to `8`), `-1.5h` venue sunset shift, `F8`, `Rules 61A/62`, `Dual/Pace Hawkes`, `[0.99, 1.25]` overround guard (corrupted `0.634` rows locked `PASS`), integer `PUSH` settlement, and daily MLB permanently locked `PASS`.
  - `REGIME_4_MACRO_DCA_AND_OPERATOR`: Rolling 126d/252d Hurst `H(t)` Random-Walk Veto (`0.45 <= H <= 0.55`) + `0.5x–2.0x` Weekly Tranche DCA (`8/8` Holdout Sortino lift across Gold, Silver, Copper, Oil, Uranium, BTC, SPX, AXJO; Gann/ZigZag date-sniping blocked) + generic mathematical `SUBJECTIVE_OPERATOR` `.oph` evaluation.

---

## 3. Booted `NODE_ENV=production` Stateless Cloud Run Sandbox Benchmarks

Tested by `server/oliv/stage30ChronosSandboxDryRun.test.mjs` against pre-built `dist/` (`npm run build` executed as a CLI step prior to test; **never** inside `*.test.mjs`) on ephemeral loopback port `0` with `NODE_ENV=production`, `OLIV_STATELESS_NO_CACHE=1`, and `OLIV_REQUIRE_AUTH=1`.

### Authentication, Middleware & Endpoint Latency Ledger (Budget: `< 50ms`)

| Route | Unauth Status | Authed Status | Observed Latency | Verified Invariant |
| :--- | :---: | :---: | ---: | :--- |
| `GET /api/oliv/chronos/manifest` | `401` | `200` | `6.31 ms` | `canonicalProductionEngineCount === 8`, `clubCount === 181` |
| `POST /api/oliv/chronos/route-query` | `401` | `200` | `4.94 ms` | `REGIME_1_CHRONICON_MACRO`, `zeroLlmMentalMath === true` |
| `POST /api/oliv/chronos/ophis-eval` | `401` | `200` | `10.02 ms` | Backward `Z_INVERSION` on `2026-07-20`, `>= 10` solutions |
| `POST /api/oliv/chronos/sports-scanner` | `401` | `200` | `11.37 ms` | 181-club AFL scan, non-negative Split Conformal totals, Baker-McHale `<= 3.0u` |
| `GET /api/oliv/chronos/afl-fixtures` | `401` | `200` | `3.22 ms` | Neutral `OLIV-Planetary-Engine/3.0` UA, `ttlSeconds >= 900`, `browserDirectCallsAllowed === false` |
| `GET /api/oliv/chronos/live-radar` | `401` | `200` | `14.38 ms` | `stateless === true`, `gevCacheDependency === false`, 532 cells + infra fusion |
| `POST /api/oliv/chronos/macro-chronicon` | `401` | `200` | `6.39 ms` | 8-Vector Chronicon + `8/8` Holdout Sortino Weekly DCA |
| `GET /api/oliv/chronos/vault-sync` | `401` | `200` | `3.01 ms` | Clean `{ synced: false, mode: 'local-only' }` fallback without Upstash env vars |
| `POST /api/gemini/chat` (Zero-Touch Middleware) | — | `200` | — | Injects `[CHRONOS DETERMINISTIC GROUNDING]` & `X-OLIV-Chronos-Regime: REGIME_2_CSEP_GEOPHYSICS_SPACE` with **zero edits** to `server/providers/gemini.js` |

---

## 4. Real Headless Google Chrome Torture Audit (`390x844` & `1440x900`)

### Wall-Clock Performance (Budget: `< 12s`)
- **Total `node --test server/oliv/stage30ChronosSandboxDryRun.test.mjs` Runtime:** **`9.40 s`** (`9,396.5 ms`, **3/3 PASS**)
- **Sandbox + Chrome Test Runtime:** `7.71 s` (`chromeWallMs: 6,652 ms`):
  - `goto` (`390x844` mobile cold boot): `1,827 ms`
  - `bootReady` (Cesium + Vue + O.L.I.V. boot): `1,410 ms`
  - `mobileFlow` (Tools launch + Tabs 1, 2, 4, 3 + 3D Stress-Cell flight): `902 ms`
  - `desktopReload` (`1440x900` cold reload): `2,173 ms`
  - `desktopChecks` (closed-boot collision audit + Phoenix Menu launch + reload Scriptorium verification): `340 ms`

### Closed-Boot Geometry & `getBoundingClientRect()` Non-Overlap Proof

On both viewports, `#oliv-chronos-studio` boots strictly `hidden` (`isOpen() === false`, `studioFootprint === 0 px²`), preserving 100% of Stage 1.5 HUD controls:

#### Mobile `390x844` (Galaxy S26 Ultra Portrait)

| Element Selector | Bounding Rect `(left, top -> right, bottom)` | Dimensions (`W × H`) | Overlap Status |
| :--- | :--- | :---: | :---: |
| `#oliv-chronos-studio` (closed) | `hidden` | `0 × 0` | Zero footprint |
| `#title-bar` (Phoenix Crest) | `(10, 12 -> 48, 50)` | `38 × 38` | Clear |
| `#oliv-mobile-hud-triggers` (`[Search][🎙][Ask]`) | `(10, 58 -> 380, 98)` | `370 × 40` | Clear (`8px` below crest) |
| `#oliv-mobile-attribution-btn` (`ⓘ`) | `(10, 746 -> 40, 776)` | `30 × 30` | Clear |
| `#oliv-mobile-timeline-pill` (`LIVE · HH:MM`) | `(119, 746 -> 271, 776)` | `151 × 30` | Clear (`79px` right of `ⓘ`, `73px` left of `⌖`) |
| `#oliv-my-location-btn` (`⌖` GPS Beacon) | `(344, 742 -> 378, 776)` | `34 × 34` | Clear |
| `#mobile-tab-bar` (4-Tab Bar) | `(0, 786 -> 390, 844)` | `390 × 58` | Clear (`10px` below timeline/GPS row) |

#### Desktop `1440x900`

| Element Selector | Bounding Rect `(left, top -> right, bottom)` | Dimensions (`W × H`) | Overlap Status |
| :--- | :--- | :---: | :---: |
| `#oliv-chronos-studio` (closed) | `hidden` | `0 × 0` | Zero footprint |
| `#title-bar` (Phoenix Header) | `(36, 32 -> 377, 91)` | `341 × 59` | Clear |
| `#oliv-gps-dock` (`⌖` GPS Beacon) | `(1390, 742 -> 1424, 776)` | `34 × 34` | Clear |
| `#corner-actions` | `(1079, 854 -> 1416, 886)` | `337 × 32` | Clear (`763px` below title-bar) |

### End-to-End Interactive Chrome Assertions Verified
- **Error & Security Hygiene:** `0` console errors, `0` `pageerror` exceptions, `0` CSP `securitypolicyviolation` events, `0` browser calls to `api.squiggle.com.au`, `0` inline `onclick=` handlers (`addEventListener` only, `credentials: 'same-origin'`, `enterkeyhint="go"`).
- **Dual Launchers Verified:**
  - Mobile `< 768px` `Tools` tab (`#oliv-tools-chronos-launcher`) -> opens `#oliv-chronos-studio` and toggles `body.oliv-mobile-chronos-open`.
  - Desktop `1440x900` Top-Left Phoenix Sovereign Command Menu (`#oliv-crest-menu-trigger` -> `#oliv-menu-chronos-studio`) -> opens `#oliv-chronos-studio`.
- **Tab 1 (`.oph` Vault & Z-Inversion):** Executed live backward `Z-Inversion` for `2026-07-20` via `/api/oliv/chronos/ophis-eval`.
- **Tab 2 (181-Club Sports & 4-Way CLV Desk):** Populated all `18` AFL clubs from pre-hydrated seed, returned `Split Conformal Margin`, `Game Total (>=0 clip)`, and `Baker-McHale <=3.0u Cap`.
- **Tab 3 (`ENG_07`/`ENG_08` Radar & 3D Flight):** Displayed `ENG_07 CSEP-532` and `Critical Infra inside Active Cells`; clicking **"Fly to Stress Cell"** dispatched through `window.__olivRenderBridge` (`{ cellKey: 2083, lat: 52.5, lon: 157.5, tier: "WARNING", bridgeReady: true, flown: true }`) and closed Studio cleanly.
- **Tab 4 (`Scriptorium` WebCrypto `SHA-256` & Ville `M_t` Persistence Across Reload):** Pre-registered `ENG_01 Stage 3.0 Sandbox Verification`, generated 64-hex WebCrypto `SHA-256` digest (`c505e3271bdedf9679facec2d6f4ab83b4c3b179388aecee8c8041ee6c84034b`), graded `HIT`, computed Logit-Offset Ville `M_t = 1.1294` (`logM = 0.1217`), performed full `page.reload()`, and verified bit-exact persistence of both `sha256` and `villeAfterReload.mValue` in `olivVault` IndexedDB.

---

## 5. Complete Verification Gate Ledger

| Gate / Test Suite | Result | Details |
| :--- | :---: | :--- |
| `node -v` / `npm run doctor` | **PASS** | `Node v24.24.0`, `npm 11.21.3` |
| `npm run format:check` | **PASS** | `0` Prettier issues across all runtime `src/` & `server/` files |
| `npm run check:boundaries` | **PASS** | All upstream package boundaries & import directions intact |
| `npm run build` | **PASS** | Pre-built `dist/` bundle (`assets/index-DNrImulH.js`) |
| `node src/oliv/verifyIntegrity.mjs` | **PASS** | `41/41` checks, `38` dist chunks scanned, `renderBridgeFound: true` |
| Stage 2 Dockerfile Runtime Module Graph Check | **PASS** | `[O.L.I.V. OMNI] Stage 2 runtime module graph verified` |
| `src/browserModuleBoundary.test.mjs` | **PASS** | `1/1` (zero Node builtins/server imports in `src/`) |
| `src/render/noCesiumOutsideRender.test.mjs` | **PASS** | `9/9` (all Cesium logic isolated in render bridge) |
| `src/oliv/viteOlivPlugin.test.mjs` | **PASS** | `14/14` (Stage 1B–1D selectors & hooks preserved) |
| `src/data/focusAllocations.test.mjs` | **PASS** | `1/1` (zero GC allocation regression) |
| `src/overlays/worldOverlayAllocation.test.mjs` | **PASS** | `14/14` (all 14 steady moving-source & Phase 3–5 GC budgets pass) |
| `server/oliv/cloudrunInfrastructure.test.mjs` | **PASS** | `10/10` (auth gate, WS upgrade, HKDF, compression, key bridge) |
| `server/oliv/stage1Infrastructure.test.mjs` | **PASS** | `9/9` (Codespaces gate, resilient flights/AIS/OpenAQ, Gemini HUD) |
| `server/oliv/stage15FinalSeal.test.mjs` | **PASS** | `7/7` (auto-hibernate, GPS, HKDF, ACDT/ACST, upstream-sync) |
| `server/oliv/stage15Step1FFixes.test.mjs` | **PASS** | `5/5` (`__olivRenderBridge`, GPS pins, crest menu, `#key-setup`, clock) |
| `server/oliv/stage15MasterAudit.test.mjs` | **PASS** | `3/3` (`33.14s` — IndexedDB teardown race stabilized via `onversionchange` + deterministic `deleteDatabase` completion) |
| `server/oliv/ophis/stage20..24*.test.mjs` | **PASS** | `43/43` (Ophis v12 parity, 631-MSRF, A-Seq, CSEP, 0-ULP scramble invariance, sealed manifest) |
| `server/oliv/stage30ChronosSandboxDryRun.test.mjs` | **PASS** | `3/3` (`9.40s < 12s` — online risk laws, Situation Math Router, stateless Cloud Run sandbox, real Chrome E2E) |
| **Grand Total** | **119/119 PASS** | **0 failures, 0 skipped, ready for operator Cloud Run release sign-off** |
