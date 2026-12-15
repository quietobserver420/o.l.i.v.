#!/usr/bin/env node
/**
 * Stage 2.3 Master CLI — Final Cross-Stage 2.0 × 2.1 × 2.2 Market-Offset
 * Elastic-Net Synthesis, 4-Way Directional Line-Adjusted Opening CLV,
 * 2015–2026 Over/Under Totals Bench & CSEP Seismic Molchan Calibration.
 *
 * Strictly enforces Anti-Overfit & Zero Holdout-Leakage Invariant:
 *   - All standardization, dispersion (`σ_tot`, `σ_margin`), quantiles, and
 *     `L1/L2` Elastic-Net `(α, λ)` selection fit strictly inside Phase 1 Discovery
 *     via 5-Fold Purged Expanding-Window Walk-Forward CV.
 *   - Freezes at most `m <= 4` pre-specified protocols per track (`m = 1` per
 *     weekly sport in Gap 5) before touching Holdout once.
 *   - Evaluates BOTH Locked Holdout (`2022–2026` / `2005–2026`) AND the explicit
 *     `2025–2026` Recent-Regime Stability Split.
 *
 * Writes:
 *   - `server/oliv/backtest/STAGE23_FINAL_SYNTHESIS_REPORT.md`
 *   - `server/oliv/backtest/fixtures/stage23_production_manifest.json` (`< 200 KB`)
 *
 * Strictly isolated inside `server/oliv/backtest/` (reuses `.gev-cache/stage21/`
 * and `.gev-cache/stage22/` without mutating any Stage 2.0–2.2 module).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  loadCorpus1Nfl,
  loadCorpus4AflAndAflw,
  loadCorpus7GfzGeomagnetic,
} from './stage21Corpora.mjs';
import {
  loadNrlOpenCloseCorpus,
  loadSoccerOpenCloseCorpus,
  loadUsgsM50Catalog,
} from './stage22Corpora.mjs';
import {
  extractAusBufferedRows,
  extractStage23WeeklySportsRows,
  loadAusXlsxFullMarkets,
  runGap1PerSportStratified,
  runGap2SelectiveDirectionalClv,
  runGap3TotalsBench,
  runGap4SeismicMolchanAndG2,
  runGap5MarketOffsetElasticNet,
} from './stage23Bench.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const STAGE23_REPORT_PATH = path.join(
  THIS_DIR,
  'STAGE23_FINAL_SYNTHESIS_REPORT.md',
);
export const STAGE23_MANIFEST_PATH = path.join(
  THIS_DIR,
  'fixtures',
  'stage23_production_manifest.json',
);

function fmtPct(v, d = 2) {
  return `${Number(v || 0).toFixed(d)}%`;
}

function fmtSignedPct(v, d = 2) {
  const n = Number(v || 0);
  return `${n >= 0 ? '+' : ''}${n.toFixed(d)}%`;
}

function fmtNum(v, d = 3) {
  return Number(v || 0).toFixed(d);
}

function fmtP(v) {
  if (!Number.isFinite(v)) return '1.0000';
  return v < 0.0001 ? '<0.0001' : v.toFixed(4);
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

function formatSurvivingWeights(weightsObj, mode) {
  const entries = Object.entries(weightsObj || {});
  if (entries.length === 0)
    return '_None (L1 zeroed all features -> pure market prior)_';
  if (mode === 'MULTICLASS') {
    return entries
      .map(
        ([k, v]) =>
          `\`${k}\`:(H=${v.HOME >= 0 ? '+' : ''}${v.HOME.toFixed(4)}, D=${v.DRAW >= 0 ? '+' : ''}${v.DRAW.toFixed(4)}, A=${v.AWAY >= 0 ? '+' : ''}${v.AWAY.toFixed(4)})`,
      )
      .join('; ');
  }
  return entries
    .map(([k, v]) => `\`${k}\`=${v >= 0 ? '+' : ''}${Number(v).toFixed(4)}`)
    .join(', ');
}

function loadPriorStageSummaries() {
  const readSafe = (rel) => {
    const p = path.join(THIS_DIR, 'fixtures', rel);
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  };
  return {
    stage21: readSafe('stage21_summary.json'),
    stage22: readSafe('stage22_summary.json'),
  };
}

/**
 * Compile compact `< 200 KB` Stage 3 Production Promotion Manifest cataloging
 * every final `VERIFIED_CORE`, `EXPERIMENTAL_OPT_IN`, and `QUARANTINED_NOISE`
 * protocol, surviving `L1` weights, dispersion sigmas, and CSEP Molchan HUD tiers.
 */
function buildProductionManifest({
  generatedAt,
  timings,
  corpusCounts,
  gap1,
  gap2,
  gap3,
  gap4,
  gap5,
  priorSummaries,
}) {
  const verifiedCore = [];
  const experimentalOptIn = [];
  const quarantinedNoise = [];

  const pushEntry = (entry) => {
    if (entry.verdict === 'VERIFIED_CORE') verifiedCore.push(entry);
    else if (entry.verdict === 'EXPERIMENTAL_OPT_IN') {
      experimentalOptIn.push(entry);
    } else {
      quarantinedNoise.push(entry);
    }
  };

  // Carry forward prior Stage 2.1 & 2.2 promoted protocols for unified Stage 3 manifest
  if (priorSummaries.stage22?.promotionLedger) {
    for (const item of priorSummaries.stage22.promotionLedger) {
      pushEntry({
        stage: 'STAGE_2_2',
        track: item.track,
        id: `S22_${item.track}_${item.label.slice(0, 28).replace(/[^a-zA-Z0-9]+/g, '_')}`,
        label: item.label,
        holdoutN: item.n,
        metricSummary: item.metricSummary,
        pValue: item.pVal,
        fdrQ: item.qVal,
        verdict: item.verdict,
      });
    }
  }
  if (priorSummaries.stage21?.domains) {
    for (const dom of priorSummaries.stage21.domains) {
      for (const h of dom.holdout || []) {
        if (
          h.verdict === 'VERIFIED_CORE' ||
          h.verdict === 'EXPERIMENTAL_OPT_IN'
        ) {
          pushEntry({
            stage: 'STAGE_2_1',
            track: dom.domain,
            id: `S21_${h.id}`,
            label: h.label,
            holdoutN: h.holdout?.n ?? 0,
            metricSummary:
              h.holdout?.winPct != null
                ? `Win ${fmtPct(h.holdout.winPct)} (Edge ${fmtSignedPct(h.holdout.edgePct)}, ROI ${fmtSignedPct(h.holdout.flatMlRoiPct)})`
                : `Enrich ${fmtNum(h.holdout?.enrichmentRatio ?? 1, 3)}x`,
            pValue: h.holdout?.exactVigFreeP ?? h.holdout?.pValue ?? 1.0,
            fdrQ: h.holdout?.fdrQ ?? 1.0,
            verdict: h.verdict,
          });
        }
      }
    }
  }

  // Gap 1 — Per-Sport Stratified Stage 2.1 × 2.2
  for (const [sport, sData] of Object.entries(gap1.bySport)) {
    for (const h of sData.holdoutLeaderboard) {
      pushEntry({
        stage: 'STAGE_2_3',
        track: `GAP1_${sport}`,
        id: h.id,
        label: h.label,
        holdoutN: h.holdout.n,
        metricSummary: `Win ${fmtPct(h.holdout.winPct)} (Edge ${fmtSignedPct(h.holdout.edgePct)}, ROI ${fmtSignedPct(h.holdout.flatMlRoiPct)}, 25-26 Edge ${fmtSignedPct(h.recent2526.edgePct)})`,
        pValue: h.holdout.exactVigFreeP,
        mcPValue: h.holdout.mcPValue,
        fdrQ: h.holdout.fdrQ,
        recent2526N: h.recent2526.n,
        recent2526EdgePct: h.recent2526.edgePct,
        verdict: h.verdict,
      });
    }
  }

  // Gap 2 — Selective 4-Way Line-Adjusted Opening CLV
  for (const [lg, lData] of Object.entries(gap2.byLeague)) {
    for (const h of lData.holdoutLeaderboard) {
      pushEntry({
        stage: 'STAGE_2_3',
        track: `GAP2_CLV_${lg}`,
        id: h.id,
        label: h.label,
        market: h.market,
        holdoutN: h.holdout.n,
        metricSummary: `CLV ${fmtSignedPct(h.holdout.meanClvProbPct)} (Excess ${fmtSignedPct(h.holdout.meanExcessClvProbPct)}, FairEV ${fmtSignedPct(h.holdout.meanClvFairEvPct)}, OpenROI ${fmtSignedPct(h.holdout.flatOpenRoiPct)}, Beat ${fmtPct(h.holdout.beatCloseMovedPct)})`,
        pValue: h.holdout.primaryPValue,
        wilcoxonP: h.holdout.wilcoxonExcessProbP,
        fdrQ: h.holdout.fdrQ,
        recent2526N: h.recent2526?.n ?? 0,
        recent2526ExcessClvPct: h.recent2526?.meanExcessClvProbPct ?? null,
        verdict: h.verdict,
      });
    }
  }

  // Gap 3 — Game Totals & Totals CLV
  for (const [sp, tData] of Object.entries(gap3.bySport)) {
    for (const h of tData.holdoutLeaderboard) {
      const clvStr = h.holdout.clv
        ? `, TotCLV ${fmtSignedPct(h.holdout.clv.meanClvProbPct)} (Ex ${fmtSignedPct(h.holdout.clv.meanExcessClvProbPct)})`
        : '';
      pushEntry({
        stage: 'STAGE_2_3',
        track: `GAP3_TOTALS_${sp}`,
        id: h.id,
        label: h.label,
        holdoutN: h.holdout.nDecided,
        pushes: h.holdout.pushes,
        metricSummary: `Win ${fmtPct(h.holdout.winPct)} (Edge ${fmtSignedPct(h.holdout.edgePct)}, ROI ${fmtSignedPct(h.holdout.flatRoiPct)}${clvStr})`,
        pValue: h.holdout.exactVigFreeP,
        clvPValue: h.holdout.clv?.primaryClvP ?? null,
        fdrQ: h.holdout.fdrQ,
        verdict: h.verdict,
      });
    }
  }

  // Gap 4 — Local-Fault Seismic & GFZ G2+
  for (const h of gap4.localFaultSynthesis.holdoutLeaderboard) {
    pushEntry({
      stage: 'STAGE_2_3',
      track: 'GAP4_SEISMIC_LOCAL_FAULT',
      id: h.id,
      label: h.label,
      holdoutN: h.holdout.n,
      metricSummary: `Full ${fmtNum(h.holdout.enrichmentRatio, 3)}x | MargLift ${fmtNum(h.effectiveMarginalLift, 3)}x (p_marg=${fmtP(h.effectiveMarginalP)}) | Declust ${fmtNum(h.declusteredHoldout.enrichmentRatio, 3)}x`,
      pValue: h.effectiveMarginalP,
      fdrQ: h.effectiveMarginalFdrQ,
      verdict: h.verdict,
    });
  }
  for (const h of gap4.spaceWeatherG2.holdoutLeaderboard) {
    pushEntry({
      stage: 'STAGE_2_3',
      track: 'GAP4_SPACE_WEATHER_G2',
      id: h.id,
      label: h.label,
      holdoutN: h.holdout.n,
      metricSummary: `Obs ${fmtPct(h.holdout.observedRate * 100)} vs Null ${fmtPct(h.holdout.nullMeanRate * 100)} (${fmtNum(h.holdout.enrichmentRatio, 3)}x)`,
      pValue: h.holdout.pValue,
      fdrQ: h.holdout.fdrQ,
      verdict: h.verdict,
    });
  }

  // Gap 5 — Frozen m=1 Market-Offset Elastic-Net Master Models
  for (const [sp, mData] of Object.entries(gap5.bySport)) {
    pushEntry({
      stage: 'STAGE_2_3',
      track: `GAP5_ELASTIC_NET_${sp}`,
      id: `G5_MASTER_EN_${sp}`,
      label: `${sp}: Frozen m=1 ${mData.mode === 'MULTICLASS' ? '3-Way Softmax' : 'Binary'} Market-Offset Elastic-Net`,
      holdoutN: mData.holdoutN,
      metricSummary: `BSS ${fmtNum(mData.holdout.probMetrics.brierSkillScore, 5)} | LLSkill ${fmtNum(mData.holdout.probMetrics.logLossSkill, 5)} | +EV>2% N=${mData.holdout.ev2Portfolio.n}, Edge=${fmtSignedPct(mData.holdout.ev2Portfolio.edgePct)}, ROI=${fmtSignedPct(mData.holdout.ev2Portfolio.flatMlRoiPct)}`,
      pValue: mData.holdout.ev2Portfolio.exactVigFreeP,
      fdrQ: mData.holdout.ev2Portfolio.exactVigFreeP,
      verdict: mData.verdict,
    });
  }

  // Explicitly record MLB Necropolis lock
  quarantinedNoise.push({
    stage: 'STAGE_2_1_TO_2_3',
    track: 'MLB_DAILY_CADENCE',
    id: 'MLB_NECROPOLIS_LOCKED',
    label:
      'MLB Daily-Cadence (Permanently Locked in Necropolis after Stage 2.1 & 2.2 OOS Null)',
    holdoutN: 9733,
    metricSummary:
      'Stage 2.1 & 2.2 Locked Holdout OOS Edge <= 0%; permanently excluded from Stage 2.3/Stage 3 production',
    pValue: 1.0,
    fdrQ: 1.0,
    verdict: 'QUARANTINED_NOISE',
  });

  const manifest = {
    schemaVersion: 'oliv.stage23.production_manifest.v1',
    generatedAt,
    zeroTouchIsolation: {
      scope: ['server/oliv/ophis/', 'server/oliv/backtest/'],
      untouchedLiveUi: ['src/oliv/boot.js', 'server/oliv/cloudrunServer.mjs'],
      mlbDisposition: 'PERMANENTLY_LOCKED_NECROPOLIS',
    },
    runtimeSec: timings,
    corpusCounts,
    summaryCounts: {
      verifiedCore: verifiedCore.length,
      experimentalOptIn: experimentalOptIn.length,
      quarantinedNoise: quarantinedNoise.length,
      stage23Only: {
        verifiedCore: verifiedCore.filter((x) => x.stage === 'STAGE_2_3')
          .length,
        experimentalOptIn: experimentalOptIn.filter(
          (x) => x.stage === 'STAGE_2_3',
        ).length,
        quarantinedNoise: quarantinedNoise.filter(
          (x) => x.stage === 'STAGE_2_3',
        ).length,
      },
    },
    frozenDiscoveryDispersion: {
      sigmaMargin: gap2.sigmaMargins,
      sigmaTotals: gap3.sigmaTotals,
    },
    elasticNetMasterModels: Object.fromEntries(
      Object.entries(gap5.bySport).map(([sp, d]) => [
        sp,
        {
          mode: d.mode,
          verdict: d.verdict,
          selectedAlpha: d.cvSelection.selectedAlpha,
          selectedLambda: d.cvSelection.selectedLambda,
          pureMarketWonCv: d.cvSelection.pureMarketWonCv,
          cvEmbargoDays: d.cvSelection.embargoDays,
          cvMarketLogLoss: d.cvSelection.cvMarketLogLoss,
          cvBestLogLoss: d.cvSelection.cvBestLogLoss,
          cvBestBss: d.cvSelection.cvBestBss,
          intercept: d.frozenMasterModel.intercept,
          nonZeroCount: d.frozenMasterModel.nonZeroCount,
          survivingWeights: d.frozenMasterModel.survivingWeights,
          zeroedFeatures: d.frozenMasterModel.zeroedFeatures,
          diagnosticSparseWeights: d.diagnosticSparseModel.survivingWeights,
          holdoutProbMetrics: d.holdout.probMetrics,
          holdoutEv2Portfolio: d.holdout.ev2Portfolio,
          holdoutEv3Portfolio: d.holdout.ev3Portfolio,
          recent2526ProbMetrics: d.recent2526.probMetrics,
          recent2526Ev2Portfolio: d.recent2526.ev2Portfolio,
        },
      ]),
    ),
    totalsElasticNetModels: Object.fromEntries(
      Object.entries(gap3.bySport).map(([sp, d]) => [
        sp,
        {
          sigmaTotDiscovery: d.sigmaTotDiscovery,
          ...d.totalsElasticNetCv,
        },
      ]),
    ),
    csepSeismicHudCalibration: {
      frozenDiscoveryThresholds: gap4.frozenThresholds,
      panelSummary: gap4.csepMolchan.panelSummary,
      fullM7: {
        nTargets: gap4.csepMolchan.fullM7.nTargets,
        assRI: gap4.csepMolchan.fullM7.assRI,
        mssRI: gap4.csepMolchan.fullM7.mssRI,
        assActive: gap4.csepMolchan.fullM7.assActive,
        mssActive: gap4.csepMolchan.fullM7.mssActive,
        tiers: gap4.csepMolchan.fullM7.tiers,
        curveSample: gap4.csepMolchan.fullM7.curve.filter(
          (_, i) => i % 2 === 0,
        ),
      },
      declusteredM7: {
        nTargets: gap4.csepMolchan.declusteredM7.nTargets,
        assRI: gap4.csepMolchan.declusteredM7.assRI,
        mssRI: gap4.csepMolchan.declusteredM7.mssRI,
        assActive: gap4.csepMolchan.declusteredM7.assActive,
        mssActive: gap4.csepMolchan.declusteredM7.mssActive,
        tiers: gap4.csepMolchan.declusteredM7.tiers,
        curveSample: gap4.csepMolchan.declusteredM7.curve.filter(
          (_, i) => i % 2 === 0,
        ),
      },
    },
    promotionRegistry: {
      VERIFIED_CORE: verifiedCore,
      EXPERIMENTAL_OPT_IN: experimentalOptIn,
      QUARANTINED_NOISE: quarantinedNoise,
    },
  };

  return manifest;
}

function renderMarkdownReport({
  generatedAt,
  timings,
  corpusCounts,
  gap1,
  gap2,
  gap3,
  gap4,
  gap5,
  manifest,
}) {
  const md = [];
  md.push(
    '# O.L.I.V. Stage 2.3 — Final Cross-Stage 2.0×2.1×2.2 Market-Offset Elastic-Net Synthesis, 4-Way Line-Adjusted Totals/CLV & CSEP Molchan Calibration Report',
  );
  md.push('');
  md.push(
    '> **Zero-Touch Upstream Isolation & Anti-Overfit Zero-Leakage Invariant:** Executed strictly inside `server/oliv/ophis/` and `server/oliv/backtest/` with ZERO edits to existing Stage 2.0–2.2 modules, `src/oliv/boot.js`, `server/oliv/cloudrunServer.mjs`, or live HUD UI. All standardization, dispersion (`σ_tot`, `σ_margin`), quantiles, and `L1/L2` Elastic-Net `(α, λ)` selection were fit strictly inside Phase 1 Discovery via **5-Fold Purged Expanding-Window Walk-Forward CV** (`embargo = 45d`), freezing at most `m <= 4` protocols per track (`m = 1` Master Elastic-Net per weekly sport) prior to a single untouched Holdout evaluation.',
  );
  md.push('');
  md.push(`- **Generated:** ${generatedAt}`);
  md.push(
    `- **Runtime Breakdown:** Total \`${timings.total}s\` (Load: \`${timings.load}s\` | Sports Extract: \`${timings.extract}s\` | Gap 1: \`${timings.gap1}s\` | Gap 2 CLV: \`${timings.gap2}s\` | Gap 3 Totals: \`${timings.gap3}s\` | Gap 4 Seismic/Molchan/G2+: \`${timings.gap4}s\` | Gap 5 Elastic-Net: \`${timings.gap5}s\`)`,
  );
  md.push(
    `- **Corpora Reused:** NFL \`${corpusCounts.nfl}\` games (dome imputed: \`${corpusCounts.nflDomeImputed}\`, default -110 juice: \`${corpusCounts.nflDefaultJuice}\`) | AFL+AFLW \`${corpusCounts.aflAll}\` games (\`${corpusCounts.aflXlsx}\` paired XLSX) | Euro-5 Soccer \`${corpusCounts.soccer}\` matches (\`${corpusCounts.soccerTotalsPaired}\` paired O/U 2.5 CLV) | NRL \`${corpusCounts.nrl}\` games | USGS M>=5.0 \`${corpusCounts.usgsM50}\` quakes (\`${corpusCounts.usgsM7}\` M>=7.0) | GFZ Potsdam \`${corpusCounts.gfzDays}\` days (\`G2+\` onsets: \`${gap4.spaceWeatherG2.discOnsets}\` Disc / \`${gap4.spaceWeatherG2.holdOnsets}\` Hold) | **MLB:** \`PERMANENTLY_LOCKED_NECROPOLIS\`.`,
  );
  md.push('');

  // --- Executive Summary ---
  md.push(
    '## 1. Executive Cross-Stage Promotion Summary (Stage 2.3 + Unified Manifest)',
  );
  md.push('');
  md.push(
    `- **Stage 2.3 New Pre-Registered Arms:** \`VERIFIED_CORE\`: **${manifest.summaryCounts.stage23Only.verifiedCore}** | \`EXPERIMENTAL_OPT_IN\`: **${manifest.summaryCounts.stage23Only.experimentalOptIn}** | \`QUARANTINED_NOISE / MARKET_PRIOR_DOMINANT\`: **${manifest.summaryCounts.stage23Only.quarantinedNoise}**`,
  );
  md.push(
    `- **Unified Stage 2.1–2.3 Production Manifest Totals:** \`VERIFIED_CORE\`: **${manifest.summaryCounts.verifiedCore}** | \`EXPERIMENTAL_OPT_IN\`: **${manifest.summaryCounts.experimentalOptIn}** | \`QUARANTINED_NOISE\`: **${manifest.summaryCounts.quarantinedNoise}**`,
  );
  md.push('');
  const promoted = [
    ...manifest.promotionRegistry.VERIFIED_CORE,
    ...manifest.promotionRegistry.EXPERIMENTAL_OPT_IN,
  ];
  if (promoted.length > 0) {
    md.push(
      mdTable(
        [
          'Stage',
          'Track',
          'Protocol',
          'Holdout N',
          'Metric Summary',
          'p-value',
          'BH-FDR q',
          'Verdict',
        ],
        promoted.map((p) => [
          p.stage,
          p.track,
          p.label,
          String(p.holdoutN),
          p.metricSummary,
          fmtP(p.pValue),
          fmtP(p.fdrQ),
          `\`${p.verdict}\``,
        ]),
      ),
    );
    md.push('');
  }

  // --- Gap 1 ---
  md.push(
    '## 2. Gap 1 — Per-Sport Stratified Stage 2.1 Consensus × Stage 2.2 Dual-Hawkes (MLB Locked in Necropolis)',
  );
  md.push('');
  for (const [sp, d] of Object.entries(gap1.bySport)) {
    md.push(
      `### ${sp} (${d.discoveryLabel} -> ${d.holdoutLabel}, Frozen \`m = ${d.preRegisteredM}\` + \`2025–2026\` Recent Split)`,
    );
    md.push('');
    md.push(
      mdTable(
        [
          'PreReg#',
          'Frozen Protocol',
          'Disc Edge%',
          'Hold N',
          'Win%',
          'Edge%',
          'Exact p',
          'MC p (5k)',
          'BH-FDR q',
          'Flat ROI%',
          '0.25x Kelly%',
          '25-26 N / Edge% / ROI%',
          'Verdict',
        ],
        d.holdoutLeaderboard.map((h) => [
          String(h.rankFromDiscovery),
          h.label,
          fmtSignedPct(h.discovery.edgePct),
          String(h.holdout.n),
          fmtPct(h.holdout.winPct),
          fmtSignedPct(h.holdout.edgePct),
          fmtP(h.holdout.exactVigFreeP),
          fmtP(h.holdout.mcPValue),
          fmtP(h.holdout.fdrQ),
          fmtSignedPct(h.holdout.flatMlRoiPct),
          h.holdout.kellyCount > 0
            ? `${fmtSignedPct(h.holdout.kellyRoiPct)} (n=${h.holdout.kellyCount})`
            : `${fmtSignedPct(h.holdout.kellyEv0RoiPct)} (EV>0)`,
          `${h.recent2526.n} / ${fmtSignedPct(h.recent2526.edgePct)} / ${fmtSignedPct(h.recent2526.flatMlRoiPct)}`,
          `\`${h.verdict}\``,
        ]),
      ),
    );
    if (sp === 'AFL_AFLW') {
      const splitNotes = d.holdoutLeaderboard
        .filter((h) => h.competitionSplit)
        .map(
          (h) =>
            `  - \`#${h.rankFromDiscovery} ${h.id}\`: **AFL-only** (Squiggle market) \`N=${h.competitionSplit.AFL.n}\`, Win \`${fmtPct(h.competitionSplit.AFL.winPct)}\` vs Exp \`${fmtPct(h.competitionSplit.AFL.expectedWinPct)}\` (**\`${fmtSignedPct(h.competitionSplit.AFL.edgePct)}\`** edge, \`p=${fmtP(h.competitionSplit.AFL.exactVigFreeP)}\`) | **AFLW-only** (Platt MOV-Elo) \`N=${h.competitionSplit.AFLW.n}\`, Win \`${fmtPct(h.competitionSplit.AFLW.winPct)}\` vs Exp \`${fmtPct(h.competitionSplit.AFLW.expectedWinPct)}\` (**\`${fmtSignedPct(h.competitionSplit.AFLW.edgePct)}\`** edge, \`p=${fmtP(h.competitionSplit.AFLW.exactVigFreeP)}\`)`,
        );
      if (splitNotes.length > 0) {
        md.push('');
        md.push(
          '- **AFL vs AFLW Transparency Audit (Read-Only Holdout Split):**',
        );
        md.push(...splitNotes);
      }
    }
    md.push('');
  }

  // --- Gap 2 ---
  md.push(
    '## 3. Gap 2 — Selective 4-Way Directional Line-Adjusted Opening CLV (`Euro-5`, `NRL`, `AFL`)',
  );
  md.push('');
  md.push(
    `- **Frozen Discovery Handicap Dispersions (\`σ_margin\`, pre-2022 only):** AFL \`σ_margin = ${gap2.sigmaMargins.AFL.sigma}\` (n=${gap2.sigmaMargins.AFL.n}) | NRL \`σ_margin = ${gap2.sigmaMargins.NRL.sigma}\` (n=${gap2.sigmaMargins.NRL.n}).`,
  );
  md.push(
    '- **Strict Non-Imputation Guard & 18d Pre-Open Buffer:** CLV evaluated strictly on rows with finite Opening AND Closing quotes/lines (`> 1.0`); AFL & NRL outcome states flushed strictly `<= kickoff - 18d`.',
  );
  md.push('');
  for (const [lg, d] of Object.entries(gap2.byLeague)) {
    md.push(
      `### ${d.label} (${d.discoveryLabel} -> ${d.holdoutLabel}, Frozen \`m = ${d.preRegisteredM}\`)`,
    );
    md.push('');
    md.push(
      mdTable(
        [
          'PreReg#',
          'Frozen Protocol',
          'Mkt',
          'Hold N',
          'Open ROI%',
          'CLV_prob%',
          'Excess CLV%',
          'FairEV%',
          'Beat Moved%',
          'Wilcoxon p',
          'SignFlip p',
          'BH-FDR q',
          '25-26 N / ExCLV%',
          'Verdict',
        ],
        d.holdoutLeaderboard.map((h) => [
          String(h.rankFromDiscovery),
          h.label,
          h.market,
          String(h.holdout.n),
          fmtSignedPct(h.holdout.flatOpenRoiPct),
          fmtSignedPct(h.holdout.meanClvProbPct),
          fmtSignedPct(h.holdout.meanExcessClvProbPct),
          fmtSignedPct(h.holdout.meanClvFairEvPct),
          fmtPct(h.holdout.beatCloseMovedPct),
          fmtP(h.holdout.wilcoxonExcessProbP),
          fmtP(h.holdout.signFlipExcessProbP),
          fmtP(h.holdout.fdrQ),
          h.recent2526
            ? `${h.recent2526.n} / ${fmtSignedPct(h.recent2526.meanExcessClvProbPct)}`
            : 'n/a',
          `\`${h.verdict}\``,
        ]),
      ),
    );
    md.push('');
  }

  // --- Gap 3 ---
  md.push(
    '## 4. Gap 3 — Game Totals (`Over / Under`) & Line-Adjusted Totals `CLV` Bench (`2015–2026`)',
  );
  md.push('');
  md.push(
    `- **Frozen Discovery Total Dispersions (\`σ_tot\`, pre-2022 only):** NFL \`${gap3.sigmaTotals.NFL.sigma}\` | Euro-5 \`${gap3.sigmaTotals.EURO5.sigma}\` | AFL \`${gap3.sigmaTotals.AFL.sigma}\` | NRL \`${gap3.sigmaTotals.NRL.sigma}\`.`,
  );
  md.push(
    '- **Exact Integer `PUSH` Accounting:** `actual_total === total_line` settles with `0` P/L (stake refunded), excluded from binary `Win / (Win + Loss)` (`N_decided`), included with `0` return in `Flat ROI%` and `0.25x Kelly` ledgers.',
  );
  md.push('');
  for (const [sp, d] of Object.entries(gap3.bySport)) {
    md.push(
      `### ${sp} Totals (${d.discoveryLabel} -> ${d.holdoutLabel}, Frozen \`m = ${d.preRegisteredM}\`)`,
    );
    md.push(
      `- **Totals Elastic-Net CV (5-Fold Purged):** \`α = ${d.totalsElasticNetCv.selectedAlpha}\`, \`λ = ${d.totalsElasticNetCv.selectedLambda}\`, PureMarketWonCV=\`${d.totalsElasticNetCv.pureMarketWonCv}\`, CV LogLoss \`${d.totalsElasticNetCv.cvBestLogLoss}\` vs Mkt \`${d.totalsElasticNetCv.cvMarketLogLoss}\` | Surviving Weights: ${formatSurvivingWeights(d.totalsElasticNetCv.survivingWeights, 'BINARY')}`,
    );
    md.push('');
    md.push(
      mdTable(
        [
          'PreReg#',
          'Frozen Totals Protocol',
          'N_dec (Push)',
          'Win%',
          'Edge%',
          'Exact p',
          'Flat ROI%',
          '0.25x Kelly%',
          'Totals CLV% (ExCLV%)',
          'CLV p',
          'BH-FDR q',
          '25-26 N / Edge%',
          'Verdict',
        ],
        d.holdoutLeaderboard.map((h) => [
          String(h.rankFromDiscovery),
          h.label,
          `${h.holdout.nDecided} (${h.holdout.pushes})`,
          fmtPct(h.holdout.winPct),
          fmtSignedPct(h.holdout.edgePct),
          fmtP(h.holdout.exactVigFreeP),
          fmtSignedPct(h.holdout.flatRoiPct),
          h.holdout.kellyCount > 0
            ? `${fmtSignedPct(h.holdout.kellyRoiPct)} (n=${h.holdout.kellyCount})`
            : '0.00% (n=0)',
          h.holdout.clv
            ? `${fmtSignedPct(h.holdout.clv.meanClvProbPct)} (${fmtSignedPct(h.holdout.clv.meanExcessClvProbPct)})`
            : 'n/a',
          h.holdout.clv ? fmtP(h.holdout.clv.primaryClvP) : 'n/a',
          fmtP(h.holdout.fdrQ),
          h.recent2526
            ? `${h.recent2526.nDecided} / ${fmtSignedPct(h.recent2526.edgePct)}`
            : 'n/a',
          `\`${h.verdict}\``,
        ]),
      ),
    );
    md.push('');
  }

  // --- Gap 4 ---
  md.push(
    '## 5. Gap 4 — Local-Fault `500 km` Seismic Synthesis, `CSEP` Reference-Intensity Molchan Diagram & `Kp >= 6` (`G2+`) Space-Weather Bench',
  );
  md.push('');
  md.push(
    '### 5.1 Local-Fault `500 km` Prior `M >= 6.0` Resonance × `VERIFIED_CORE` (`1973–2004` -> `2005–2026`)',
  );
  md.push('');
  const vcb = gap4.localFaultSynthesis.verifiedCoreBaseline;
  md.push(
    `- **VERIFIED_CORE Baselines (Without Local-Fault Ophis Overlay):** Full \`N=${vcb.bDropEtasFull.n}\`: \`High ETAS (>=q75)\` = \`${fmtNum(vcb.highEtasFull.enrichmentRatio, 3)}x\` (\`p=${fmtP(vcb.highEtasFull.pValue)}\`), \`b-Drop+ETAS\` = \`${fmtNum(vcb.bDropEtasFull.enrichmentRatio, 3)}x\` (\`p=${fmtP(vcb.bDropEtasFull.pValue)}\`), \`A-Seq LAIC Core\` = \`${fmtNum(vcb.laicCoreFull.enrichmentRatio, 3)}x\` (\`p=${fmtP(vcb.laicCoreFull.pValue)}\`) | Declustered \`N=${vcb.bDropEtasDeclust.n}\`: \`b-Drop+ETAS\` = \`${fmtNum(vcb.bDropEtasDeclust.enrichmentRatio, 3)}x\` (\`p=${fmtP(vcb.bDropEtasDeclust.pValue)}\`).`,
  );
  md.push(
    '- **Anti-Piggyback Marginal Sharpening Gate:** Coupled Local-Fault × `VERIFIED_CORE` arms MUST beat their parent `VERIFIED_CORE` baseline (`Marg Lift > 1.0x` and conditional permutation `Marg q < 0.05` strictly inside parent-active fault states) to earn `VERIFIED_CORE`.',
  );
  md.push('');
  md.push(
    mdTable(
      [
        'PreReg#',
        'Frozen Local-Fault Protocol',
        'Disc MargLift (p)',
        'Full N',
        'Full Hits',
        'Full Obs / Null',
        'Full Enrich (p)',
        'Marg Lift (p_marg)',
        'Marg q',
        'Declust N / Enrich (p)',
        'Verdict',
      ],
      gap4.localFaultSynthesis.holdoutLeaderboard.map((h) => {
        const dLift =
          h.isCoupled && h.discoveryMarginal
            ? h.discoveryMarginal.enrichmentRatio
            : h.discovery.enrichmentRatio;
        const dP =
          h.isCoupled && h.discoveryMarginal
            ? h.discoveryMarginal.pValue
            : h.discovery.pValue;
        return [
          String(h.rankFromDiscovery),
          h.label,
          `${fmtNum(dLift, 3)}x (${fmtP(dP)})`,
          String(h.holdout.n),
          String(h.holdout.observedHits),
          `${fmtPct(h.holdout.observedRate * 100)} / ${fmtPct(h.holdout.nullMeanRate * 100)}`,
          `${fmtNum(h.holdout.enrichmentRatio, 3)}x (${fmtP(h.holdout.pValue)})`,
          `${fmtNum(h.effectiveMarginalLift, 3)}x (${fmtP(h.effectiveMarginalP)})`,
          fmtP(h.effectiveMarginalFdrQ),
          `${h.declusteredHoldout.n} / ${fmtNum(h.declusteredHoldout.enrichmentRatio, 3)}x (${fmtP(h.declusteredHoldout.pValue)})`,
          `\`${h.verdict}\``,
        ];
      }),
    ),
  );
  md.push('');

  md.push(
    '### 5.2 Zechar & Jordan (2008) `CSEP` Reference-Intensity Molchan Error Diagram (Zero Ocean Dilution)',
  );
  md.push('');
  const ps = gap4.csepMolchan.panelSummary;
  const mf = gap4.csepMolchan.fullM7;
  const mdc = gap4.csepMolchan.declusteredM7;
  md.push(
    `- **Active Eligible Tectonic Domain:** \`${ps.activeEligibleCells} / ${ps.totalEarthCells}\` active \`5°×5°\` cells (\`n >= 40\` Discovery \`M >= 5.0\` within \`500 km\`; **\`${ps.aseismicCellsExcluded}\` aseismic ocean/craton dead-zone cells strictly excluded**), evaluated over \`${ps.sampleTimeSlices}\` Holdout slices (\`step=${ps.stepDays}d\`, \`${ps.totalActiveCellDays.toLocaleString()}\` active cell-days).`,
  );
  md.push(
    `- **Full \`M >= 7.0\` Holdout (\`N = ${mf.nTargets}\`):** Reference-Intensity **\`ASS_RI = ${fmtNum(mf.assRI, 4)}\`** (\`H₀ = 0.500\`), **\`MSS_RI = ${mf.mssRI >= 0 ? '+' : ''}${fmtNum(mf.mssRI, 4)}\`** (\`H₀ = 0.000\`) | Uniform Active Cell-Days \`ASS_active = ${fmtNum(mf.assActive, 4)}\`, \`MSS_active = ${mf.mssActive >= 0 ? '+' : ''}${fmtNum(mf.mssActive, 4)}\`.`,
  );
  md.push(
    `- **\`500km/60d\`-Declustered Independent \`M >= 7.0\` (\`N = ${mdc.nTargets}\`):** Reference-Intensity **\`ASS_RI = ${fmtNum(mdc.assRI, 4)}\`**, **\`MSS_RI = ${mdc.mssRI >= 0 ? '+' : ''}${fmtNum(mdc.mssRI, 4)}\`** | Uniform Active Cell-Days \`ASS_active = ${fmtNum(mdc.assActive, 4)}\`, \`MSS_active = ${mdc.mssActive >= 0 ? '+' : ''}${fmtNum(mdc.mssActive, 4)}\`.`,
  );
  md.push('');

  const molchanRows = [];
  for (const [catalogName, obj] of [
    [`Full M>=7.0 (N=${mf.nTargets})`, mf],
    [`Declustered M>=7.0 (N=${mdc.nTargets})`, mdc],
  ]) {
    for (const tierName of ['WATCH', 'WARNING', 'CRITICAL_LAIC']) {
      const t = obj.tiers[tierName];
      if (!t) continue;
      molchanRows.push([
        catalogName,
        `\`${tierName}\``,
        fmtPct(t.tauActive * 100, 2),
        fmtPct(t.tauRI * 100, 2),
        `${t.hits}/${t.nTargets}`,
        fmtPct(t.missRate * 100, 2),
        fmtPct(t.recall * 100, 2),
        `${fmtNum(t.probabilityGainRI, 3)}x`,
        `${fmtNum(t.probabilityGainActive, 3)}x`,
        fmtP(t.exactMolchanP),
        `${fmtNum(obj.assRI, 4)} / ${obj.mssRI >= 0 ? '+' : ''}${fmtNum(obj.mssRI, 4)}`,
      ]);
    }
  }
  md.push(
    mdTable(
      [
        'Catalog',
        'HUD Tier',
        'τ_active',
        'τ_RI',
        'Hits/N',
        'Miss Rate ν',
        'Recall (1-ν)',
        'Gain G (RI)',
        'Gain (Active)',
        'Molchan p',
        'ASS_RI / MSS_RI',
      ],
      molchanRows,
    ),
  );
  md.push('');

  md.push(
    '### 5.3 GFZ `Kp >= 6.0` (`Ap >= 48`, NOAA `G2+` Utility GIC Threshold) Space-Weather Power Check',
  );
  md.push('');
  md.push(
    `- **G2+ Onset Scale (4d refractory gap):** Discovery (\`1932–2004\`): \`${gap4.spaceWeatherG2.discOnsets}\` onsets -> Holdout (\`2005–2026\`): \`${gap4.spaceWeatherG2.holdOnsets}\` onsets vs \`5,000\` Season- & Solar-Cycle-Preserving \`±27d\` Bartels Jitter Nulls.`,
  );
  md.push('');
  md.push(
    mdTable(
      [
        'PreReg#',
        'Frozen G2+ Protocol',
        'Disc Enrich (p)',
        'Hold N',
        'Hits',
        'Obs Rate',
        'Null Rate',
        'Enrich',
        'p-value (5k)',
        'BH-FDR q',
        'Verdict',
      ],
      gap4.spaceWeatherG2.holdoutLeaderboard.map((h) => [
        String(h.rankFromDiscovery),
        h.label,
        `${fmtNum(h.discovery.enrichmentRatio, 3)}x (${fmtP(h.discovery.pValue)})`,
        String(h.holdout.n),
        String(h.holdout.observedHits),
        fmtPct(h.holdout.observedRate * 100),
        fmtPct(h.holdout.nullMeanRate * 100),
        `${fmtNum(h.holdout.enrichmentRatio, 3)}x`,
        fmtP(h.holdout.pValue),
        fmtP(h.holdout.fdrQ),
        `\`${h.verdict}\``,
      ]),
    ),
  );
  md.push('');

  // --- Gap 5 ---
  md.push(
    '## 6. Gap 5 — Binary & 3-Way Softmax Market-Offset `L1/L2` Elastic-Net Master Synthesizer (`m = 1` per Weekly Sport)',
  );
  md.push('');
  md.push(
    mdTable(
      [
        'Sport',
        'Model',
        'CV (α, λ)',
        'PureMkt Won CV?',
        'NZ / Total Feats',
        'Hold N',
        'Hold BSS',
        'Hold LLSkill',
        '+EV>2% N / Edge% / ROI% / p',
        '25-26 BSS / +EV>2% Edge%',
        'Verdict',
      ],
      Object.values(gap5.bySport).map((d) => [
        d.sport,
        d.mode === 'MULTICLASS' ? '3-Way Softmax' : 'Binary Logit',
        `(${d.cvSelection.selectedAlpha}, ${Number.isFinite(d.cvSelection.selectedLambda) ? d.cvSelection.selectedLambda : '∞'})`,
        String(d.cvSelection.pureMarketWonCv),
        `${d.frozenMasterModel.nonZeroCount}`,
        String(d.holdoutN),
        fmtNum(d.holdout.probMetrics.brierSkillScore, 5),
        fmtNum(d.holdout.probMetrics.logLossSkill, 5),
        `${d.holdout.ev2Portfolio.n} / ${fmtSignedPct(d.holdout.ev2Portfolio.edgePct)} / ${fmtSignedPct(d.holdout.ev2Portfolio.flatMlRoiPct)} / ${fmtP(d.holdout.ev2Portfolio.exactVigFreeP)}`,
        `${fmtNum(d.recent2526.probMetrics.brierSkillScore, 5)} / ${fmtSignedPct(d.recent2526.ev2Portfolio.edgePct)}`,
        `\`${d.verdict}\``,
      ]),
    ),
  );
  md.push('');

  md.push(
    '### 6.1 Surviving Non-Zero `L1` Weights vs `L1`-Zeroed Features (`pre-2022` 5-Fold Purged CV)',
  );
  md.push('');
  for (const d of Object.values(gap5.bySport)) {
    md.push(`- **${d.sport} (${d.mode}):**`);
    md.push(
      `  - **Frozen Master (\`m = 1\`):** \`α=${d.cvSelection.selectedAlpha}\`, \`λ=${d.cvSelection.selectedLambda}\`, CV LogLoss \`${d.cvSelection.cvBestLogLoss}\` vs Market \`${d.cvSelection.cvMarketLogLoss}\` (\`CV BSS=${d.cvSelection.cvBestBss}\`)`,
    );
    md.push(
      `  - **Surviving Non-Zero \`β_k\`:** ${formatSurvivingWeights(d.frozenMasterModel.survivingWeights, d.mode)}`,
    );
    md.push(
      `  - **\`L1\`-Zeroed Features (${d.frozenMasterModel.zeroedFeatures.length}):** ${d.frozenMasterModel.zeroedFeatures.map((f) => `\`${f}\``).join(', ') || '_None_'}`,
    );
    if (d.cvSelection.pureMarketWonCv) {
      md.push(
        `  - **Best Sparse Non-Zero Diagnostic (Not Promoted):** \`α=${d.diagnosticSparseModel.alpha}, λ=${d.diagnosticSparseModel.lambda}\` -> Weights: ${formatSurvivingWeights(d.diagnosticSparseModel.survivingWeights, d.mode)} | Holdout BSS=\`${fmtNum(d.diagnosticSparseModel.holdoutProbMetrics.brierSkillScore, 5)}\`, +EV>2% N=\`${d.diagnosticSparseModel.holdoutEv2Portfolio.n}\`, Edge=\`${fmtSignedPct(d.diagnosticSparseModel.holdoutEv2Portfolio.edgePct)}\`, ROI=\`${fmtSignedPct(d.diagnosticSparseModel.holdoutEv2Portfolio.flatMlRoiPct)}\``,
      );
    }
  }
  md.push('');

  // --- Section 7: Epistemic Confound Audit (morluto/rea Stages 3-4) ---
  md.push(
    '## 7. Epistemic Confound & Data-Integrity Audit (`morluto/rea` Stages 3–4)',
  );
  md.push('');
  const aflF = corpusCounts.corruptedScraperFiltered?.AFL || {};
  const nrlF = corpusCounts.corruptedScraperFiltered?.NRL || {};
  md.push(
    `1. **AusSportsBetting Scraper Sanity Guard (Zero-Lookahead):** \`computeLineAdjustedClv\` and \`loadAusXlsxFullMarkets\` enforce a strict two-way bookmaker overround check (\`overround ∈ [0.99, 1.25]\`) plus pre-match balanced-line price bounds (\`[1.25, 4.50]\` on Handicap & Totals pairs) to eliminate dropped-decimal scraper typos (e.g., April 2026 NRL \`Away Line Odds Open = 17.0 / 19.0\` yielding impossible negative overround \`0.634\`) and mid-game live scrapes (\`1.11 / 6.50\`). Rejected rows: **NRL** \`ML=${nrlF.ml ?? 0}, Hcap=${nrlF.handicap ?? 0}, Totals=${nrlF.totals ?? 0}\` | **AFL** \`ML=${aflF.ml ?? 0}, Hcap=${aflF.handicap ?? 0}, Totals=${aflF.totals ?? 0}\`.`,
  );
  md.push(
    '2. **AFL vs AFLW Competition Split Transparency:** In Gap 1, `AFL_AFLW` combines Squiggle market probabilities (AFL) with Discovery-only Platt-calibrated MOV-Elo probabilities (AFLW). Both competitions are independently audited above to verify that Holdout edge is not an artifact of uncalibrated AFLW baselines.',
  );
  md.push(
    '3. **Gap 4.1 Anti-Piggyback Marginal Sharpening Guard:** Local-Fault `500 km` temporal resonance arms coupled with Stage 2.2 `VERIFIED_CORE` (`High ETAS`, `b-Drop+ETAS`, `LAIC Core`) are evaluated via a **Conditional Space-Time Permutation Test** strictly within parent-active fault states so an uninformative Local-Fault overlay can NEVER inherit `VERIFIED_CORE` by piggybacking on `Aki-Utsu b-Drop + Ogata ETAS`.',
  );
  md.push(
    '4. **Gap 4.3 GFZ `G2+` Refractory-Gap Confound:** Because independent `Kp >= 6.0` (`Ap >= 48`) storm onsets enforce a 4-day refractory declustering gap, short-horizon (`tau = 2d`) self-exciting Hawkes naturally shows mechanical depletion (`< 1.0x`), whereas `27.2753d` Bartels Coronal-Hole recurrence operates far outside the 4-day gap and is tested cleanly against `5,000` season- & solar-cycle-preserving `±27d` Bartels jitter nulls.',
  );
  md.push(
    '5. **Zero Holdout Leakage & MLB Necropolis Lock:** All standardization (`means`/`stds`), dispersion (`σ_tot`, `σ_margin`), quantiles, Platt parameters, and `L1/L2` Elastic-Net `(α, λ)` selection were frozen strictly inside Phase 1 Discovery via 5-fold Purged Expanding-Window CV (`embargo = 45d`). MLB remains permanently locked in Necropolis (`PERMANENTLY_LOCKED_NECROPOLIS`).',
  );
  md.push('');

  return `${md.join('\n')}\n`;
}

export async function runStage23UnifiedSynthesis({
  allowLiveFetch = true,
} = {}) {
  const tStart = Date.now();
  const secSince = (t0) => Math.round(((Date.now() - t0) / 1000) * 100) / 100;

  // 1. Load cached corpora in parallel (reusing .gev-cache/stage21 & stage22)
  const tLoad = Date.now();
  const [
    nflCorpus,
    aflCorpus,
    gfzCorpus,
    usgsM50Corpus,
    soccerCorpus,
    nrlCorpus,
  ] = await Promise.all([
    loadCorpus1Nfl({ allowLiveFetch }),
    loadCorpus4AflAndAflw({ allowLiveFetch }),
    loadCorpus7GfzGeomagnetic({ allowLiveFetch }),
    loadUsgsM50Catalog({ allowLiveFetch }),
    loadSoccerOpenCloseCorpus({ allowLiveFetch }),
    loadNrlOpenCloseCorpus({ allowLiveFetch }),
  ]);
  const aflFullXlsx = loadAusXlsxFullMarkets('AFL');
  const nrlFullXlsx = loadAusXlsxFullMarkets('NRL');
  const loadSec = secSince(tLoad);
  console.log(`[Stage 2.3] Loaded corpora in ${loadSec}s`);

  // 2. Single-pass walk-forward extraction for weekly sports + 18d-buffered AusSportsBetting
  const tExtract = Date.now();
  const weeklySportsRows = extractStage23WeeklySportsRows({
    nflCorpus,
    aflCorpus,
    soccerCorpus,
    nrlCorpus,
  });
  const aflBufferedRows = extractAusBufferedRows(aflFullXlsx, {
    preOpenBufferDays: 18,
  });
  const nrlBufferedRows = extractAusBufferedRows(nrlFullXlsx, {
    preOpenBufferDays: 18,
  });
  const extractSec = secSince(tExtract);
  console.log(
    `[Stage 2.3] Extracted weekly & 18d-buffered rows in ${extractSec}s`,
  );

  // 3. Gap 1 — Per-Sport Stratified Stage 2.1 × 2.2
  const tG1 = Date.now();
  const gap1 = runGap1PerSportStratified(weeklySportsRows, {
    discoveryTrials: 1000,
    holdoutTrials: 5000,
    topM: 4,
  });
  const gap1Sec = secSince(tG1);
  console.log(`[Stage 2.3] Gap 1 complete in ${gap1Sec}s`);

  // 4. Gap 2 — Selective 4-Way Directional Line-Adjusted Opening CLV
  const tG2 = Date.now();
  const gap2 = runGap2SelectiveDirectionalClv({
    soccerRows: weeklySportsRows.soccer,
    aflBufferedRows,
    nrlBufferedRows,
    discoveryTrials: 1500,
    holdoutTrials: 5000,
    topM: 4,
  });
  const gap2Sec = secSince(tG2);
  console.log(`[Stage 2.3] Gap 2 (CLV) complete in ${gap2Sec}s`);

  // 5. Gap 3 — Game Totals & Totals CLV Bench
  const tG3 = Date.now();
  const gap3 = runGap3TotalsBench({
    nflRows: weeklySportsRows.nfl,
    soccerRows: weeklySportsRows.soccer,
    aflBufferedRows,
    nrlBufferedRows,
    discoveryTrials: 1500,
    holdoutTrials: 5000,
    topM: 4,
  });
  const gap3Sec = secSince(tG3);
  console.log(`[Stage 2.3] Gap 3 (Totals) complete in ${gap3Sec}s`);

  // 6. Gap 4 — Local-Fault 500 km Seismic, CSEP Molchan & GFZ G2+
  const tG4 = Date.now();
  const gap4 = runGap4SeismicMolchanAndG2({
    usgsM50Corpus,
    gfzCorpus,
    discoveryTrials: 1500,
    holdoutTrials: 5000,
    topM: 4,
  });
  const gap4Sec = secSince(tG4);
  console.log(
    `[Stage 2.3] Gap 4 (Seismic/Molchan/G2+) complete in ${gap4Sec}s`,
  );

  // 7. Gap 5 — Binary & 3-Way Softmax Market-Offset L1/L2 Elastic-Net Master
  const tG5 = Date.now();
  const gap5 = runGap5MarketOffsetElasticNet(weeklySportsRows, {
    holdoutTrials: 5000,
    embargoDays: 45,
  });
  const gap5Sec = secSince(tG5);
  console.log(`[Stage 2.3] Gap 5 (Elastic-Net Master) complete in ${gap5Sec}s`);

  const timings = {
    load: loadSec,
    extract: extractSec,
    gap1: gap1Sec,
    gap2: gap2Sec,
    gap3: gap3Sec,
    gap4: gap4Sec,
    gap5: gap5Sec,
    total: secSince(tStart),
  };

  const corpusCounts = {
    nfl: weeklySportsRows.nfl.length,
    nflDomeImputed: weeklySportsRows.nflMetaDiagnostics.domeImputed,
    nflDefaultJuice: weeklySportsRows.nflMetaDiagnostics.defaultJuiceCount,
    aflAll: weeklySportsRows.afl.length,
    aflXlsx: aflFullXlsx.totalGames,
    soccer: weeklySportsRows.soccer.length,
    soccerTotalsPaired: weeklySportsRows.soccerTotalsDiagnostics.pairedClvCount,
    nrl: weeklySportsRows.nrl.length,
    nrlXlsx: nrlFullXlsx.totalGames,
    corruptedScraperFiltered: {
      AFL: {
        ml: aflFullXlsx.corruptedMlFiltered,
        handicap: aflFullXlsx.corruptedHcapFiltered,
        totals: aflFullXlsx.corruptedTotFiltered,
      },
      NRL: {
        ml: nrlFullXlsx.corruptedMlFiltered,
        handicap: nrlFullXlsx.corruptedHcapFiltered,
        totals: nrlFullXlsx.corruptedTotFiltered,
      },
    },
    usgsM50: usgsM50Corpus.totalEvents,
    usgsM7: usgsM50Corpus.m7Count,
    gfzDays: gfzCorpus.totalDays,
  };

  const generatedAt = new Date().toISOString();
  const priorSummaries = loadPriorStageSummaries();

  const manifest = buildProductionManifest({
    generatedAt,
    timings,
    corpusCounts,
    gap1,
    gap2,
    gap3,
    gap4,
    gap5,
    priorSummaries,
  });

  const reportMd = renderMarkdownReport({
    generatedAt,
    timings,
    corpusCounts,
    gap1,
    gap2,
    gap3,
    gap4,
    gap5,
    manifest,
  });

  fs.mkdirSync(path.dirname(STAGE23_MANIFEST_PATH), { recursive: true });
  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  fs.writeFileSync(STAGE23_MANIFEST_PATH, manifestJson, 'utf8');
  fs.writeFileSync(STAGE23_REPORT_PATH, reportMd, 'utf8');

  const manifestBytes = Buffer.byteLength(manifestJson, 'utf8');
  if (manifestBytes >= 200 * 1024) {
    throw new Error(
      `stage23_production_manifest.json exceeded 200 KB cap (${manifestBytes} bytes)`,
    );
  }

  return {
    timings,
    corpusCounts,
    manifestBytes,
    reportPath: STAGE23_REPORT_PATH,
    manifestPath: STAGE23_MANIFEST_PATH,
    gap1,
    gap2,
    gap3,
    gap4,
    gap5,
    manifest,
  };
}

// Run when invoked directly via CLI
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const res = await runStage23UnifiedSynthesis({ allowLiveFetch: true });
  console.log(
    `[Stage 2.3] Complete in ${res.timings.total}s | Manifest: ${(res.manifestBytes / 1024).toFixed(1)} KB (< 200 KB)`,
  );
  console.log(
    `[Stage 2.3] Stage 2.3 Verdicts: VERIFIED_CORE=${res.manifest.summaryCounts.stage23Only.verifiedCore}, EXPERIMENTAL_OPT_IN=${res.manifest.summaryCounts.stage23Only.experimentalOptIn}, QUARANTINED_NOISE=${res.manifest.summaryCounts.stage23Only.quarantinedNoise}`,
  );
  console.log(
    `[Stage 2.3] Unified Manifest Totals (S2.1-S2.3): VERIFIED_CORE=${res.manifest.summaryCounts.verifiedCore}, EXPERIMENTAL_OPT_IN=${res.manifest.summaryCounts.experimentalOptIn}, QUARANTINED_NOISE=${res.manifest.summaryCounts.quarantinedNoise}`,
  );
  console.log(`[Stage 2.3] Report: ${res.reportPath}`);
  console.log(`[Stage 2.3] Manifest: ${res.manifestPath}`);
}
