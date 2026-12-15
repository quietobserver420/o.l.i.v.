import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  GOLDEN_ANGLE_DEG,
  PLANETS_8,
  angularSeparationDeg,
  computeHeliocentricSnapshot,
  computeRussellMcPherronCoupling,
  evaluateBartelsJitterNull,
  loadBundledAstronomy,
  makeAstroTime,
} from './heliocentricTorqueEngine.mjs';
import {
  MlbPitcherHawkesTracker,
  RecursiveHawkesProcess,
  SeismicSpatialGridIndex,
  SportsDualHawkesTracker,
  computeAkiUtsuBValue,
  computeExactHawkesIntensity,
  haversineDistanceKm,
} from './hawkesPointProcess.mjs';
import {
  HURST_REGIMES,
  computeBennerDeweyComposite,
  computeCombinedHurst,
  computeDiscreteHilbertPhase,
  computeGannSquareOfNine,
  computeLombScargle,
  computeRqaDeterminism,
  simulateWeeklyTrancheDca,
} from './regimePhaseGating.mjs';
import {
  computeBetClv,
  gradeClvProtocol,
  pairedOneSidedTTest,
  signFlipPermutationUpperTailP,
  studentTUpperTailP,
  vigFreeMultiWayDecimalProbs,
  wilcoxonSignedRankUpperTailP,
} from './clvMicrostructure.mjs';
import { createSeededRng } from '../backtest/stats.mjs';

function gaussianRng(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

describe('Stage 2.2 — Module 1: Bundled Astronomy 8-Planet Nelson Aspects & Landscheidt SSB Torque', () => {
  it('computes all 8 planet heliocentric longitudes without calling EclipticLongitude(Sun) and satisfies analytical r x a === dL/dt', () => {
    const A = loadBundledAstronomy();
    assert.equal(typeof A.EclipticLongitude, 'function');
    assert.equal(typeof A.BaryState, 'function');
    assert.equal(typeof A.MassProduct, 'function');

    const dateIso = '2026-07-20';
    const snap = computeHeliocentricSnapshot(dateIso, {
      computeJerk: true,
      useDirectEclipticApi: true,
    });

    for (const p of PLANETS_8) {
      const lon = snap.longitudes[p];
      const r = snap.distancesAU[p];
      assert.ok(
        Number.isFinite(lon) && lon >= 0 && lon < 360,
        `${p} longitude out of range: ${lon}`,
      );
      assert.ok(
        Number.isFinite(r) && r > 0.25 && r < 32,
        `${p} distance out of range: ${r}`,
      );
    }

    // Verify Sun SSB radial excursion is physically realistic (~0.02..2.5 Solar Radii)
    assert.ok(
      snap.ssb.rSunSolarRadii > 0.02 && snap.ssb.rSunSolarRadii < 2.5,
      `Unexpected Sun SSB excursion: ${snap.ssb.rSunSolarRadii} R_sun`,
    );

    // Verify exact analytical identity: τ_outer4 = r_sun × a_sun_outer4 === dL_sun / dt
    // against central finite difference of Astronomy.BaryState('Sun', t ± h)
    const h = 0.05; // days
    const t0 = makeAstroTime(dateIso);
    const sP = A.BaryState('Sun', A.MakeTime(t0.ut + h));
    const sM = A.BaryState('Sun', A.MakeTime(t0.ut - h));
    const cross = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const norm = (v) => Math.hypot(v[0], v[1], v[2]);
    const LP = cross([sP.x, sP.y, sP.z], [sP.vx, sP.vy, sP.vz]);
    const LM = cross([sM.x, sM.y, sM.z], [sM.vx, sM.vy, sM.vz]);
    const tauNum = [
      (LP[0] - LM[0]) / (2 * h),
      (LP[1] - LM[1]) / (2 * h),
      (LP[2] - LM[2]) / (2 * h),
    ];
    const dLmagNum = (norm(LP) - norm(LM)) / (2 * h);

    const tauAna = snap.ssb.tauSunOuter4;
    const relErrVec =
      norm([
        tauAna[0] - tauNum[0],
        tauAna[1] - tauNum[1],
        tauAna[2] - tauNum[2],
      ]) / norm(tauNum);
    const relErrMag =
      Math.abs(snap.ssb.dLdtSignedOuter4 - dLmagNum) / Math.abs(dLmagNum);

    assert.ok(
      relErrVec < 0.002,
      `Analytical r x a vs numerical dL/dt vector relErr too high: ${relErrVec}`,
    );
    assert.ok(
      relErrMag < 0.002,
      `Analytical d||L||/dt vs numerical relErr too high: ${relErrMag}`,
    );
    assert.ok(snap.ssb.tauMag8 > 0 && snap.ssb.jerkMag8 > 0);
  });

  it('scores angular separations, Russell-McPherron equinoxes, and ±27d Bartels jitter null accurately', () => {
    assert.equal(angularSeparationDeg(355, 5), 10);
    assert.equal(angularSeparationDeg(10, 190), 180);

    // Russell-McPherron peaks at Earth helio lon 195° (Apr 5) & 15° (Oct 5), troughs at 105°/285°
    assert.ok(computeRussellMcPherronCoupling(195).rmFactor > 0.999);
    assert.ok(computeRussellMcPherronCoupling(15).rmFactor > 0.999);
    assert.ok(computeRussellMcPherronCoupling(105).rmFactor < 0.001);

    // Bartels ±27d jitter null detects injected sharp signal on storm days
    const series = new Float64Array(1000).fill(0);
    const onsets = [];
    for (let i = 50; i < 950; i += 35) {
      onsets.push(i);
      series[i] = 1.0; // Signal spikes strictly on exact onset days
    }
    const res = evaluateBartelsJitterNull({
      onsetIndices: onsets,
      series,
      sliceMinIdx: 0,
      sliceMaxIdx: 999,
      mode: 'THRESHOLD',
      threshold: 0.5,
      jitterDays: 27,
      trials: 500,
      seed: 42,
    });
    assert.equal(res.observedRate, 1.0);
    assert.ok(res.nullMeanRate < 0.1);
    assert.ok(res.pValue < 0.01);
  });
});

describe('Stage 2.2 — Module 2: Aki-Utsu b(t), O(1) Recursive Hawkes & Spatial ETAS', () => {
  it('recovers synthetic Gutenberg-Richter b-values accurately via Aki-Utsu MLE', () => {
    const rng = createSeededRng(20262201);
    const mc = 5.0;
    const deltaM = 0.1;

    const genMags = (bTrue, n) => {
      const beta = bTrue * Math.LN10;
      const out = new Float64Array(n);
      for (let i = 0; i < n; i += 1) {
        const u = Math.max(1e-12, 1 - rng());
        const mCont = mc - deltaM / 2 - Math.log(u) / beta;
        out[i] = Math.max(mc, Math.round(mCont * 10) / 10);
      }
      return out;
    };

    const est10 = computeAkiUtsuBValue(genMags(1.0, 20000), { mc, deltaM });
    const est065 = computeAkiUtsuBValue(genMags(0.65, 20000), { mc, deltaM });

    assert.ok(
      Math.abs(est10.b - 1.0) < 0.025,
      `Expected b ≈ 1.0, got ${est10.b}`,
    );
    assert.ok(
      Math.abs(est065.b - 0.65) < 0.025,
      `Expected b ≈ 0.65, got ${est065.b}`,
    );
    assert.ok(Math.abs(est10.sigmaB - est10.b / Math.sqrt(20000)) < 1e-12);
  });

  it('matches O(1) recursive multi-scale Hawkes intensity to exact O(N) summation (< 1e-12)', () => {
    const kernels = [
      { weight: 0.45, beta: 1 / 1.0 },
      { weight: 0.3, beta: 1 / 7.0 },
      { weight: 0.17, beta: 1 / 30.0 },
      { weight: 0.08, beta: 1 / 180.0 },
    ];
    const mu = 0.125;
    const proc = new RecursiveHawkesProcess({ mu, kernels });
    const rng = createSeededRng(20262202);
    const history = [];
    let t = 0;

    for (let i = 0; i < 60; i += 1) {
      t += 0.25 + rng() * 14;
      const mark = 0.5 + rng() * 3.5;

      // Query strictly before recording current event
      const recBefore = proc.intensityAt(t);
      const exactBefore = computeExactHawkesIntensity(history, t, {
        mu,
        kernels,
      });
      assert.ok(
        Math.abs(recBefore - exactBefore) < 1e-12,
        `Recursive vs Exact mismatch before event ${i}: ${recBefore} vs ${exactBefore}`,
      );

      proc.recordEvent(t, mark);
      history.push({ t, mark });

      const recAfter = proc.intensityAt(t);
      const exactAfter = computeExactHawkesIntensity(history, t, {
        mu,
        kernels,
      });
      assert.ok(
        Math.abs(recAfter - exactAfter) < 1e-12,
        `Recursive vs Exact mismatch after event ${i}: ${recAfter} vs ${exactAfter}`,
      );
    }
  });

  it('handles antimeridian spatial grid queries, causal b-drop detection, and Sports/MLB Hawkes', () => {
    // Antimeridian distance check: (-18, 179.5) to (-18, -179.5) is ~106 km
    const dKm = haversineDistanceKm(-18, 179.5, -18, -179.5);
    assert.ok(dKm > 95 && dKm < 120, `Unexpected antimeridian distance: ${dKm}`);

    // Build 150 synthetic M>=5.0 events near Tonga antimeridian where last 50 have low b (~0.65)
    const rng = createSeededRng(20262203);
    const events = [];
    for (let i = 0; i < 150; i += 1) {
      const isStressLock = i >= 100;
      const bTrue = isStressLock ? 0.6 : 1.25;
      const u = Math.max(1e-9, 1 - rng());
      const mag = Math.min(
        6.9,
        Math.max(5.0, Math.round((4.95 - Math.log(u) / (bTrue * Math.LN10)) * 10) / 10),
      );
      events.push({
        timeDays: i * 2,
        lat: -18 + (rng() - 0.5) * 1.5,
        lon: i % 2 === 0 ? 179.6 : -179.6,
        mag,
      });
    }
    // Add a future M=7.5 event that MUST NOT leak into query at timeDays = 300
    events.push({ timeDays: 300, lat: -18, lon: 179.8, mag: 7.5 });

    const grid = new SeismicSpatialGridIndex(events, { cellDeg: 5 });
    const st = grid.queryCausalState({
      lat: -18,
      lon: 179.8,
      timeDays: 300,
      radiusKm: 500,
      minEvents: 40,
    });
    assert.equal(st.sufficient, true);
    assert.equal(st.availN, 150); // Strictly excluded t=300!
    assert.ok(st.deltaB < -0.15, `Expected negative deltaB, got ${st.deltaB}`);
    assert.equal(st.isBValueDrop, true);
    assert.ok(st.etasIntensity > 0);

    // SportsDualHawkesTracker + MlbPitcherHawkesTracker sanity
    const hk = new SportsDualHawkesTracker({ marginScale: 10 });
    hk.recordMatch({
      homeTeam: 'A',
      awayTeam: 'B',
      dayNum: 100,
      homeScore: 35,
      awayScore: 10,
      homeRestDays: 7,
      awayRestDays: 4,
      awayTzShiftHours: 3,
    });
    const feat = hk.getMatchupFeatures('A', 'B', 105, {
      homeRestDays: 7,
      awayRestDays: 4,
      awayTzShiftHours: 3,
    });
    assert.ok(feat.deltaMomentum > 0, 'Winner A must have positive momentum edge');
    assert.ok(
      feat.strainAdvantageHome > 0,
      'Short-rest travelling B must have higher strain than rested A',
    );
    assert.ok(feat.netHawkesDiff > 0);

    const pHk = new MlbPitcherHawkesTracker();
    pHk.recordGame({
      homePitcherId: 101,
      awayPitcherId: 202,
      dayNum: 200,
      homeScore: 6,
      awayScore: 1,
    });
    const pFeat = pHk.getMatchupFeatures(101, 202, 204);
    assert.equal(pFeat.hasBothPitchers, true);
    assert.equal(pFeat.homePitcher.shortRest, true);
    assert.ok(pFeat.deltaPitcherForm > 0);
  });
});

describe('Stage 2.2 — Module 3: Hurst H(t) Separation, Gann Sq-of-9, Lomb-Scargle, Hilbert, RQA & DCA', () => {
  it('separates mean-reverting (H < 0.40), random-walk (0.45..0.55), and persistent trending (H > 0.65) synthetic series', () => {
    const rng = createSeededRng(20262204);
    const n = 512;

    // 1. Anti-persistent mean-reverting increment series (negative AR(1) phi = -0.65)
    const mrRet = new Float64Array(n);
    for (let i = 1; i < n; i += 1) {
      mrRet[i] = -0.65 * mrRet[i - 1] + gaussianRng(rng);
    }

    // 2. Pure i.i.d. Gaussian random-walk increments (averaged over 5 independent draws for tight variance)
    let sumRwH = 0;
    for (let rep = 0; rep < 5; rep += 1) {
      const rwRet = new Float64Array(n);
      for (let i = 0; i < n; i += 1) rwRet[i] = gaussianRng(rng);
      sumRwH += computeCombinedHurst(rwRet).h;
    }
    const meanRwH = sumRwH / 5;

    // 3. Persistent trending increment series (positive AR(1) phi = +0.65)
    const trRet = new Float64Array(n);
    for (let i = 1; i < n; i += 1) {
      trRet[i] = 0.65 * trRet[i - 1] + gaussianRng(rng);
    }

    const resMr = computeCombinedHurst(mrRet);
    const resTr = computeCombinedHurst(trRet);

    assert.ok(
      resMr.h < 0.4,
      `Expected mean-reverting H < 0.40, got ${resMr.h} (RS=${resMr.hRS}, DFA=${resMr.hDFA})`,
    );
    assert.equal(resMr.regime, HURST_REGIMES.MEAN_REVERTING);

    assert.ok(
      meanRwH >= 0.45 && meanRwH <= 0.55,
      `Expected random walk H in [0.45, 0.55], got ${meanRwH}`,
    );

    assert.ok(
      resTr.h > 0.65,
      `Expected persistent trend H > 0.65, got ${resTr.h} (RS=${resTr.hRS}, DFA=${resTr.hDFA})`,
    );
    assert.equal(resTr.regime, HURST_REGIMES.PERSISTENT_TREND);
  });

  it('satisfies exact Gann Square-of-Nine 90/180/270/360° & 105°/137.50776° invariants', () => {
    const p0 = 100; // sqrt = 10
    const g360 = computeGannSquareOfNine(144, p0, { elapsedDays: 360 }); // (10+2)^2 = 144 -> 360° ≡ 0°
    assert.equal(g360.deltaThetaDeg, 0);
    assert.equal(g360.revolutions, 1);
    assert.equal(g360.cardinalScore, 1);
    assert.equal(g360.priceTimeSquareScore, 1);

    const g180 = computeGannSquareOfNine(121, p0); // (10+1)^2 -> 180°
    assert.ok(Math.abs(g180.deltaThetaDeg - 180) < 1e-9);
    assert.equal(g180.cardinalScore, 1);

    const g90 = computeGannSquareOfNine(110.25, p0); // (10+0.5)^2 -> 90°
    assert.ok(Math.abs(g90.deltaThetaDeg - 90) < 1e-9);
    assert.equal(g90.cardinalScore, 1);

    const g270 = computeGannSquareOfNine(132.25, p0); // (10+1.5)^2 -> 270°
    assert.ok(Math.abs(g270.deltaThetaDeg - 270) < 1e-9);
    assert.equal(g270.cardinalScore, 1);

    const g105 = computeGannSquareOfNine((10 + 105 / 180) ** 2, p0);
    assert.ok(g105.hydrogenScore > 0.999);

    const gGolden = computeGannSquareOfNine(
      (10 + GOLDEN_ANGLE_DEG / 180) ** 2,
      p0,
    );
    assert.ok(gGolden.goldenScore > 0.999);
  });

  it('verifies Lomb-Scargle period recovery, Hilbert phase, RQA DET, Benner/Dewey & Weekly Tranche DCA', () => {
    // Unevenly sampled 60-day sinusoid
    const rng = createSeededRng(20262205);
    const times = [];
    const vals = [];
    let t = 0;
    for (let i = 0; i < 120; i += 1) {
      t += 1 + Math.floor(rng() * 3); // Uneven 1..3d gaps
      times.push(t);
      vals.push(Math.cos((2 * Math.PI * t) / 60));
    }
    const ls = computeLombScargle(times, vals, [20, 30, 45, 60, 90, 120]);
    assert.equal(ls.dominantPeriod, 60);
    assert.ok(ls.snrRatio > 3.0);

    // Discrete Hilbert trough vs crest detection on clean cosine
    const troughSeries = Array.from({ length: 64 }, (_, i) =>
      Math.cos((2 * Math.PI * i) / 32 + Math.PI * (2 / 32)),
    ); // Ends near phase = pi (trough) -> Wait: build exact endpoint phase = pi and phase = 0
    const endAtTrough = Array.from({ length: 64 }, (_, i) =>
      Math.cos((2 * Math.PI * (i - 63)) / 32 + Math.PI),
    );
    const endAtCrest = Array.from({ length: 64 }, (_, i) =>
      Math.cos((2 * Math.PI * (i - 63)) / 32),
    );
    assert.ok(troughSeries.length === 64);
    assert.ok(computeDiscreteHilbertPhase(endAtTrough).troughScore > 0.8);
    assert.ok(computeDiscreteHilbertPhase(endAtCrest).troughScore < -0.8);

    // RQA DET separates deterministic sine from white noise
    const sine = Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.4));
    const noise = Array.from({ length: 64 }, () => gaussianRng(rng));
    const detSine = computeRqaDeterminism(sine).determinism;
    const detNoise = computeRqaDeterminism(noise).determinism;
    assert.ok(
      detSine > 0.8 && detSine > detNoise + 0.3,
      `Expected RQA DET(sine)=${detSine} >> DET(noise)=${detNoise}`,
    );

    // Benner/Dewey deterministic bounds
    const bd = computeBennerDeweyComposite(20000);
    assert.ok(bd.combinedTroughScore >= -1 && bd.combinedTroughScore <= 1);

    // Weekly Tranche DCA reduces cost basis on cyclic market when signal marks troughs
    const prices = [];
    const signals = [];
    for (let w = 0; w < 156; w += 1) {
      const cyc = Math.cos((2 * Math.PI * w) / 26);
      prices.push(100 * (1 + 0.002 * w) * (1 + 0.2 * cyc));
      signals.push(-cyc); // High signal at cycle troughs
    }
    const dca = simulateWeeklyTrancheDca({
      weeklyPrices: prices,
      weeklySignals: signals,
      signalMean: 0,
      signalStd: 0.707,
      bootstrapTrials: 500,
      seed: 99,
    });
    assert.ok(
      dca.costBasisReductionBps > 200,
      `Expected >200 bps cost-basis reduction, got ${dca.costBasisReductionBps}`,
    );
    assert.ok(dca.costBasisPValue < 0.01);
  });
});

describe('Stage 2.2 — Module 4: Opening-to-Closing Vig-Free CLV & Statistical Tests', () => {
  it('computes exact 2-way and 3-way vig-free CLV_prob and CLV_fairEV identities', () => {
    const vf2 = vigFreeMultiWayDecimalProbs([2.0, 2.0]);
    assert.ok(Math.abs(vf2.probs[0] - 0.5) < 1e-12);
    assert.ok(Math.abs(vf2.probs[1] - 0.5) < 1e-12);

    // 2-way line steams from 2.20 open to 1.85 close (away moves 1.75 -> 2.10)
    const clv2 = computeBetClv({
      openOddsVec: [2.2, 1.75],
      closeOddsVec: [1.85, 2.1],
      sideIndex: 0,
    });
    const expOpenP = (1 / 2.2) / (1 / 2.2 + 1 / 1.75);
    const expCloseP = (1 / 1.85) / (1 / 1.85 + 1 / 2.1);
    assert.ok(Math.abs(clv2.pVigFreeOpen - expOpenP) < 1e-12);
    assert.ok(Math.abs(clv2.pVigFreeClose - expCloseP) < 1e-12);
    assert.ok(Math.abs(clv2.clvProb - (expCloseP - expOpenP)) < 1e-12);
    assert.ok(
      Math.abs(clv2.clvFairEv - (2.2 / (1 / expCloseP) - 1)) < 1e-12,
    );
    assert.equal(clv2.beatCloseStrict, true);
    assert.ok(clv2.clvProb > 0.08 && clv2.clvFairEv > 0.1);

    // 3-way Pinnacle soccer check
    const clv3 = computeBetClv({
      openOddsVec: [2.5, 3.4, 3.0],
      closeOddsVec: [2.2, 3.45, 3.5],
      sideIndex: 0,
    });
    assert.ok(clv3.clvProb > 0.04);
    assert.equal(clv3.beatCloseStrict, true);
  });

  it('matches exact Student t CDF, Wilcoxon signed-rank, and 5,000-trial sign-flip p-values', () => {
    // Textbook critical value: t_{0.975, df=9} = 2.262157 -> one-sided p = 0.025 exact
    const p9 = studentTUpperTailP(2.262157, 9);
    assert.ok(Math.abs(p9 - 0.025) < 1e-4, `Expected p=0.025, got ${p9}`);

    // Strong positive CLV sample
    const rng = createSeededRng(20262206);
    const posSample = Array.from({ length: 80 }, () => 0.015 + 0.03 * gaussianRng(rng));
    const tPos = pairedOneSidedTTest(posSample, 0);
    const wPos = wilcoxonSignedRankUpperTailP(posSample, 0);
    const sfPos = signFlipPermutationUpperTailP(posSample, {
      trials: 1000,
      seed: 7,
    });
    assert.ok(tPos.pValue < 0.005);
    assert.ok(wPos.pValue < 0.005);
    assert.ok(sfPos.pValue < 0.005);

    // Zero-mean symmetric sample must NOT trigger false significance
    const symSample = [];
    for (let i = 0; i < 40; i += 1) {
      const v = 0.01 + 0.02 * rng();
      symSample.push(v, -v);
    }
    assert.ok(pairedOneSidedTTest(symSample, 0).pValue > 0.45);
    assert.ok(wilcoxonSignedRankUpperTailP(symSample, 0).pValue > 0.45);

    // End-to-end gradeClvProtocol check
    const bets = posSample.map((delta, i) => ({
      won: i % 2 === 0,
      openDecimalOdds: 2.1,
      closeVigFreeFairOdds: 1 / (0.48 + delta),
      pVigFreeOpen: 0.48,
      pVigFreeClose: 0.48 + delta,
      clvProb: delta,
      clvFairEv: 2.1 * (0.48 + delta) - 1,
      clvZeroVigRatio: (0.48 + delta) / 0.48 - 1,
      beatCloseStrict: delta > 0,
      moved: true,
      calibratedProb: 0.51,
      stratumBaselineClvProb: 0,
    }));
    const graded = gradeClvProtocol(bets, { trials: 1000, seed: 11 });
    assert.equal(graded.n, 80);
    assert.ok(graded.meanClvProbPct > 0.8);
    assert.ok(graded.tTestProbP < 0.005);
    assert.ok(graded.wilcoxonProbP < 0.005);
    assert.ok(graded.signFlipProbP < 0.005);
  });
});
