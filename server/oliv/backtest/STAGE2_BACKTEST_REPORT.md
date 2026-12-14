# O.L.I.V. Stage 2.0 — Empirical Multi-Engine Ophis v12 & Backtest Scorecard

> **Epistemic Discipline:** Strict separation between **Verified Telemetry / Source-Fidelity Math**, **Out-of-Sample Empirical Performance**, and **Quarantined Noise**. Zero edits were made to upstream files or `src/oliv/boot.js` / live HUD UI pending review of these results.

- **Generated:** 2026-12-14T16:59:33.001Z
- **Total Runtime:** 46.68s (Track 1: 40.22s | Track 2A USGS: 4.43s | Track 2B Chronos: 0.99s)
- **Genuine Ophis v12 VM Check:** `ophis_unit_tests.js` passed=true (`OPH_PI=3.14`, `OPH_PHI=1.618`, `PHI_RAW=1.61803398875`, `OPH_CRV=5.08`, `OPH_HEP=7.01`)
- **July 20, 2026 Algebraic Inversion Benchmark:** `2026-07-20` -> 43 op + 1 MSRF [21] = 44 hits, score=49.5; `2026-07-16` halo -> 41 op + 2 MSRF [42,12] = 43 hits, score=48
- **Deterministic Catalog Audits:** MSRF `565 + 390 = 628 union + 3 post-2559 = 631` (Triangular `42/68 = 2.56x`, Kaprekar `2.08x`); GameSeer `285` (5 tiers: `7/10/26/102/140`); Holoflective `75` pairs (`11 Major*`); Diurnal Solar `46` projections; Isometric locks `2040 -> 1902 (3x)`, `2034 -> 1962 (2x)`.

## 1. Executive Classification Summary (`Scriptorium` vs `Necropolis`)

- **`VERIFIED_CORE` (Survives OOS Vig-Free / Poisson / MC + BH-FDR q < 0.05):** 0 protocols
- **`EXPERIMENTAL_OPT_IN` (Nominal p < 0.05 & positive edge, fails BH-FDR q < 0.05):** 6 protocols
- **`QUARANTINED_NOISE` (Killed under pre-registered null/FDR criteria):** 39 protocols

## 2. Track 1A — NFL 10-Season Walk-Forward Ablation (2015–2023 OOS, 2014 Warm-Up)

Dataset: `PSYFR_NFL_2014_2023_Cleaned.csv` (2725 games, 55/55 unique venues mapped with WGS84 lat/lon, IANA timezone, dome/indoor flag, and opening year). Strict causality enforced (`X < target game`, zero remaining-schedule lookahead).

### 2.1 All Active Picks Leaderboard

| Arm | Cat | N | Win% | VF ExpW | Edge% | Exact p | MC p (1k) | BH-FDR q | ATS% | ML ROI% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V12_DEFAULT_16 (8-15 Sweet Spot) | Engine | 2365 | 58.73% | 1370.8 | 0.77% | 0.2164 | 0.0010 | 0.5963 | 50.39% | -1.31% | `QUARANTINED_NOISE` |
| ORIGINAL_CORE_14_NO_HEP (8-15) | Engine | 2332 | 57.59% | 1334.8 | 0.35% | 0.3650 | 0.0010 | 0.5963 | 50.20% | -2.31% | `QUARANTINED_NOISE` |
| ORIGINAL_CORE_14_NO_HEP (minY>=6d SOP) | Engine | 2330 | 57.55% | 1331.6 | 0.40% | 0.3459 | 0.0020 | 0.5963 | 50.20% | -2.23% | `QUARANTINED_NOISE` |
| RESTRICTED_OP01_08 (2025 NFL Subset) | Engine | 2254 | 56.08% | 1267.9 | -0.17% | 0.5805 | 0.0080 | 0.7652 | 49.59% | -3.63% | `QUARANTINED_NOISE` |
| SANDBOX_314159 (12+2 Y>120 HEP, no 0.365) | Engine | 2149 | 56.91% | 1226.0 | -0.14% | 0.5663 | 0.0040 | 0.7652 | 49.47% | -2.90% | `QUARANTINED_NOISE` |
| GameSeer 285 (5-Tier Weighted) | Engine | 2371 | 55.93% | 1304.6 | 0.90% | 0.1771 | 0.0010 | 0.5963 | 52.10% | -1.26% | `QUARANTINED_NOISE` |
| IsoLinear (6yr Pairwise Y Frequency) | Engine | 2052 | 59.65% | 1180.7 | 2.11% | 0.0202 | 0.0010 | 0.4672 | 51.30% | 1.63% | `EXPERIMENTAL_OPT_IN` |
| >= +7.0pt Upset Predictor (Ophis+GameSeer) | Engine | 322 | 19.57% | 68.3 | -1.63% | 0.7841 | 1.0000 | 0.8421 | 49.37% | -8.86% | `QUARANTINED_NOISE` |
| 3-Engine TRIPLE_AGREE (CORE+ECHO+CONFIRM) | Engine | 822 | 66.30% | 521.2 | 2.89% | 0.0365 | 0.0010 | 0.4672 | 53.42% | 3.11% | `EXPERIMENTAL_OPT_IN` |
| Window: Rule 54 (Last 2-3 X-Dates, V12) | Window | 2001 | 55.87% | 1132.8 | -0.74% | 0.7705 | 0.0500 | 0.8421 | 48.20% | -3.90% | `QUARANTINED_NOISE` |
| Window: Rule 54 (Last 2-3 X-Dates, Core14) | Window | 1942 | 55.97% | 1108.6 | -1.11% | 0.8620 | 0.0709 | 0.8928 | 48.01% | -4.92% | `QUARANTINED_NOISE` |
| Window: Equal-Count Trim min(N_A, N_B) | Window | 2324 | 57.40% | 1327.3 | 0.29% | 0.3907 | 0.0010 | 0.5963 | 49.98% | -2.36% | `QUARANTINED_NOISE` |
| Diurnal: Civil Midnight (Core14) | Diurnal | 2332 | 57.59% | 1334.8 | 0.35% | 0.3650 | 0.0010 | 0.5963 | 50.20% | -2.31% | `QUARANTINED_NOISE` |
| Diurnal: Sunset -3.0h (Core14) | Diurnal | 2324 | 58.05% | 1333.5 | 0.67% | 0.2500 | 0.0010 | 0.5963 | 49.67% | -1.45% | `QUARANTINED_NOISE` |
| Diurnal: Sunset -1.5h (Core14) | Diurnal | 2324 | 58.22% | 1332.1 | 0.90% | 0.1800 | 0.0010 | 0.5963 | 50.11% | -0.90% | `QUARANTINED_NOISE` |
| Diurnal: True Astronomical Sunset (Core14) | Diurnal | 2327 | 56.94% | 1332.2 | -0.31% | 0.6352 | 0.0030 | 0.8009 | 49.23% | -3.49% | `QUARANTINED_NOISE` |
| Filter: F8 MSRF Required (Ghost Filter) | Filter | 1954 | 57.83% | 1103.6 | 1.35% | 0.1023 | 0.0010 | 0.5963 | 50.69% | 0.63% | `QUARANTINED_NOISE` |
| Filter: Opposing Small-MSRF Loss Veto + Asym PASS | Filter | 1092 | 57.33% | 646.4 | -1.87% | 0.9160 | 0.1918 | 0.9160 | 48.82% | -6.82% | `QUARANTINED_NOISE` |
| Filter: Game-to-Game Detrended ΔScore | Filter | 2432 | 54.56% | 1324.7 | 0.10% | 0.4683 | 0.0050 | 0.6790 | 49.49% | -3.02% | `QUARANTINED_NOISE` |
| Filter: Net Balance >= 2.0pt | Filter | 1756 | 59.45% | 1031.8 | 0.69% | 0.2724 | 0.0010 | 0.5963 | 50.00% | -0.99% | `QUARANTINED_NOISE` |
| Filter: Net Balance >= 4.0pt | Filter | 1320 | 61.67% | 799.1 | 1.13% | 0.1935 | 0.0010 | 0.5963 | 50.12% | -0.41% | `QUARANTINED_NOISE` |
| Filter: Halo Contrast >= 1.35 | Filter | 1947 | 56.96% | 1102.2 | 0.35% | 0.3790 | 0.0010 | 0.5963 | 50.79% | -2.11% | `QUARANTINED_NOISE` |
| Filter: Rule 61A Post-2000 Stadium Dampening | Filter | 2366 | 57.73% | 1348.5 | 0.74% | 0.2251 | 0.0010 | 0.5963 | 50.59% | -1.34% | `QUARANTINED_NOISE` |
| Filter: Rule 65 Week 17+ <3.0 Spread Veto | Filter | 2280 | 57.72% | 1308.2 | 0.34% | 0.3699 | 0.0010 | 0.5963 | 50.36% | -2.36% | `QUARANTINED_NOISE` |
| Filter: Rule 69 <6d Short-Week Penalty | Filter | 2335 | 57.60% | 1335.5 | 0.40% | 0.3446 | 0.0010 | 0.5963 | 50.26% | -2.14% | `QUARANTINED_NOISE` |
| Split: Indoor Dome Stadiums Only | VenueSplit | 675 | 60.30% | 386.4 | 3.04% | 0.0483 | 0.0010 | 0.4672 | 50.38% | 3.06% | `EXPERIMENTAL_OPT_IN` |
| Split: Outdoor Stadiums Only | VenueSplit | 1657 | 56.49% | 948.3 | -0.74% | 0.7530 | 0.0340 | 0.8421 | 50.13% | -4.50% | `QUARANTINED_NOISE` |
| Split: Pre-2000 Heritage Stadiums Only | VenueSplit | 1045 | 58.76% | 595.8 | 1.74% | 0.1174 | 0.0010 | 0.5963 | 51.58% | 1.05% | `QUARANTINED_NOISE` |
| Split: Post-2000 Modern Stadiums Only | VenueSplit | 1287 | 56.64% | 739.0 | -0.78% | 0.7366 | 0.1399 | 0.8421 | 49.08% | -5.04% | `QUARANTINED_NOISE` |

### 2.2 Contrarian Underdogs Leaderboard

| Arm | N | Win% | VF ExpW | Edge% | Exact p | MC p (1k) | BH-FDR q | ATS% | ML ROI% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V12_DEFAULT_16 (8-15 Sweet Spot) | 765 | 39.22% | 284.7 | 2.00% | 0.1310 | 0.0020 | 0.5010 | 53.86% | 1.41% |
| ORIGINAL_CORE_14_NO_HEP (8-15) | 788 | 37.44% | 288.9 | 0.77% | 0.3360 | 0.0230 | 0.5432 | 52.89% | -1.47% |
| ORIGINAL_CORE_14_NO_HEP (minY>=6d SOP) | 792 | 37.50% | 290.1 | 0.87% | 0.3141 | 0.0240 | 0.5432 | 53.01% | -1.32% |
| RESTRICTED_OP01_08 (2025 NFL Subset) | 822 | 36.37% | 298.0 | 0.12% | 0.4835 | 0.0939 | 0.5841 | 52.07% | -4.18% |
| SANDBOX_314159 (12+2 Y>120 HEP, no 0.365) | 741 | 36.30% | 268.7 | 0.05% | 0.5035 | 0.0959 | 0.5841 | 51.19% | -1.65% |
| GameSeer 285 (5-Tier Weighted) | 924 | 37.88% | 329.0 | 2.28% | 0.0758 | 0.0020 | 0.4772 | 55.51% | 1.32% |
| IsoLinear (6yr Pairwise Y Frequency) | 667 | 40.63% | 242.9 | 4.21% | 0.0125 | 0.0010 | 0.2339 | 54.70% | 8.03% |
| >= +7.0pt Upset Predictor (Ophis+GameSeer) | 322 | 19.57% | 68.3 | -1.63% | 0.7841 | 1.0000 | 0.8421 | 49.37% | -8.86% |
| 3-Engine TRIPLE_AGREE (CORE+ECHO+CONFIRM) | 162 | 46.91% | 62.3 | 8.45% | 0.0161 | 0.0010 | 0.2339 | 60.51% | 18.81% |
| Window: Rule 54 (Last 2-3 X-Dates, V12) | 709 | 36.25% | 256.6 | 0.05% | 0.5030 | 0.1109 | 0.5841 | 50.51% | -2.21% |
| Window: Rule 54 (Last 2-3 X-Dates, Core14) | 671 | 35.62% | 244.2 | -0.77% | 0.6771 | 0.2128 | 0.7552 | 50.00% | -4.92% |
| Window: Equal-Count Trim min(N_A, N_B) | 796 | 37.56% | 291.8 | 0.91% | 0.3073 | 0.0140 | 0.5432 | 52.86% | -1.15% |
| Diurnal: Civil Midnight (Core14) | 788 | 37.44% | 288.9 | 0.77% | 0.3360 | 0.0180 | 0.5432 | 52.89% | -1.47% |
| Diurnal: Sunset -3.0h (Core14) | 791 | 38.81% | 291.9 | 1.90% | 0.1382 | 0.0020 | 0.5010 | 52.69% | 1.66% |
| Diurnal: Sunset -1.5h (Core14) | 792 | 39.14% | 291.8 | 2.30% | 0.0930 | 0.0010 | 0.4772 | 53.20% | 2.75% |
| Diurnal: True Astronomical Sunset (Core14) | 797 | 37.14% | 293.8 | 0.28% | 0.4485 | 0.0260 | 0.5841 | 51.76% | -2.44% |
| Filter: F8 MSRF Required (Ghost Filter) | 690 | 38.41% | 248.5 | 2.39% | 0.0987 | 0.0030 | 0.4772 | 53.46% | 4.62% |
| Filter: Opposing Small-MSRF Loss Veto + Asym PASS | 333 | 33.93% | 122.4 | -2.83% | 0.8746 | 0.5954 | 0.8746 | 50.94% | -10.96% |
| Filter: Game-to-Game Detrended ΔScore | 981 | 36.09% | 348.1 | 0.60% | 0.3559 | 0.0539 | 0.5432 | 51.58% | -2.87% |
| Filter: Net Balance >= 2.0pt | 544 | 39.15% | 201.9 | 2.04% | 0.1698 | 0.0040 | 0.5056 | 53.82% | 2.97% |
| Filter: Net Balance >= 4.0pt | 359 | 39.00% | 134.0 | 1.66% | 0.2715 | 0.0280 | 0.5432 | 53.03% | 2.36% |
| Filter: Halo Contrast >= 1.35 | 692 | 37.43% | 253.8 | 0.74% | 0.3535 | 0.0310 | 0.5432 | 53.66% | -1.06% |
| Filter: Rule 61A Post-2000 Stadium Dampening | 816 | 38.24% | 298.8 | 1.62% | 0.1744 | 0.0050 | 0.5056 | 53.75% | 0.90% |
| Filter: Rule 65 Week 17+ <3.0 Spread Veto | 765 | 36.86% | 278.5 | 0.46% | 0.4083 | 0.0480 | 0.5841 | 52.78% | -2.11% |
| Filter: Rule 69 <6d Short-Week Penalty | 791 | 37.55% | 289.6 | 0.93% | 0.3022 | 0.0070 | 0.5432 | 53.08% | -0.95% |
| Split: Indoor Dome Stadiums Only | 223 | 39.91% | 83.6 | 2.41% | 0.2465 | 0.0110 | 0.5432 | 55.20% | 5.05% |
| Split: Outdoor Stadiums Only | 565 | 36.46% | 205.3 | 0.13% | 0.4900 | 0.1718 | 0.5841 | 51.95% | -4.04% |
| Split: Pre-2000 Heritage Stadiums Only | 362 | 40.33% | 131.4 | 4.04% | 0.0591 | 0.0050 | 0.4772 | 54.68% | 7.18% |
| Split: Post-2000 Modern Stadiums Only | 426 | 34.98% | 157.5 | -2.00% | 0.8211 | 0.3506 | 0.8504 | 51.44% | -8.82% |

### 2.3 `>= +7.0` Spread Upset Candidates Leaderboard

| Arm | N | Win% | VF ExpW | Edge% | Exact p | MC p (1k) | BH-FDR q | ATS% | ML ROI% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| V12_DEFAULT_16 (8-15 Sweet Spot) | 122 | 19.67% | 28.2 | -3.46% | 0.8459 | 0.5265 | 0.9523 | 52.99% | -17.38% |
| ORIGINAL_CORE_14_NO_HEP (8-15) | 145 | 20.00% | 33.4 | -3.05% | 0.8349 | 0.5175 | 0.9523 | 53.57% | -15.18% |
| ORIGINAL_CORE_14_NO_HEP (minY>=6d SOP) | 147 | 19.73% | 33.8 | -3.28% | 0.8533 | 0.5604 | 0.9523 | 53.52% | -16.33% |
| RESTRICTED_OP01_08 (2025 NFL Subset) | 168 | 17.86% | 38.4 | -4.97% | 0.9523 | 0.7892 | 0.9523 | 50.61% | -24.28% |
| SANDBOX_314159 (12+2 Y>120 HEP, no 0.365) | 141 | 21.99% | 31.3 | -0.20% | 0.5557 | 0.1938 | 0.9523 | 54.14% | 0.57% |
| GameSeer 285 (5-Tier Weighted) | 207 | 19.81% | 45.7 | -2.28% | 0.8100 | 0.4246 | 0.9523 | 52.24% | -16.81% |
| IsoLinear (6yr Pairwise Y Frequency) | 119 | 21.01% | 26.3 | -1.12% | 0.6516 | 0.3157 | 0.9523 | 54.70% | -11.09% |
| >= +7.0pt Upset Predictor (Ophis+GameSeer) | 322 | 19.57% | 68.3 | -1.63% | 0.7841 | 0.5365 | 0.9523 | 49.37% | -8.86% |
| 3-Engine TRIPLE_AGREE (CORE+ECHO+CONFIRM) | 20 | 25.00% | 4.7 | 1.33% | 0.5301 | 0.3307 | 0.9523 | 50.00% | -0.65% |
| Window: Rule 54 (Last 2-3 X-Dates, V12) | 147 | 21.77% | 33.1 | -0.76% | 0.6198 | 0.2058 | 0.9523 | 54.86% | -6.07% |
| Window: Rule 54 (Last 2-3 X-Dates, Core14) | 132 | 19.70% | 29.7 | -2.78% | 0.8076 | 0.4665 | 0.9523 | 51.16% | -13.08% |
| Window: Equal-Count Trim min(N_A, N_B) | 147 | 20.41% | 33.9 | -2.64% | 0.8046 | 0.4276 | 0.9523 | 53.52% | -13.24% |
| Diurnal: Civil Midnight (Core14) | 145 | 20.00% | 33.4 | -3.05% | 0.8349 | 0.5165 | 0.9523 | 53.57% | -15.18% |
| Diurnal: Sunset -3.0h (Core14) | 135 | 19.26% | 31.1 | -3.76% | 0.8756 | 0.5504 | 0.9523 | 47.33% | -19.12% |
| Diurnal: Sunset -1.5h (Core14) | 137 | 18.98% | 31.5 | -4.02% | 0.8917 | 0.5924 | 0.9523 | 47.37% | -19.53% |
| Diurnal: True Astronomical Sunset (Core14) | 137 | 19.71% | 31.4 | -3.24% | 0.8434 | 0.4535 | 0.9523 | 48.87% | -16.99% |
| Filter: F8 MSRF Required (Ghost Filter) | 139 | 23.74% | 30.8 | 1.56% | 0.3595 | 0.0769 | 0.9523 | 54.48% | 5.27% |
| Filter: Opposing Small-MSRF Loss Veto + Asym PASS | 61 | 16.39% | 13.9 | -6.41% | 0.9163 | 0.7922 | 0.9523 | 53.45% | -29.44% |
| Filter: Game-to-Game Detrended ΔScore | 228 | 18.42% | 51.3 | -4.06% | 0.9431 | 0.5544 | 0.9523 | 48.64% | -18.74% |
| Filter: Net Balance >= 2.0pt | 88 | 22.73% | 20.1 | -0.11% | 0.5514 | 0.2418 | 0.9523 | 54.76% | -1.62% |
| Filter: Net Balance >= 4.0pt | 58 | 24.14% | 13.3 | 1.12% | 0.4702 | 0.2108 | 0.9523 | 48.21% | 1.29% |
| Filter: Halo Contrast >= 1.35 | 129 | 21.71% | 29.6 | -1.24% | 0.6653 | 0.3497 | 0.9523 | 56.45% | -8.29% |
| Filter: Rule 61A Post-2000 Stadium Dampening | 151 | 20.53% | 34.9 | -2.60% | 0.8031 | 0.3986 | 0.9523 | 55.86% | -13.49% |
| Filter: Rule 65 Week 17+ <3.0 Spread Veto | 145 | 20.00% | 33.4 | -3.05% | 0.8349 | 0.5085 | 0.9523 | 53.57% | -15.18% |
| Filter: Rule 69 <6d Short-Week Penalty | 148 | 20.27% | 34.2 | -2.83% | 0.8205 | 0.4446 | 0.9523 | 53.85% | -13.83% |
| Split: Indoor Dome Stadiums Only | 34 | 20.59% | 7.9 | -2.68% | 0.7087 | 0.5824 | 0.9523 | 63.64% | -10.50% |
| Split: Outdoor Stadiums Only | 111 | 19.82% | 25.5 | -3.16% | 0.8172 | 0.5215 | 0.9523 | 50.47% | -16.61% |
| Split: Pre-2000 Heritage Stadiums Only | 69 | 21.74% | 15.9 | -1.28% | 0.6462 | 0.3417 | 0.9523 | 50.75% | -4.48% |
| Split: Post-2000 Modern Stadiums Only | 76 | 18.42% | 17.5 | -4.65% | 0.8666 | 0.7273 | 0.9523 | 56.16% | -24.89% |

### 2.4 Track 1B — EPL 4-Leg & 3-Outcome Draw Signal Ablation (`Ophis_4Leg_Complete_Model.xlsx`)

- **Fixtures Audited:** 20 (HIGH: 3, MEDIUM: 8, LOW / DRAW-TOSS-UP: 9)
- **`Draw Signal > 30`:** 2 fixtures (100.00% concordance with model DRAW/TOSS-UP band)
- **`Rule 59 Draw Share >= 25%`:** 13 fixtures (69.23% concordance with DRAW/TOSS-UP band)
- **`Rule 59 Draw Share >= 40%`:** 10 fixtures (90.00% concordance with DRAW/TOSS-UP band)
- **Epistemic Note:** Ophis_4Leg_Complete_Model.xlsx contains prospective Jan–Feb 2026 EPL fixture projections without realized match scores; threshold ablation measures internal DRAW/TOSS-UP partition concordance & Rule 59 share separation.

## 3. Track 2A — Geophysical Null Bench (USGS 1900–2026 M7.0+ / M7.5+, 5,000 Poisson Catalogs)

Catalog Source: `CACHED_USGS_FDSN_FIXTURE` (1621 M7.0+ quakes, 509 M7.5+ quakes, span 1900-01-05 to 2026-11-30).

| Geophysical Test | Pairs / N | Obs Hits | Obs Rate | Null Mean Rate | Enrichment | Poisson p (5k) | BH-FDR q | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| USGS M7.5+ Global — Tier VII (8D/9D/10D) Intervals (±1d) | 14379 | 275 | 1.91% | 1.99% | 0.963x | 0.7317 | 0.8362 | `QUARANTINED_NOISE` |
| USGS M7.5+ 15° Tectonic/Antipodal — Tier VII (8D/9D/10D) | 1312 | 19 | 1.45% | 1.98% | 0.729x | 0.9146 | 0.9146 | `QUARANTINED_NOISE` |
| USGS M7.5+ ±137.50776° Golden-Angle — Tier VII (8D/9D/10D) | 1996 | 46 | 2.31% | 1.98% | 1.162x | 0.1500 | 0.2999 | `QUARANTINED_NOISE` |
| USGS M7.5+ Global — 46 Diurnal Solar Projections (±1d) | 14379 | 802 | 5.58% | 5.30% | 1.052x | 0.0786 | 0.2095 | `QUARANTINED_NOISE` |
| USGS M7.5+ ±137.50776° Golden-Angle — 46 Diurnal Solar Projections | 1996 | 128 | 6.41% | 5.31% | 1.207x | 0.0166 | 0.1328 | `EXPERIMENTAL_OPT_IN` |
| USGS M7.0+ (N=1,621) — Direct Solar/Lunar Eclipse Window (±3d) | 1621 | 117 | 7.22% | 6.09% | 1.186x | 0.0366 | 0.1464 | `EXPERIMENTAL_OPT_IN` |
| USGS M7.5+ — 223mo Saros Eclipse Echo Corridor (±3d) | 509 | 18 | 3.54% | 3.74% | 0.946x | 0.6271 | 0.8361 | `QUARANTINED_NOISE` |
| USGS M7.5+ — 19yr Metonic Eclipse Echo Corridor (±3d) | 509 | 19 | 3.73% | 3.74% | 0.999x | 0.5351 | 0.8361 | `QUARANTINED_NOISE` |

## 4. Track 2B — Phoenix Chronos Bullion & Equity Null Bench (2011–2026 Daily Bars)

Strict walk-forward Anchor Grid Rails projected from confirmed 20-bar major swing highs (`TOP`) and lows (`BOTTOM`) using `F8` MSRF-required Ophis projections (last 10 anchors, score >= 2.0), graded for `ON_TIME`, `LATE_OVERSHOOT (<= 3 trading days)`, and `NO_SIDE_REBOUND_VETO` against ordinary-day directional pivot baselines.

| Asset / Profile | Bars | Active Calls | Rebound Vetoed | ON_TIME | <=3d Overshoot | Combined% | Unvetoed% | Baseline% | Exact p (Win) | BH-FDR q | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| XAUUSD (V12_16) | 3771 | 546 | 20 | 33 (6.04%) | 87 | 21.98% | 22.26% | 23.27% | 0.7760 | 0.8028 | `QUARANTINED_NOISE` |
| XAUUSD (Core14) | 3771 | 510 | 20 | 29 (5.69%) | 82 | 21.76% | 22.08% | 23.27% | 0.8028 | 0.8028 | `QUARANTINED_NOISE` |
| XAGUSD (V12_16) | 3770 | 509 | 74 | 30 (5.89%) | 87 | 22.99% | 24.70% | 23.10% | 0.5411 | 0.8028 | `QUARANTINED_NOISE` |
| XAGUSD (Core14) | 3770 | 468 | 71 | 26 (5.56%) | 80 | 22.65% | 24.49% | 23.10% | 0.6088 | 0.8028 | `QUARANTINED_NOISE` |
| SPX (V12_16) | 3771 | 404 | 13 | 25 (6.19%) | 68 | 23.02% | 23.02% | 22.35% | 0.3918 | 0.7835 | `QUARANTINED_NOISE` |
| SPX (Core14) | 3771 | 387 | 13 | 25 (6.46%) | 66 | 23.51% | 23.50% | 22.35% | 0.3091 | 0.7835 | `QUARANTINED_NOISE` |
| AXJO (V12_16) | 3792 | 517 | 14 | 43 (8.32%) | 98 | 27.27% | 27.50% | 23.98% | 0.0460 | 0.3678 | `EXPERIMENTAL_OPT_IN` |
| AXJO (Core14) | 3792 | 493 | 14 | 39 (7.91%) | 91 | 26.37% | 26.63% | 23.98% | 0.1180 | 0.4719 | `QUARANTINED_NOISE` |

## 5. Final Component Classification Registry (Stage 2.0 Gate for Stage 3 UI Mounting)

| Component / Protocol | Domain | Disposition | Empirical Basis |
| --- | --- | --- | --- |
| Genuine Ophis v12 Headless VM (`ophisEngine.mjs` + `zInversionSolver.mjs`) | Deterministic Math Core | `VERIFIED_CORE` | 100% genuine v12 `ophis_unit_tests.js` pass; cell-for-cell July 20, 2026 (`49.5` / `48.0`) exact match |
| MSRF 631 10D Hierarchy & GameSeer 285 Catalogs | Deterministic Math Core | `VERIFIED_CORE` | 100% workbook integrity (`565+390=628+3=631`; `285` 5-tier styles; `42/68 = 2.56x` triangular; immortal loops) |
| A-Seq Linear-Time CEP Engine (`aSeqPrefixEngine.mjs`) | Stream Infrastructure | `VERIFIED_CORE` | 100% exact equivalence vs brute-force DFS across `PreCntr`, `SEM`, `RR !Negation`, `HPC`, `PreTree` |
| Proleptic JDN / Isometric Matrix / Geodetic Corridors / Per-Venue Sunset Normalization | Chronology & Geodetics | `VERIFIED_CORE` | Exact 1582/1752 continuity, `Australia/Adelaide` UTC+9:30/10:30 sunset shifts, `2040 -> 1902` 3x lock |
| V12_DEFAULT_16 (8-15 Sweet Spot) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| ORIGINAL_CORE_14_NO_HEP (8-15) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| ORIGINAL_CORE_14_NO_HEP (minY>=6d SOP) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| RESTRICTED_OP01_08 (2025 NFL Subset) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| SANDBOX_314159 (12+2 Y>120 HEP, no 0.365) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| GameSeer 285 (5-Tier Weighted) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| IsoLinear (6yr Pairwise Y Frequency) | Track 1 NFL (Engine) | `EXPERIMENTAL_OPT_IN` | UNDERDOG nominal p=0.0125 (edge 4.21%), did not clear BH-FDR q=0.2339 / MC p=0.0010 |
| >= +7.0pt Upset Predictor (Ophis+GameSeer) | Track 1 NFL (Engine) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| 3-Engine TRIPLE_AGREE (CORE+ECHO+CONFIRM) | Track 1 NFL (Engine) | `EXPERIMENTAL_OPT_IN` | UNDERDOG nominal p=0.0161 (edge 8.45%), did not clear BH-FDR q=0.2339 / MC p=0.0010 |
| Window: Rule 54 (Last 2-3 X-Dates, V12) | Track 1 NFL (Window) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Window: Rule 54 (Last 2-3 X-Dates, Core14) | Track 1 NFL (Window) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Window: Equal-Count Trim min(N_A, N_B) | Track 1 NFL (Window) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Diurnal: Civil Midnight (Core14) | Track 1 NFL (Diurnal) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Diurnal: Sunset -3.0h (Core14) | Track 1 NFL (Diurnal) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Diurnal: Sunset -1.5h (Core14) | Track 1 NFL (Diurnal) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Diurnal: True Astronomical Sunset (Core14) | Track 1 NFL (Diurnal) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: F8 MSRF Required (Ghost Filter) | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Opposing Small-MSRF Loss Veto + Asym PASS | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Game-to-Game Detrended ΔScore | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Net Balance >= 2.0pt | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Net Balance >= 4.0pt | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Halo Contrast >= 1.35 | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Rule 61A Post-2000 Stadium Dampening | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Rule 65 Week 17+ <3.0 Spread Veto | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Filter: Rule 69 <6d Short-Week Penalty | Track 1 NFL (Filter) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Split: Indoor Dome Stadiums Only | Track 1 NFL (VenueSplit) | `EXPERIMENTAL_OPT_IN` | ALL nominal p=0.0483 (edge 3.04%), did not clear BH-FDR q=0.4672 / MC p=0.0010 |
| Split: Outdoor Stadiums Only | Track 1 NFL (VenueSplit) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Split: Pre-2000 Heritage Stadiums Only | Track 1 NFL (VenueSplit) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| Split: Post-2000 Modern Stadiums Only | Track 1 NFL (VenueSplit) | `QUARANTINED_NOISE` | No slice beat vig-free baseline at p < 0.05 |
| USGS M7.5+ Global — Tier VII (8D/9D/10D) Intervals (±1d) | Track 2A USGS Geophysical | `QUARANTINED_NOISE` | Obs=1.91% vs Null=1.99% (0.963x), Poisson p=0.7317, BH-FDR q=0.8362 |
| USGS M7.5+ 15° Tectonic/Antipodal — Tier VII (8D/9D/10D) | Track 2A USGS Geophysical | `QUARANTINED_NOISE` | Obs=1.45% vs Null=1.98% (0.729x), Poisson p=0.9146, BH-FDR q=0.9146 |
| USGS M7.5+ ±137.50776° Golden-Angle — Tier VII (8D/9D/10D) | Track 2A USGS Geophysical | `QUARANTINED_NOISE` | Obs=2.31% vs Null=1.98% (1.162x), Poisson p=0.1500, BH-FDR q=0.2999 |
| USGS M7.5+ Global — 46 Diurnal Solar Projections (±1d) | Track 2A USGS Geophysical | `QUARANTINED_NOISE` | Obs=5.58% vs Null=5.30% (1.052x), Poisson p=0.0786, BH-FDR q=0.2095 |
| USGS M7.5+ ±137.50776° Golden-Angle — 46 Diurnal Solar Projections | Track 2A USGS Geophysical | `EXPERIMENTAL_OPT_IN` | Obs=6.41% vs Null=5.31% (1.207x), Poisson p=0.0166, BH-FDR q=0.1328 |
| USGS M7.0+ (N=1,621) — Direct Solar/Lunar Eclipse Window (±3d) | Track 2A USGS Geophysical | `EXPERIMENTAL_OPT_IN` | Obs=7.22% vs Null=6.09% (1.186x), Poisson p=0.0366, BH-FDR q=0.1464 |
| USGS M7.5+ — 223mo Saros Eclipse Echo Corridor (±3d) | Track 2A USGS Geophysical | `QUARANTINED_NOISE` | Obs=3.54% vs Null=3.74% (0.946x), Poisson p=0.6271, BH-FDR q=0.8361 |
| USGS M7.5+ — 19yr Metonic Eclipse Echo Corridor (±3d) | Track 2A USGS Geophysical | `QUARANTINED_NOISE` | Obs=3.73% vs Null=3.74% (0.999x), Poisson p=0.5351, BH-FDR q=0.8361 |
| Gold (GC=F / XAUUSD) — V12_DEFAULT_16 | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=21.98% vs Baseline=23.27%, p=0.7760, BH-FDR q=0.8028 (20 rebound calls vetoed) |
| Gold (GC=F / XAUUSD) — ORIGINAL_CORE_14_NO_HEP | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=21.76% vs Baseline=23.27%, p=0.8028, BH-FDR q=0.8028 (20 rebound calls vetoed) |
| Silver (SI=F / XAGUSD) — V12_DEFAULT_16 | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=22.99% vs Baseline=23.10%, p=0.5411, BH-FDR q=0.8028 (74 rebound calls vetoed) |
| Silver (SI=F / XAGUSD) — ORIGINAL_CORE_14_NO_HEP | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=22.65% vs Baseline=23.10%, p=0.6088, BH-FDR q=0.8028 (71 rebound calls vetoed) |
| S&P 500 (^GSPC) — V12_DEFAULT_16 | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=23.02% vs Baseline=22.35%, p=0.3918, BH-FDR q=0.7835 (13 rebound calls vetoed) |
| S&P 500 (^GSPC) — ORIGINAL_CORE_14_NO_HEP | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=23.51% vs Baseline=22.35%, p=0.3091, BH-FDR q=0.7835 (13 rebound calls vetoed) |
| ASX 200 (^AXJO) — V12_DEFAULT_16 | Track 2B Chronos Markets | `EXPERIMENTAL_OPT_IN` | Combined=27.27% vs Baseline=23.98%, p=0.0460, BH-FDR q=0.3678 (14 rebound calls vetoed) |
| ASX 200 (^AXJO) — ORIGINAL_CORE_14_NO_HEP | Track 2B Chronos Markets | `QUARANTINED_NOISE` | Combined=26.37% vs Baseline=23.98%, p=0.1180, BH-FDR q=0.4719 (14 rebound calls vetoed) |

## 6. Epistemic Diagnostics & Confound Audit

1. **Volume-Asymmetry Confound (Equal-Count Trim Control):** Teams with higher multi-year win totals accumulate denser `All Wins` X-date sets, generating higher raw Ophis / IsoLinear hit counts purely from combinatorial pair density `C(N,2)`. When opposing win/loss lists are strictly equalized (`Window: Equal-Count Trim min(N_A, N_B)`), edge collapses toward zero, confirming that raw win-density correlation explains most of the apparent favorite-picking lift.
2. **Buy-Low Franchise Mean-Reversion Hypothesis (`IsoLinear` & `TRIPLE_AGREE` Underdogs):** On Contrarian Underdogs, multi-engine agreement (`3-Engine TRIPLE_AGREE` and 6-year `IsoLinear`) isolates historically strong franchises temporarily priced as market underdogs. While nominal `p < 0.05` and positive ATS/ML ROI appear in this slice, neither clears Benjamini-Hochberg `FDR q < 0.05` across all 29 tested arms — therefore both remain strictly tagged `EXPERIMENTAL_OPT_IN` until prospectively validated out-of-sample on 2024–2026 seasons.
3. **Weekly-Lattice `7.01` HEP Aliasing:** Confirmed deterministically on the synthetic 10-Sunday 2025 lattice (`>= 2.0x` Sunday aliasing drift under `V12_DEFAULT_16` vs reduced drift under `ORIGINAL_CORE_14_NO_HEP`).
4. **Geophysical & Market Null Baselines:** Against 5,000 homogeneous Poisson synthetic catalogs (`1900–2026` USGS) and 15-year daily market series (`2011–2026`), no geophysical or Chronos trading-day protocol survived BH-FDR `q < 0.05`. Two geophysical arms (`M7.5+ ±137.50776° Golden-Angle Diurnal 46` and `M7.0+ Direct Eclipse ±3d`) showed nominal `p < 0.05` (`q ≈ 0.13–0.15`) and remain quarantined at `EXPERIMENTAL_OPT_IN` pending independent tectonic declustering (aftershock removal) checks.

