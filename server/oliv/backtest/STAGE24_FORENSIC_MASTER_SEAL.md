# Stage 2.4 — Master Forensic Mathematical, Bytecode, Zero-Lookahead & Stateless Cloud Run Seal

> **Generated:** `2026-12-15T11:32:06.200Z` | **Audit Runtime:** `102.68s`
> **Zero-Touch Isolation Scope:** `server/oliv/ophis/` and `server/oliv/backtest/` ONLY (`src/oliv/boot.js`, `server/oliv/cloudrunServer.mjs`, `server/oliv/ophis/vendor/`, and live HUD UI 100% untouched).
> **Canonical Artifacts Sealed:**
> - [stage24_sealed_production_manifest.json](fixtures/stage24_sealed_production_manifest.json) (`46.82 KB < 200 KB`)
> - [csep532_live_seed.json](../ophis/data/csep532_live_seed.json) (`227.57 KB < 350 KB`)
> - [liveProductionFeed.mjs](../ophis/liveProductionFeed.mjs) (`4.933 ms < 250 ms` stateless cold-start)

---

## Executive 6-Gate Forensic Scorecard

| Gate | Audit Scope | Key Verified Measurement | Status |
| :---: | :--- | :--- | :---: |
| **Gate 1** | Genuine `ophis_utils.js` VM Bytecode Parity, Vortex `±0.1` Dual Modes, 3-Layer `.oph` & Small-MSRF Caution | **106,170** randomized VM op evals + **51** Z-inversion checks: **0 mismatches (100% bit-exact)**; Vortex `±0.1`: `9/24` Legacy IEEE-754 vs `24/24` Exact Integer Tenths | **PASS** |
| **Gate 2** | `afl.xlsx` `2024–2026` Workbook Forensic Inspection (`25–26 = n/a` Gap) | Direct `aussportsbetting.com` returns Cloudflare `403`; GitHub mirror (`akareen/AFL-Data-Analysis`) genuinely terminates **`2023-09-30`** (Excel serial `45199`, **2921** data rows, **0** unparsed dates); parser hardened | **RESOLVED** |
| **Gate 3** | `GFZ G2+` Anti-Piggyback Marginal Lift + Global `m = 121` Simultaneous `BH-FDR Q_global` & Table Math | `G2+ Arm #2` outside Bartels: **1.303x** (`p = 0.24195`), cond `Arm2|!Arm1`: **1.366x** (`p = 0.19756`) -> **`PIGGYBACK_SUBSUMED_BY_BARTELS`**; Global `m = 121`: **15** arms `Q_global < 0.05` (**19** `< 0.10`); all math identities exact | **PASS** |
| **Gate 4** | Canonical Manifest De-Duplication & Stake-Stacking Seal | **8** Non-Overlapping Canonical Production Engines; Stage 2.2 NRL `N=84` marked `SUPERSEDED_BY_STAGE23_CLEANED`; Single-Match Kelly caps sealed; manifest **`46.82 KB < 200 KB`** | **SEALED** |
| **Gate 5** | Stateless Google Cloud Run Cold-Start Seed (`Zero .gev-cache/`) | **532** active CSEP cells + **56** recent G2+ onsets in **`227.57 KB < 350 KB`**; **0/532** tier mismatches vs 89k USGS grid; cold-start **`4.933 ms`** (`max 9.704 ms < 250 ms`) under `OLIV_STATELESS_NO_CACHE=1` | **PASS** |
| **Gate 6** | Future-Scramble Zero-Lookahead Torture Test & Full-Repo `npm test` | Verified in [stage24ForensicSeal.test.mjs](../ophis/stage24ForensicSeal.test.mjs) (`0 ULPs` bit-exact invariance across all 11 engines) + full `npm test`, `doctor`, `format:check`, `check:boundaries`, `build`, `verifyIntegrity` | **VERIFIED** |

---

## Audit Gate 1 — Genuine `ophis_utils.js` Bytecode Parity & IEEE-754 Vortex `±0.1` Fix

### 1.1 Bytecode Parity Verification (106,170 Randomized Operation Evaluations)
- **Randomized sets tested:** `280` (across both `V12_DEFAULT_16` and `ORIGINAL_CORE_14_NO_HEP`, `1975–2026`).
- **Mismatches vs genuine Node `vm` (`ophis_model__operations.js` + `ophis_utils.js`):**
  - Projected day mismatches: **`0`**
  - MSRF classification mismatches: **`0`**
  - Hit-count mismatches: **`0`**
  - Total score mismatches (`GTE_V8`): **`0`**
  - Backward Z-inversion (`zInversionSolver.mjs`) mismatches across `51` pairs: **`0`**
- **Root-Cause Fixes Applied in `ophisEngine.mjs` (prior to fix: `24 / 27,824` subtle parity drifts):**
  1. Enforced genuine v12 2-step rounding: raw millisecond projection `anchorMs + zVal * 86_400_000` -> `roundNumberToPrecision(zVal, 2)` (`DECIMAL_PRECISION__TIME = 2`) -> `roundNumberToPrecision(zValTime, 1)` (`DECIMAL_PRECISION__AXIAL_ROTATIONS = 1`).
  2. Matched `areEqualWithinTolerance(v, r, 0.1)` (`Math.abs(v - r) <= 0.1`) exactly under `V12_LEGACY_IEEE754`, checking Vortex `±0.1` priority strictly before integer MSRF and preserving Jason's `.endsWith('.5') -> null` midpoint veto (`ophis_utils.js:203`).

### 1.2 Dual Vortex Tolerance Modes: `V12_LEGACY_IEEE754` (`9/24`) vs `EXACT_INTEGER_TENTHS` (`24/24`)

Under genuine v12's `Math.abs(v - r) <= 0.1`, **15/24** true `±0.1` Vortex neighbors fail because binary IEEE-754 subtraction exceeds `0.1` by `~1.4e-15` to `~1.1e-13`. `EXACT_INTEGER_TENTHS` (`Math.abs(Math.round(v * 10) - Math.round(r * 10)) <= 1`) recovers all **24/24** boundaries without mutating any `vendor/` file:

| Vortex Number | True `±0.1` Neighbor | IEEE-754 `|v - r|` | Legacy `V12_LEGACY_IEEE754` Result | `EXACT_INTEGER_TENTHS` Result |
| :---: | :---: | :---: | :--- | :--- |
| `21.7` | `21.8` | `0.10000000000000142` | `null (midpoint/no-match)` | `Vortex:21.7` |
| `32.6` | `32.5` | `0.10000000000000142` | `null (midpoint/no-match)` | `Vortex:32.6` |
| `32.6` | `32.7` | `0.10000000000000142` | `null (midpoint/no-match)` | `Vortex:32.6` |
| `43.5` | `43.4` | `0.10000000000000142` | `null (midpoint/no-match)` | `Vortex:43.5` |
| `43.5` | `43.6` | `0.10000000000000142` | `null (midpoint/no-match)` | `Vortex:43.5` |
| `65.3` | `65.4` | `0.10000000000000853` | `null (midpoint/no-match)` | `Vortex:65.3` |
| `76.2` | `76.1` | `0.10000000000000853` | `Normal:76` | `Vortex:76.2` |
| `87.1` | `87.2` | `0.10000000000000853` | `null (midpoint/no-match)` | `Vortex:87.1` |
| `217.8` | `217.7` | `0.10000000000002274` | `Normal:218` | `Vortex:217.8` |
| `326.7` | `326.8` | `0.10000000000002274` | `null (midpoint/no-match)` | `Vortex:326.7` |
| `435.6` | `435.5` | `0.10000000000002274` | `null (midpoint/no-match)` | `Vortex:435.6` |
| `653.4` | `653.3` | `0.10000000000002274` | `null (midpoint/no-match)` | `Vortex:653.4` |
| `653.4` | `653.5` | `0.10000000000002274` | `null (midpoint/no-match)` | `Vortex:653.4` |
| `762.3` | `762.4` | `0.10000000000002274` | `null (midpoint/no-match)` | `Vortex:762.3` |
| `871.2` | `871.1` | `0.10000000000002274` | `null (midpoint/no-match)` | `Vortex:871.2` |

### 1.3 Holdout Impact of `EXACT_INTEGER_TENTHS` on `AFL/W` & `NFL` Consensus Scores

- **AFL/W Holdout (`1688` games):** `77` Core score diffs, `3` Triple pick diffs, `3` F8 pick diffs.
- **NFL Holdout (`1347` games):** `23` Core score diffs, `0` Triple pick diffs, `0` F8 pick diffs.

| Protocol | Legacy N | Legacy Win% | Legacy Edge% | Legacy ROI% | Exact10 N | Exact10 Win% | Exact10 Edge% | Exact10 ROI% | Δ Edge% |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `G1_AFL_TRIPLE_F8_R61A_HK` | 346 | 76.59% | +5.72% | +4.51% | 345 | 76.52% | +5.68% | +4.47% | -0.04% |
| `G1_AFL_ALIGNED_R61A_HK` | 468 | 75.21% | +4.23% | +1.56% | 467 | 75.16% | +4.19% | +1.52% | -0.04% |
| `G1_AFL_TRIPLE_R61A_HK` | 443 | 75.62% | +4.65% | +2.14% | 442 | 75.57% | +4.62% | +2.11% | -0.03% |
| `G1_AFL_HERITAGE_TRIPLE_HK` | 383 | 74.93% | +3.65% | +0.58% | 382 | 74.87% | +3.61% | +0.53% | -0.04% |
| `G1_NFL_TRIPLE_DOGS_HK` | 58 | 41.38% | +1.92% | +2.29% | 58 | 41.38% | +1.92% | +2.29% | +0.00% |
| `G1_NFL_ALIGNED_HK` | 392 | 69.64% | +3.35% | +1.47% | 392 | 69.64% | +3.35% | +1.47% | +0.00% |
| `G1_NFL_TRIPLE_HK` | 376 | 68.88% | +2.59% | +0.17% | 376 | 68.88% | +2.59% | +0.17% | +0.00% |
| `G1_NFL_ALIGNED_ELO_HK` | 207 | 65.70% | +3.47% | +2.56% | 207 | 65.70% | +3.47% | +2.56% | +0.00% |

### 1.4 Revised Field Guide 3-Layer `.oph` Container Metadata & Non-Veto Opposing Small-MSRF (`<= 45`) Caution
- **3-Layer Metadata Verified:** `OBJECTIVE_EVENT`, `OBJECTIVE_MARKET`, `SUBJECTIVE_OPERATOR` — `OBJECTIVE_EVENT` valid=`true`, `OBJECTIVE_MARKET` valid=`true`, `SUBJECTIVE_OPERATOR` valid=`true`, and missing `X_last = evaluationTimestamp` rejected=`true`.
- **Non-Veto Opposing Small-MSRF (`<= 45`) Live-Wire Caution:** Fires `tag = OPPOSING_SMALL_MSRF_LIVE_WIRE_0_5X` with `recommendedSizeMultiplier = 0.5x` and `isHardVeto = false` (preserves `favoredSide` unconditionally).

---

## Audit Gate 2 — `afl.xlsx` `2024–2026` Workbook Forensic Inspection (`25–26 = n/a` Gap Resolution)

- **Root Cause Classification:** `UPSTREAM_MIRROR_GENUINELY_TERMINATES_2023_09_30`
- **Direct Upstream Status:** HTTP 403 Cloudflare anti-bot challenge on both https://www.aussportsbetting.com/historical_data/afl.xlsx and http://www.aussportsbetting.com/data/excel/afl.xlsx (not bypassed per policy)
- **Parser Hardening:** Multi-sheet header scan (<= 10 rows) + ISO/DMY/d-Mon-Y/Excel-serial date parser in stage22Corpora.mjs & stage23Bench.mjs while preserving strict 18d pre-open buffer and [0.99, 1.25] overround guard.

| Workbook | File Size | Sheet(s) | Header Row | Columns | Data Rows | Unparsed Dates | First Row Date | Exact Last Row Date (Serial) | Last Match Recorded |
| :--- | ---: | :--- | :---: | ---: | ---: | ---: | :---: | :---: | :--- |
| **AFL** (`akareen/AFL-Data-Analysis`) | 668.7 KB | `Data` | 1 | 51 | **2921** | **0** | `2009-06-19` | **`2023-09-30`** (`45199`) | Collingwood 90 vs Brisbane 86 (MCG) |
| **NRL** (`stan522m/NRL-performance-stats-analysis`) | 808.0 KB | `Data, Notes` | 2 | 50 | **3634** | **0** | `2009-03-13` | **`2026-10-04`** (`46299`) | Sydney Roosters 19 vs Newcastle Knights 18 (Accor Stadium) |

- **AFL Year Counts:** `2009:92, 2010:186, 2011:196, 2012:207, 2013:207, 2014:207, 2015:206, 2016:207, 2017:207, 2018:207, 2019:207, 2020:162, 2021:207, 2022:207, 2023:216` (**0 rows** exist for 2024, 2025, or 2026 anywhere in the workbook; zero shifted sheets or unparsed date formats).
- **NRL Year Counts:** `2009:201, 2010:201, 2011:201, 2012:201, 2013:201, 2014:201, 2015:201, 2016:201, 2017:201, 2018:201, 2019:201, 2020:169, 2021:201, 2022:201, 2023:213, 2024:213, 2025:213, 2026:213` (maintained cleanly through 2026 Grand Final; `15` corrupted handicap rows and `5` corrupted totals rows rejected by the `[0.99, 1.25]` overround guard).

---

## Audit Gate 3 — Anti-Piggyback Conditional Marginal Lift & Global `m = 121` Simultaneous `BH-FDR` Stress Test

### 3.1 `GFZ G2+` Anti-Piggyback Test: `Arm #2 (Bartels + 105° Hydrogen)` Conditioned on `Arm #1 (Pure 27.2753d Bartels)`

- **Holdout Onsets (`2005–2026`):** `N = 138` across `8018` calendar days.
- **Exact Onset Contingency:** Both (`Arm1 && Arm2`): **19** | Exclusive Marginal Outside Bartels (`Arm2 && !Arm1`): **10** | Pure Bartels Only (`Arm1 && !Arm2`): **4** | Neither: **105**.
- **Day-Level Overlap:** `Arm1` fires on `454` days, `Arm2` on `737` days, overlap = `357` days (`78.6%` of Bartels days lie inside Arm #2; Jaccard = `0.4281`).

| Test Specification (`5,000` `±27d` Reflected Jitter Trials) | Eval N | Obs Hits | Obs Rate | Null Rate | Enrichment | `p`-value | Interpretation |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `Arm #1`: Pure `27.2753d` Bartels (`>= q80_disc`) | 138 | 23 | 16.67% | 11.16% | **1.493x** | 0.02420 | Physical coronal-hole recurrence baseline |
| `Arm #2`: Stacked `0.65*zBart + 0.35*zHyd` (`>= q80_disc`) | 138 | 29 | 21.01% | 14.31% | **1.469x** | 0.01460 | Unconditional (overlaps 78.6% of Arm #1) |
| **Exclusive Marginal Outside Bartels (`Arm2 && !Arm1`)** | 138 | 10 | 7.25% | 5.56% | **1.303x** | **0.24195** | Direct test of extra hits outside pure Bartels |
| **Conditional Non-Bartels Test (`Arm2 | !Arm1`)** | 115 | 10 | 8.70% | 6.37% | **1.366x** | **0.19756** | Strictly conditioned on non-Bartels jitter pool |
| Conditional Inside Bartels (`Arm2 | Arm1`) | 23 | 19 | 82.61% | 80.67% | 1.024x | 0.53309 | Inside-Bartels sharpening check |
| Standalone `105° Hydrogen` (`>= q70_disc`) | 138 | 48 | 34.78% | 31.77% | 1.095x | 0.24255 | Standalone Hydrogen OOS control |

- **Anti-Piggyback Disposition:** **`PIGGYBACK_SUBSUMED_BY_BARTELS`** (`passesAntiPiggyback = false`).

### 3.2 Global Cross-Domain Simultaneous `BH-FDR Q_global` (`m_global = 121`)
- **Pooled Frozen Holdout Arms:** Stage 2.1 (`40`) + Stage 2.2 (`25`) + Stage 2.3 (`56`) = **`121` arms** across `30` tracks.
- **Per-Track `BH-FDR q` Reconstruction Drift:** max `0` (100% consistent with reported tables).
- **Global Simultaneous Survivors:** **`15`** arms survive strict simultaneous `Q_global < 0.05`; **`19`** arms have `Q_global < 0.10`.

| Global Rank | Stage | Track | Protocol ID | Holdout N | Primary `p` | Track `q` | **Global `Q (m=121)`** | Global Status | Prior Verdict |
| :---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| 1 | `STAGE_2_2` | `TRACK_2_SEISMIC_ETAS_LAIC` | `EQ_BDROP_PLUS_ETAS` | 321 | 0.00020 | 0.00033 | **0.00807** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 2 | `STAGE_2_2` | `TRACK_2_SEISMIC_ETAS_LAIC` | `EQ_ETAS_HIGH_Q75` | 321 | 0.00020 | 0.00033 | **0.00807** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 3 | `STAGE_2_2` | `TRACK_2_SEISMIC_ETAS_LAIC` | `EQ_ETAS_BURST_Q75` | 321 | 0.00020 | 0.00033 | **0.00807** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 4 | `STAGE_2_2` | `TRACK_2_SEISMIC_ETAS_LAIC` | `EQ_BDROP_PLUS_BURST` | 321 | 0.00040 | 0.00050 | **0.00968** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 5 | `STAGE_2_3` | `GAP3_TOTALS_EURO5` | `G3_EURO5_LOW_PACE_UNDER` | 2195 | 0.00040 | 0.00160 | **0.00968** | SURVIVES (`Q<0.05`) | `EXPERIMENTAL_OPT_IN` |
| 6 | `STAGE_2_2` | `TRACK_5_SPORTS_CLV` | `CLV_POOLED_HAWKES_MOMENTUM_ELO` | 6760 | 0.00060 | 0.00300 | **0.01089** | SURVIVES (`Q<0.05`) | `EXPERIMENTAL_OPT_IN` |
| 7 | `STAGE_2_3` | `GAP3_TOTALS_AFL` | `G3_AFL_INDOOR_PACE_OVER` | 44 | 0.00071 | 0.00284 | **0.01089** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 8 | `STAGE_2_3` | `GAP3_TOTALS_NRL` | `G3_NRL_HIGH_PACE_ENERGY_OVER` | 304 | 0.00080 | 0.00320 | **0.01089** | SURVIVES (`Q<0.05`) | `EXPERIMENTAL_OPT_IN` |
| 9 | `STAGE_2_3` | `GAP2_CLV_NRL` | `G2_NRL_HCAP_ALIGNED_HK` | 122 | 0.00081 | 0.00324 | **0.01089** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 10 | `STAGE_2_2` | `TRACK_2_SEISMIC_ETAS_LAIC` | `EQ_ASEQ_LAIC_CORE` | 321 | 0.00240 | 0.00240 | **0.02904** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 11 | `STAGE_2_3` | `GAP3_TOTALS_AFL` | `G3_AFL_LOW_PACE_UNDER` | 87 | 0.00320 | 0.00640 | **0.03520** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 12 | `STAGE_2_3` | `GAP2_CLV_EURO5` | `G2_EURO5_ML_HAWKES_ELO_EV2` | 6315 | 0.00428 | 0.01712 | **0.03803** | SURVIVES (`Q<0.05`) | `QUARANTINED_NOISE` |
| 13 | `STAGE_2_3` | `GAP2_CLV_NRL` | `G2_NRL_HCAP_STRAIN_ELO` | 57 | 0.00440 | 0.00587 | **0.03803** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 14 | `STAGE_2_3` | `GAP2_CLV_NRL` | `G2_NRL_ML_STRAIN_ELO` | 58 | 0.00440 | 0.00587 | **0.03803** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 15 | `STAGE_2_2` | `TRACK_5_SPORTS_CLV` | `CLV_NRL_STRAIN_R58` | 84 | 0.00520 | 0.01300 | **0.04195** | SURVIVES (`Q<0.05`) | `VERIFIED_CORE` |
| 16 | `STAGE_2_3` | `GAP1_AFL_AFLW` | `G1_AFL_TRIPLE_F8_R61A_HK` | 345 | 0.00670 | 0.02680 | **0.05067** | BORDERLINE (`Q<0.10`) | `VERIFIED_CORE` |
| 17 | `STAGE_2_3` | `GAP3_TOTALS_EURO5` | `G3_EURO5_HIGH_PACE_ENERGY_OVER` | 942 | 0.00820 | 0.01640 | **0.05836** | BORDERLINE (`Q<0.10`) | `QUARANTINED_NOISE` |
| 18 | `STAGE_2_3` | `GAP1_AFL_AFLW` | `G1_AFL_TRIPLE_R61A_HK` | 443 | 0.01457 | 0.02851 | **0.09298** | BORDERLINE (`Q<0.10`) | `VERIFIED_CORE` |
| 19 | `STAGE_2_3` | `GAP4_SPACE_WEATHER_G2` | `G4_G2_STACK_BARTELS_HYDROGEN` | 138 | 0.01460 | 0.04840 | **0.09298** | BORDERLINE (`Q<0.10`) | `VERIFIED_CORE` |
| 20 | `STAGE_2_3` | `GAP3_TOTALS_EURO5` | `G3_EURO5_HIGH_PACE_ONLY_OVER` | 2412 | 0.02115 | 0.02820 | **0.12319** | NOISE (`Q>=0.10`) | `QUARANTINED_NOISE` |
| 21 | `STAGE_2_3` | `GAP1_AFL_AFLW` | `G1_AFL_ALIGNED_R61A_HK` | 468 | 0.02138 | 0.02851 | **0.12319** | NOISE (`Q>=0.10`) | `VERIFIED_CORE` |
| 22 | `STAGE_2_3` | `GAP4_SPACE_WEATHER_G2` | `G4_G2_BARTELS_27D_Q80` | 138 | 0.02420 | 0.04840 | **0.13310** | NOISE (`Q>=0.10`) | `VERIFIED_CORE` |
| 23 | `STAGE_2_3` | `GAP3_TOTALS_NRL` | `G3_NRL_HIGH_PACE_ONLY_OVER` | 658 | 0.02559 | 0.05118 | **0.13463** | NOISE (`Q>=0.10`) | `EXPERIMENTAL_OPT_IN` |
| 24 | `STAGE_2_1` | `CORPUS_7_GFZ_ASEQ` | `GFZ_STORM_MSRF_HYDROGEN_SPACING_ANGLE` | 579 | 0.02719 | 0.13595 | **0.13708** | NOISE (`Q>=0.10`) | `EXPERIMENTAL_OPT_IN` |
| 25 | `STAGE_2_1` | `CORPUS_4_AFL_AFLW` | `AFL_TRIPLE_RULE61A` | 540 | 0.02953 | 0.06417 | **0.14293** | NOISE (`Q>=0.10`) | `EXPERIMENTAL_OPT_IN` |

### 3.3 Exact Statistical Table Math Audit
- **Poisson-Binomial DP vs Brute-Force `2^14`:** max error `5.551e-16` (`< 1e-12`).
- **Poisson-Binomial DP vs Exact Binomial (`N ∈ {44, 87, 345, 468}`):** max error `2.657e-14` (`< 1e-11`).
- **Exact `2^12` Sign-Flip vs MC (`20,000` trials):** exact `p = 0.00122` vs MC `p = 0.00140` (`|Δ| = 0.00018`); Wilcoxon `W+ = 75` (exact expected `75`, `p = 0.00268`).
- **Brier & Log-Loss Skill Algebra (All 4 Stage 2.3 Elastic-Net Master Models):** max BSS drift `0.000004`, max Log-Loss Skill drift `0.000001`, exact market-prior zero-skill collapse verified (`binary=true`, `multiclass=true`).

---

## Audit Gate 4 — Canonical Manifest De-Duplication & Stake-Stacking Seal

- **Sealed File:** [stage24_sealed_production_manifest.json](fixtures/stage24_sealed_production_manifest.json) (**`46.82 KB`** `< 200 KB`).
- **Superseded / Demoted Protocols (`2`):**
  - `S22_SPORTS_OPENING_TO_CLOSING_CLV_NRL_Open_Close_Hawkes_Shor` -> **`SUPERSEDED_BY_STAGE23_CLEANED`** (replaced by `G2_NRL_ML_STRAIN_ELO` in `ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV`): Stage 2.2 N=84 slice predated the [0.99, 1.25] overround guard and contained 15 corrupted 0.634-overround scraper rows; superseded by Stage 2.3 cleaned N=58 (+3.42% CLV, +5.69% OpenROI, q_track=0.0059) to prevent double-firing.
  - `G4_G2_STACK_BARTELS_HYDROGEN` -> **`PIGGYBACK_SUBSUMED_BY_BARTELS`** (replaced by `G4_G2_BARTELS_27D_Q80` in `ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER`): Failed Stage 2.4 Anti-Piggyback Conditional Marginal test strictly outside pure 27.2753d Bartels windows (exclusive Arm2&&!Arm1 lift=1.303x, p=0.24195; conditional Arm2|!Arm1 lift=1.366x, p=0.19756). Demoted so ENG_08 fires pure Bartels recurrence only.

### 8 Non-Overlapping Canonical Production Engines

| # | Canonical Engine ID | Priority Tier | Transparent Badge | Active Protocol Hierarchy | Stake / Alert Cap Policy |
| :-: | :--- | :---: | :--- | :--- | :--- |
| 1 | `ENG_01_AFLW_CONSENSUS_HAWKES_ML` | `TIER_1_APEX` | `VERIFIED_CORE_OUTCOME_AND_ROI` | `G1_AFL_TRIPLE_F8_R61A_HK > G1_AFL_TRIPLE_R61A_HK > G1_AFL_ALIGNED_R61A_HK` | max 1/match, 3u (0.25x Kelly) |
| 2 | `ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV` | `TIER_1_APEX` | `VERIFIED_CORE_OUTCOME_AND_ROI` | `G2_NRL_HCAP_STRAIN_ELO` | max 1/match, 3u (0.25x Kelly) |
| 3 | `ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV` | `TIER_2_BASE` | `VERIFIED_CORE_OPENING_CLV` | `G2_NRL_HCAP_ALIGNED_HK` | max 1/match, 1.5u (0.15x Kelly) |
| 4 | `ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV` | `TIER_1_APEX` | `VERIFIED_CORE_OUTCOME_AND_ROI` | `G2_NRL_ML_STRAIN_ELO` | max 1/match, 3u (0.25x Kelly) |
| 5 | `ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER` | `TIER_1_APEX` | `VERIFIED_CORE_OPENING_CLV` | `G3_AFL_INDOOR_PACE_OVER` | max 1/match, 2u (0.25x Kelly) |
| 6 | `ENG_06_AFL_TOTALS_LOW_PACE_UNDER` | `TIER_2_BASE` | `VERIFIED_CORE_OPENING_CLV` | `G3_AFL_LOW_PACE_UNDER` | max 1/match, 1.5u (0.2x Kelly) |
| 7 | `ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC` | `TIER_1_APEX` | `VERIFIED_CORE_CSEP_PHYSICS` | `EQ_ASEQ_LAIC_CORE > EQ_BDROP_PLUS_ETAS/EQ_BDROP_PLUS_BURST > EQ_ETAS_HIGH_Q75/EQ_ETAS_BURST_Q75` | 1 highest tier / 5°×5° cell (532 cells) |
| 8 | `ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER` | `TIER_1_APEX` | `VERIFIED_CORE_CSEP_PHYSICS` | `G4_G2_BARTELS_27D_Q80` | 1 alert / UTC day (4d gap) |

---

## Audit Gate 5 — Stateless Google Cloud Run Cold-Start Seed (`Zero .gev-cache/` Dependency)

- **Seed File:** [csep532_live_seed.json](../ophis/data/csep532_live_seed.json) — **`227.57 KB`** (`233,034 bytes < 350 KB` budget).
- **Adapter:** [liveProductionFeed.mjs](../ophis/liveProductionFeed.mjs) — zero imports from `server/oliv/backtest/` or `.gev-cache/`; single-request optional USGS FDSN `M >= 5.0` + NOAA SWPC `Kp` delta fetch with graceful offline fallback to the committed seed.
- **Exact Parity vs Full 89,745-Quake `SeismicSpatialGridIndex`:**
  - Active `5° × 5°` CSEP tectonic cells: **`532`** (`2,060` aseismic ocean/craton cells excluded).
  - Tier classification mismatches across all 532 cells: **`0 / 532`** (`100%` exact parity!).
  - Max `|ΔetasLog|`: `0.00243` | Max `|ΔzB|`: `0.00072`.
- **Stateless Cold-Start Benchmark (`OLIV_STATELESS_NO_CACHE=1`, 5 fresh cold runs clearing in-memory cache):**
  - Median cold seed load: **`1.099 ms`**
  - Median 532-cell seismic eval: **`3.801 ms`**
  - Median GFZ G2+ Bartels eval: **`0.034 ms`**
  - **Median Total Cold-Start Latency:** **`4.933 ms`** (max **`9.704 ms`** — strictly `< 250 ms`).
  - Live snapshot at seed cutoff (`2026-12-14T14:53:24.640Z`): `CRITICAL_LAIC=0`, `WARNING=3`, `WATCH=49`, `NOMINAL=480` (`tidal3d=false`).

---

## Audit Gate 6 — Future-Scramble Zero-Lookahead Torture Test & Full-Repo Verification

- **Automated Torture Suite:** [stage24ForensicSeal.test.mjs](../ophis/stage24ForensicSeal.test.mjs) (`< 15s` CI budget) verifies **`0 ULPs` (`100%` bit-exact JSON & IEEE-754 float64 invariance)** at timestamp `t` when ALL future events/odds/quakes at timestamps `> t` are scrambled and inverted across all 11 production & research engines:
  1. `Ophis v12 / Core14` (`runOphisProjection` + `runGenuineOphisV12`)
  2. `GameSeer` (`evaluateGameSeerDualTrack`)
  3. `IsoLinear` (`evaluateIsoLinear`)
  4. `4-Leg Model` (`evaluateFourLegModel`)
  5. `SportsDualHawkesTracker`
  6. `SportsScoringPaceHawkesTracker`
  7. `Aki-Utsu b(t)` (`SeismicSpatialGridIndex`)
  8. `Ogata ETAS` (`SeismicSpatialGridIndex` & `RecursiveHawkesProcess`)
  9. `Hurst H(t)` (`computeCombinedHurst`)
  10. `Line-Adjusted CLV` (`computeLineAdjustedClv` & `estimateDiscoveryDispersion`)
  11. `Market-Offset Elastic-Net` (`selectMarketOffsetElasticNetCV` + `predictBinaryMarketOffsetProb`)
- Also enforces automated CI assertions for Gate 1 (VM parity, dual Vortex modes, 3-layer `.oph`, non-veto small-MSRF caution), Gate 4 (manifest `< 200 KB`, 8 canonical engines, Stage 2.2 NRL `N=84` superseded), and Gate 5 (`csep532_live_seed.json < 350 KB`, `OLIV_STATELESS_NO_CACHE=1` latency `< 250 ms`).
