# O.L.I.V. Stage 2.3 — Final Cross-Stage 2.0×2.1×2.2 Market-Offset Elastic-Net Synthesis, 4-Way Line-Adjusted Totals/CLV & CSEP Molchan Calibration Report

> **Zero-Touch Upstream Isolation & Anti-Overfit Zero-Leakage Invariant:** Executed strictly inside `server/oliv/ophis/` and `server/oliv/backtest/` with ZERO edits to existing Stage 2.0–2.2 modules, `src/oliv/boot.js`, `server/oliv/cloudrunServer.mjs`, or live HUD UI. All standardization, dispersion (`σ_tot`, `σ_margin`), quantiles, and `L1/L2` Elastic-Net `(α, λ)` selection were fit strictly inside Phase 1 Discovery via **5-Fold Purged Expanding-Window Walk-Forward CV** (`embargo = 45d`), freezing at most `m <= 4` protocols per track (`m = 1` Master Elastic-Net per weekly sport) prior to a single untouched Holdout evaluation.

- **Generated:** 2026-12-15T08:29:11.114Z
- **Runtime Breakdown:** Total `155.91s` (Load: `20.38s` | Sports Extract: `57.06s` | Gap 1: `1.38s` | Gap 2 CLV: `16.97s` | Gap 3 Totals: `12.08s` | Gap 4 Seismic/Molchan/G2+: `22.96s` | Gap 5 Elastic-Net: `25.08s`)
- **Corpora Reused:** NFL `3236` games (dome imputed: `981`, default -110 juice: `1`) | AFL+AFLW `3095` games (`2240` paired XLSX) | Euro-5 Soccer `14595` matches (`13162` paired O/U 2.5 CLV) | NRL `2428` games | USGS M>=5.0 `89746` quakes (`743` M>=7.0) | GFZ Potsdam `34682` days (`G2+` onsets: `1205` Disc / `138` Hold) | **MLB:** `PERMANENTLY_LOCKED_NECROPOLIS`.

## 1. Executive Cross-Stage Promotion Summary (Stage 2.3 + Unified Manifest)

- **Stage 2.3 New Pre-Registered Arms:** `VERIFIED_CORE`: **10** | `EXPERIMENTAL_OPT_IN`: **3** | `QUARANTINED_NOISE / MARKET_PRIOR_DOMINANT`: **43**
- **Unified Stage 2.1–2.3 Production Manifest Totals:** `VERIFIED_CORE`: **16** | `EXPERIMENTAL_OPT_IN`: **4** | `QUARANTINED_NOISE`: **44**

| Stage | Track | Protocol | Holdout N | Metric Summary | p-value | BH-FDR q | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| STAGE_2_2 | USGS_M50_BVALUE_ETAS_LAIC | Coupled: Aki-Utsu b-Value Drop + High ETAS Intensity (>= q65_disc) | 321 | Obs 7.48% vs Null 3.27% (2.285x) | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| STAGE_2_2 | USGS_M50_BVALUE_ETAS_LAIC | Ogata Spatio-Temporal ETAS High Intensity (log(1+λ) >= q75_disc) | 321 | Obs 38.01% vs Null 22.98% (1.654x) | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| STAGE_2_2 | USGS_M50_BVALUE_ETAS_LAIC | Ogata ETAS Short/Long Foreshock Burst Ratio (λ_short/λ_long >= q75_disc) | 321 | Obs 36.45% vs Null 21.75% (1.676x) | 0.0002 | 0.0003 | `VERIFIED_CORE` |
| STAGE_2_2 | USGS_M50_BVALUE_ETAS_LAIC | Coupled: Aki-Utsu b-Value Drop + ETAS Foreshock Burst (>= q65_disc) | 321 | Obs 6.54% vs Null 2.61% (2.509x) | 0.0004 | 0.0005 | `VERIFIED_CORE` |
| STAGE_2_2 | USGS_M50_BVALUE_ETAS_LAIC | A-Seq LAIC Core: b-Value Drop + High ETAS + Eclipse/Syzygy ±3.0d | 321 | Obs 3.43% vs Null 1.26% (2.714x) | 0.0024 | 0.0024 | `VERIFIED_CORE` |
| STAGE_2_2 | SPORTS_OPENING_TO_CLOSING_CLV | NRL Open->Close: Hawkes Short-Rest (<6d) Strain + Elo Opening Edge | 84 | CLV +2.70% (Excess +2.44%, OpenROI 1.72%, Beat 62.6%) | 0.0052 | 0.0130 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP1_AFL_AFLW | AFL/W: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + Rule 61A + Δλ_Hawkes | 345 | Win 76.52% (Edge +5.68%, ROI +4.47%, 25-26 Edge +7.41%) | 0.0067 | 0.0268 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP1_AFL_AFLW | AFL/W: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A/62 + Δλ_Hawkes | 468 | Win 75.00% (Edge +4.03%, ROI +1.28%, 25-26 Edge +4.65%) | 0.0214 | 0.0285 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP1_AFL_AFLW | AFL/W: ★ TRIPLE_AGREE + Rule 61A/62 + Δλ_Hawkes | 443 | Win 75.40% (Edge +4.45%, ROI +1.85%, 25-26 Edge +5.46%) | 0.0146 | 0.0285 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP2_CLV_NRL | NRL Handicap Open->Close (Line-Adj): Short-Rest Strain + Elo Edge | 57 | CLV +4.08% (Excess +3.75%, FairEV +3.10%, OpenROI +10.39%, Beat 67.86%) | 0.0044 | 0.0059 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP2_CLV_NRL | NRL Handicap Open->Close (Line-Adj): TRIPLE/CORE+CONFIRM + Δλ_Hawkes | 122 | CLV +3.35% (Excess +2.70%, FairEV +1.75%, OpenROI -1.76%, Beat 64.35%) | 0.0008 | 0.0032 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP2_CLV_NRL | NRL ML Open->Close: Hawkes Short-Rest Strain + Elo Opening Edge | 58 | CLV +3.42% (Excess +3.26%, FairEV +2.65%, OpenROI +5.69%, Beat 63.16%) | 0.0044 | 0.0059 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP3_TOTALS_AFL | AFL Totals: Marvel Indoor Roof + Positive Scoring Pace -> OVER | 44 | Win 56.82% (Edge +6.79%, ROI +7.57%, TotCLV +3.01% (Ex +2.76%)) | 0.2269 | 0.0028 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP3_TOTALS_AFL | AFL Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER | 87 | Win 56.32% (Edge +6.29%, ROI +6.64%, TotCLV +1.30% (Ex +1.55%)) | 0.1429 | 0.0064 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP4_SPACE_WEATHER_G2 | GFZ G2+ (Kp>=6/Ap>=48): 27.2753d Bartels Coronal-Hole Recurrence (Top 20%) | 138 | Obs 16.67% vs Null 11.16% (1.493x) | 0.0242 | 0.0484 | `VERIFIED_CORE` |
| STAGE_2_3 | GAP4_SPACE_WEATHER_G2 | GFZ G2+ (Kp>=6/Ap>=48): Stacked 27.2753d Bartels + 105° Hydrogen (Top 20%) | 138 | Obs 21.01% vs Null 14.31% (1.469x) | 0.0146 | 0.0484 | `VERIFIED_CORE` |
| STAGE_2_2 | SPORTS_OPENING_TO_CLOSING_CLV | Pooled (Euro5+AFL+NRL) Open->Close: Dual-Hawkes + Elo Opening Value | 6760 | CLV +0.04% (Excess +0.16%, OpenROI -4.33%, Beat 50.6%) | 0.0006 | 0.0030 | `EXPERIMENTAL_OPT_IN` |
| STAGE_2_3 | GAP3_TOTALS_EURO5 | EURO5 Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER | 2195 | Win 51.66% (Edge -0.99%, ROI -5.77%, TotCLV +0.53% (Ex +0.23%)) | 0.8313 | 0.0016 | `EXPERIMENTAL_OPT_IN` |
| STAGE_2_3 | GAP3_TOTALS_NRL | NRL Totals: High Hawkes Scoring Pace (>=q70) -> OVER | 658 | Win 49.70% (Edge -0.87%, ROI -6.27%, TotCLV +1.11% (Ex +0.38%)) | 0.6858 | 0.0512 | `EXPERIMENTAL_OPT_IN` |
| STAGE_2_3 | GAP3_TOTALS_NRL | NRL Totals: High Hawkes Pace (>=q70) + High Ophis Energy (>=q65) -> OVER | 304 | Win 47.70% (Edge -2.90%, ROI -10.12%, TotCLV +1.67% (Ex +0.94%)) | 0.8573 | 0.0032 | `EXPERIMENTAL_OPT_IN` |

## 2. Gap 1 — Per-Sport Stratified Stage 2.1 Consensus × Stage 2.2 Dual-Hawkes (MLB Locked in Necropolis)

### NFL (NFL 2015–2021 -> NFL 2022–2026, Frozen `m = 4` + `2025–2026` Recent Split)

| PreReg# | Frozen Protocol | Disc Edge% | Hold N | Win% | Edge% | Exact p | MC p (5k) | BH-FDR q | Flat ROI% | 0.25x Kelly% | 25-26 N / Edge% / ROI% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NFL: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes | +16.83% | 58 | 41.38% | +1.92% | 0.4309 | 0.0850 | 0.4309 | +2.29% | +0.00% (EV>0) | 10 / +3.13% / +11.80% | `QUARANTINED_NOISE` |
| 2 | NFL: TRIPLE + CORE+CONFIRM (ECHO=Draw, Sun -1.5h) + Δλ_Hawkes | +5.08% | 392 | 69.64% | +3.35% | 0.0774 | 0.0020 | 0.2107 | +1.47% | +0.00% (EV>0) | 146 / +6.00% / +4.28% | `QUARANTINED_NOISE` |
| 3 | NFL: ★ TRIPLE_AGREE (Sun -1.5h) + Δλ_Hawkes | +5.03% | 376 | 68.88% | +2.59% | 0.1443 | 0.0074 | 0.2107 | +0.17% | +0.00% (EV>0) | 138 / +4.37% / +1.20% | `QUARANTINED_NOISE` |
| 4 | NFL: TRIPLE/CORE+CONFIRM + Rolling Elo Edge + Δλ_Hawkes | +5.87% | 207 | 65.70% | +3.47% | 0.1580 | 0.1136 | 0.2107 | +2.56% | +0.00% (EV>0) | 66 / +4.73% / +1.10% | `QUARANTINED_NOISE` |

### AFL_AFLW (AFL+AFLW 2016–2021 -> AFL+AFLW 2022–2026, Frozen `m = 4` + `2025–2026` Recent Split)

| PreReg# | Frozen Protocol | Disc Edge% | Hold N | Win% | Edge% | Exact p | MC p (5k) | BH-FDR q | Flat ROI% | 0.25x Kelly% | 25-26 N / Edge% / ROI% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | AFL/W: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + Rule 61A + Δλ_Hawkes | +3.31% | 345 | 76.52% | +5.68% | 0.0067 | 0.0002 | 0.0268 | +4.47% | +0.00% (EV>0) | 157 / +7.41% / +6.43% | `VERIFIED_CORE` |
| 2 | AFL/W: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A/62 + Δλ_Hawkes | +1.98% | 468 | 75.00% | +4.03% | 0.0214 | 0.0002 | 0.0285 | +1.28% | +0.00% (EV>0) | 197 / +4.65% / +1.71% | `VERIFIED_CORE` |
| 3 | AFL/W: ★ TRIPLE_AGREE + Rule 61A/62 + Δλ_Hawkes | +1.67% | 443 | 75.40% | +4.45% | 0.0146 | 0.0002 | 0.0285 | +1.85% | +0.00% (EV>0) | 189 / +5.46% / +2.83% | `VERIFIED_CORE` |
| 4 | AFL/W: ★ TRIPLE_AGREE + Indoor/Pre-2000 Heritage + Δλ_Hawkes | +0.49% | 383 | 74.67% | +3.41% | 0.0620 | 0.0002 | 0.0620 | +0.23% | +0.00% (EV>0) | 166 / +3.07% / -1.08% | `QUARANTINED_NOISE` |

- **AFL vs AFLW Transparency Audit (Read-Only Holdout Split):**
  - `#1 G1_AFL_TRIPLE_F8_R61A_HK`: **AFL-only** (Squiggle market) `N=237`, Win `72.57%` vs Exp `68.41%` (**`+4.16%`** edge, `p=0.0784`) | **AFLW-only** (Platt MOV-Elo) `N=108`, Win `85.19%` vs Exp `76.18%` (**`+9.01%`** edge, `p=0.0105`)
  - `#2 G1_AFL_ALIGNED_R61A_HK`: **AFL-only** (Squiggle market) `N=286`, Win `71.33%` vs Exp `67.88%` (**`+3.45%`** edge, `p=0.1013`) | **AFLW-only** (Platt MOV-Elo) `N=182`, Win `80.77%` vs Exp `75.81%` (**`+4.96%`** edge, `p=0.0562`)
  - `#3 G1_AFL_TRIPLE_R61A_HK`: **AFL-only** (Squiggle market) `N=277`, Win `72.20%` vs Exp `67.86%` (**`+4.34%`** edge, `p=0.0545`) | **AFLW-only** (Platt MOV-Elo) `N=166`, Win `80.72%` vs Exp `76.10%` (**`+4.62%`** edge, `p=0.0807`)
  - `#4 G1_AFL_HERITAGE_TRIPLE_HK`: **AFL-only** (Squiggle market) `N=226`, Win `70.80%` vs Exp `67.73%` (**`+3.06%`** edge, `p=0.1623`) | **AFLW-only** (Platt MOV-Elo) `N=157`, Win `80.25%` vs Exp `76.34%` (**`+3.92%`** edge, `p=0.1288`)

### EURO5 (Euro-5 Soccer 2018–2021 -> Euro-5 Soccer 2022–2026, Frozen `m = 4` + `2025–2026` Recent Split)

| PreReg# | Frozen Protocol | Disc Edge% | Hold N | Win% | Edge% | Exact p | MC p (5k) | BH-FDR q | Flat ROI% | 0.25x Kelly% | 25-26 N / Edge% / ROI% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Euro-5: 4-Leg High (|Combined|>2.5) + Δλ_Hawkes | +1.14% | 400 | 60.50% | -0.09% | 0.5380 | 0.0764 | 0.8869 | -4.16% | +0.00% (EV>0) | 122 / +2.75% / -2.06% | `QUARANTINED_NOISE` |
| 2 | Euro-5: CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes | +2.35% | 74 | 54.05% | +3.24% | 0.3187 | 0.2416 | 0.8869 | +0.92% | +0.00% (EV>0) | 17 / +15.12% / +23.82% | `QUARANTINED_NOISE` |
| 3 | Euro-5: 3rd Draw File + Balanced Dual-Hawkes (|Δλ|<0.4) -> DRAW | +0.16% | 1380 | 25.00% | -1.18% | 0.8501 | 0.5955 | 0.8869 | -8.98% | +0.00% (EV>0) | 437 / -2.87% / -17.20% | `QUARANTINED_NOISE` |
| 4 | Euro-5: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + Δλ_Hawkes | -0.70% | 1656 | 55.25% | -1.36% | 0.8869 | 0.0308 | 0.8869 | -7.13% | +0.00% (EV>0) | 486 / -1.98% / -10.58% | `QUARANTINED_NOISE` |

### NRL (NRL 2015–2021 -> NRL 2022–2026, Frozen `m = 4` + `2025–2026` Recent Split)

| PreReg# | Frozen Protocol | Disc Edge% | Hold N | Win% | Edge% | Exact p | MC p (5k) | BH-FDR q | Flat ROI% | 0.25x Kelly% | 25-26 N / Edge% / ROI% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NRL: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + R58/61B + Δλ_Hawkes | +1.92% | 228 | 67.98% | +0.97% | 0.4021 | 0.0198 | 0.6905 | +0.14% | +0.00% (EV>0) | 94 / -2.38% / -5.12% | `QUARANTINED_NOISE` |
| 2 | NRL: Hawkes Short-Rest (<6d) Strain (>=0.30) + Rolling Elo Edge | +1.52% | 203 | 55.17% | -2.49% | 0.8024 | 0.5745 | 0.8024 | -9.47% | +0.00% (EV>0) | 83 / -7.58% / -16.05% | `QUARANTINED_NOISE` |
| 3 | NRL: TRIPLE/CORE+CONFIRM + Rolling Elo Edge + Δλ_Hawkes | +0.38% | 134 | 63.43% | +0.23% | 0.5179 | 0.1440 | 0.6905 | +0.28% | +0.00% (EV>0) | 60 / -5.16% / -10.27% | `QUARANTINED_NOISE` |
| 4 | NRL: Core/Consensus + Hawkes Squad-Strain Advantage (>=0.25) | +0.20% | 339 | 66.67% | +2.64% | 0.1519 | 0.0012 | 0.6078 | +2.51% | +0.00% (EV>0) | 139 / +1.45% / +2.45% | `QUARANTINED_NOISE` |

## 3. Gap 2 — Selective 4-Way Directional Line-Adjusted Opening CLV (`Euro-5`, `NRL`, `AFL`)

- **Frozen Discovery Handicap Dispersions (`σ_margin`, pre-2022 only):** AFL `σ_margin = 34.2359` (n=1197) | NRL `σ_margin = 16.4367` (n=1375).
- **Strict Non-Imputation Guard & 18d Pre-Open Buffer:** CLV evaluated strictly on rows with finite Opening AND Closing quotes/lines (`> 1.0`); AFL & NRL outcome states flushed strictly `<= kickoff - 18d`.

### Euro-5 Soccer (1920..2627) (Euro-5 2019–2021 -> Euro-5 2022–2026, Frozen `m = 4`)

| PreReg# | Frozen Protocol | Mkt | Hold N | Open ROI% | CLV_prob% | Excess CLV% | FairEV% | Beat Moved% | Wilcoxon p | SignFlip p | BH-FDR q | 25-26 N / ExCLV% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Euro-5 ML Open->Close: 4-Leg High (|Combined|>2.0) + Δλ_Hawkes | ML | 698 | +0.22% | +0.03% | +0.17% | -3.65% | 51.72% | 0.0074 | 0.0606 | 0.1280 | 194 / +0.13% | `QUARANTINED_NOISE` |
| 2 | Euro-5 ML Open->Close: Dual-Hawkes + Elo Opening Edge (+EV>2%) | ML | 6315 | -4.59% | -0.06% | +0.09% | -3.90% | 49.77% | 0.0005 | 0.0036 | 0.0171 | 1979 / +0.07% | `QUARANTINED_NOISE` |
| 3 | Euro-5 ML Open->Close: CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes | ML | 74 | +0.30% | -0.17% | -0.02% | -4.04% | 52.70% | 0.2678 | 0.5245 | 0.7016 | 17 / -0.61% | `QUARANTINED_NOISE` |
| 4 | Euro-5 ML Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes + +EV_open>2% | ML | 0 | +0.00% | +0.00% | +0.00% | +0.00% | 0.00% | 1.0000 | 1.0000 | 1.0000 | 0 / +0.00% | `QUARANTINED_NOISE` |

### NRL (nrl.xlsx, 18d pre-open buffer) (NRL 2015–2021 -> NRL 2022–2026, Frozen `m = 4`)

| PreReg# | Frozen Protocol | Mkt | Hold N | Open ROI% | CLV_prob% | Excess CLV% | FairEV% | Beat Moved% | Wilcoxon p | SignFlip p | BH-FDR q | 25-26 N / ExCLV% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NRL Handicap Open->Close (Line-Adj): Short-Rest Strain + Elo Edge | HANDICAP | 57 | +10.39% | +4.08% | +3.75% | +3.10% | 67.86% | 0.0046 | 0.0044 | 0.0059 | 14 / +2.15% | `VERIFIED_CORE` |
| 2 | NRL Handicap Open->Close (Line-Adj): TRIPLE/CORE+CONFIRM + Δλ_Hawkes | HANDICAP | 122 | -1.76% | +3.35% | +2.70% | +1.75% | 64.35% | 0.0003 | 0.0006 | 0.0032 | 34 / -0.16% | `VERIFIED_CORE` |
| 3 | NRL ML Open->Close: Hawkes Short-Rest Strain + Elo Opening Edge | ML | 58 | +5.69% | +3.42% | +3.26% | +2.65% | 63.16% | 0.0054 | 0.0044 | 0.0059 | 15 / +1.55% | `VERIFIED_CORE` |
| 4 | NRL Handicap Open->Close (Line-Adj): ★ TRIPLE_AGREE Underdogs | HANDICAP | 41 | -12.93% | -0.30% | +0.68% | -5.18% | 47.37% | 0.2585 | 0.3085 | 0.3085 | 13 / +0.22% | `QUARANTINED_NOISE` |

### AFL (afl.xlsx, 18d pre-open buffer) (AFL 2016–2021 -> AFL 2022–2023, Frozen `m = 4`)

| PreReg# | Frozen Protocol | Mkt | Hold N | Open ROI% | CLV_prob% | Excess CLV% | FairEV% | Beat Moved% | Wilcoxon p | SignFlip p | BH-FDR q | 25-26 N / ExCLV% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | AFL ML Open->Close: Hawkes Short-Rest Strain + Elo Opening Edge | ML | 28 | -34.67% | +1.19% | +1.18% | -1.89% | 57.14% | 0.2094 | 0.1752 | 0.2887 | n/a | `QUARANTINED_NOISE` |
| 2 | AFL Handicap Open->Close (Line-Adj): ★ TRIPLE_AGREE Underdogs | HANDICAP | 30 | -17.47% | +1.54% | +1.15% | -1.57% | 62.07% | 0.1205 | 0.2132 | 0.2887 | n/a | `QUARANTINED_NOISE` |
| 3 | AFL ML Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes (18d buf) | ML | 92 | -17.21% | -0.83% | -0.60% | -5.49% | 45.65% | 0.6141 | 0.7832 | 0.7832 | n/a | `QUARANTINED_NOISE` |
| 4 | AFL Handicap Open->Close (Line-Adj): Short-Rest Strain + Elo Edge | HANDICAP | 28 | -18.29% | +1.58% | +1.58% | -1.48% | 50.00% | 0.2126 | 0.1530 | 0.2887 | n/a | `QUARANTINED_NOISE` |

## 4. Gap 3 — Game Totals (`Over / Under`) & Line-Adjusted Totals `CLV` Bench (`2015–2026`)

- **Frozen Discovery Total Dispersions (`σ_tot`, pre-2022 only):** NFL `13.3463` | Euro-5 `1.6634` | AFL `27.057` | NRL `12.2684`.
- **Exact Integer `PUSH` Accounting:** `actual_total === total_line` settles with `0` P/L (stake refunded), excluded from binary `Win / (Win + Loss)` (`N_decided`), included with `0` return in `Flat ROI%` and `0.25x Kelly` ledgers.

### NFL Totals (NFL Totals 2015–2021 -> NFL Totals 2022–2026, Frozen `m = 4`)
- **Totals Elastic-Net CV (5-Fold Purged):** `α = 1`, `λ = Infinity`, PureMarketWonCV=`true`, CV LogLoss `0.692988` vs Mkt `0.692988` | Surviving Weights: _None (L1 zeroed all features -> pure market prior)_

| PreReg# | Frozen Totals Protocol | N_dec (Push) | Win% | Edge% | Exact p | Flat ROI% | 0.25x Kelly% | Totals CLV% (ExCLV%) | CLV p | BH-FDR q | 25-26 N / Edge% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NFL Totals: Outdoor Severe Weather Suppressor (Wind>=15 mph or Temp<=35°F) -> UNDER | 139 (3) | 51.08% | +1.05% | 0.4357 | -2.26% | +6.79% (n=22) | n/a | n/a | 0.5809 | 46 / -4.57% | `QUARANTINED_NOISE` |
| 2 | NFL Totals: Indoor Dome/Closed + High Hawkes Pace (>=q70) -> OVER | 93 (0) | 52.69% | +2.69% | 0.3393 | +1.20% | 0.00% (n=0) | n/a | n/a | 0.5809 | 44 / +4.33% | `QUARANTINED_NOISE` |
| 3 | NFL Totals: High Hawkes Pace (>=q70) + High Ophis Energy (>=q65) -> OVER | 99 (0) | 52.53% | +2.48% | 0.3470 | +0.92% | 0.00% (n=0) | n/a | n/a | 0.5809 | 33 / +13.46% | `QUARANTINED_NOISE` |
| 4 | NFL Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER | 501 (3) | 47.11% | -2.87% | 0.9084 | -9.56% | 0.00% (n=0) | n/a | n/a | 0.9084 | 145 / -6.57% | `QUARANTINED_NOISE` |

### EURO5 Totals (Euro-5 O/U 2.5 (2018–2021) -> Euro-5 O/U 2.5 (2022–2026), Frozen `m = 4`)
- **Totals Elastic-Net CV (5-Fold Purged):** `α = 1`, `λ = Infinity`, PureMarketWonCV=`true`, CV LogLoss `0.672466` vs Mkt `0.672466` | Surviving Weights: _None (L1 zeroed all features -> pure market prior)_

| PreReg# | Frozen Totals Protocol | N_dec (Push) | Win% | Edge% | Exact p | Flat ROI% | 0.25x Kelly% | Totals CLV% (ExCLV%) | CLV p | BH-FDR q | 25-26 N / Edge% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | EURO5 Totals: High Hawkes Scoring Pace (>=q70) -> OVER | 2412 (0) | 59.00% | -0.12% | 0.5557 | -4.74% | 0.00% (n=0) | -0.18% (+0.12%) | 0.0211 | 0.0282 | 742 / -1.61% | `QUARANTINED_NOISE` |
| 2 | EURO5 Totals: High Hawkes Pace (>=q70) + High Ophis Energy (>=q65) -> OVER | 942 (0) | 60.83% | +0.92% | 0.2910 | -2.95% | 0.00% (n=0) | -0.08% (+0.22%) | 0.0082 | 0.0164 | 242 / +0.06% | `QUARANTINED_NOISE` |
| 3 | EURO5 Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER | 2195 (0) | 51.66% | -0.99% | 0.8313 | -5.77% | 0.00% (n=0) | +0.53% (+0.23%) | 0.0004 | 0.0016 | 631 / -3.10% | `EXPERIMENTAL_OPT_IN` |
| 4 | EURO5 Totals: Market-Offset Elastic-Net Energy+Pace (+EV > +1.5%) | 0 (0) | 0.00% | +0.00% | 1.0000 | +0.00% | 0.00% (n=0) | n/a | n/a | 1.0000 | 0 / +0.00% | `QUARANTINED_NOISE` |

### AFL Totals (AFL Totals 2016–2021 (18d buf) -> AFL Totals 2022–2023 (18d buf), Frozen `m = 4`)
- **Totals Elastic-Net CV (5-Fold Purged):** `α = 0.5`, `λ = 0.058501`, PureMarketWonCV=`true`, CV LogLoss `0.69286` vs Mkt `0.692987` | Surviving Weights: _None (L1 zeroed all features -> pure market prior)_

| PreReg# | Frozen Totals Protocol | N_dec (Push) | Win% | Edge% | Exact p | Flat ROI% | 0.25x Kelly% | Totals CLV% (ExCLV%) | CLV p | BH-FDR q | 25-26 N / Edge% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | AFL Totals: Marvel Indoor Roof + Positive Scoring Pace -> OVER | 44 (0) | 56.82% | +6.79% | 0.2269 | +7.57% | 0.00% (n=0) | +3.01% (+2.76%) | 0.0007 | 0.0028 | n/a | `VERIFIED_CORE` |
| 2 | AFL Totals: High Hawkes Pace (>=q70) + High Ophis Energy (>=q65) -> OVER | 49 (0) | 44.90% | -5.10% | 0.8042 | -14.98% | 0.00% (n=0) | +0.43% (+0.18%) | 0.4321 | 0.5762 | n/a | `QUARANTINED_NOISE` |
| 3 | AFL Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER | 87 (0) | 56.32% | +6.29% | 0.1429 | +6.64% | 0.00% (n=0) | +1.30% (+1.55%) | 0.0032 | 0.0064 | n/a | `VERIFIED_CORE` |
| 4 | AFL Totals: Market-Offset Elastic-Net Energy+Pace (+EV > +1.5%) | 0 (0) | 0.00% | +0.00% | 1.0000 | +0.00% | 0.00% (n=0) | n/a | n/a | 1.0000 | n/a | `QUARANTINED_NOISE` |

### NRL Totals (NRL Totals 2015–2021 (18d buf) -> NRL Totals 2022–2026 (18d buf), Frozen `m = 4`)
- **Totals Elastic-Net CV (5-Fold Purged):** `α = 1`, `λ = Infinity`, PureMarketWonCV=`true`, CV LogLoss `0.692992` vs Mkt `0.692992` | Surviving Weights: _None (L1 zeroed all features -> pure market prior)_

| PreReg# | Frozen Totals Protocol | N_dec (Push) | Win% | Edge% | Exact p | Flat ROI% | 0.25x Kelly% | Totals CLV% (ExCLV%) | CLV p | BH-FDR q | 25-26 N / Edge% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | NRL Totals: High Hawkes Scoring Pace (>=q70) -> OVER | 658 (0) | 49.70% | -0.87% | 0.6858 | -6.27% | -35.13% (n=28) | +1.11% (+0.38%) | 0.0256 | 0.0512 | 310 / -6.94% | `EXPERIMENTAL_OPT_IN` |
| 2 | NRL Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER | 111 (0) | 48.65% | -1.27% | 0.6417 | -7.36% | +110.00% (n=1) | -0.19% (+0.54%) | 0.1138 | 0.1517 | 20 / -4.81% | `QUARANTINED_NOISE` |
| 3 | NRL Totals: High Hawkes Pace (>=q70) + High Ophis Energy (>=q65) -> OVER | 304 (0) | 47.70% | -2.90% | 0.8573 | -10.12% | -47.60% (n=16) | +1.67% (+0.94%) | 0.0008 | 0.0032 | 115 / -12.30% | `EXPERIMENTAL_OPT_IN` |
| 4 | NRL Totals: Market-Offset Elastic-Net Energy+Pace (+EV > +1.5%) | 0 (0) | 0.00% | +0.00% | 1.0000 | +0.00% | 0.00% (n=0) | n/a | n/a | 1.0000 | 0 / +0.00% | `QUARANTINED_NOISE` |

## 5. Gap 4 — Local-Fault `500 km` Seismic Synthesis, `CSEP` Reference-Intensity Molchan Diagram & `Kp >= 6` (`G2+`) Space-Weather Bench

### 5.1 Local-Fault `500 km` Prior `M >= 6.0` Resonance × `VERIFIED_CORE` (`1973–2004` -> `2005–2026`)

- **VERIFIED_CORE Baselines (Without Local-Fault Ophis Overlay):** Full `N=321`: `High ETAS (>=q75)` = `1.597x` (`p=0.0002`), `b-Drop+ETAS` = `2.132x` (`p=0.0004`), `A-Seq LAIC Core` = `2.914x` (`p=0.0018`) | Declustered `N=237`: `b-Drop+ETAS` = `1.650x` (`p=0.0558`).
- **Anti-Piggyback Marginal Sharpening Gate:** Coupled Local-Fault × `VERIFIED_CORE` arms MUST beat their parent `VERIFIED_CORE` baseline (`Marg Lift > 1.0x` and conditional permutation `Marg q < 0.05` strictly inside parent-active fault states) to earn `VERIFIED_CORE`.

| PreReg# | Frozen Local-Fault Protocol | Disc MargLift (p) | Full N | Full Hits | Full Obs / Null | Full Enrich (p) | Marg Lift (p_marg) | Marg q | Declust N / Enrich (p) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Local-Fault 500km Prior M>=6.0: 46 Diurnal Solar-Rotation (±1d) | 1.050x (0.1572) | 321 | 176 | 54.83% / 54.37% | 1.008x (0.4535) | 1.008x (0.4535) | 1.0000 | 237 / 1.025x (0.3503) | `QUARANTINED_NOISE` |
| 2 | Local-Fault Synthesis: b-Drop + High ETAS (>=q65) + Local 500km (TierVII/105°/46D) | 1.045x (0.4071) | 321 | 22 | 6.85% / 3.30% | 2.080x (0.0004) | 0.938x (1.0000) | 1.0000 | 237 / 1.473x (0.1362) | `QUARANTINED_NOISE` |
| 3 | Local-Fault Synthesis: High ETAS (>=q75) + Local 500km 46 Diurnal | 1.003x (0.5216) | 321 | 80 | 24.92% / 18.28% | 1.363x (0.0008) | 0.954x (0.8554) | 1.0000 | 237 / 0.961x (0.6707) | `QUARANTINED_NOISE` |
| 4 | Local-Fault Synthesis: A-Seq LAIC Core (b-Drop+ETAS+Syzygy±3d) + Local 500km Resonance | 1.027x (0.6909) | 321 | 10 | 3.12% / 1.08% | 2.877x (0.0012) | 1.000x (1.0000) | 1.0000 | 237 / 1.671x (0.2188) | `QUARANTINED_NOISE` |

### 5.2 Zechar & Jordan (2008) `CSEP` Reference-Intensity Molchan Error Diagram (Zero Ocean Dilution)

- **Active Eligible Tectonic Domain:** `532 / 2592` active `5°×5°` cells (`n >= 40` Discovery `M >= 5.0` within `500 km`; **`2060` aseismic ocean/craton dead-zone cells strictly excluded**), evaluated over `1604` Holdout slices (`step=5d`, `853,328` active cell-days).
- **Full `M >= 7.0` Holdout (`N = 321`):** Reference-Intensity **`ASS_RI = 0.6414`** (`H₀ = 0.500`), **`MSS_RI = +0.2829`** (`H₀ = 0.000`) | Uniform Active Cell-Days `ASS_active = 0.8132`, `MSS_active = +0.6264`.
- **`500km/60d`-Declustered Independent `M >= 7.0` (`N = 237`):** Reference-Intensity **`ASS_RI = 0.5451`**, **`MSS_RI = +0.0903`** | Uniform Active Cell-Days `ASS_active = 0.7579`, `MSS_active = +0.5157`.

| Catalog | HUD Tier | τ_active | τ_RI | Hits/N | Miss Rate ν | Recall (1-ν) | Gain G (RI) | Gain (Active) | Molchan p | ASS_RI / MSS_RI |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Full M>=7.0 (N=321) | `WATCH` | 9.06% | 27.52% | 147/321 | 54.21% | 45.79% | 1.664x | 5.053x | <0.0001 | 0.6414 / +0.2829 |
| Full M>=7.0 (N=321) | `WARNING` | 0.27% | 1.81% | 24/321 | 92.52% | 7.48% | 4.137x | 27.800x | <0.0001 | 0.6414 / +0.2829 |
| Full M>=7.0 (N=321) | `CRITICAL_LAIC` | 0.11% | 0.72% | 11/321 | 96.57% | 3.43% | 4.778x | 32.455x | <0.0001 | 0.6414 / +0.2829 |
| Declustered M>=7.0 (N=237) | `WATCH` | 9.06% | 27.52% | 77/237 | 67.51% | 32.49% | 1.180x | 3.585x | 0.0524 | 0.5451 / +0.0903 |
| Declustered M>=7.0 (N=237) | `WARNING` | 0.27% | 1.81% | 12/237 | 94.94% | 5.06% | 2.802x | 18.826x | 0.0014 | 0.5451 / +0.0903 |
| Declustered M>=7.0 (N=237) | `CRITICAL_LAIC` | 0.11% | 0.72% | 5/237 | 97.89% | 2.11% | 2.942x | 19.981x | 0.0291 | 0.5451 / +0.0903 |

### 5.3 GFZ `Kp >= 6.0` (`Ap >= 48`, NOAA `G2+` Utility GIC Threshold) Space-Weather Power Check

- **G2+ Onset Scale (4d refractory gap):** Discovery (`1932–2004`): `1205` onsets -> Holdout (`2005–2026`): `138` onsets vs `5,000` Season- & Solar-Cycle-Preserving `±27d` Bartels Jitter Nulls.

| PreReg# | Frozen G2+ Protocol | Disc Enrich (p) | Hold N | Hits | Obs Rate | Null Rate | Enrich | p-value (5k) | BH-FDR q | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | GFZ G2+ (Kp>=6/Ap>=48): 27.2753d Bartels Coronal-Hole Recurrence (Top 20%) | 1.125x (0.0033) | 138 | 23 | 16.67% | 11.16% | 1.493x | 0.0242 | 0.0484 | `VERIFIED_CORE` |
| 2 | GFZ G2+ (Kp>=6/Ap>=48): Stacked 27.2753d Bartels + 105° Hydrogen (Top 20%) | 1.084x (0.0366) | 138 | 29 | 21.01% | 14.31% | 1.469x | 0.0146 | 0.0484 | `VERIFIED_CORE` |
| 3 | GFZ G2+ (Kp>=6/Ap>=48): Stacked Storm Hawkes + 27.2753d Bartels (Top 20%) | 1.048x (0.0886) | 138 | 17 | 12.32% | 9.70% | 1.269x | 0.1444 | 0.1925 | `QUARANTINED_NOISE` |
| 4 | GFZ G2+ (Kp>=6/Ap>=48): Stacked Hawkes + 27.2753d Bartels + 105° Hydrogen (Top 20%) | 1.030x (0.2072) | 138 | 16 | 11.59% | 9.66% | 1.201x | 0.2236 | 0.2236 | `QUARANTINED_NOISE` |

## 6. Gap 5 — Binary & 3-Way Softmax Market-Offset `L1/L2` Elastic-Net Master Synthesizer (`m = 1` per Weekly Sport)

| Sport | Model | CV (α, λ) | PureMkt Won CV? | NZ / Total Feats | Hold N | Hold BSS | Hold LLSkill | +EV>2% N / Edge% / ROI% / p | 25-26 BSS / +EV>2% Edge% | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NFL | Binary Logit | (0.5, 0.081054) | true | 0 | 1343 | 0.00000 | 0.00000 | 0 / +0.00% / +0.00% / 1.0000 | 0.00000 / +0.00% | `MARKET_PRIOR_DOMINANT` |
| AFL_AFLW | Binary Logit | (0.5, 0.0361) | false | 1 | 1670 | -0.00053 | -0.00041 | 0 / +0.00% / +0.00% / 1.0000 | -0.00022 / +0.00% | `QUARANTINED_NOISE` |
| EURO5 | 3-Way Softmax | (1, ∞) | true | 0 | 7787 | 0.00000 | 0.00000 | 0 / +0.00% / +0.00% / 1.0000 | 0.00000 / +0.00% | `MARKET_PRIOR_DOMINANT` |
| NRL | Binary Logit | (1, ∞) | true | 0 | 1050 | 0.00000 | 0.00000 | 0 / +0.00% / +0.00% / 1.0000 | 0.00000 / +0.00% | `MARKET_PRIOR_DOMINANT` |

### 6.1 Surviving Non-Zero `L1` Weights vs `L1`-Zeroed Features (`pre-2022` 5-Fold Purged CV)

- **NFL (BINARY):**
  - **Frozen Master (`m = 1`):** `α=0.5`, `λ=0.081054`, CV LogLoss `0.605738` vs Market `0.605761` (`CV BSS=-0.00003`)
  - **Surviving Non-Zero `β_k`:** _None (L1 zeroed all features -> pure market prior)_
  - **`L1`-Zeroed Features (12):** `eloMktLogitGap`, `ophisCoreNet`, `gameSeerEchoNet`, `isoLinearConfirmNet`, `tripleAgreeDir`, `alignedDir`, `f8MsrfNet`, `hawkesDeltaMom`, `hawkesStrainAdv`, `hawkesNetDiff`, `circadian3TzTravel`, `indoorOrHeritage`
  - **Best Sparse Non-Zero Diagnostic (Not Promoted):** `α=0.5, λ=0.081054` -> Weights: _None (L1 zeroed all features -> pure market prior)_ | Holdout BSS=`0.00000`, +EV>2% N=`0`, Edge=`+0.00%`, ROI=`+0.00%`
- **AFL_AFLW (BINARY):**
  - **Frozen Master (`m = 1`):** `α=0.5`, `λ=0.0361`, CV LogLoss `0.60143` vs Market `0.601553` (`CV BSS=-0.00068`)
  - **Surviving Non-Zero `β_k`:** `optusBurswood`=+0.0132
  - **`L1`-Zeroed Features (11):** `eloMktLogitGap`, `ophisCoreNet`, `gameSeerEchoNet`, `isoLinearConfirmNet`, `tripleAgreeDir`, `alignedDir`, `f8MsrfNet`, `hawkesDeltaMom`, `hawkesStrainAdv`, `hawkesNetDiff`, `post2000Venue`
- **EURO5 (MULTICLASS):**
  - **Frozen Master (`m = 1`):** `α=1`, `λ=Infinity`, CV LogLoss `0.974056` vs Market `0.974056` (`CV BSS=0`)
  - **Surviving Non-Zero `β_k`:** _None (L1 zeroed all features -> pure market prior)_
  - **`L1`-Zeroed Features (12):** `eloMktLogitGap`, `ophisCoreNet`, `gameSeerEchoNet`, `isoLinearConfirmNet`, `tripleAgreeDir`, `alignedDir`, `f8MsrfNet`, `fourLegCombined`, `thirdDrawActive`, `hawkesDeltaMom`, `hawkesStrainAdv`, `hawkesNetDiff`
  - **Best Sparse Non-Zero Diagnostic (Not Promoted):** `α=0.5, λ=0.022817` -> Weights: _None (L1 zeroed all features -> pure market prior)_ | Holdout BSS=`0.00000`, +EV>2% N=`0`, Edge=`+0.00%`, ROI=`+0.00%`
- **NRL (BINARY):**
  - **Frozen Master (`m = 1`):** `α=1`, `λ=Infinity`, CV LogLoss `0.595776` vs Market `0.595776` (`CV BSS=0`)
  - **Surviving Non-Zero `β_k`:** _None (L1 zeroed all features -> pure market prior)_
  - **`L1`-Zeroed Features (12):** `eloMktLogitGap`, `ophisCoreNet`, `gameSeerEchoNet`, `isoLinearConfirmNet`, `tripleAgreeDir`, `alignedDir`, `f8MsrfNet`, `hawkesDeltaMom`, `hawkesStrainAdv`, `hawkesNetDiff`, `shortRestDiff`, `post1900Marshland`
  - **Best Sparse Non-Zero Diagnostic (Not Promoted):** `α=0.5, λ=0.04427` -> Weights: _None (L1 zeroed all features -> pure market prior)_ | Holdout BSS=`0.00000`, +EV>2% N=`0`, Edge=`+0.00%`, ROI=`+0.00%`

## 7. Epistemic Confound & Data-Integrity Audit (`morluto/rea` Stages 3–4)

1. **AusSportsBetting Scraper Sanity Guard (Zero-Lookahead):** `computeLineAdjustedClv` and `loadAusXlsxFullMarkets` enforce a strict two-way bookmaker overround check (`overround ∈ [0.99, 1.25]`) plus pre-match balanced-line price bounds (`[1.25, 4.50]` on Handicap & Totals pairs) to eliminate dropped-decimal scraper typos (e.g., April 2026 NRL `Away Line Odds Open = 17.0 / 19.0` yielding impossible negative overround `0.634`) and mid-game live scrapes (`1.11 / 6.50`). Rejected rows: **NRL** `ML=0, Hcap=15, Totals=5` | **AFL** `ML=0, Hcap=0, Totals=0`.
2. **AFL vs AFLW Competition Split Transparency:** In Gap 1, `AFL_AFLW` combines Squiggle market probabilities (AFL) with Discovery-only Platt-calibrated MOV-Elo probabilities (AFLW). Both competitions are independently audited above to verify that Holdout edge is not an artifact of uncalibrated AFLW baselines.
3. **Gap 4.1 Anti-Piggyback Marginal Sharpening Guard:** Local-Fault `500 km` temporal resonance arms coupled with Stage 2.2 `VERIFIED_CORE` (`High ETAS`, `b-Drop+ETAS`, `LAIC Core`) are evaluated via a **Conditional Space-Time Permutation Test** strictly within parent-active fault states so an uninformative Local-Fault overlay can NEVER inherit `VERIFIED_CORE` by piggybacking on `Aki-Utsu b-Drop + Ogata ETAS`.
4. **Gap 4.3 GFZ `G2+` Refractory-Gap Confound:** Because independent `Kp >= 6.0` (`Ap >= 48`) storm onsets enforce a 4-day refractory declustering gap, short-horizon (`tau = 2d`) self-exciting Hawkes naturally shows mechanical depletion (`< 1.0x`), whereas `27.2753d` Bartels Coronal-Hole recurrence operates far outside the 4-day gap and is tested cleanly against `5,000` season- & solar-cycle-preserving `±27d` Bartels jitter nulls.
5. **Zero Holdout Leakage & MLB Necropolis Lock:** All standardization (`means`/`stds`), dispersion (`σ_tot`, `σ_margin`), quantiles, Platt parameters, and `L1/L2` Elastic-Net `(α, λ)` selection were frozen strictly inside Phase 1 Discovery via 5-fold Purged Expanding-Window CV (`embargo = 45d`). MLB remains permanently locked in Necropolis (`PERMANENTLY_LOCKED_NECROPOLIS`).

