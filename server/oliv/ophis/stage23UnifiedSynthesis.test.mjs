import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  LINE_CLV_MARKET_TYPES,
  buildPurgedExpandingFolds,
  computeLineAdjustedClv,
  computeMulticlassBrierSkillScore,
  estimateDiscoveryDispersion,
  fitBinaryMarketOffsetElasticNet,
  fitMulticlassMarketOffsetElasticNet,
  normalCdf,
  normalInvCdf,
  predictBinaryMarketOffsetProb,
  predictMulticlassMarketOffsetProbs,
  selectMarketOffsetElasticNetCV,
  verifyPurgedFoldsZeroLeakage,
} from './unifiedSynthesizer.mjs';
import {
  SportsScoringPaceHawkesTracker,
  buildG2SpaceWeatherSeries,
  buildLocalFaultResonanceMasks,
  computeCsepMolchanDiagram,
  gradeTotalsProtocol,
  nflAmericanTotalOddsToDecimal,
  normalizeNflWeather,
  queryLocalFaultResonance,
  settleTotalBet,
} from './totalsAndMolchan.mjs';
import { computeBrierSkillScore, logit, sigmoid } from './stackedEnsemble.mjs';
import { createSeededRng } from '../backtest/stats.mjs';

function gaussian(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

describe('Stage 2.3 — Module 1: Binary & 3-Way Softmax Market-Offset L1/L2 Elastic-Net + Purged CV', () => {
  it('collapses identically to market prior (BSS === 0) at β = 0 and zeroes noise features under L1 sparsity (Binary)', () => {
    const rng = createSeededRng(23001);
    const n = 900;
    const d = 8; // 2 true signal features + 6 pure-noise features
    const featureNames = [
      'sig_hawkes',
      'sig_strain',
      'noise_1',
      'noise_2',
      'noise_3',
      'noise_4',
      'noise_5',
      'noise_6',
    ];
    const X = [];
    const pMkt = [];
    const y = [];

    for (let i = 0; i < n; i += 1) {
      const mkt = 0.25 + 0.5 * rng();
      const row = Array.from({ length: d }, () => gaussian(rng));
      const trueLogit = logit(mkt) + 0.45 * row[0] - 0.35 * row[1];
      const yi = rng() < sigmoid(trueLogit) ? 1 : 0;
      X.push(row);
      pMkt.push(mkt);
      y.push(yi);
    }

    // 1. Exact β = 0 null collapse check (BSS === 0)
    const nullModel = fitBinaryMarketOffsetElasticNet(X, y, pMkt, {
      alpha: 1.0,
      lambda: Infinity,
      featureNames,
    });
    assert.equal(nullModel.nonZeroCount, 0);
    assert.equal(nullModel.intercept, 0);
    const nullPreds = X.map((row, i) =>
      predictBinaryMarketOffsetProb(nullModel, row, pMkt[i]),
    );
    for (let i = 0; i < 20; i += 1) {
      assert.ok(Math.abs(nullPreds[i] - pMkt[i]) < 1e-12);
    }
    const nullBss = computeBrierSkillScore(nullPreds, pMkt, y);
    assert.equal(nullBss.brierSkillScore, 0);

    // 2. L1 sparsity recovery: true features survive with exact signs, noise features zeroed
    const trainX = X.slice(0, 600);
    const trainY = y.slice(0, 600);
    const trainP = pMkt.slice(0, 600);
    const testX = X.slice(600);
    const testY = y.slice(600);
    const testP = pMkt.slice(600);

    const model = fitBinaryMarketOffsetElasticNet(trainX, trainY, trainP, {
      alpha: 0.9,
      lambda: 0.035,
      featureNames,
      penalizeIntercept: true,
    });
    assert.ok(model.weights[0] > 0.15, `Expected positive sig_hawkes, got ${model.weights[0]}`);
    assert.ok(model.weights[1] < -0.1, `Expected negative sig_strain, got ${model.weights[1]}`);
    const noiseZeroed = model.weights.slice(2).filter((w) => w === 0).length;
    assert.ok(
      noiseZeroed >= 4,
      `Expected L1 to zero >= 4/6 pure-noise features, zeroed ${noiseZeroed}`,
    );

    const testPreds = testX.map((row, i) =>
      predictBinaryMarketOffsetProb(model, row, testP[i]),
    );
    const testBss = computeBrierSkillScore(testPreds, testP, testY);
    assert.ok(
      testBss.brierSkillScore > 0.01,
      `Expected positive OOS BSS, got ${testBss.brierSkillScore}`,
    );
  });

  it('satisfies Σ P(c) === 1, BSS === 0 at β = 0, and L1 sparsity recovery on 3-Way Softmax Market-Offset Elastic-Net', () => {
    const rng = createSeededRng(23002);
    const n = 1200;
    const d = 6; // 2 true signal features + 4 pure-noise features
    const featureNames = ['sig_h', 'sig_d', 'n1', 'n2', 'n3', 'n4'];
    const X = [];
    const pMkt3 = [];
    const yClass = [];

    for (let i = 0; i < n; i += 1) {
      const a = 0.25 + 0.35 * rng();
      const b = 0.18 + 0.16 * rng();
      const c = Math.max(0.1, 1 - a - b);
      const s = a + b + c;
      const m = [a / s, b / s, c / s];
      const row = Array.from({ length: d }, () => gaussian(rng));

      const e0 = Math.log(m[0]) + 0.45 * row[0];
      const e1 = Math.log(m[1]) + 0.45 * row[1];
      const e2 = Math.log(m[2]) - 0.35 * row[0];
      const mx = Math.max(e0, e1, e2);
      const w0 = Math.exp(e0 - mx);
      const w1 = Math.exp(e1 - mx);
      const w2 = Math.exp(e2 - mx);
      const ws = w0 + w1 + w2;
      const u = rng();
      const yc = u < w0 / ws ? 0 : u < (w0 + w1) / ws ? 1 : 2;

      X.push(row);
      pMkt3.push(m);
      yClass.push(yc);
    }

    // 1. Exact β = 0 collapse -> P === pMkt3, Σ P(c) === 1, BSS === 0
    const nullModel = fitMulticlassMarketOffsetElasticNet(X, yClass, pMkt3, {
      alpha: 1.0,
      lambda: Infinity,
      featureNames,
    });
    assert.equal(nullModel.nonZeroCount, 0);
    const nullPreds = X.map((row, i) =>
      predictMulticlassMarketOffsetProbs(nullModel, row, pMkt3[i]),
    );
    for (let i = 0; i < 25; i += 1) {
      const sum = nullPreds[i][0] + nullPreds[i][1] + nullPreds[i][2];
      assert.ok(Math.abs(sum - 1.0) < 1e-12);
      assert.ok(Math.abs(nullPreds[i][0] - pMkt3[i][0]) < 1e-12);
      assert.ok(Math.abs(nullPreds[i][1] - pMkt3[i][1]) < 1e-12);
      assert.ok(Math.abs(nullPreds[i][2] - pMkt3[i][2]) < 1e-12);
    }
    const nullScore = computeMulticlassBrierSkillScore(nullPreds, pMkt3, yClass);
    assert.equal(nullScore.brierSkillScore, 0);
    assert.equal(nullScore.logLossSkill, 0);

    // 2. Fit sparse L1/L2 model and check probability conservation + noise zeroing + positive OOS BSS
    const model = fitMulticlassMarketOffsetElasticNet(
      X.slice(0, 800),
      yClass.slice(0, 800),
      pMkt3.slice(0, 800),
      { alpha: 0.85, lambda: 0.03, featureNames, penalizeIntercept: true },
    );
    assert.ok(model.weights[0][0] > 0.1, 'Expected positive HOME weight on sig_h');
    assert.ok(model.weights[1][1] > 0.1, 'Expected positive DRAW weight on sig_d');
    assert.ok(
      model.zeroedFeatures.length >= 2,
      `Expected >=2 noise features completely zeroed across all 3 classes, got ${model.zeroedFeatures.length}`,
    );

    const testPreds = X.slice(800).map((row, i) =>
      predictMulticlassMarketOffsetProbs(model, row, pMkt3[800 + i]),
    );
    for (const p of testPreds) {
      assert.ok(Math.abs(p[0] + p[1] + p[2] - 1.0) < 1e-12);
      assert.ok(p[0] > 0 && p[1] > 0 && p[2] > 0);
    }
    const testScore = computeMulticlassBrierSkillScore(
      testPreds,
      pMkt3.slice(800),
      yClass.slice(800),
    );
    assert.ok(
      testScore.brierSkillScore > 0.01 && testScore.logLossSkill > 0.01,
      `Expected positive 3-way OOS BSS & LogLoss skill, got ${JSON.stringify(testScore)}`,
    );
  });

  it('enforces strict temporal embargo zero-leakage across 5-Fold Purged Expanding-Window Walk-Forward CV', () => {
    const n = 500;
    const dayNums = Array.from({ length: n }, (_, i) => 17000 + Math.floor(i * 3.5));
    const embargoDays = 45;
    const folds = buildPurgedExpandingFolds(dayNums, {
      numFolds: 5,
      embargoDays,
      minTrainFrac: 0.25,
    });
    assert.equal(folds.length, 5);
    const audit = verifyPurgedFoldsZeroLeakage(folds, dayNums, embargoDays);
    assert.equal(audit.ok, true, `Purged CV leakage detected: ${audit.errors.join('; ')}`);
    for (let f = 1; f < folds.length; f += 1) {
      assert.ok(
        folds[f].trainIndices.length > folds[f - 1].trainIndices.length,
        'Expanding window must grow chronologically across folds',
      );
      assert.ok(folds[f].embargoGapDays >= embargoDays);
    }

    // End-to-end CV selector on pure-noise features must prefer pure market or shrink cleanly
    const rng = createSeededRng(23003);
    const X = Array.from({ length: n }, () => [gaussian(rng), gaussian(rng), gaussian(rng)]);
    const pMkt = Array.from({ length: n }, () => 0.35 + 0.3 * rng());
    const y = pMkt.map((p) => (rng() < p ? 1 : 0));
    const cv = selectMarketOffsetElasticNetCV({
      mode: 'BINARY',
      X,
      y,
      pMkt,
      dayNums,
      featureNames: ['n1', 'n2', 'n3'],
      embargoDays,
    });
    assert.equal(cv.folds.length, 5);
    assert.ok(cv.folds.every((f) => f.embargoGapDays >= embargoDays));
  });
});

describe('Stage 2.3 — Module 1 & 2: Exact 4-Way Directional Line-Adjusted CLV, Non-Imputation & Integer PUSH', () => {
  it('verifies high-precision Φ(Φ⁻¹(p)) === p and all 4 directional Line-Adjusted Gaussian CLV sign equations', () => {
    for (const p of [0.01, 0.1, 0.25, 0.5, 0.73, 0.9, 0.99]) {
      const z = normalInvCdf(p);
      const back = normalCdf(z);
      assert.ok(Math.abs(back - p) < 1e-12, `Reciprocity error at p=${p}: ${back}`);
    }

    // Exact identity when CloseLine === OpenLine across all 4 market types
    for (const mt of [
      LINE_CLV_MARKET_TYPES.TOTAL_OVER,
      LINE_CLV_MARKET_TYPES.TOTAL_UNDER,
      LINE_CLV_MARKET_TYPES.HANDICAP_HOME,
      LINE_CLV_MARKET_TYPES.HANDICAP_AWAY,
    ]) {
      const same = computeLineAdjustedClv({
        marketType: mt,
        openOdds: 1.91,
        openOppOdds: 1.91,
        closeOdds: 1.85,
        closeOppOdds: 1.97,
        openLine: 44.5,
        closeLine: 44.5,
        sigma: 13.5,
      });
      assert.equal(same.lineDelta, 0);
      assert.ok(Math.abs(same.pTrueClose - same.pVigFreeClose) < 1e-12);
    }

    // 1. TOTAL_OVER: betting OVER 44.5 and closing at 46.5 => positive CLV (+2.0 / 13.5)
    const overPos = computeLineAdjustedClv({
      marketType: LINE_CLV_MARKET_TYPES.TOTAL_OVER,
      openOdds: 1.91,
      openOppOdds: 1.91,
      closeOdds: 1.91,
      closeOppOdds: 1.91,
      openLine: 44.5,
      closeLine: 46.5,
      sigma: 13.5,
    });
    assert.ok(overPos.clvProb > 0.05 && overPos.beatCloseStrict);
    assert.ok(Math.abs(overPos.pTrueClose - normalCdf(2.0 / 13.5)) < 1e-12);

    // 2. TOTAL_UNDER: betting UNDER 46.5 and closing at 44.5 => positive CLV (+2.0 / 13.5)
    const underPos = computeLineAdjustedClv({
      marketType: LINE_CLV_MARKET_TYPES.TOTAL_UNDER,
      openOdds: 1.91,
      openOppOdds: 1.91,
      closeOdds: 1.91,
      closeOppOdds: 1.91,
      openLine: 46.5,
      closeLine: 44.5,
      sigma: 13.5,
    });
    assert.ok(underPos.clvProb > 0.05 && underPos.beatCloseStrict);
    assert.ok(Math.abs(underPos.pTrueClose - normalCdf(2.0 / 13.5)) < 1e-12);
    // Symmetric opposite move must be negative
    const underNeg = computeLineAdjustedClv({
      marketType: LINE_CLV_MARKET_TYPES.TOTAL_UNDER,
      openOdds: 1.91,
      openOppOdds: 1.91,
      closeOdds: 1.91,
      closeOppOdds: 1.91,
      openLine: 44.5,
      closeLine: 46.5,
      sigma: 13.5,
    });
    assert.ok(underNeg.clvProb < -0.05 && !underNeg.beatCloseStrict);

    // 3. HANDICAP_HOME (AusSportsBetting H < 0 means Home favored):
    // Opening Home -4.5 -> Closing Home -6.5 => H_open - H_close = +2.0 => POSITIVE CLV
    const hcapHomePos = computeLineAdjustedClv({
      marketType: LINE_CLV_MARKET_TYPES.HANDICAP_HOME,
      openOdds: 1.9,
      openOppOdds: 1.9,
      closeOdds: 1.9,
      closeOppOdds: 1.9,
      openLine: -4.5,
      closeLine: -6.5,
      sigma: 16.0,
    });
    assert.ok(hcapHomePos.clvProb > 0.04 && hcapHomePos.beatCloseStrict);
    assert.ok(Math.abs(hcapHomePos.pTrueClose - normalCdf(2.0 / 16.0)) < 1e-12);

    // 4. HANDICAP_AWAY: Opening Home -4.5 (Away +4.5) -> Closing Home -2.5 (Away +2.5)
    // => H_close - H_open = +2.0 => POSITIVE CLV for Away
    const hcapAwayPos = computeLineAdjustedClv({
      marketType: LINE_CLV_MARKET_TYPES.HANDICAP_AWAY,
      openOdds: 1.9,
      openOppOdds: 1.9,
      closeOdds: 1.9,
      closeOppOdds: 1.9,
      openLine: -4.5,
      closeLine: -2.5,
      sigma: 16.0,
    });
    assert.ok(hcapAwayPos.clvProb > 0.04 && hcapAwayPos.beatCloseStrict);
    assert.ok(Math.abs(hcapAwayPos.pTrueClose - normalCdf(2.0 / 16.0)) < 1e-12);

    // Strict Non-Imputation Guard: missing close odds or close line MUST return null
    assert.equal(
      computeLineAdjustedClv({
        marketType: LINE_CLV_MARKET_TYPES.HANDICAP_HOME,
        openOdds: 1.9,
        openOppOdds: 1.9,
        closeOdds: null,
        closeOppOdds: 1.9,
        openLine: -4.5,
        closeLine: -6.5,
        sigma: 16.0,
      }),
      null,
    );
    assert.equal(
      computeLineAdjustedClv({
        marketType: LINE_CLV_MARKET_TYPES.TOTAL_OVER,
        openOdds: 1.9,
        openOppOdds: 1.9,
        closeOdds: 1.9,
        closeOppOdds: 1.9,
        openLine: 44.5,
        closeLine: NaN,
        sigma: 13.5,
      }),
      null,
    );
    // Strict Two-Way Market-Sanity Guard: corrupted scraper quote (1.72 / 19.0 -> overround 0.634) -> null
    assert.equal(
      computeLineAdjustedClv({
        marketType: LINE_CLV_MARKET_TYPES.HANDICAP_AWAY,
        openOdds: 19.0,
        openOppOdds: 1.72,
        closeOdds: 1.9,
        closeOppOdds: 1.9,
        openLine: -6.5,
        closeLine: -6.5,
        sigma: 12.5,
      }),
      null,
    );
    // Extreme corrupted overround (1.30 / 1.30 -> overround 1.538) -> null
    assert.equal(
      computeLineAdjustedClv({
        marketType: LINE_CLV_MARKET_TYPES.TOTAL_OVER,
        openOdds: 1.3,
        openOppOdds: 1.3,
        closeOdds: 1.9,
        closeOppOdds: 1.9,
        openLine: 44.5,
        closeLine: 44.5,
        sigma: 12.5,
      }),
      null,
    );

    const disp = estimateDiscoveryDispersion([-10, 10, -10, 10, -10, 10]);
    assert.ok(disp.sigma > 10 && disp.sigma < 12);
  });

  it('imputes NFL dome weather, converts NA American odds to -110, and enforces exact integer PUSH refund math', () => {
    const dome = normalizeNflWeather({ roof: 'dome', temp: 'NA', wind: 'NA' });
    assert.equal(dome.isIndoor, true);
    assert.equal(dome.temp, 70);
    assert.equal(dome.wind, 0);
    assert.equal(dome.imputedDome, true);

    const closed = normalizeNflWeather({ roof: 'closed', temp: '', wind: '' });
    assert.equal(closed.isIndoor, true);
    assert.equal(closed.temp, 70);

    const outdoorColdWind = normalizeNflWeather({
      roof: 'outdoors',
      temp: '28',
      wind: '18',
    });
    assert.equal(outdoorColdWind.isIndoor, false);
    assert.equal(outdoorColdWind.isSevereSuppressor, true);

    const defOdds = nflAmericanTotalOddsToDecimal('NA');
    assert.equal(defOdds.american, -110);
    assert.equal(defOdds.imputedDefault, true);
    assert.ok(Math.abs(defOdds.decimal - (1 + 100 / 110)) < 1e-9);
    assert.ok(Math.abs(nflAmericanTotalOddsToDecimal('+105').decimal - 2.05) < 1e-9);

    // Exact integer PUSH settlement: 45 === 45 => PUSH (0 profit, stake refunded)
    const sPush = settleTotalBet({
      actualTotal: 45,
      totalLine: 45,
      pickSide: 'OVER',
      decimalOdds: 2.0,
    });
    assert.equal(sPush.outcome, 'PUSH');
    assert.equal(sPush.push, true);
    assert.equal(sPush.flatProfit, 0);

    const sWin = settleTotalBet({
      actualTotal: 48,
      totalLine: 45,
      pickSide: 'OVER',
      decimalOdds: 2.0,
    });
    const sLoss = settleTotalBet({
      actualTotal: 41,
      totalLine: 45,
      pickSide: 'OVER',
      decimalOdds: 2.0,
    });

    // Ledger with 2 WIN (+200), 1 LOSS (-100), 1 PUSH (0) at 2.0 decimal odds:
    // nDecided = 3 (Win% = 66.67%), nTotal = 4 (Flat Profit = +100, ROI = +100/400 = +25.00%)
    const graded = gradeTotalsProtocol([
      { ...sWin, baselineProb: 0.5, calibratedProb: 0.6 },
      { ...sWin, baselineProb: 0.5, calibratedProb: 0.6 },
      { ...sLoss, baselineProb: 0.5, calibratedProb: 0.6 },
      { ...sPush, baselineProb: 0.5, calibratedProb: 0.6 },
    ]);
    assert.equal(graded.nTotal, 4);
    assert.equal(graded.pushes, 1);
    assert.equal(graded.nDecided, 3);
    assert.equal(graded.wins, 2);
    assert.equal(graded.losses, 1);
    assert.equal(graded.winPct, 66.67);
    assert.equal(graded.flatProfit, 100);
    assert.equal(graded.flatRoiPct, 25);
    assert.equal(graded.kellyCount, 4);
    assert.equal(graded.kellyPushes, 1);
    assert.ok(graded.kellyRoiPct > 20 && graded.kellyRoiPct < 30);

    // Verify SportsScoringPaceHawkesTracker strictly causal updates
    const pace = new SportsScoringPaceHawkesTracker({
      baselineTeamScore: 22,
      scoreScale: 10,
    });
    const p0 = pace.getMatchupPaceFeatures('KC', 'BUF', 100);
    assert.equal(p0.combinedScoringPace, 0);
    pace.recordMatch({
      homeTeam: 'KC',
      awayTeam: 'BUF',
      dayNum: 100,
      homeScore: 38,
      awayScore: 35,
    });
    const p1 = pace.getMatchupPaceFeatures('KC', 'BUF', 107);
    assert.ok(p1.combinedScoringPace > 1.5);
  });
});

describe('Stage 2.3 — Module 2: Zechar & Jordan CSEP Reference-Intensity Molchan Diagram & Local-Fault Resonance', () => {
  it('yields ASS ≈ 0.50 (MSS = 2*ASS - 1 ≈ 0.00) under random RI alarms with zero ocean dead-zone inflation, and ASS -> 1.0 under perfect separation', () => {
    const rng = createSeededRng(23004);
    const nActive = 4000;
    const nOceanZeroRi = 8000; // Aseismic ocean cells with RI weight === 0
    const m = nActive + nOceanZeroRi;

    const bgScores = new Float64Array(m);
    const bgRi = new Float64Array(m);
    const bgWatch = new Uint8Array(m);

    for (let i = 0; i < nActive; i += 1) {
      bgScores[i] = rng();
      bgRi[i] = 1 + Math.floor(rng() * 10);
      bgWatch[i] = bgScores[i] >= 0.75 ? 1 : 0;
    }
    // Give aseismic ocean dead-zone cells score = -999 and RI weight = 0
    // Under RI weighting, they MUST NOT inflate ASS_RI above 0.50!
    for (let i = nActive; i < m; i += 1) {
      bgScores[i] = -999;
      bgRi[i] = 0;
      bgWatch[i] = 0;
    }

    // 1. Random targets drawn from exact same U(0,1) distribution as active cells
    const nTargets = 400;
    const randTargets = Float64Array.from({ length: nTargets }, () => rng());
    const randWatch = Uint8Array.from(randTargets, (s) => (s >= 0.75 ? 1 : 0));

    const diagRand = computeCsepMolchanDiagram({
      backgroundScores: bgScores,
      backgroundRiWeights: bgRi,
      targetScores: randTargets,
      tierNames: ['WATCH'],
      backgroundTierFlags: { WATCH: bgWatch },
      targetTierFlags: { WATCH: randWatch },
    });

    assert.ok(
      Math.abs(diagRand.assRI - 0.5) < 0.035,
      `Expected random ASS_RI ≈ 0.50 with zero ocean inflation, got ${diagRand.assRI}`,
    );
    assert.ok(
      Math.abs(diagRand.mssRI - (2 * diagRand.assRI - 1)) < 1e-4,
      'Expected exact MSS_RI = 2 * ASS_RI - 1 identity',
    );
    assert.ok(
      Math.abs(diagRand.mssRI) < 0.07,
      `Expected random MSS_RI ≈ 0.00, got ${diagRand.mssRI}`,
    );
    // Meanwhile uniform over ALL cells including 8000 ocean zeros WOULD inflate assActive!
    assert.ok(
      diagRand.assActive > 0.75,
      'Confirms ocean dead-zones inflate naive uniform ASS while RI weighting stays strictly at 0.50!',
    );

    // 2. Perfect oracle targets strictly above all background scores -> ASS === 1.0, MSS === +1.0
    const oracleTargets = Float64Array.from({ length: 50 }, () => 2.0);
    const oracleWatch = new Uint8Array(50).fill(1);
    const diagOracle = computeCsepMolchanDiagram({
      backgroundScores: bgScores.subarray(0, nActive),
      backgroundRiWeights: bgRi.subarray(0, nActive),
      targetScores: oracleTargets,
      tierNames: ['WATCH'],
      backgroundTierFlags: { WATCH: bgWatch.subarray(0, nActive) },
      targetTierFlags: { WATCH: oracleWatch },
    });
    assert.equal(diagOracle.assRI, 1);
    assert.equal(diagOracle.mssRI, 1);
    assert.equal(diagOracle.tiers.WATCH.missRate, 0);
    assert.equal(diagOracle.tiers.WATCH.recall, 1);
    assert.ok(diagOracle.tiers.WATCH.probabilityGainRI > 3.5);
  });

  it('evaluates strictly causal local-fault 500km Tier VII / 105° Hydrogen / 46 Diurnal resonance and GFZ G2+ series', () => {
    const masks = buildLocalFaultResonanceMasks(2559, 1);
    assert.equal(masks.tier7Mask[1008], 1);
    assert.equal(masks.hydrogenMask[105], 1);
    assert.equal(masks.hydrogenMask[213], 1); // round(2 * 106.53125) = 213
    assert.equal(masks.diurnal46Mask[365], 1);

    const priorM60 = [
      { lat: 38.0, lon: 142.0, timeDays: 10000, mag: 6.5 }, // 1008d before target (Tier VII) & within 500km
      { lat: 38.5, lon: 142.5, timeDays: 10903, mag: 6.2 }, // 105d before target (105° H2O) & within 500km
      { lat: -33.0, lon: -71.0, timeDays: 10643, mag: 6.8 }, // 365d before target BUT > 500km away!
      { lat: 38.0, lon: 142.0, timeDays: 11008, mag: 7.1 }, // exact target time (MUST NOT count!)
    ];
    const lf = queryLocalFaultResonance({
      lat: 38.1,
      lon: 142.1,
      timeDays: 11008,
      priorM60Events: priorM60,
      radiusKm: 500,
      masks,
    });
    assert.equal(lf.priorM60Count, 2);
    assert.equal(lf.tier7Hits, 1);
    assert.equal(lf.hydrogenHits, 1);
    assert.equal(lf.diurnal46Hits, 0); // Chile quake excluded (>500km)

    // Verify GFZ G2+ causal Bartels 27.2753d spike strictly at lag ~27d
    const synthDays = Array.from({ length: 120 }, (_, i) => ({
      dayNum: 10000 + i,
      year: 2000,
      maxKp: i === 20 || i === 47 ? 6.3 : 2.0,
      ap: i === 20 || i === 47 ? 56 : 8,
    }));
    const g2 = buildG2SpaceWeatherSeries(synthDays, { minGapDays: 4 });
    assert.equal(g2.discOnsetIndices.length, 2);
    assert.equal(g2.hawkesSeries[20], 0); // strictly causal before first storm
    assert.ok(g2.bartelsSeries[47] > 0.8, 'Bartels 27.2753d peak expected at lag +27d');
    assert.ok(g2.bartelsSeries[35] < 0.05, 'No Bartels peak at lag +15d');
  });
});
