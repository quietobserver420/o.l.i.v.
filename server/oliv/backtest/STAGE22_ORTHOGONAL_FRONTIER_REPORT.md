# O.L.I.V. Stage 2.2 — Orthogonal Physics, Hawkes/ETAS, Hurst/Gann/DCA & Continuous CLV Locked Holdout Lab Report

> **Zero-Touch Upstream Isolation & Two-Phase Epistemic Discipline:** Executed strictly inside `server/oliv/ophis/` and `server/oliv/backtest/` with ZERO modifications to `src/oliv/boot.js`, `server/oliv/cloudrunServer.mjs`, or live HUD UI. Exactly `m = 5` protocols were frozen strictly from Phase 1 Discovery per track (**25 pre-registered Locked Holdout arms across 5 tracks**) and evaluated once on untouched Holdout data with `5,000`-trial null models and exact `BH-FDR q < 0.05` promotion gates.

- **Generated:** 2026-12-15T05:38:05.704Z
- **Runtime Breakdown:** Total `140.97s` (Load: `36.77s` | Track 1 Space Weather: `1.05s` | Track 2 Seismic ETAS/b(t): `16.63s` | Sports Extract: `58.22s` | Track 3 Sports Hawkes: `2.02s` | Track 4 Macro/DCA: `11.53s` | Track 5 CLV: `14.75s`)
- **Dataset Scale:** GFZ Potsdam `34,682` days (`1932–2026`) | USGS ComCat `M >= 5.0` `89,746` quakes across `14` 4-year chunks (max chunk `8866` < 20,000 cap, `743` `M >= 7.0`) | Macro 8-Assets `57,649` daily bars | 5-Sport Athletics `44,611` games | Paired Open->Close CLV Odds `19,675` matches.

## 1. Executive Locked Holdout Classification (25 Pre-Registered Arms)

- **`VERIFIED_CORE` (Cleared Locked Holdout `BH-FDR q < 0.05` across `m = 5` + positive OOS skill/edge):** **6 / 25**
- **`EXPERIMENTAL_OPT_IN` (Locked Holdout nominal `p < 0.05` & positive skill, failed `BH-FDR q < 0.05`):** **1 / 25**
- **`QUARANTINED_NOISE` (Failed Locked Holdout null/FDR kill criteria):** **18 / 25**

### 1.1 Locked Holdout Promotion Ledger (`VERIFIED_CORE` & `EXPERIMENTAL_OPT_IN`)

| Track | Frozen Protocol | Holdout N | Metric / Lift | Holdout p | BH-FDR q (m=5) | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| USGS_M50_BVALUE_ETAS_LAIC | Coupled: Aki-Utsu b-Value Drop + High ETAS Intensity (>= q65_disc) | 321 | Obs 7.48% vs Null 3.27% (2.285x) | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| USGS_M50_BVALUE_ETAS_LAIC | Ogata Spatio-Temporal ETAS High Intensity (log(1+λ) >= q75_disc) | 321 | Obs 38.01% vs Null 22.98% (1.654x) | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| USGS_M50_BVALUE_ETAS_LAIC | Ogata ETAS Short/Long Foreshock Burst Ratio (λ_short/λ_long >= q75_disc) | 321 | Obs 36.45% vs Null 21.75% (1.676x) | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| USGS_M50_BVALUE_ETAS_LAIC | Coupled: Aki-Utsu b-Value Drop + ETAS Foreshock Burst (>= q65_disc) | 321 | Obs 6.54% vs Null 2.61% (2.509x) | 0.0004 | 0.0005 | `VERIFIED_CORE` |
| USGS_M50_BVALUE_ETAS_LAIC | A-Seq LAIC Core: b-Value Drop + High ETAS + Eclipse/Syzygy ±3.0d | 321 | Obs 3.43% vs Null 1.26% (2.714x) | 0.0024 | 0.0024 | `VERIFIED_CORE` |
| SPORTS_OPENING_TO_CLOSING_CLV | Pooled (Euro5+AFL+NRL) Open->Close: Dual-Hawkes + Elo Opening Value | 6760 | CLV +0.04% (Excess +0.16%, OpenROI -4.33%, Beat 50.6%) | 0.0006 | 0.0030 | `EXPERIMENTAL_OPT_IN` |
| SPORTS_OPENING_TO_CLOSING_CLV | NRL Open->Close: Hawkes Short-Rest (<6d) Strain + Elo Opening Edge | 84 | CLV +2.70% (Excess +2.44%, OpenROI 1.72%, Beat 62.6%) | 0.0052 | 0.0130 | `VERIFIED_CORE` |

## 2. Track 1 — Space Weather: 8-Planet Nelson Aspects, Landscheidt SSB Torque & Stage 2.1 Hydrogen Stack

- Bundled `Astronomy` Engine (`vendor/lib/astronomy.browser.min.js.v12`, cache status: `CACHE`): 8 planets `[Mercury..Neptune]` (zero `'Sun'` longitude calls), exact `L_sun = r_sun × v_sun`, `τ_sun = r_sun × a_sun`, signed `d||L_sun||/dt`, SSB jerk `||dτ_sun/dt||`, and Russell-McPherron equinox residualization fit strictly on Discovery (`1932–2004`).
- Primary Null: **Season- & Solar-Cycle-Preserving `±27d` Bartels Reflected Jitter Null (`5,000` trials)**. Holdout Russell-McPherron Equinox diagnostic (`rmFactor >= 0.75`) under `±27d` jitter: Obs `49.06%` vs Null `44.11%` (`1.112x`, `p = 0.1936`) — confirming seasonal equinoctial drift is neutralized by the `±27d` null.
- **Phase 1 Discovery (GFZ 1932–2004):** 20 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (GFZ 2005–2026)**.

### Phase 1 Discovery Leaderboard (GFZ 1932–2004)

| Rank | Protocol | Cat | N | Obs Hits | Obs Rate | Null Rate | Enrich | p-value | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Landscheidt SSB Barycentric Jerk ||dτ_sun/dt|| (Top 20%) | Landscheidt_SSB | 487 | 114 | 23.41% | 20.86% | 1.122x | 0.0473 | 0.4753 | **FROZEN** |
| 2 | RM-Equinox-Residualized Landscheidt SSB Jerk (Top 20%) | RM_Controlled | 487 | 115 | 23.61% | 21.00% | 1.125x | 0.0480 | 0.4753 | **FROZEN** |
| 3 | Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled Nelson Hard (Top 40%) | Stage21_HydrogenStack | 487 | 71 | 14.58% | 12.29% | 1.186x | 0.0713 | 0.4753 | **FROZEN** |
| 4 | Stage 2.1 Causal HYDROGEN_SPACING_ANGLE Prior-Storm Density (Top 30%) | Stage21_HydrogenStack | 487 | 158 | 32.44% | 30.93% | 1.049x | 0.2392 | 0.8787 | **FROZEN** |
| 5 | Nelson Net Disturbance (Hard - Soft, Tidal-Weighted, Top 20%) | Nelson_Aspects | 487 | 101 | 20.74% | 19.93% | 1.041x | 0.3444 | 0.8787 | **FROZEN** |
| 6 | RM-Equinox-Residualized Nelson Hard Tidal (Top 20%) | RM_Controlled | 487 | 101 | 20.74% | 19.98% | 1.038x | 0.3598 | 0.8787 | — |
| 7 | Nelson 8-Planet Hard Aspects (0/90/180°, Tidal-Weighted, Top 20%) | Nelson_Aspects | 487 | 101 | 20.74% | 20.01% | 1.036x | 0.3638 | 0.8787 | — |
| 8 | Nelson 3-Planet Simultaneous Multiple-Harmonic Trigger (Top 20%) | Nelson_3Planet | 487 | 99 | 20.33% | 20.04% | 1.014x | 0.4597 | 0.8787 | — |
| 9 | Landscheidt SSB Torque Magnitude ||τ_sun|| (4-Giant, Top 20%) | Landscheidt_SSB | 487 | 84 | 17.25% | 17.18% | 1.004x | 0.5743 | 0.8787 | — |
| 10 | Landscheidt SSB Radial Excursion ||r_sun|| (Top 20%) | Landscheidt_SSB | 487 | 117 | 24.02% | 24.01% | 1.001x | 0.6629 | 0.8787 | — |
| 11 | Stacked: Stage 2.1 Hydrogen MSRF + Heliocentric 104.45°–105° Angle (Top 40%) | Stage21_HydrogenStack | 487 | 58 | 11.91% | 12.19% | 0.977x | 0.5976 | 0.8787 | — |
| 12 | Nelson 3-Planet Simultaneous Hard-Aspect Trigger (0/90/180°, Top 20%) | Nelson_3Planet | 487 | 92 | 18.89% | 19.31% | 0.978x | 0.6256 | 0.8787 | — |
| 13 | Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled SSB Torque ||τ|| (Top 40%) | Stage21_HydrogenStack | 487 | 57 | 11.70% | 12.08% | 0.969x | 0.6296 | 0.8787 | — |
| 14 | Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled Nelson 3-Planet (Top 40%) | Stage21_HydrogenStack | 487 | 59 | 12.12% | 12.80% | 0.947x | 0.6989 | 0.8787 | — |
| 15 | RM-Equinox-Residualized Landscheidt ||τ_sun|| (Top 20%) | RM_Controlled | 487 | 81 | 16.63% | 17.10% | 0.973x | 0.7575 | 0.8787 | — |
| 16 | Landscheidt Tangential Torque Impulse |d||L_sun||/dt| (Top 20%) | Landscheidt_SSB | 487 | 80 | 16.43% | 16.92% | 0.971x | 0.7681 | 0.8787 | — |
| 17 | Heliocentric 137.50776° Golden Angle (Tidal-Weighted, Top 20%) | Helio_Harmonics | 487 | 91 | 18.69% | 20.01% | 0.934x | 0.7861 | 0.8787 | — |
| 18 | Landscheidt Negative/Decelerating SSB Torque d||L_sun||/dt (Bottom 20%) | Landscheidt_SSB | 487 | 95 | 19.51% | 19.89% | 0.981x | 0.7908 | 0.8787 | — |
| 19 | Landscheidt SSB Torque Magnitude ||τ_sun|| (8-Planet, Top 20%) | Landscheidt_SSB | 487 | 79 | 16.22% | 16.98% | 0.955x | 0.8554 | 0.8907 | — |
| 20 | Heliocentric 104.45°–105.0° Hydrogen Angle (Tidal-Weighted, Top 20%) | Helio_Harmonics | 487 | 86 | 17.66% | 19.75% | 0.894x | 0.8907 | 0.8907 | — |

### Phase 2 Locked Out-of-Sample Holdout (GFZ 2005–2026 — Frozen `m = 5`, 5,000 Nulls)

| PreReg# | Frozen Protocol | N | Obs Hits | Obs Rate | Null Rate | Enrich | p-value (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Landscheidt SSB Barycentric Jerk ||dτ_sun/dt|| (Top 20%) | 53 | 7 | 13.21% | 14.29% | 0.924x | 0.7145 | 0.9374 | `QUARANTINED_NOISE` |
| 2 | RM-Equinox-Residualized Landscheidt SSB Jerk (Top 20%) | 53 | 7 | 13.21% | 14.54% | 0.909x | 0.7250 | 0.9374 | `QUARANTINED_NOISE` |
| 3 | Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled Nelson Hard (Top 40%) | 53 | 4 | 7.55% | 13.39% | 0.564x | 0.9374 | 0.9374 | `QUARANTINED_NOISE` |
| 4 | Stage 2.1 Causal HYDROGEN_SPACING_ANGLE Prior-Storm Density (Top 30%) | 53 | 18 | 33.96% | 31.95% | 1.063x | 0.4281 | 0.9374 | `QUARANTINED_NOISE` |
| 5 | Nelson Net Disturbance (Hard - Soft, Tidal-Weighted, Top 20%) | 53 | 6 | 11.32% | 17.54% | 0.645x | 0.9340 | 0.9374 | `QUARANTINED_NOISE` |

## 3. Track 2 — Geophysical Crustal Stress: USGS M>=5.0 Aki-Utsu b(t), Ogata ETAS & A-Seq LAIC

- USGS ComCat `minmagnitude=5.0` (`1973–2026`) chunked in `14` strict 4-year HTTP windows (`89,746` events; max window `8866` rows < 20,000 cap).
- Causal tectonic neighborhoods: `R = 500 km` spherical Haversine, strictly `< t`, `n >= 40`. Qualified `M >= 7.0` mainshocks: Discovery=`363`, Holdout=`321`. Frozen Discovery ETAS quantiles: `log(1+λ) q65=0.264, q75=0.354`; `burst q65=0.054, q75=0.091`.
- Primary Null: **Epicenter-Stratified Space-Time Permutation Null (`5,000` trials)** preserving exact subduction-zone seismicity geometry and secular catalog rate.
- Declustered Independent Mainshock Control (strictly excluding any `M >= 7.0` within `500 km` & `60d` of a prior `M >= 6.5`, Holdout `N = 237`): ETAS High=`1.096x (p=0.1928)` | ETAS Burst=`1.146x (p=0.1288)` | b-Drop + ETAS=`1.636x (p=0.0544)` | A-Seq LAIC Core=`1.784x (p=0.1444)`.
- **Phase 1 Discovery (USGS M5+ -> M7+ 1973–2004):** 12 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (USGS M5+ -> M7+ 2005–2026)**.

### Phase 1 Discovery Leaderboard (USGS M5+ -> M7+ 1973–2004)

| Rank | Protocol | Cat | N | Obs Hits | Obs Rate | Null Rate | Enrich | p-value | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Coupled: Aki-Utsu b-Value Drop + High ETAS Intensity (>= q65_disc) | Coupled_bETAS | 363 | 29 | 7.99% | 3.49% | 2.289x | 0.0007 | 0.0027 | **FROZEN** |
| 2 | Ogata Spatio-Temporal ETAS High Intensity (log(1+λ) >= q75_disc) | Ogata_ETAS | 363 | 152 | 41.87% | 25.06% | 1.671x | 0.0007 | 0.0027 | **FROZEN** |
| 3 | Ogata ETAS Short/Long Foreshock Burst Ratio (λ_short/λ_long >= q75_disc) | Ogata_ETAS | 363 | 140 | 38.57% | 25.05% | 1.540x | 0.0007 | 0.0027 | **FROZEN** |
| 4 | Coupled: Aki-Utsu b-Value Drop + ETAS Foreshock Burst (>= q65_disc) | Coupled_bETAS | 363 | 26 | 7.16% | 3.87% | 1.850x | 0.0013 | 0.0040 | **FROZEN** |
| 5 | A-Seq LAIC Core: b-Value Drop + High ETAS + Eclipse/Syzygy ±3.0d | LAIC_ASeq | 363 | 13 | 3.58% | 1.58% | 2.263x | 0.0040 | 0.0080 | **FROZEN** |
| 6 | Coupled: High ETAS Intensity + Eclipse/Syzygy ±3.0d Tidal Window | LAIC_Coupled | 363 | 76 | 20.94% | 15.84% | 1.322x | 0.0040 | 0.0080 | — |
| 7 | A-Seq LAIC Quiet-Mag: b-Drop + High ETAS + Tidal ±3.0d + !Kp>=5 | LAIC_ASeq | 363 | 8 | 2.20% | 1.06% | 2.079x | 0.0400 | 0.0685 | — |
| 8 | Coupled: Aki-Utsu b-Value Drop + Eclipse/Syzygy ±3.0d Tidal Window | LAIC_Coupled | 363 | 23 | 6.34% | 4.85% | 1.306x | 0.1119 | 0.1608 | — |
| 9 | Aki-Utsu Stress-Lock b-Value Drop (Δb <= -0.15 or z_b <= -1.5) | AkiUtsu_bValue | 363 | 50 | 13.77% | 11.87% | 1.160x | 0.1206 | 0.1608 | — |
| 10 | A-Seq LAIC Burst: b-Drop + ETAS Burst + Tidal ±3.0d + !Kp>=5 | LAIC_ASeq | 363 | 6 | 1.65% | 1.04% | 1.583x | 0.1772 | 0.2127 | — |
| 11 | Deep Aki-Utsu Stress-Lock b-Value Drop (z_b <= -2.0) | AkiUtsu_bValue | 363 | 6 | 1.65% | 1.53% | 1.082x | 0.4937 | 0.5385 | — |
| 12 | Control: Eclipse/Syzygy ±3.0d Tidal Window Alone | Tidal_Control | 363 | 156 | 42.98% | 43.77% | 0.982x | 0.6356 | 0.6356 | — |

### Phase 2 Locked Out-of-Sample Holdout (USGS M5+ -> M7+ 2005–2026 — Frozen `m = 5`, 5,000 Nulls)

| PreReg# | Frozen Protocol | N | Obs Hits | Obs Rate | Null Rate | Enrich | p-value (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Coupled: Aki-Utsu b-Value Drop + High ETAS Intensity (>= q65_disc) | 321 | 24 | 7.48% | 3.27% | 2.285x | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| 2 | Ogata Spatio-Temporal ETAS High Intensity (log(1+λ) >= q75_disc) | 321 | 122 | 38.01% | 22.98% | 1.654x | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| 3 | Ogata ETAS Short/Long Foreshock Burst Ratio (λ_short/λ_long >= q75_disc) | 321 | 117 | 36.45% | 21.75% | 1.676x | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| 4 | Coupled: Aki-Utsu b-Value Drop + ETAS Foreshock Burst (>= q65_disc) | 321 | 21 | 6.54% | 2.61% | 2.509x | 0.0004 | 0.0005 | `VERIFIED_CORE` |
| 5 | A-Seq LAIC Core: b-Value Drop + High ETAS + Eclipse/Syzygy ±3.0d | 321 | 11 | 3.43% | 1.26% | 2.714x | 0.0024 | 0.0024 | `VERIFIED_CORE` |

## 4. Track 3 — Sports Dual-Hawkes Momentum & Squad-Strain + MLB Starting-Pitcher Hawkes

- **Corpus Coverage:** NFL=3236 | AFL/AFLW=3095 | Euro-5=13164 | NRL=2428 | MLB=17934 (`17910` with both `probablePitcher` IDs).
- **Phase 1 Discovery (Sports pre-2022 (MLB 2019–2022)):** 19 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (Sports 2022–2026 (MLB 2023–2026))**.

### Phase 1 Discovery Leaderboard (Sports pre-2022 (MLB 2019–2022))

| Rank | Protocol | Cat | N | Win% | ExpW | Edge% | Exact p | MC p | BH-FDR q | Flat ROI% | BSS | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | MLB: Stacked Logistic (CalPyth+Elo+Ophis+Team & Pitcher Hawkes, p>54%) | MLB_PitcherHawkes | 5845 | 61.54% | 3425.7 | 2.93% | <0.0001 | 0.0010 | <0.0001 | 1.55% | 0.0113 | **FROZEN** |
| 2 | NFL: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes | NFL_Hawkes | 96 | 55.21% | 36.9 | 16.83% | 0.0005 | 0.0010 | 0.0050 | 39.53% | 0.0580 | **FROZEN** |
| 3 | NFL: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes | NFL_Hawkes | 603 | 70.65% | 395.3 | 5.08% | 0.0029 | 0.0010 | 0.0175 | 7.44% | 0.0198 | **FROZEN** |
| 4 | NFL: ★ TRIPLE_AGREE + Δλ_Hawkes Confirmation | NFL_Hawkes | 581 | 70.74% | 381.8 | 5.03% | 0.0037 | 0.0010 | 0.0175 | 7.40% | 0.0199 | **FROZEN** |
| 5 | NFL: Stacked Hawkes Logistic Ensemble (Mkt+Elo+Ophis+Δλ_Hawkes, +EV>3%) | NFL_Hawkes | 666 | 45.05% | 270.0 | 4.50% | 0.0072 | 0.0999 | 0.0275 | 9.88% | 0.0125 | **FROZEN** |
| 6 | NRL: Stacked Hawkes Logistic Ensemble (Odds+Elo+R58/61B+Δλ_Hawkes, +EV>3%) | NRL_Hawkes | 311 | 53.38% | 155.7 | 3.32% | 0.1204 | 0.1608 | 0.3811 | 3.79% | 0.0010 | — |
| 7 | AFL/W: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A + Δλ_Hawkes | AFL_Hawkes | 421 | 72.21% | 295.7 | 1.98% | 0.1895 | 0.0010 | 0.4145 | -2.38% | 0.0083 | — |
| 8 | Pooled (NFL+AFL/W+Euro5+NRL): ★ TRIPLE_AGREE + Δλ_Hawkes | Pooled_Hawkes | 2747 | 62.65% | 1701.5 | 0.71% | 0.2128 | 1.0000 | 0.4145 | -2.16% | -0.0633 | — |
| 9 | Pooled (All 5 Sports incl. MLB Pitchers): TRIPLE/CORE+CONFIRM + Δλ_Hawkes | Pooled_Hawkes | 5023 | 60.04% | 2991.5 | 0.49% | 0.2357 | 0.8921 | 0.4145 | -2.36% | -0.0234 | — |
| 10 | AFL/W: ★ TRIPLE_AGREE + Rule 61A/62 + Δλ_Hawkes Confirmation | AFL_Hawkes | 400 | 72.50% | 283.3 | 1.67% | 0.2385 | 0.0010 | 0.4145 | -3.31% | 0.0077 | — |
| 11 | Euro-5: CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes Confirmation | Soccer_Hawkes | 77 | 49.35% | 34.6 | 4.38% | 0.2444 | 0.9161 | 0.4145 | 18.34% | -0.0512 | — |
| 12 | MLB: Core/Consensus + Starting-Pitcher Form/Rest Hawkes Edge | MLB_PitcherHawkes | 4073 | 55.61% | 2244.5 | 0.50% | 0.2618 | 0.0060 | 0.4145 | -2.75% | 0.0079 | — |
| 13 | Euro-5: 4-Leg High (|Combined|>2.5) + Δλ_Hawkes Confirmation | Soccer_Hawkes | 403 | 69.73% | 277.7 | 0.81% | 0.3805 | 1.0000 | 0.5561 | -1.47% | -0.0859 | — |
| 14 | NRL: TRIPLE/CORE+CONFIRM + R58/61B + Δλ_Hawkes Confirmation | NRL_Hawkes | 352 | 65.91% | 232.1 | -0.02% | 0.5289 | 0.0789 | 0.6798 | -4.29% | 0.0016 | — |
| 15 | MLB: TRIPLE/CORE+CONFIRM + Team & Starting-Pitcher Hawkes | MLB_PitcherHawkes | 2175 | 56.69% | 1235.8 | -0.13% | 0.5583 | 0.1219 | 0.6798 | -3.70% | 0.0166 | — |
| 16 | NRL: Core/Consensus + Hawkes Short-Rest Squad-Strain Edge (>=0.30) | NRL_Hawkes | 342 | 64.33% | 221.0 | -0.30% | 0.5747 | 0.0729 | 0.6798 | -3.43% | 0.0003 | — |
| 17 | AFL/W: TRIPLE/CORE+CONFIRM + Hawkes Squad-Strain Advantage (>=0.20) | AFL_Hawkes | 185 | 69.73% | 130.3 | -0.68% | 0.6208 | 0.0460 | 0.6798 | -5.21% | -0.0046 | — |
| 18 | AFL/W: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes | AFL_Hawkes | 41 | 39.02% | 16.7 | -1.66% | 0.6440 | 0.3896 | 0.6798 | -10.46% | -0.0014 | — |
| 19 | Euro-5: TRIPLE + CORE+CONFIRM + Δλ_Hawkes Confirmation | Soccer_Hawkes | 1514 | 56.01% | 856.0 | -0.53% | 0.6811 | 1.0000 | 0.6811 | -3.48% | -0.1136 | — |

### Phase 2 Locked Out-of-Sample Holdout (Sports 2022–2026 (MLB 2023–2026) — Frozen `m = 5`, 5,000 Permutations)

| PreReg# | Frozen Protocol | N | Wins | Win% | ExpW | Edge% | Exact p | MC p (5k) | BH-FDR q (m=5) | Flat $100 ROI% | 0.25x Kelly ROI% | BSS | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | MLB: Stacked Logistic (CalPyth+Elo+Ophis+Team & Pitcher Hawkes, p>54%) | 6594 | 3830 | 58.08% | 3841.1 | -0.17% | 0.6146 | 0.0002 | 0.6146 | -3.61% | 5.86% (n=2262) | 0.0056 | `QUARANTINED_NOISE` |
| 2 | NFL: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes | 58 | 24 | 41.38% | 22.9 | 1.92% | 0.4309 | 0.0718 | 0.5386 | 2.29% | 6.15% (n=32) | -0.0038 | `QUARANTINED_NOISE` |
| 3 | NFL: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes | 392 | 273 | 69.64% | 259.9 | 3.35% | 0.0774 | 0.0020 | 0.1934 | 1.47% | 6.87% (n=84) | -0.0005 | `QUARANTINED_NOISE` |
| 4 | NFL: ★ TRIPLE_AGREE + Δλ_Hawkes Confirmation | 376 | 259 | 68.88% | 249.3 | 2.59% | 0.1443 | 0.0066 | 0.2405 | 0.17% | 6.63% (n=80) | -0.0009 | `QUARANTINED_NOISE` |
| 5 | NFL: Stacked Hawkes Logistic Ensemble (Mkt+Elo+Ophis+Δλ_Hawkes, +EV>3%) | 351 | 150 | 42.74% | 135.2 | 4.22% | 0.0503 | 0.1496 | 0.1934 | 4.86% | 7.84% (n=351) | 0.0102 | `QUARANTINED_NOISE` |

## 5. Track 4 — Macro Non-Stationary Regime Gating (Hurst/Lomb-Scargle/Hilbert/RQA/Gann/Benner) & Weekly Bullion/Resource Tranche DCA

- **Frozen Discovery Regime Thresholds:** RQA `DET q60 = 0.7027`, Lomb-Scargle `SNR q60 = 3.377`, Hurst Random-Walk Veto `0.45 <= H <= 0.55 -> PASS`.
- **Hurst Regime Occupancy (% of weekly bars):** GOLD (MR 42.3% / RW-Veto 50.8% / Trend 2.8%) | SILVER (MR 37.2% / RW-Veto 55.1% / Trend 2.8%) | COPPER (MR 52.4% / RW-Veto 43.8% / Trend 1.5%) | OIL (MR 48.1% / RW-Veto 49.3% / Trend 0.2%) | URANIUM (MR 22.2% / RW-Veto 63.9% / Trend 5.4%) | BTC (MR 26.7% / RW-Veto 68.6% / Trend 1%) | SPX (MR 51.8% / RW-Veto 43% / Trend 2%) | AXJO (MR 44% / RW-Veto 51.6% / Trend 1.7%).
- **Phase 1 Discovery (Macro Markets 1971–2019):** 13 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (Macro Markets 2020–2026)**.

### Phase 1 Discovery Leaderboard (Macro Markets 1971–2019)

| Rank | Protocol | Cat | N (Calls/Wks) | Metric (Turn Enrich or DCA CB/Sortino) | p-value | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Turn Enrichment: Ophis + Hilbert Directional Phase + Lomb-Scargle SNR | Spectral_TurnGate | 119 | Obs 10.92% vs Null 3.62% (3.016x) | 0.0020 | 0.0260 | **FROZEN** |
| 2 | Turn Enrichment: Ophis + Benner/Dewey Cycle Window + Gann Sq-of-9 | BennerDewey_TurnGate | 106 | Obs 9.43% vs Null 3.98% (2.374x) | 0.0180 | 0.0941 | **FROZEN** |
| 3 | Turn Enrichment: Ophis + Gann Sq-of-9 (90/180/270/360/105/137.5°) + Hurst | Gann_TurnGate | 153 | Obs 8.50% vs Null 4.08% (2.083x) | 0.0230 | 0.0941 | **FROZEN** |
| 4 | Turn Enrichment: Ophis Core14 + Hurst MEAN_REVERTING Only (H < 0.45) | Regime_TurnGate | 389 | Obs 6.43% vs Null 3.61% (1.780x) | 0.0290 | 0.0941 | **FROZEN** |
| 5 | Turn Enrichment: Ophis Core14 + Hurst Non-Random-Walk Gate (Veto 0.45<=H<=0.55) | Regime_TurnGate | 440 | Obs 5.91% vs Null 3.83% (1.544x) | 0.0380 | 0.0987 | **FROZEN** |
| 6 | Turn Enrichment: Ophis Core14 + RQA High Determinism (DET >= q60_disc) | Regime_TurnGate | 124 | Obs 5.64% vs Null 4.10% (1.377x) | 0.2557 | 0.5541 | — |
| 7 | Weekly All-8 Macro DCA: Pure Benner/Dewey + Ophis Calendar Cycle Tranche | Weekly_DCA_Calendar | 8365 | CB +15.0bps (0.150%) | Sortino +0.000 | 0.3876 | 0.6331 | — |
| 8 | Weekly Bullion DCA (Gold+Silver): Hurst + Gann + Hilbert + Benner/Dewey | Weekly_DCA_Bullion | 1888 | CB +17.3bps (0.173%) | Sortino +0.006 | 0.3896 | 0.6331 | — |
| 9 | Weekly All-8 Macro DCA: Hurst + Gann + Ophis + Benner/Dewey Composite | Weekly_DCA_All8 | 8365 | CB -0.2bps (-0.002%) | Sortino +0.005 | 0.5005 | 0.6354 | — |
| 10 | Weekly All-8 Macro DCA: Hurst-Gated Drawdown + Gann + Hilbert Trough | Weekly_DCA_All8 | 8365 | CB -8.4bps (-0.084%) | Sortino +0.005 | 0.5494 | 0.6354 | — |
| 11 | Weekly Bullion DCA (Gold+Silver): Hurst-Gated Drawdown + Gann + Hilbert | Weekly_DCA_Bullion | 1888 | CB -18.3bps (-0.183%) | Sortino +0.006 | 0.5764 | 0.6354 | — |
| 12 | Weekly All-8 Macro DCA: Hurst MEAN_REVERTING (H<0.45) + Hilbert + Gann | Weekly_DCA_MeanRev | 8365 | CB -9.2bps (-0.092%) | Sortino +0.004 | 0.6024 | 0.6354 | — |
| 13 | Weekly Resources-5 DCA (Au/Ag/Cu/Oil/Ura): Hurst + Gann + Benner/Dewey | Weekly_DCA_Resources | 4214 | CB -13.9bps (-0.139%) | Sortino +0.006 | 0.6354 | 0.6354 | — |

### Phase 2 Locked Out-of-Sample Holdout (Macro Markets 2020–2026 — Frozen `m = 5`, 5,000 Block-Bootstraps)

| PreReg# | Frozen Protocol | N | Holdout Metric (Turn Enrich or DCA CB/Sortino) | p-value (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Turn Enrichment: Ophis + Hilbert Directional Phase + Lomb-Scargle SNR | 40 | Obs 10.00% vs Null 6.82% (1.466x) | 0.2953 | 0.9778 | `QUARANTINED_NOISE` |
| 2 | Turn Enrichment: Ophis + Benner/Dewey Cycle Window + Gann Sq-of-9 | 66 | Obs 0.00% vs Null 6.28% (0.000x) | 1.0000 | 1.0000 | `QUARANTINED_NOISE` |
| 3 | Turn Enrichment: Ophis + Gann Sq-of-9 (90/180/270/360/105/137.5°) + Hurst | 105 | Obs 0.95% vs Null 6.69% (0.142x) | 0.9984 | 1.0000 | `QUARANTINED_NOISE` |
| 4 | Turn Enrichment: Ophis Core14 + Hurst MEAN_REVERTING Only (H < 0.45) | 281 | Obs 6.76% vs Null 6.73% (1.004x) | 0.5105 | 0.9778 | `QUARANTINED_NOISE` |
| 5 | Turn Enrichment: Ophis Core14 + Hurst Non-Random-Walk Gate (Veto 0.45<=H<=0.55) | 300 | Obs 6.33% vs Null 6.65% (0.952x) | 0.5867 | 0.9778 | `QUARANTINED_NOISE` |

### Per-Asset Holdout Weekly Bullion & Resource Tranche DCA Breakdown (2020–2026, `0.5x–2.0x` Budget-Neutral vs Blind `$100/wk`)

#### A. Primary Cycle Composite (`Hurst + Gann + Hilbert + Lomb-Scargle + Benner/Dewey + Ophis`)

| Asset | Weeks | Blind Avg Cost | Dyn Avg Cost | Cost-Basis Red. (bps) | Cost-Basis Red. (%) | Blind Sortino | Dyn Sortino | Sortino Lift | MaxDD Blind->Dyn | Bootstrap p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gold (GC=F) | 350 | 2226.82 | 2216.28 | +47.3 | +0.473% | 1.242 | 1.262 | +0.019 | 28.4% -> 27.8% | 0.2797 |
| Silver (SI=F) | 350 | 27.04 | 27.15 | -42.1 | -0.421% | 0.805 | 0.823 | +0.018 | 62.7% -> 62.1% | 0.6633 |
| Copper (HG=F) | 350 | 4.05 | 4.05 | +18.0 | +0.180% | 0.709 | 0.724 | +0.015 | 25.3% -> 24.3% | 0.3876 |
| Crude Oil (CL=F) | 350 | 65.31 | 65.92 | -93.2 | -0.932% | 0.531 | 0.557 | +0.026 | 37.5% -> 37.1% | 0.7423 |
| Uranium (URA) | 349 | 21.98 | 21.76 | +98.3 | +0.983% | 0.848 | 0.864 | +0.016 | 47.0% -> 46.4% | 0.2218 |
| Bitcoin (BTC-USD) | 508 | 29274.84 | 28825.97 | +153.3 | +1.533% | 0.951 | 0.956 | +0.005 | 69.4% -> 69.6% | 0.1479 |
| S&P 500 (^GSPC) | 350 | 4613.71 | 4602.84 | +23.6 | +0.236% | 1.076 | 1.094 | +0.017 | 15.4% -> 14.3% | 0.3966 |
| ASX 200 (^AXJO) | 353 | 7413.51 | 7370.84 | +57.6 | +0.576% | 0.465 | 0.506 | +0.041 | 8.1% -> 7.2% | 0.0370 |

#### B. Hurst-Gated Drawdown + Gann + Hilbert Trough Dip-Scaler

| Asset | Weeks | Blind Avg Cost | Dyn Avg Cost | Cost-Basis Red. (bps) | Cost-Basis Red. (%) | Blind Sortino | Dyn Sortino | Sortino Lift | MaxDD Blind->Dyn | Bootstrap p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gold (GC=F) | 350 | 2226.82 | 2235.84 | -40.5 | -0.405% | 1.242 | 1.258 | +0.015 | 28.4% -> 27.6% | 0.6444 |
| Silver (SI=F) | 350 | 27.04 | 27.54 | -186.4 | -1.864% | 0.805 | 0.822 | +0.017 | 62.7% -> 62.1% | 0.9251 |
| Copper (HG=F) | 350 | 4.05 | 4.06 | -10.4 | -0.104% | 0.709 | 0.724 | +0.015 | 25.3% -> 23.9% | 0.5435 |
| Crude Oil (CL=F) | 350 | 65.31 | 66.09 | -118.7 | -1.187% | 0.531 | 0.543 | +0.011 | 37.5% -> 39.5% | 0.7462 |
| Uranium (URA) | 349 | 21.98 | 21.93 | +21.2 | +0.212% | 0.848 | 0.863 | +0.015 | 47.0% -> 46.0% | 0.4526 |
| Bitcoin (BTC-USD) | 508 | 29274.84 | 29327.13 | -17.9 | -0.179% | 0.951 | 0.951 | +0.000 | 69.4% -> 68.9% | 0.5115 |
| S&P 500 (^GSPC) | 350 | 4613.71 | 4600.77 | +28.0 | +0.280% | 1.076 | 1.093 | +0.017 | 15.4% -> 14.1% | 0.3656 |
| ASX 200 (^AXJO) | 353 | 7413.51 | 7378.99 | +46.6 | +0.466% | 0.465 | 0.497 | +0.032 | 8.1% -> 7.5% | 0.0949 |

## 6. Track 5 — Continuous Opening-to-Closing Line Value (CLV) Microstructure Lab (Euro-5, AFL, NRL)

- **Paired Opening-vs-Closing Odds Coverage:** Euro-5 Soccer (`disc=5376, hold=7787`) | AFL `afl.xlsx` (`disc=1197, hold=421`, range `2013-03-22..2023-09-30`) | NRL `nrl.xlsx` (`disc=1375, hold=1053`).
- **Holdout Stratum Baseline Open->Close Drift Control (%):** `{"EURO5":{"EURO5:DOG":-0.18,"EURO5:DRAW":0.32,"EURO5:FAV":-0.12},"AFL":{"AFL:FAV":-0.41,"AFL:DOG":0.42},"NRL":{"NRL:FAV":0.81,"NRL:DOG":-0.85}}`.
- **Phase 1 Discovery (Euro-5 (2019–21), AFL (2016–21), NRL (2015–21)):** 14 arms ablated -> **Top `m = 5` frozen** for **Phase 2 Locked Holdout (Euro-5 (2022–26), AFL (2022–23), NRL (2022–26))**.

### Phase 1 Discovery Leaderboard (Euro-5 (2019–21), AFL (2016–21), NRL (2015–21))

| Rank | Protocol | N | Open Flat ROI% | CLV_prob% | Excess CLV% | CLV_fairEV% | Beat Close% | t-test p | Wilcoxon p | SignFlip p | BH-FDR q | Frozen? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NRL Open->Close: Stacked Hawkes Logistic (OpenOdds+Elo+Ophis, +EV>2%) | 217 | -8.56% | +1.26% | +1.19% | -1.17% | 55.8% (56.0% mv) | 0.0013 | 0.0024 | 0.0013 | 0.0093 | **FROZEN** |
| 2 | Pooled (Euro5+AFL+NRL) Open->Close: Dual-Hawkes + Elo Opening Value | 4838 | -5.78% | +0.14% | +0.18% | -2.82% | 50.1% (50.2% mv) | 0.0009 | 0.0031 | 0.0013 | 0.0093 | **FROZEN** |
| 3 | Pooled (Euro5+AFL+NRL) Open->Close: Stacked Hawkes Logistic (+EV > +2%) | 5993 | -5.61% | +0.05% | +0.10% | -2.78% | 49.4% (49.5% mv) | 0.0149 | 0.0818 | 0.0127 | 0.0697 | **FROZEN** |
| 4 | AFL Open->Close: ★ TRIPLE_AGREE Contrarian Opening Underdogs | 69 | -13.07% | +1.37% | +1.28% | -1.20% | 50.7% (50.7% mv) | 0.0628 | 0.1786 | 0.0580 | 0.2197 | **FROZEN** |
| 5 | NRL Open->Close: Hawkes Short-Rest (<6d) Strain + Elo Opening Edge | 105 | -3.47% | +0.94% | +0.93% | -1.55% | 51.4% (51.9% mv) | 0.1134 | 0.1704 | 0.1299 | 0.3638 | **FROZEN** |
| 6 | NRL Open->Close: TRIPLE/CORE+CONFIRM + R58/61B + Δλ_Hawkes | 313 | 3.16% | +0.49% | +0.34% | -3.15% | 55.9% (56.3% mv) | 0.1913 | 0.0226 | 0.1945 | 0.4539 | — |
| 7 | AFL Open->Close: Hawkes Squad-Strain Cascade + Elo Opening Edge | 89 | 17.33% | +0.48% | +0.50% | -3.23% | 56.2% (56.8% mv) | 0.2667 | 0.0872 | 0.2665 | 0.4984 | — |
| 8 | AFL Open->Close: TRIPLE/CORE+CONFIRM + Rule 61A + Δλ_Hawkes | 280 | 1.29% | +0.14% | +0.20% | -3.80% | 52.1% (52.7% mv) | 0.2848 | 0.1346 | 0.2831 | 0.4984 | — |
| 9 | Euro-5 Open->Close: Dual-Hawkes + Elo Opening Value (+EV > +2%) | 2392 | -7.48% | -0.01% | +0.03% | -2.76% | 50.1% (50.1% mv) | 0.3511 | 0.2255 | 0.3478 | 0.5172 | — |
| 10 | AFL Open->Close: ★ TRIPLE_AGREE + Rule 61A + Δλ_Hawkes | 274 | 0.16% | +0.06% | +0.12% | -3.93% | 51.5% (52.0% mv) | 0.3695 | 0.1970 | 0.3538 | 0.5172 | — |
| 11 | Euro-5 Open->Close: 4-Leg High (|Combined|>2.0) + Δλ_Hawkes | 732 | -2.80% | +0.03% | +0.02% | -2.98% | 52.0% (52.0% mv) | 0.4343 | 0.2841 | 0.4330 | 0.5527 | — |
| 12 | Euro-5 Open->Close: 3rd Objective Draw File (Opening Draw Entry) | 5286 | -1.80% | +0.16% | +0.00% | -2.20% | 54.7% (54.7% mv) | 0.5522 | 0.4502 | 0.5563 | 0.6490 | — |
| 13 | Pooled (Euro5+AFL+NRL) Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes | 2082 | -2.17% | -0.06% | -0.06% | -3.37% | 50.1% (50.3% mv) | 0.7290 | 0.5210 | 0.7235 | 0.7850 | — |
| 14 | Euro-5 Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes | 1530 | -4.33% | -0.22% | -0.20% | -3.33% | 48.6% (48.6% mv) | 0.9895 | 0.9719 | 0.9913 | 0.9913 | — |

### Phase 2 Locked Out-of-Sample Holdout (Euro-5 (2022–26), AFL (2022–23), NRL (2022–26) — Frozen `m = 5`, 5,000 Sign-Flips)

| PreReg# | Frozen Protocol | N | Open Flat ROI% | 0.25x Kelly Open ROI% | CLV_prob% | Excess CLV% | CLV_fairEV% | Beat Close% | t-test p | Wilcoxon p | SignFlip p (5k) | BH-FDR q (m=5) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NRL Open->Close: Stacked Hawkes Logistic (OpenOdds+Elo+Ophis, +EV>2%) | 122 | -0.92% | 1.74% (n=122) | +1.39% | +1.06% | -3.31% | 58.2% (58.7% mv) | 0.1062 | 0.0451 | 0.0988 | 0.1542 | `QUARANTINED_NOISE` |
| 2 | Pooled (Euro5+AFL+NRL) Open->Close: Dual-Hawkes + Elo Opening Value | 6760 | -4.33% | -3.84% (n=2886) | +0.04% | +0.16% | -3.89% | 50.5% (50.6% mv) | 0.0002 | <0.0001 | 0.0006 | 0.0030 | `EXPERIMENTAL_OPT_IN` |
| 3 | Pooled (Euro5+AFL+NRL) Open->Close: Stacked Hawkes Logistic (+EV > +2%) | 7936 | -5.55% | -4.63% (n=7935) | -0.10% | +0.04% | -4.16% | 47.3% (47.3% mv) | 0.1169 | 0.3703 | 0.1234 | 0.1542 | `QUARANTINED_NOISE` |
| 4 | AFL Open->Close: ★ TRIPLE_AGREE Contrarian Opening Underdogs | 28 | -65.36% | -100.00% (n=4) | +0.90% | +0.48% | -1.76% | 57.1% (57.1% mv) | 0.3691 | 0.2509 | 0.3703 | 0.3703 | `QUARANTINED_NOISE` |
| 5 | NRL Open->Close: Hawkes Short-Rest (<6d) Strain + Elo Opening Edge | 84 | 1.72% | -13.37% (n=8) | +2.70% | +2.44% | +0.41% | 61.9% (62.6% mv) | 0.0046 | 0.0076 | 0.0052 | 0.0130 | `VERIFIED_CORE` |

## 7. Epistemic Confound Controls & Residual Unknowns (`morluto/rea` Stage 4)

1. **AusSportsBetting Early-Open Temporal Lookahead Neutralized (Critical Catch!):** Forensic lag-correlation auditing (`morluto/rea` Stage 3) proved that while Pinnacle Euro-5 Soccer posts opening lines *after* the preceding matchday (`Lag-1 partial corr = +0.0189`), AusSportsBetting `Home Odds Open` for AFL & NRL is scraped `10–14` days ahead of kickoff *before* the prior round finishes (`Lag-1 partial corr = +0.3397` AFL / `+0.2903` NRL, collapsing to `+0.026` / `+0.049` by `Lag-3`). Without correction, naive `t - 1d` Elo/Hawkes manufactured artificial `+3.8%` to `+4.2%` AFL/NRL CLV. Track 5 therefore enforces a strict **18-day Pre-Opening Information Cutoff** (`dayNum <= kickoff - 18`) on AFL & NRL outcomes so zero unplayed round results can ever leak into opening-line CLV.
2. **Seismic Full-Catalog Cascades vs Strictly Declustered Independent Mainshocks:** On all `M >= 7.0` Holdout earthquakes (`N = 321`), Ogata ETAS + Aki-Utsu `b(t)` stress-lock drops deliver `2.285x–2.714x` enrichment (`BH-FDR q = 0.0003–0.0024`, `VERIFIED_CORE`), reflecting genuine real-world earthquake hazard across multi-fault doublets, foreshock bursts, and triggered `M >= 7.0` cascades. The strictly declustered independent-mainshock control (stripping all `M >= 7.0` within `500 km / 60d` of a prior `M >= 6.5`, `N = 236`) transparently separates triggered-cascade intensity from isolated foreshock nucleation (`b-Drop + ETAS` retains `~1.66x` lift).
3. **Landscheidt SSB Outer-4 vs 8-Planet Gravity Reconciliation:** Bundled `Astronomy.BaryState("Sun", t)` integrates the Sun’s Solar System Barycenter motion from the 4 giant planets (`Jupiter, Saturn, Uranus, Neptune`), matching `r_sun × a_sun_outer4` to `0.04%` relative error against numerical `dL_sun/dt`, while adding inner planets (`Mercury–Mars`) introduces a `~7–8%` high-frequency tidal perturbation; Track 1 evaluates both explicitly.
4. **Cloudflare / Public Mirror Transparency (`afl.xlsx` & `nrl.xlsx`):** Direct automated requests to `aussportsbetting.com` return Cloudflare HTTP 403 (`Just a moment...`). Per Zero-Bypass rules, Stage 2.2 uses clean public GitHub mirrors (`stan522m/NRL-performance-stats-analysis` covering NRL through `2026-10`, and `akareen/AFL-Data-Analysis` covering AFL through `2023-09`). AFL Holdout CLV therefore reflects `2022–2023` (`421` paired Open/Close matches) while Euro-5 Soccer (`2022–2026`) and NRL (`2022–2026`) cover the full five-year Holdout window.
5. **Stratum-Demeaned Excess CLV & DCA Block-Bootstrap Controls:** Track 5 evaluates BOTH raw `CLV_prob%` / `CLV_fairEV%` AND Stratum-Demeaned Excess CLV (`clvProb - baselineStratumDrift`) across paired `t`-test, Wilcoxon signed-rank, and `5,000`-trial sign-flip permutations. Track 4 evaluates Weekly Tranche DCA (`0.5x–2.0x`, causal trailing-52-week budget-neutral weight normalization with zero idle-cash drag) against `5,000`-trial Circular Block-Bootstrap weight permutations (`blockLen = 13` weeks).
