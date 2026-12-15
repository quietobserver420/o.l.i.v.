# O.L.I.V. Stage 2.1 — 9-Corpus Multi-Domain Discovery & Locked Pre-Registered Holdout Lab Report

> **Zero-Touch Upstream Isolation & Two-Phase Epistemic Discipline:** Executed strictly inside `server/oliv/ophis/` and `server/oliv/backtest/` with ZERO modifications to `src/oliv/boot.js`, `server/oliv/cloudrunServer.mjs`, or live HUD UI. Every protocol promoted to `VERIFIED_CORE` cleared **Locked Out-of-Sample Holdout `BH-FDR q < 0.05`** across pre-registered `m = 5` protocols per domain with zero tuning on holdout data.

- **Generated:** 2026-12-15T01:46:54.370Z
- **Total Events Evaluated (Corpora 1–8 + Macro ZigZag Pivots):** **82,964 events** across **57,643 daily market bars** + Corpus 9 Chronicon (`5239 BCE – 2106 CE`)
- **Runtime Breakdown:** Total `158.4s` (Load: `35.96s` | NFL: `8.08s` | Soccer: `39.25s` | MLB: `26.7s` | AFL/W: `8.24s` | NRL: `9.99s` | USGS: `18.87s` | GFZ/A-Seq: `2.81s` | Markets: `6.9s`)
- **Upgrade A Pre-Flight (Native v7 vs v8 VM Parity):** `ophis_unit_tests.js`=`true`; July 20, 2026 -> `LTE_V7` Additive=`34` (`33.0 + 1.0`) vs `GTE_V8` Multiplicative=`49.5` (`33.0 × 1.5`); `MIN_BETA=2`, Lunar Tol=`±1d`, Eclipse Tol=`±1.25d`.
- **Upgrade B Pre-Flight (6-Filter MSRF Dimensional Means):** Geodetic Megalithic (`72k/108k`)=`5.64D`, Hydrogen Core (`105k`)=`5D`, Fibonacci+Base-60=`4.69D`, Annular/Diurnal=`3.61D`, Intra-Decimal Octave=`3.64D`, Vortex Holography=`3.07D`.

## 1. Executive Locked Holdout Classification & 9-Corpus Inventory

- **`VERIFIED_CORE` (Cleared Locked Holdout `BH-FDR q < 0.05` across `m = 5` + MC/Poisson `p < 0.05`):** **0 / 40** pre-registered protocols
- **`EXPERIMENTAL_OPT_IN` (Locked Holdout nominal `p < 0.05` & positive edge, failed `BH-FDR q < 0.05`):** **4 / 40**
- **`QUARANTINED_NOISE` (Failed Locked Holdout null/FDR kill criteria):** **36 / 40**

| # | Corpus | Data Source | Events / Bars | Discovery Window | Locked Holdout Window |
| --- | --- | --- | --- | --- | --- |
| 1 | NFL 2014–2026 | PSYFR_CSV + CACHE | 3,502 games (+777 in 2024–2026) | 2015–2021 | 2022–2026 |
| 2 | Euro-5 Soccer (E0/SP1/I1/D1/F1) | football-data.co.uk (45 CSVs) | 14,990 matches | 2018–2021 | 2022–2026 |
| 3 | Daily-Cadence MLB 2018–2026 | statsapi.mlb.com (9 seasons) | 20,367 games | 2019–2022 | 2023–2026 |
| 4 | AFL + AFLW 2015–2026 | Squiggle API + AFL v2 API | 3,301 games (2476 AFL / 825 AFLW) | 2016–2021 | 2022–2026 |
| 5 | NRL 2015–2026 (+2013–14 warm-up) | CACHE | 2,428 eval (2830 total) | 2015–2021 | 2022–2026 |
| 6 | Extended USGS ComCat M6.5+ | USGS_COMCAT_FDSN_M65 | 2,847 quakes (912 M7.0+) | 1960–2004 | 2005–2026 |
| 7 | GFZ Potsdam Geomagnetic & Solar | CACHE | 34,682 days (776 storms) | 1932–2004 | 2005–2026 |
| 8 | Macro ZigZag 8-Asset Markets | Yahoo Finance v8 Daily OHLCV | 847 ZigZag pivots (57,643 bars) | 1971–2019 | 2020–2026 |
| 9 | Chronicon & Isometric Macro Reset | Deterministic Proleptic JDN | 5239 BCE – 2106 CE (7,344 yr) | Deterministic | Deterministic |

### 1.1 Locked Holdout Promotion Ledger (`VERIFIED_CORE` & `EXPERIMENTAL_OPT_IN`)

| Domain | Frozen Protocol | Holdout N | Metric / Edge | Holdout p | BH-FDR q (m=5) | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| CORPUS_4_AFL_AFLW | TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A | 570 | Win 72.46% (Edge 3.34%, ML ROI 3.03%) | 0.0330 | 0.0642 | `EXPERIMENTAL_OPT_IN` |
| CORPUS_4_AFL_AFLW | ★ TRIPLE_AGREE + Rule 61A + Rule 62 Margin Cap (AFL+AFLW) | 540 | Win 72.78% (Edge 3.52%, ML ROI 3.61%) | 0.0295 | 0.0642 | `EXPERIMENTAL_OPT_IN` |
| CORPUS_4_AFL_AFLW | ★ TRIPLE_AGREE Contrarian Underdogs (AFL+AFLW) | 87 | Win 48.28% (Edge 9.73%, ML ROI 25.70%) | 0.0385 | 0.0642 | `EXPERIMENTAL_OPT_IN` |
| CORPUS_7_GFZ_ASEQ | Geomagnetic Storms — MSRF Filter: HYDROGEN_SPACING_ANGLE | 579 | Obs 4.49% vs Null 2.98% (1.508x) | 0.0272 | 0.1359 | `EXPERIMENTAL_OPT_IN` |

## 2. Corpus 1 — NFL 2015–2026 Walk-Forward Lab (Unseen 2024–2026 Included)

- **Corpus Coverage:** 3502 games (2014–2026) | **Phase 1 Discovery (NFL 2015–2021):** 1889 events (18 arms ablated) | **Phase 2 Locked Holdout (NFL 2022–2026):** 1346 events (**Top `m = 5` frozen**).
- **Stacked Logistic Ensemble (Trained Strictly on Phase 1):** `N=1882`, converged=`true`, standardized weights=`[0.77, 0.016, 0.188, 0.053, -0.088, 0.051, -0.002, 0.001, -0.06]`.

### Phase 1 Discovery Ablation Leaderboard (NFL 2015–2021)

| Rank | Protocol | Cat | N | Win% | ExpW | Edge% | Exact p | MC p | BH-FDR q | ATS% | ML ROI% | BSS | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ★ TRIPLE_AGREE Contrarian Underdogs (Sun -1.5h) | Underdog_Slice | 139 | 53.96% | 53.0 | 15.83% | <0.0001 | 0.0010 | 0.0016 | 67.65% | 39.04% | 0.0959 | **FROZEN** |
| 2 | TRIPLE + CORE+CONFIRM (ECHO=Draw, Sun -1.5h) | UpgradeF_Consensus | 709 | 69.11% | 451.5 | 5.43% | 0.0007 | 0.0010 | 0.0050 | 56.61% | 8.83% | 0.0227 | **FROZEN** |
| 3 | Stacked Logistic Ensemble (Ophis+Elo+Rules, +EV > +3%) | UpgradeF_Ensemble | 856 | 47.66% | 365.3 | 4.99% | 0.0009 | 0.1249 | 0.0050 | 55.98% | 8.50% | 0.0194 | **FROZEN** |
| 4 | ★ TRIPLE_AGREE (CORE+ECHO+CONFIRM, Sun -1.5h) | UpgradeF_Consensus | 682 | 69.21% | 435.7 | 5.32% | 0.0011 | 0.0010 | 0.0050 | 56.78% | 8.72% | 0.0225 | **FROZEN** |
| 5 | ★ TRIPLE_AGREE on 50/50 Venue-Split Blended | UpgradeC_VenueSplit | 687 | 69.14% | 440.9 | 4.97% | 0.0021 | 0.0010 | 0.0075 | 57.10% | 7.45% | 0.0182 | **FROZEN** |
| 6 | Stacked: TRIPLE + Indoor Dome / Pre-2000 Heritage | UpgradeF_Stacked | 467 | 68.74% | 296.3 | 5.30% | 0.0064 | 0.0010 | 0.0192 | 55.68% | 9.56% | 0.0294 | — |
| 7 | IsoLinear CONFIRM Contrarian Underdogs | Underdog_Slice | 518 | 41.31% | 187.6 | 5.11% | 0.0083 | 0.0010 | 0.0214 | 56.69% | 12.38% | 0.0119 | — |
| 8 | Stacked: TRIPLE + F8 MSRF + NetBal>=2.0 + Sun -1.5h | UpgradeF_Stacked | 529 | 68.43% | 338.2 | 4.50% | 0.0117 | 0.0010 | 0.0262 | 55.30% | 7.44% | 0.0175 | — |
| 9 | 6-Filter High-Dim MSRF (Geodetic/Hydrogen/Fib60) | UpgradeB_MSRF6 | 630 | 62.06% | 373.7 | 2.75% | 0.0705 | 0.0010 | 0.1409 | 52.13% | 2.70% | 0.0043 | — |
| 10 | Stacked: Rules 61A+65+69+Circadian 3-TZ (-0.8) + NetBal>=2 | UpgradeF_Rules | 1272 | 60.85% | 756.4 | 1.38% | 0.1475 | 0.0010 | 0.2626 | 51.18% | 0.40% | 0.0018 | — |
| 11 | Core14 LTE_V7 Additive MSRF (No Multiplier) | UpgradeA_Scoring | 1756 | 58.94% | 1015.3 | 1.12% | 0.1605 | 0.0010 | 0.2626 | 50.64% | -0.38% | -0.0213 | — |
| 12 | 6-Event 50/50 Blended (Pooled + Venue-Split) | UpgradeC_VenueSplit | 1834 | 58.94% | 1063.3 | 0.97% | 0.1921 | 0.0010 | 0.2882 | 51.26% | -1.02% | 0.0007 | — |
| 13 | Core14 GTE_V8 (Sunset -1.5h, Pooled) | UpgradeA_Scoring | 1778 | 58.49% | 1025.5 | 0.81% | 0.2364 | 0.0010 | 0.3039 | 50.52% | -1.01% | -0.0285 | — |
| 14 | Core14 + Tier VII 10D Apex Override | UpgradeA_Scoring | 1778 | 58.49% | 1025.5 | 0.81% | 0.2364 | 0.0010 | 0.3039 | 50.52% | -1.01% | 0.0006 | — |
| 15 | Core14 + MINIMUM_REQUIRED_BETA_MATCHES=2 | UpgradeA_Scoring | 1742 | 58.04% | 1002.3 | 0.50% | 0.3353 | 0.0010 | 0.3856 | 50.18% | -1.59% | 0.0004 | — |
| 16 | 6-Event Pure Venue-Split (Home H-W/L vs Away A-W/L) | UpgradeC_VenueSplit | 1662 | 56.92% | 937.9 | 0.49% | 0.3427 | 0.0010 | 0.3856 | 50.56% | -1.47% | 0.0001 | — |
| 17 | V12_DEFAULT_16 GTE_V8 (Civil Midnight) | UpgradeA_Scoring | 1824 | 58.17% | 1061.7 | -0.04% | 0.5237 | 0.0020 | 0.5545 | 49.27% | -2.64% | 0.0000 | — |
| 18 | 3rd Objective File (Rolling 12-Event League >=+7pt Upset) | UpgradeD_3rdFile | 519 | 19.08% | 111.2 | -2.36% | 0.9165 | 0.8452 | 0.9165 | 48.21% | -11.13% | 0.0082 | — |

### Phase 2 Locked Out-of-Sample Holdout (NFL 2022–2026 — Frozen `m = 5`, 5,000 Permutations)

| PreReg# | Frozen Protocol | N | Wins | Win% | ExpW | Edge% | Exact p | MC p (5k) | BH-FDR q (m=5) | ATS% (-110 ROI%) | Flat $100 ROI% | 0.25x Kelly ROI% | BSS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ★ TRIPLE_AGREE Contrarian Underdogs (Sun -1.5h) | 86 | 38 | 44.19% | 33.6 | 5.07% | 0.1940 | 0.0108 | 0.2733 | 56.47% (7.81%) | 8.26% | 8.26% (n=86) | -0.0413 | `QUARANTINED_NOISE` |
| 2 | TRIPLE + CORE+CONFIRM (ECHO=Draw, Sun -1.5h) | 486 | 326 | 67.08% | 314.1 | 2.45% | 0.1262 | 0.0014 | 0.2733 | 51.05% (-2.54%) | 0.72% | 3.09% (n=243) | -0.0074 | `QUARANTINED_NOISE` |
| 3 | Stacked Logistic Ensemble (Ophis+Elo+Rules, +EV > +3%) | 517 | 224 | 43.33% | 216.8 | 1.40% | 0.2605 | 0.8906 | 0.2733 | 51.59% (-1.50%) | -1.17% | -0.29% (n=517) | -0.0072 | `QUARANTINED_NOISE` |
| 4 | ★ TRIPLE_AGREE (CORE+ECHO+CONFIRM, Sun -1.5h) | 469 | 317 | 67.59% | 303.3 | 2.93% | 0.0872 | 0.0004 | 0.2733 | 51.30% (-2.06%) | 1.25% | 3.61% (n=234) | -0.0060 | `QUARANTINED_NOISE` |
| 5 | ★ TRIPLE_AGREE on 50/50 Venue-Split Blended | 481 | 316 | 65.70% | 309.5 | 1.35% | 0.2733 | 0.0134 | 0.2733 | 48.73% (-6.97%) | -1.13% | 0.91% (n=237) | -0.0106 | `QUARANTINED_NOISE` |

## 3. Corpus 2 — Global/Euro-5 Soccer 2018–2026 (Pinnacle Closing 3-Way Odds)

- **Corpus Coverage:** 14990 matches across E0, SP1, I1, D1, F1 | **Phase 1 Discovery (Euro-5 Soccer 2018–2021):** 6724 events (13 arms ablated) | **Phase 2 Locked Holdout (Euro-5 Soccer 2022–2026):** 7627 events (**Top `m = 5` frozen**).
- **Stacked Logistic Ensemble (Trained Strictly on Phase 1):** `N=6724`, converged=`true`, standardized weights=`[0.76, -0.194, -0.008, -0.054, 0.007, 0.007, -0.022, 0.035]`.

### Phase 1 Discovery Ablation Leaderboard (Euro-5 Soccer 2018–2021)

| Rank | Protocol | Cat | N | Win% | ExpW | Edge% | Exact p | MC p | BH-FDR q | ATS% | ML ROI% | BSS | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3rd Objective Draw File (Rolling 12-Event League Draw -> Pick DRAW) | UpgradeD_3rdFile | 2504 | 27.64% | 650.9 | 1.64% | 0.0319 | 0.0010 | 0.4148 | n/a | 2.46% | 0.0032 | **FROZEN** |
| 2 | 4-Leg Complete Model HIGH (|Combined| > 3.0) | FourLeg | 541 | 70.79% | 367.9 | 2.79% | 0.0778 | 0.0010 | 0.5056 | n/a | 0.79% | 0.0053 | **FROZEN** |
| 3 | CORE+CONFIRM when ECHO=Draw (2-Engine Alignment) | Consensus | 149 | 51.01% | 69.6 | 4.32% | 0.1514 | 0.0240 | 0.6562 | n/a | 8.74% | 0.0060 | **FROZEN** |
| 4 | Stacked Logistic Ensemble (Pinnacle+Elo+4Leg+Rules, +EV > +3%) | UpgradeF_Ensemble | 97 | 32.99% | 28.5 | 3.59% | 0.2453 | 0.2388 | 0.7972 | n/a | 8.56% | 0.0027 | **FROZEN** |
| 5 | 4-Leg Complete Model (|Combined| > 1.5) | FourLeg | 2269 | 59.50% | 1343.1 | 0.31% | 0.3855 | 0.0010 | 0.9012 | n/a | -2.79% | 0.0003 | **FROZEN** |
| 6 | Core14 LTE_V7 Additive MSRF (NetBal >= 2.0) | UpgradeA_Scoring | 4798 | 48.54% | 2334.8 | -0.12% | 0.5771 | 0.0010 | 0.9012 | n/a | -3.21% | 0.0001 | — |
| 7 | 6-Event 50/50 Venue-Split Blended (Core14) | UpgradeC_VenueSplit | 4056 | 50.42% | 2051.7 | -0.17% | 0.5958 | 0.0010 | 0.9012 | n/a | -3.33% | 0.0003 | — |
| 8 | TRIPLE + CORE+CONFIRM (Combined Alignment) | Consensus | 2444 | 53.52% | 1326.6 | -0.76% | 0.7972 | 0.0010 | 0.9012 | n/a | -4.85% | 0.0005 | — |
| 9 | TRIPLE + Rule 59 Draw Leakage Veto (DrawShare < 25%) | Rule59 | 1574 | 54.76% | 882.5 | -1.30% | 0.8741 | 0.0010 | 0.9012 | n/a | -5.94% | 0.0007 | — |
| 10 | ★ TRIPLE_AGREE (CORE+ECHO+CONFIRM) | Consensus | 2295 | 53.68% | 1257.1 | -1.09% | 0.8744 | 0.0010 | 0.9012 | n/a | -5.74% | 0.0008 | — |
| 11 | TRIPLE + Rule 59 Draw Leakage Veto (DrawShare < 40%) | Rule59 | 1984 | 54.03% | 1096.0 | -1.21% | 0.8818 | 0.0010 | 0.9012 | n/a | -5.91% | 0.0007 | — |
| 12 | TRIPLE + Rule 64 (<=1.0g Home Dog Defensive Floor Veto) | Rule63_64 | 2279 | 53.62% | 1248.8 | -1.18% | 0.8908 | 0.0010 | 0.9012 | n/a | -5.89% | 0.0009 | — |
| 13 | Rule 63 (-0.5g Away Favorite Collapse -> Fade Away Fav) | Rule63_64 | 267 | 24.72% | 74.9 | -3.32% | 0.9012 | 0.8282 | 0.9012 | n/a | -15.41% | 0.0144 | — |

### Phase 2 Locked Out-of-Sample Holdout (Euro-5 Soccer 2022–2026 — Frozen `m = 5`, 5,000 Permutations)

| PreReg# | Frozen Protocol | N | Wins | Win% | ExpW | Edge% | Exact p | MC p (5k) | BH-FDR q (m=5) | ATS% (-110 ROI%) | Flat $100 ROI% | 0.25x Kelly ROI% | BSS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3rd Objective Draw File (Rolling 12-Event League Draw -> Pick DRAW) | 2978 | 764 | 25.65% | 762.7 | 0.04% | 0.4852 | 0.2022 | 0.6065 | n/a | -3.29% | -4.48% (n=1442) | -0.0031 | `QUARANTINED_NOISE` |
| 2 | 4-Leg Complete Model HIGH (|Combined| > 3.0) | 1277 | 817 | 63.98% | 798.0 | 1.48% | 0.1317 | 0.0002 | 0.2195 | n/a | -1.68% | 1.24% (n=391) | -0.0003 | `QUARANTINED_NOISE` |
| 3 | CORE+CONFIRM when ECHO=Draw (2-Engine Alignment) | 64 | 32 | 50.00% | 27.2 | 7.54% | 0.1254 | 0.0344 | 0.2195 | n/a | 12.94% | 7.50% (n=56) | 0.0167 | `QUARANTINED_NOISE` |
| 4 | Stacked Logistic Ensemble (Pinnacle+Elo+4Leg+Rules, +EV > +3%) | 53 | 15 | 28.30% | 15.5 | -1.02% | 0.6193 | 0.5899 | 0.6193 | n/a | -4.21% | 1.91% (n=53) | -0.0106 | `QUARANTINED_NOISE` |
| 5 | 4-Leg Complete Model (|Combined| > 1.5) | 3949 | 2187 | 55.38% | 2144.1 | 1.09% | 0.0762 | 0.0002 | 0.2195 | n/a | -2.41% | -7.37% (n=202) | -0.0001 | `QUARANTINED_NOISE` |

## 4. Corpus 3 — Daily-Cadence MLB 2018–2026 (Zero Weekly-Lattice Confound)

- **Corpus Coverage:** 20367 games across 30 mapped ballparks (Coors 1,609m, Pythagorean Log5 null) | **Phase 1 Discovery (MLB 2019–2022):** 8201 events (11 arms ablated) | **Phase 2 Locked Holdout (MLB 2023–2026):** 9733 events (**Top `m = 5` frozen**).
- **Stacked Logistic Ensemble (Trained Strictly on Phase 1):** `N=8201`, converged=`true`, standardized weights=`[0.079, 0.314, -0.002, 0.001, -0.006, 0.023, 0.022, 0.036, 0]`.

### Phase 1 Discovery Ablation Leaderboard (MLB 2019–2022)

| Rank | Protocol | Cat | N | Win% | ExpW | Edge% | Exact p | MC p | BH-FDR q | ATS% | ML ROI% | BSS | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Stacked Logistic Ensemble (Pyth+Elo+Ophis+Rules) | UpgradeF_Ensemble | 5279 | 61.85% | 3177.3 | 1.66% | 0.0067 | 0.0010 | 0.0739 | n/a | 1.10% | 0.0068 | **FROZEN** |
| 2 | Core14 LTE_V7 Additive MSRF (No Multiplier) | UpgradeA_Scoring | 7944 | 54.17% | 4235.2 | 0.85% | 0.0622 | 0.0010 | 0.2358 | n/a | -0.47% | 0.0003 | **FROZEN** |
| 3 | 6-Event 50/50 Venue-Split Blended | UpgradeC_VenueSplit | 6895 | 53.81% | 3659.2 | 0.74% | 0.1087 | 0.0010 | 0.2358 | n/a | -0.67% | 0.0003 | **FROZEN** |
| 4 | TRIPLE + CORE+CONFIRM (ECHO=Draw) | Consensus | 2709 | 56.18% | 1490.9 | 1.15% | 0.1148 | 0.0020 | 0.2358 | n/a | 0.25% | 0.0005 | **FROZEN** |
| 5 | Rule 56 Coors Field (1,609m) Visiting Decay (-2.5) | MlbRules | 264 | 55.30% | 135.9 | 3.83% | 0.1163 | 0.1059 | 0.2358 | n/a | 5.25% | 0.0063 | **FROZEN** |
| 6 | ★ TRIPLE_AGREE (CORE+ECHO+CONFIRM, Daily) | Consensus | 2478 | 56.21% | 1364.9 | 1.14% | 0.1286 | 0.0050 | 0.2358 | n/a | 0.35% | 0.0007 | — |
| 7 | ★ TRIPLE_AGREE Underdogs (Pythagorean < 50%) | Underdog_Slice | 658 | 45.59% | 291.9 | 1.24% | 0.2735 | 0.0290 | 0.3981 | n/a | 1.41% | 0.0023 | — |
| 8 | V12_DEFAULT_16 (Daily Cadence — Zero Weekly Aliasing) | DailyCadence | 8023 | 52.61% | 4205.5 | 0.19% | 0.3667 | 0.0110 | 0.3981 | n/a | -1.73% | 0.0001 | — |
| 9 | MLB Rules Stack (R56 Coors + R57 1008 + R66 Sept + R68 Div) | MlbRules | 7320 | 52.95% | 3861.3 | 0.20% | 0.3674 | 0.0130 | 0.3981 | n/a | -1.74% | 0.0001 | — |
| 10 | ORIGINAL_CORE_14_NO_HEP (Daily Cadence, Sun -1.5h) | DailyCadence | 7994 | 52.63% | 4192.6 | 0.18% | 0.3757 | 0.0190 | 0.3981 | n/a | -1.82% | 0.0001 | — |
| 11 | Stacked: TRIPLE + Retractable/Dome or Pre-2000 Ballpark | UpgradeF_Stacked | 1485 | 55.89% | 824.6 | 0.36% | 0.3981 | 0.0569 | 0.3981 | n/a | -0.92% | 0.0004 | — |

### Phase 2 Locked Out-of-Sample Holdout (MLB 2023–2026 — Frozen `m = 5`, 5,000 Permutations)

| PreReg# | Frozen Protocol | N | Wins | Win% | ExpW | Edge% | Exact p | MC p (5k) | BH-FDR q (m=5) | ATS% (-110 ROI%) | Flat $100 ROI% | 0.25x Kelly ROI% | BSS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Stacked Logistic Ensemble (Pyth+Elo+Ophis+Rules) | 5631 | 3301 | 58.62% | 3365.4 | -1.14% | 0.9617 | 0.0002 | 0.9617 | n/a | -3.77% | 0.16% (n=1379) | 0.0005 | `QUARANTINED_NOISE` |
| 2 | Core14 LTE_V7 Additive MSRF (No Multiplier) | 9474 | 4929 | 52.03% | 4973.4 | -0.47% | 0.8256 | 0.0182 | 0.9617 | n/a | -2.44% | 0.00% (EV>0) | -0.0007 | `QUARANTINED_NOISE` |
| 3 | 6-Event 50/50 Venue-Split Blended | 8168 | 4312 | 52.79% | 4280.6 | 0.38% | 0.2438 | 0.0002 | 0.9444 | n/a | -0.68% | 0.00% (EV>0) | -0.0001 | `QUARANTINED_NOISE` |
| 4 | TRIPLE + CORE+CONFIRM (ECHO=Draw) | 3099 | 1685 | 54.37% | 1678.6 | 0.21% | 0.4145 | 0.0032 | 0.9444 | n/a | -1.43% | -25.03% (n=13) | -0.0003 | `QUARANTINED_NOISE` |
| 5 | Rule 56 Coors Field (1,609m) Visiting Decay (-2.5) | 321 | 171 | 53.27% | 172.0 | -0.30% | 0.5666 | 0.3013 | 0.9444 | n/a | -2.12% | -0.56% (n=235) | -0.0058 | `QUARANTINED_NOISE` |

## 5. Corpus 4 — Australian Rules Football AFL + AFLW 2015–2026 (Squiggle + Rule 61A/62)

- **Corpus Coverage:** 3301 games (2476 AFL + 825 AFLW, Optus/Burswood sunset isolated) | **Phase 1 Discovery (AFL+AFLW 2016–2021):** 1407 events (11 arms ablated) | **Phase 2 Locked Holdout (AFL+AFLW 2022–2026):** 1688 events (**Top `m = 5` frozen**).
- **Stacked Logistic Ensemble (Trained Strictly on Phase 1):** `N=1394`, converged=`true`, standardized weights=`[0.751, 0.158, 0.086, -0.05, 0.03, -0.085, 0.13]`.

### Phase 1 Discovery Ablation Leaderboard (AFL+AFLW 2016–2021)

| Rank | Protocol | Cat | N | Win% | ExpW | Edge% | Exact p | MC p | BH-FDR q | ATS% | ML ROI% | BSS | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A | Consensus | 510 | 69.80% | 338.0 | 3.52% | 0.0401 | 0.0010 | 0.3468 | n/a | 2.08% | 0.0051 | **FROZEN** |
| 2 | ★ TRIPLE_AGREE + Rule 61A + Rule 62 Margin Cap (AFL+AFLW) | Consensus | 479 | 70.15% | 321.2 | 3.09% | 0.0693 | 0.0010 | 0.3468 | n/a | 0.65% | 0.0050 | **FROZEN** |
| 3 | ★ TRIPLE_AGREE Contrarian Underdogs (AFL+AFLW) | Underdog_Slice | 76 | 48.68% | 31.0 | 7.86% | 0.0990 | 0.0040 | 0.3468 | n/a | 12.66% | 0.0401 | **FROZEN** |
| 4 | ★ TRIPLE_AGREE AFL-Only (Live Squiggle Market Benchmark) | AFL_SquiggleOnly | 324 | 68.83% | 215.0 | 2.48% | 0.1734 | 0.0010 | 0.3468 | n/a | -0.82% | 0.0045 | **FROZEN** |
| 5 | Stacked Logistic Ensemble (Squiggle+Rule62 Elo+Rule61A) | UpgradeF_Ensemble | 1029 | 71.62% | 724.0 | 1.26% | 0.1917 | 0.0010 | 0.3468 | n/a | -2.02% | 0.0078 | **FROZEN** |
| 6 | 6-Event 50/50 Venue-Split Blended | UpgradeC_VenueSplit | 687 | 64.63% | 434.1 | 1.44% | 0.2138 | 0.0010 | 0.3468 | n/a | -2.45% | 0.0023 | — |
| 7 | Stacked: TRIPLE + Pre-2000 Heritage Grounds (MCG/Adelaide/SCG) | VenueSplit | 322 | 69.25% | 216.6 | 1.98% | 0.2271 | 0.0010 | 0.3468 | n/a | -1.50% | 0.0040 | — |
| 8 | Equal-Count Volume-Deconfounded Trim (min(|W|,|L|)>=3) | VolumeControl | 855 | 61.52% | 516.6 | 1.10% | 0.2522 | 0.0020 | 0.3468 | n/a | -1.91% | 0.0004 | — |
| 9 | Rule 61A (-0.55x Post-2000 + Optus/Burswood Geodetic Sunset) | Rule61A | 865 | 61.39% | 526.9 | 0.47% | 0.3951 | 0.0030 | 0.4829 | n/a | -3.72% | 0.0005 | — |
| 10 | Core14 GTE_V8 Pooled (AFL+AFLW) | Core | 1291 | 57.16% | 742.6 | -0.36% | 0.6221 | 0.0180 | 0.6844 | n/a | -5.59% | 0.0008 | — |
| 11 | Core14 LTE_V7 Additive MSRF (No Multiplier) | UpgradeA_Scoring | 1274 | 57.46% | 739.5 | -0.59% | 0.6887 | 0.0230 | 0.6887 | n/a | -6.12% | 0.0010 | — |

### Phase 2 Locked Out-of-Sample Holdout (AFL+AFLW 2022–2026 — Frozen `m = 5`, 5,000 Permutations)

| PreReg# | Frozen Protocol | N | Wins | Win% | ExpW | Edge% | Exact p | MC p (5k) | BH-FDR q (m=5) | ATS% (-110 ROI%) | Flat $100 ROI% | 0.25x Kelly ROI% | BSS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A | 570 | 413 | 72.46% | 394.0 | 3.34% | 0.0330 | 0.0002 | 0.0642 | n/a | 3.03% | 1.80% (n=144) | 0.0043 | `EXPERIMENTAL_OPT_IN` |
| 2 | ★ TRIPLE_AGREE + Rule 61A + Rule 62 Margin Cap (AFL+AFLW) | 540 | 393 | 72.78% | 374.0 | 3.52% | 0.0295 | 0.0002 | 0.0642 | n/a | 3.61% | -9.77% (n=7) | 0.0021 | `EXPERIMENTAL_OPT_IN` |
| 3 | ★ TRIPLE_AGREE Contrarian Underdogs (AFL+AFLW) | 87 | 42 | 48.28% | 33.5 | 9.73% | 0.0385 | 0.0002 | 0.0642 | n/a | 25.70% | 4.24% (n=68) | 0.0043 | `EXPERIMENTAL_OPT_IN` |
| 4 | ★ TRIPLE_AGREE AFL-Only (Live Squiggle Market Benchmark) | 351 | 239 | 68.09% | 232.3 | 1.90% | 0.2261 | 0.0028 | 0.2261 | n/a | 0.49% | -21.05% (n=4) | -0.0002 | `QUARANTINED_NOISE` |
| 5 | Stacked Logistic Ensemble (Squiggle+Rule62 Elo+Rule61A) | 1290 | 966 | 74.88% | 943.9 | 1.72% | 0.0797 | 0.0002 | 0.0996 | n/a | -1.75% | -4.31% (n=124) | -0.0024 | `QUARANTINED_NOISE` |

## 6. Corpus 5 — National Rugby League NRL 2015–2026 (Closing Odds + Rule 58/61B)

- **Corpus Coverage:** 2428 eval games (Accor/CommBank post-19:00 marshland & <6d turnaround) | **Phase 1 Discovery (NRL 2015–2021):** 1375 events (10 arms ablated) | **Phase 2 Locked Holdout (NRL 2022–2026):** 1053 events (**Top `m = 5` frozen**).
- **Stacked Logistic Ensemble (Trained Strictly on Phase 1):** `N=1370`, converged=`true`, standardized weights=`[0.904, 0.068, -0.081, 0.012, 0.05, 0.092, 0.025, 0.119]`.

### Phase 1 Discovery Ablation Leaderboard (NRL 2015–2021)

| Rank | Protocol | Cat | N | Win% | ExpW | Edge% | Exact p | MC p | BH-FDR q | ATS% | ML ROI% | BSS | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Stacked Logistic Ensemble (Odds+Elo+R58/R61B, +EV > +3%) | UpgradeF_Ensemble | 240 | 55.83% | 121.0 | 5.42% | 0.0439 | 0.0549 | 0.4394 | 54.20% | 6.86% | 0.0222 | **FROZEN** |
| 2 | Core14 LTE_V7 Additive MSRF (No Multiplier) | UpgradeA_Scoring | 1296 | 57.79% | 743.5 | 0.43% | 0.3813 | 0.0100 | 0.8235 | 48.13% | -3.83% | 0.0004 | **FROZEN** |
| 3 | 6-Event 50/50 Venue-Split Blended | UpgradeC_VenueSplit | 777 | 60.75% | 469.8 | 0.28% | 0.4474 | 0.0260 | 0.8235 | 47.87% | -4.03% | 0.0001 | **FROZEN** |
| 4 | Rule 58 (-4.5pt <6d Rest) + Rule 61B (19:00+ Accor/CommBank 0.65x) | NrlRules | 943 | 58.85% | 557.9 | -0.31% | 0.5963 | 0.0430 | 0.8235 | 47.22% | -5.25% | 0.0000 | **FROZEN** |
| 5 | ★ TRIPLE_AGREE (CORE+ECHO+CONFIRM + R58/R61B) | Consensus | 436 | 63.30% | 279.3 | -0.76% | 0.6584 | 0.0509 | 0.8235 | 48.28% | -6.30% | 0.0021 | **FROZEN** |
| 6 | TRIPLE + Rule 61B (Exclude Post-19:00 Accor/CommBank Marshland) | NrlRules | 435 | 63.22% | 278.4 | -0.78% | 0.6621 | 0.0629 | 0.8235 | 48.16% | -6.33% | 0.0021 | — |
| 7 | Core14 GTE_V8 Pooled (Sunset -1.5h) | Core | 1318 | 56.60% | 753.4 | -0.56% | 0.6823 | 0.1099 | 0.8235 | 47.09% | -6.13% | 0.0006 | — |
| 8 | TRIPLE + CORE+CONFIRM (ECHO=Draw) | Consensus | 456 | 62.72% | 291.5 | -1.20% | 0.7341 | 0.0869 | 0.8235 | 48.79% | -7.22% | 0.0029 | — |
| 9 | ★ TRIPLE_AGREE Contrarian Underdogs | Underdog_Slice | 90 | 35.56% | 34.5 | -2.74% | 0.7411 | 0.2498 | 0.8235 | 47.78% | -15.77% | 0.0415 | — |
| 10 | 3rd Objective File (Rolling 12-Event League >=+7pt Upset) | UpgradeD_3rdFile | 481 | 19.75% | 110.8 | -3.29% | 0.9652 | 0.9391 | 0.9652 | 49.58% | -17.53% | 0.0072 | — |

### Phase 2 Locked Out-of-Sample Holdout (NRL 2022–2026 — Frozen `m = 5`, 5,000 Permutations)

| PreReg# | Frozen Protocol | N | Wins | Win% | ExpW | Edge% | Exact p | MC p (5k) | BH-FDR q (m=5) | ATS% (-110 ROI%) | Flat $100 ROI% | 0.25x Kelly ROI% | BSS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Stacked Logistic Ensemble (Odds+Elo+R58/R61B, +EV > +3%) | 218 | 119 | 54.59% | 108.4 | 4.88% | 0.0702 | 0.0630 | 0.3510 | 54.13% (3.34%) | 8.70% | 9.74% (n=218) | -0.1028 | `QUARANTINED_NOISE` |
| 2 | Core14 LTE_V7 Additive MSRF (No Multiplier) | 998 | 579 | 58.02% | 578.0 | 0.10% | 0.4878 | 0.0040 | 0.6097 | 50.20% (-4.16%) | -2.96% | 0.00% (EV>0) | -0.0010 | `QUARANTINED_NOISE` |
| 3 | 6-Event 50/50 Venue-Split Blended | 594 | 367 | 61.78% | 363.7 | 0.56% | 0.4000 | 0.0044 | 0.6097 | 50.67% (-3.26%) | -4.76% | 0.00% (EV>0) | 0.0006 | `QUARANTINED_NOISE` |
| 4 | Rule 58 (-4.5pt <6d Rest) + Rule 61B (19:00+ Accor/CommBank 0.65x) | 706 | 435 | 61.61% | 421.6 | 1.89% | 0.1426 | 0.0002 | 0.3564 | 51.70% (-1.30%) | -1.49% | 0.00% (EV>0) | -0.0013 | `QUARANTINED_NOISE` |
| 5 | ★ TRIPLE_AGREE (CORE+ECHO+CONFIRM + R58/R61B) | 358 | 231 | 64.53% | 242.7 | -3.26% | 0.9259 | 0.0854 | 0.9259 | 46.37% (-11.48%) | -8.47% | 0.00% (EV>0) | -0.0028 | `QUARANTINED_NOISE` |

## 7. Corpus 6 — Extended USGS M6.5+ / M7.0+ Spherical Great-Circle Rings (1960–2026)

- Catalog: `USGS_COMCAT_FDSN_M65` (2847 M6.5+ quakes, 912 M7.0+ quakes).
- Exact Spherical Zone Area Fractions `(cos(σ1)-cos(σ2))/2`: `104.45°±2.5°` = `4.224%`, `137.50776°±2.5°` = `2.946%`, `180° [177.5°..180°]` = `0.048%`.
- **Phase 1 Discovery (USGS 1960–2004):** 11 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (USGS 2005–2026)**.

### Phase 1 Discovery Leaderboard (USGS 1960–2004)

| Rank | Protocol | Cat | N / Pairs | Obs Hits | Obs Rate | Null Rate | Enrich | p-value | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Spherical 104.45°±2.5° Ring × Hydrogen 105k/106.53d MSRF (M7.0+) | SphericalRing_104.45 | 1430 | 52 | 3.64% | 3.06% | 1.189x | 0.0899 | 0.4446 | **FROZEN** |
| 2 | USGS M6.5+ Native v12 Solar/Lunar Eclipse Window (±1.25d) | Ephemeris | 1837 | 44 | 2.40% | 1.98% | 1.211x | 0.1186 | 0.4446 | **FROZEN** |
| 3 | USGS M6.5+ Solar/Lunar Eclipse Window (±3.0d) | Ephemeris | 1837 | 121 | 6.59% | 5.96% | 1.105x | 0.1372 | 0.4446 | **FROZEN** |
| 4 | USGS M7.0+ Solar/Lunar Eclipse Window (±3.0d) | Ephemeris | 585 | 41 | 7.01% | 5.96% | 1.175x | 0.1652 | 0.4446 | **FROZEN** |
| 5 | Spherical 137.50776°±2.5° Golden-Angle Ring × 46 Diurnal (M7.0+) | SphericalRing_137.51 | 1051 | 61 | 5.80% | 5.29% | 1.098x | 0.2232 | 0.4446 | **FROZEN** |
| 6 | Spherical 137.50776°±2.5° Golden-Angle Ring (M7.0+ <=30d Coupling) | SphericalRing_137.51 | 658 | 17 | 2.58% | 2.17% | 1.189x | 0.2425 | 0.4446 | — |
| 7 | Spherical 104.45°±2.5° Core-Shadow Ring × Tier VII MSRF (M7.0+) | SphericalRing_104.45 | 1430 | 30 | 2.10% | 1.99% | 1.053x | 0.3718 | 0.5698 | — |
| 8 | Spherical 137.50776°±2.5° Golden-Angle Ring × Tier VII (M7.0+) | SphericalRing_137.51 | 1051 | 22 | 2.09% | 2.00% | 1.047x | 0.4144 | 0.5698 | — |
| 9 | USGS M6.5+ Native v12 New/Full Moon Syzygy (±1.0d) | Ephemeris | 1837 | 229 | 12.47% | 13.18% | 0.946x | 0.8255 | 1.0000 | — |
| 10 | Spherical 104.45°±2.5° Core-Shadow/H2O Ring (M7.0+ <=30d Coupling) | SphericalRing_104.45 | 658 | 13 | 1.98% | 2.93% | 0.674x | 0.9281 | 1.0000 | — |
| 11 | Spherical 180° [177.5°, 180°] Antipodal Cap (M7.0+ <=30d) | SphericalRing_180 | 658 | 0 | 0.00% | 0.01% | 0.000x | 1.0000 | 1.0000 | — |

### Phase 2 Locked Out-of-Sample Holdout (USGS 2005–2026 — Frozen `m = 5`, 5,000 Nulls)

| PreReg# | Frozen Protocol | N / Pairs | Obs Hits | Obs Rate | Null Rate | Enrich | p-value (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Spherical 104.45°±2.5° Ring × Hydrogen 105k/106.53d MSRF (M7.0+) | 841 | 21 | 2.50% | 3.04% | 0.822x | 0.8140 | 0.9022 | `QUARANTINED_NOISE` |
| 2 | USGS M6.5+ Native v12 Solar/Lunar Eclipse Window (±1.25d) | 1010 | 15 | 1.49% | 2.00% | 0.742x | 0.9022 | 0.9022 | `QUARANTINED_NOISE` |
| 3 | USGS M6.5+ Solar/Lunar Eclipse Window (±3.0d) | 1010 | 61 | 6.04% | 5.98% | 1.010x | 0.4903 | 0.9022 | `QUARANTINED_NOISE` |
| 4 | USGS M7.0+ Solar/Lunar Eclipse Window (±3.0d) | 327 | 23 | 7.03% | 6.06% | 1.160x | 0.2607 | 0.9022 | `QUARANTINED_NOISE` |
| 5 | Spherical 137.50776°±2.5° Golden-Angle Ring × 46 Diurnal (M7.0+) | 583 | 26 | 4.46% | 5.22% | 0.855x | 0.7866 | 0.9022 | `QUARANTINED_NOISE` |

## 8. Corpus 7 — 94-Year GFZ Potsdam Geomagnetic/Solar & A-Seq Cross-Domain Coupling (1932–2026)

- Daily series: 34682 days (1932–2026), 487 discovery storm onsets, 53 holdout storm onsets, 3004 F10.7>=200 burst days.
- Primary Null Model for Storm/F10.7 Intervals: **Solar-Cycle Non-Homogeneous `±120d` Reflected Jitter** preserving the 11-year Schwabe solar-cycle clustering envelope and exact `[minGapDays..2559]` refractory support (eliminating homogeneous Poisson short-lag artifacts).
- A-Seq CEP sequence `SEQ(GeomagneticStorm_Kp7, !SolarQuietWindow, USGS_Quake_M7+)` tested across `3d / 7d / 14d` windows vs 5,000 circular time-shifted null streams.
- **Phase 1 Discovery (GFZ 1932–2004 (A-Seq 1960–2004)):** 13 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (GFZ + USGS 2005–2026)**.

### Phase 1 Discovery Leaderboard (GFZ 1932–2004 (A-Seq 1960–2004))

| Rank | Protocol | Cat | N / Pairs | Obs Hits | Obs Rate | Null Rate | Enrich | p-value | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Geomagnetic Storms (Kp>=7/Ap>=80) — Ophis Tier VII (±1d) | Storm_MSRF | 22516 | 490 | 2.18% | 1.91% | 1.138x | 0.0040 | 0.0520 | **FROZEN** |
| 2 | Geomagnetic Storms — MSRF Filter: ANNULAR_CHRONOMETRIC | Storm_MSRF6 | 22516 | 1086 | 4.82% | 4.53% | 1.065x | 0.0180 | 0.1169 | **FROZEN** |
| 3 | Geomagnetic Storms — MSRF Filter: HYDROGEN_SPACING_ANGLE | Storm_MSRF6 | 22516 | 725 | 3.22% | 3.05% | 1.056x | 0.0760 | 0.3017 | **FROZEN** |
| 4 | Geomagnetic Storms — MSRF Filter: INTRA_DECIMAL_OCTAVE | Storm_MSRF6 | 22516 | 4292 | 19.06% | 18.77% | 1.016x | 0.0959 | 0.3017 | **FROZEN** |
| 5 | Geomagnetic Storms — MSRF Filter: FIBONACCI_SEXAGESIMAL | Storm_MSRF6 | 22516 | 1516 | 6.73% | 6.54% | 1.029x | 0.1286 | 0.3017 | **FROZEN** |
| 6 | Geomagnetic Storms — MSRF Filter: GEODETIC_MEGALITHIC | Storm_MSRF6 | 22516 | 1276 | 5.67% | 5.50% | 1.029x | 0.1392 | 0.3017 | — |
| 7 | Geomagnetic Storms — MSRF Filter: VORTEX_HOLOGRAPHY | Storm_MSRF6 | 22516 | 1442 | 6.40% | 6.31% | 1.014x | 0.2831 | 0.5258 | — |
| 8 | F10.7 >= 200 Solar Flux Bursts — Ophis Tier VII (±1d) | SolarFlux_F107 | 16447 | 158 | 0.96% | 0.95% | 1.007x | 0.4597 | 0.6086 | — |
| 9 | Geomagnetic Storms — 27.2753d Bartels Solar Rotation Harmonics (±1d) | Bartels_Control | 22516 | 2452 | 10.89% | 10.90% | 0.999x | 0.5063 | 0.6086 | — |
| 10 | A-Seq SEQ(Storm_Kp7, !SolarQuiet, USGS_M7+) Window=14d | ASeq_CrossDomain | 559 | 175 | 31.31% | 31.34% | 0.999x | 0.5123 | 0.6086 | — |
| 11 | A-Seq SEQ(Storm_Kp7, !SolarQuiet, USGS_M7+) Window=7d | ASeq_CrossDomain | 559 | 102 | 18.25% | 18.35% | 0.994x | 0.5150 | 0.6086 | — |
| 12 | A-Seq SEQ(Storm_Kp7, !SolarQuiet, USGS_M7+) Window=3d | ASeq_CrossDomain | 559 | 46 | 8.23% | 9.55% | 0.862x | 0.8221 | 0.8906 | — |
| 13 | F10.7 >= 200 Solar Flux Bursts — 27.2753d Bartels Rotation (±1d) | SolarFlux_F107 | 16447 | 1730 | 10.52% | 10.93% | 0.963x | 0.9660 | 0.9660 | — |

### Phase 2 Locked Out-of-Sample Holdout (GFZ + USGS 2005–2026 — Frozen `m = 5`, 5,000 Nulls)

| PreReg# | Frozen Protocol | N / Pairs | Obs Hits | Obs Rate | Null Rate | Enrich | p-value (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Geomagnetic Storms (Kp>=7/Ap>=80) — Ophis Tier VII (±1d) | 579 | 9 | 1.55% | 1.31% | 1.184x | 0.2943 | 0.4199 | `QUARANTINED_NOISE` |
| 2 | Geomagnetic Storms — MSRF Filter: ANNULAR_CHRONOMETRIC | 579 | 26 | 4.49% | 4.34% | 1.035x | 0.4227 | 0.4227 | `QUARANTINED_NOISE` |
| 3 | Geomagnetic Storms — MSRF Filter: HYDROGEN_SPACING_ANGLE | 579 | 26 | 4.49% | 2.98% | 1.508x | 0.0272 | 0.1359 | `EXPERIMENTAL_OPT_IN` |
| 4 | Geomagnetic Storms — MSRF Filter: INTRA_DECIMAL_OCTAVE | 579 | 182 | 31.43% | 30.41% | 1.034x | 0.2571 | 0.4199 | `QUARANTINED_NOISE` |
| 5 | Geomagnetic Storms — MSRF Filter: FIBONACCI_SEXAGESIMAL | 579 | 50 | 8.64% | 8.20% | 1.053x | 0.3359 | 0.4199 | `QUARANTINED_NOISE` |

## 9. Corpus 8 — Macro Structural ZigZag 8-Asset Markets (1971–2026, OBJECTIVE vs SUBJECTIVE)

- Extracted **847 zero-lookahead Macro ZigZag pivots** across 8 assets: GOLD(>=8%: 76 pivots, veto=ON), SILVER(>=12%: 118 pivots, veto=OFF), COPPER(>=12%: 71 pivots, veto=ON), OIL(>=12%: 162 pivots, veto=ON), URANIUM(>=12%: 98 pivots, veto=OFF), BTC(>=18%: 89 pivots, veto=OFF), SPX(>=8%: 146 pivots, veto=ON), AXJO(>=8%: 87 pivots, veto=ON).
- Benchmarks OBJECTIVE vs SUBJECTIVE (`X_last = eval timestamp`) Protocol Prime, LTE_V7 vs GTE_V8, and 138/54yr Kondratiev / 8.61yr (3141.59d) Pi / 1971–1902–2178 Isometric Anchor Rails.
- **Phase 1 Discovery (Macro Markets pre-2020 (1971–2019)):** 9 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (Macro Markets 2020–2026)**.

### Phase 1 Discovery Leaderboard (Macro Markets pre-2020 (1971–2019))

| Rank | Protocol | Cat | N / Pairs | Obs Hits | Obs Rate | Null Rate | Enrich | p-value | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | All 8 Assets — OBJECTIVE Protocol Prime (V12_16 GTE_V8, Squeeze Veto OFF) | ObjectivePrime | 983 | 53 | 5.39% | 4.14% | 1.302x | 0.0334 | 0.1744 | **FROZEN** |
| 2 | All 8 Assets — OBJECTIVE Protocol Prime (Core14 No-HEP, Squeeze Veto OFF) | ObjectivePrime | 882 | 47 | 5.33% | 4.18% | 1.274x | 0.0573 | 0.1744 | **FROZEN** |
| 3 | Squeeze Trio (Silver/BTC/Uranium) — OBJECTIVE Core14 (Rebound Veto OFF) | SqueezeAssets | 281 | 21 | 7.47% | 5.15% | 1.450x | 0.0581 | 0.1744 | **FROZEN** |
| 4 | All 8 Assets — OBJECTIVE LTE_V7 Additive MSRF (No Multiplier) | UpgradeA_Scoring | 1973 | 91 | 4.61% | 4.03% | 1.144x | 0.1061 | 0.2028 | **FROZEN** |
| 5 | All 8 Assets — SUBJECTIVE Protocol Prime (X_last = Eval Timestamp) | SubjectivePrime | 1545 | 74 | 4.79% | 4.14% | 1.157x | 0.1127 | 0.2028 | **FROZEN** |
| 6 | Core 5 (Gold/Copper/Oil/SPX/AXJO) — OBJECTIVE Core14 (Rebound Veto ON) | CoreAssets | 601 | 26 | 4.33% | 3.73% | 1.160x | 0.2478 | 0.3717 | — |
| 7 | Squeeze Trio (Silver/BTC/Uranium) — SUBJECTIVE Prime (Rebound Veto OFF) | SqueezeAssets | 503 | 26 | 5.17% | 5.08% | 1.017x | 0.4922 | 0.6328 | — |
| 8 | All 8 Assets — 138/54yr Kondratiev / 8.61yr Pi / 1971-1902-2178 Isometric Rails | UniversalRails | 2214 | 54 | 2.44% | 3.43% | 0.711x | 0.9970 | 0.9985 | — |
| 9 | Core 5 (Gold/Copper/Oil/SPX/AXJO) — Universal Kondratiev/Pi/Isometric Rails | UniversalRails | 1761 | 36 | 2.04% | 3.18% | 0.642x | 0.9985 | 0.9985 | — |

### Phase 2 Locked Out-of-Sample Holdout (Macro Markets 2020–2026 — Frozen `m = 5`, 5,000 Nulls)

| PreReg# | Frozen Protocol | N / Pairs | Obs Hits | Obs Rate | Null Rate | Enrich | p-value (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | All 8 Assets — OBJECTIVE Protocol Prime (V12_16 GTE_V8, Squeeze Veto OFF) | 606 | 33 | 5.45% | 6.08% | 0.895x | 0.7680 | 0.7693 | `QUARANTINED_NOISE` |
| 2 | All 8 Assets — OBJECTIVE Protocol Prime (Core14 No-HEP, Squeeze Veto OFF) | 555 | 30 | 5.41% | 6.07% | 0.890x | 0.7693 | 0.7693 | `QUARANTINED_NOISE` |
| 3 | Squeeze Trio (Silver/BTC/Uranium) — OBJECTIVE Core14 (Rebound Veto OFF) | 401 | 23 | 5.74% | 5.96% | 0.961x | 0.6068 | 0.7693 | `QUARANTINED_NOISE` |
| 4 | All 8 Assets — OBJECTIVE LTE_V7 Additive MSRF (No Multiplier) | 1132 | 67 | 5.92% | 5.87% | 1.009x | 0.4882 | 0.7693 | `QUARANTINED_NOISE` |
| 5 | All 8 Assets — SUBJECTIVE Protocol Prime (X_last = Eval Timestamp) | 947 | 57 | 6.02% | 6.03% | 0.998x | 0.5252 | 0.7693 | `QUARANTINED_NOISE` |

## 10. Corpus 9 — `Chronicon` & Isometric Macro Reset Verification (`5239 BCE – 2106 CE`)

> **Epistemic Tag:** `VERIFIED_ARITHMETIC_IDENTITY_VS_HISTORICAL_HYPOTHESIS` — Arithmetic calendar & JDN identities are deterministically verified; macro historical interpretations remain strictly labeled as **Competing Hypothesis / Historical Chronicon Model**, separate from empirical predictive signals.

- **Great Triad Identity:** `-5238 (5239 BCE) + 3 × 2448 = +2106 (2106 CE)` -> `7344` solar years | Proleptic Gregorian JDN Span: `2,682,341 days` (`7450.947 Sacred 360d yrs`, `7344 tropical yrs`) | All Invariants Pass: `true`.
- **Horizon Cascade (`2040 -> 2046 -> 2052 -> 2070 -> 2106`):** Steps = `[+6yr, +6yr, +18yr, +36yr]`, JDN deltas = `[2192d, 2191d, 6575d, 13148d]`.

| Cycle / Reset Node | Span (Astro Years) | Year Delta | Exact Multiple? | Proleptic JDN Days | Sacred 360d Yrs | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| PHOENIX_138yr | 1902 -> 2040 | 138yr | true | 50,404 | 140.011 | 1902 -> 2040 (+138yr; triple Isometric Lock [1971]/[2178]/[138yr]) |
| PHOENIX_138yr_31x | -2238 -> 2040 | 4278yr | true | 1,562,507 | 4340.297 | 2239 BCE (-2238) -> 2040 CE (+4,278yr = 31 * 138yr exact) |
| NEMESIS_792yr | 1248 -> 2040 | 792yr | true | 289,272 | 803.533 | 1248 CE -> 2040 CE (+792yr Nemesis Reset) |
| NEMESIS_792yr_2x | 456 -> 2040 | 1584yr | true | 578,544 | 1607.067 | 456 CE -> 2040 CE (+1,584yr = 2 * 792yr) |
| HARMONIC_552yr | 1488 -> 2040 | 552yr | true | 201,614 | 560.039 | 1488 CE -> 2040 CE (+552yr = 4 * 138yr) |
| HARMONIC_1656yr | 384 -> 2040 | 1656yr | true | 604,842 | 1680.117 | 384 CE -> 2040 CE (+1,656yr = 12 * 138yr) |
| HARMONIC_1656yr_ANCIENT | -2238 -> -582 | 1656yr | true | 604,841 | 1680.114 | 2239 BCE (-2238) -> 583 BCE (-582) (+1,656yr = 12 * 138yr) |

## 11. Epistemic Confound Audit & Null-Model Reconciliation

During Stage 2.1 validation (`morluto/rea` Stage 3–4 static/runtime reconciliation), three subtle baseline/null confounds were identified and neutralized strictly using zero-lookahead Discovery calibration and non-homogeneous physics controls:

1. **Corpus 3 MLB Pythagorean Single-Game Attenuation:** Raw uncalibrated Log5 over-predicted favorites (`60.90%` Exp vs `56.17%` Act) and under-predicted underdogs (`39.10%` Exp vs `43.83%` Act) due to single-game starting-pitcher variance, which artificially inflated underdog protocols (`+3.71%`). Fitting a 1D Platt calibrator strictly on Phase 1 Discovery (`2019–2022`) aligned Holdout baseline probabilities to `56.98%` FavExp vs `55.92%` FavAct (`43.02%` DogExp vs `44.08%` DogAct).
2. **Corpus 4 AFLW Elo Underconfidence & X-Date Volume Asymmetry:** Binary (`useMov: false`) Elo on 10-game AFLW seasons severely under-estimated powerhouse favorites (`62.23%` FavExp vs `68.37%` FavAct), allowing Ophis `V+` pair-count asymmetry (`C(12,2)=66` vs `C(2,2)=1`) to manufacture an artificial `+16.65%` AFLW edge. Enabling Rule 62 MOV-capped Elo (`+35pt` AFL / `+25pt` AFLW) plus separate Discovery-only 1D Platt baseline calibrators aligned AFLW Holdout baseline accuracy to `71.02%` FavExp vs `71.33%` FavAct (`0.31%` error), supplemented by dedicated AFL-Only (Squiggle) and Equal-Count Trim (`min(|W|,|L|)`) controls.
3. **Corpus 7 GFZ 11-Year Schwabe Solar-Cycle Clustering:** Geomagnetic storms cluster heavily during solar maxima (`28.7%` of `2005–2026` storm pairs occur at `dt <= 256d` vs `10.0%` under homogeneous Poisson), while `INTRA_DECIMAL_OCTAVE` (`n <-> 10n <= 2559`) covers near-100% of `dt <= 256d` with `±1d` tolerance — creating a false `1.687x (p=0.0002)` homogeneous-null artifact. Replacing the naive homogeneous Poisson null with the **Solar-Cycle Non-Homogeneous `±120d` Reflected Jitter Null** preserves the exact 11-year Schwabe clustering envelope and eliminates the artifact cleanly.

