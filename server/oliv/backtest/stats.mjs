/**
 * Statistical Verification & Multiple-Testing Guard Library for Stage 2.0 Backtests.
 *
 * Implements:
 *   - American Moneyline -> vig-free implied win probabilities (`pHome`, `pAway`)
 *   - Exact Poisson-Binomial upper-tail p-value `P(X >= observedWins)` vs
 *     heterogeneous vig-free expectations `sum(p_vig_free)` (via exact O(N^2) DP)
 *   - Exact Binomial upper-tail p-value for homogeneous null baselines
 *   - 1,000-trial Same-Weekday Stratified Monte Carlo permutation p-value
 *   - Benjamini-Hochberg False Discovery Rate (`FDR q-value`) adjustment across arms
 *   - Flat-stake $100 Moneyline ROI % and ATS Spread grading
 */

/**
 * Convert American Moneyline odds (e.g. `-230`, `+205`) to raw implied probability.
 *
 * @param {number} americanOdds
 * @returns {number | null}
 */
export function americanOddsToImpliedProb(americanOdds) {
  if (!Number.isFinite(americanOdds) || americanOdds === 0) return null;
  if (americanOdds < 0) {
    return -americanOdds / (-americanOdds + 100);
  }
  return 100 / (americanOdds + 100);
}

/**
 * Compute vig-free two-way implied probabilities `(pHome, pAway)`.
 *
 * @param {number} homeMl
 * @param {number} awayMl
 * @returns {{ pHome: number, pAway: number, overround: number } | null}
 */
export function vigFreeMoneylineProbs(homeMl, awayMl) {
  const rawHome = americanOddsToImpliedProb(homeMl);
  const rawAway = americanOddsToImpliedProb(awayMl);
  if (rawHome === null || rawAway === null) return null;
  const overround = rawHome + rawAway;
  if (overround <= 0) return null;
  return {
    pHome: rawHome / overround,
    pAway: rawAway / overround,
    overround,
  };
}

/**
 * Profit on a flat `$100` moneyline stake if won (`+odds` or `10000 / |odds|`),
 * `-100` if lost, `0` on push/tie.
 *
 * @param {number} americanOdds
 * @param {'WIN' | 'LOSS' | 'PUSH'} outcome
 * @returns {number}
 */
export function flatStakeMoneylineProfit(americanOdds, outcome) {
  if (outcome === 'PUSH') return 0;
  if (outcome === 'LOSS') return -100;
  if (!Number.isFinite(americanOdds) || americanOdds === 0) return 0;
  return americanOdds > 0 ? americanOdds : (100 * 100) / -americanOdds;
}

/**
 * Exact Poisson-Binomial upper-tail probability `P(sum(Bernoulli(p_i)) >= k)`.
 * Uses dynamic programming (exact to IEEE-754 precision up to thousands of trials).
 *
 * @param {number[]} probs Array of vig-free win probabilities for each picked game
 * @param {number} observedWins Integer observed wins
 * @returns {number}
 */
export function exactPoissonBinomialUpperTailP(probs, observedWins) {
  const n = probs.length;
  if (n === 0) return 1.0;
  if (observedWins <= 0) return 1.0;
  if (observedWins > n) return 0.0;

  let dp = new Float64Array(n + 1);
  dp[0] = 1.0;

  for (let i = 0; i < n; i += 1) {
    const p = Math.max(0, Math.min(1, probs[i]));
    const q = 1 - p;
    for (let j = i + 1; j >= 1; j -= 1) {
      dp[j] = dp[j] * q + dp[j - 1] * p;
    }
    dp[0] *= q;
  }

  let tail = 0;
  for (let j = observedWins; j <= n; j += 1) {
    tail += dp[j];
  }
  return Math.max(0, Math.min(1, tail));
}

/**
 * Exact Binomial upper-tail p-value `P(Binomial(n, p0) >= k)`.
 *
 * @param {number} n
 * @param {number} k
 * @param {number} p0
 * @returns {number}
 */
export function exactBinomialUpperTailP(n, k, p0) {
  if (n <= 0 || k <= 0) return 1.0;
  if (k > n) return 0.0;
  const p = Math.max(0, Math.min(1, p0));
  if (p === 0) return 0.0;
  if (p === 1) return 1.0;

  // Log-gamma via Lanczos approximation for numerical stability at large n
  const logFactorial = (m) => {
    if (m <= 1) return 0;
    let sum = 0;
    for (let i = 2; i <= m; i += 1) sum += Math.log(i);
    return sum;
  };
  const logFact = new Float64Array(n + 1);
  for (let i = 2; i <= n; i += 1) {
    logFact[i] = logFact[i - 1] + Math.log(i);
  }
  const logP = Math.log(p);
  const logQ = Math.log(1 - p);

  let tail = 0;
  for (let j = k; j <= n; j += 1) {
    const logProb =
      logFact[n] - logFact[j] - logFact[n - j] + j * logP + (n - j) * logQ;
    tail += Math.exp(logProb);
  }
  return Math.max(0, Math.min(1, tail));
}

/**
 * Deterministic fast PRNG (Mulberry32) for reproducible Monte Carlo simulations.
 *
 * @param {number} seed
 */
export function createSeededRng(seed = 20260720) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 1,000-trial Same-Weekday Stratified Monte Carlo permutation test:
 * Preserves BOTH the exact weekday composition AND the exact market stratum
 * (`FAV` / `DOG` / `PICKEM`, or slice-specific eligible pool such as all
 * underdogs or `>= +7.0` underdogs) so a model that disproportionately picks
 * favorites is compared against random same-weekday portfolios with the SAME
 * favorite/underdog composition (and underdog slices are compared against
 * random same-weekday underdog picks, never against 50% all-game coin flips).
 *
 * @param {{
 *   activePicks: Array<{ gameIdx: number, weekday: number, stratum?: string, pickSide: 'HOME' | 'AWAY', won: boolean }>,
 *   eligibleUniverse: Array<{ gameIdx: number, weekday: number, stratum?: string, won: boolean }>,
 *   trials?: number,
 *   seed?: number,
 * }} params
 * @returns {{ observedWins: number, mcMeanWins: number, mcPValue: number, trials: number }}
 */
export function runSameWeekdayMonteCarlo({
  activePicks,
  eligibleUniverse,
  trials = 1000,
  seed = 20260720,
}) {
  const n = activePicks.length;
  if (n === 0 || eligibleUniverse.length === 0) {
    return { observedWins: 0, mcMeanWins: 0, mcPValue: 1.0, trials };
  }

  const observedWins = activePicks.reduce((acc, p) => acc + (p.won ? 1 : 0), 0);
  const rng = createSeededRng(seed);

  // Group eligible universe outcomes by `weekday:stratum`
  const universeByBucket = new Map();
  const universeByWeekday = new Map();
  for (const entry of eligibleUniverse) {
    const bKey = `${entry.weekday}:${entry.stratum || 'ANY'}`;
    if (!universeByBucket.has(bKey)) universeByBucket.set(bKey, []);
    universeByBucket.get(bKey).push(entry.won ? 1 : 0);

    if (!universeByWeekday.has(entry.weekday)) {
      universeByWeekday.set(entry.weekday, []);
    }
    universeByWeekday.get(entry.weekday).push(entry.won ? 1 : 0);
  }

  // Precompute exact (poolLen, poolWins) per `weekday:stratum` bucket for O(k) exact
  // without-replacement Hypergeometric sampling (100% mathematically identical to
  // uniform index sampling without replacement, with zero Set allocation or probing).
  const bucketStats = new Map();
  const weekdayStats = new Map();
  for (const [bKey, arr] of universeByBucket.entries()) {
    let w = 0;
    for (let i = 0; i < arr.length; i += 1) w += arr[i];
    bucketStats.set(bKey, { len: arr.length, wins: w });
  }
  for (const [wd, arr] of universeByWeekday.entries()) {
    let w = 0;
    for (let i = 0; i < arr.length; i += 1) w += arr[i];
    weekdayStats.set(wd, { len: arr.length, wins: w });
  }

  // Count active picks per `weekday:stratum`
  const bucketDraws = [];
  const countsByBucket = new Map();
  for (const p of activePicks) {
    const bKey = `${p.weekday}:${p.stratum || 'ANY'}`;
    countsByBucket.set(bKey, (countsByBucket.get(bKey) || 0) + 1);
  }
  for (const [bKey, take] of countsByBucket.entries()) {
    const wd = Number.parseInt(bKey.split(':')[0], 10);
    const st = bucketStats.get(bKey) || weekdayStats.get(wd);
    if (st && st.len > 0) {
      bucketDraws.push({ take, len: st.len, wins: st.wins });
    }
  }

  let exceedOrEqual = 0;
  let totalSimWins = 0;

  for (let t = 0; t < trials; t += 1) {
    let simWins = 0;
    for (let b = 0; b < bucketDraws.length; b += 1) {
      const { take, len, wins } = bucketDraws[b];
      if (take >= len) {
        const fullCycles = Math.floor(take / len);
        simWins += fullCycles * wins;
        let remTake = take - fullCycles * len;
        let remN = len;
        let remW = wins;
        for (let i = 0; i < remTake; i += 1) {
          if (remW > 0 && rng() * remN < remW) {
            simWins += 1;
            remW -= 1;
          }
          remN -= 1;
        }
      } else {
        // Symmetry: draw min(take, len - take) items without replacement
        const drawComplement = take > len - take;
        const draws = drawComplement ? len - take : take;
        let remN = len;
        let remW = wins;
        let drawnWins = 0;
        for (let i = 0; i < draws; i += 1) {
          if (remW > 0 && rng() * remN < remW) {
            drawnWins += 1;
            remW -= 1;
          }
          remN -= 1;
        }
        simWins += drawComplement ? wins - drawnWins : drawnWins;
      }
    }
    totalSimWins += simWins;
    if (simWins >= observedWins) {
      exceedOrEqual += 1;
    }
  }

  return {
    observedWins,
    mcMeanWins: Math.round((totalSimWins / trials) * 100) / 100,
    mcPValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 10000) / 10000,
    trials,
  };
}

/**
 * Benjamini-Hochberg False Discovery Rate (`FDR q-value`) adjustment.
 * Accepts an array of raw p-values and returns an array of monotone-adjusted
 * `q`-values in the same index order.
 *
 * @param {number[]} pValues
 * @returns {number[]}
 */
export function benjaminiHochbergFDR(pValues) {
  const m = pValues.length;
  if (m === 0) return [];
  const indexed = pValues.map((p, idx) => ({
    idx,
    p: Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 1.0,
  }));
  indexed.sort((a, b) => a.p - b.p);

  const qSorted = new Float64Array(m);
  let minSoFar = 1.0;
  for (let i = m - 1; i >= 0; i -= 1) {
    const rank = i + 1;
    const val = Math.min(minSoFar, (indexed[i].p * m) / rank);
    minSoFar = val;
    qSorted[i] = val;
  }

  const out = new Array(m);
  for (let i = 0; i < m; i += 1) {
    out[indexed[i].idx] = Math.round(qSorted[i] * 100000) / 100000;
  }
  return out;
}

/**
 * Summarize a graded pick list into the full Stage 2.0 statistical scorecard:
 *   `N`, `wins`, `winPct`, `expectedWins` (`sum(p_vig_free)`), `edgePct`,
 *   `exactVigFreeP`, `mcPValue`, `atsWins`, `atsTotal`, `atsWinPct`,
 *   `mlProfit`, `mlRoiPct`.
 *
 * @param {Array<{
 *   gameIdx: number,
 *   weekday: number,
 *   pickSide: 'HOME' | 'AWAY',
 *   won: boolean,
 *   push?: boolean,
 *   vigFreeProb: number | null,
 *   pickedOdds: number | null,
 *   atsOutcome: 'WIN' | 'LOSS' | 'PUSH',
 * }>} picks
 * @param {Array<object>} eligibleUniverse
 * @param {{ mcTrials?: number, mcSeed?: number }} [options]
 */
export function gradePickSeries(
  picks,
  eligibleUniverse,
  { mcTrials = 1000, mcSeed = 20260720 } = {},
) {
  const nonPush = picks.filter((p) => !p.push);
  const n = nonPush.length;
  if (n === 0) {
    return {
      n: 0,
      wins: 0,
      winPct: 0,
      expectedWins: 0,
      expectedWinPct: 0,
      edgePct: 0,
      exactVigFreeP: 1.0,
      mcMeanWins: 0,
      mcPValue: 1.0,
      atsWins: 0,
      atsTotal: 0,
      atsWinPct: 0,
      mlProfit: 0,
      mlRoiPct: 0,
    };
  }

  let wins = 0;
  let expectedWins = 0;
  const probs = [];
  let atsWins = 0;
  let atsTotal = 0;
  let mlProfit = 0;
  let mlStakedCount = 0;

  for (const p of nonPush) {
    if (p.won) wins += 1;
    const vf = p.vigFreeProb ?? 0.5;
    expectedWins += vf;
    probs.push(vf);
    if (p.atsOutcome === 'WIN') {
      atsWins += 1;
      atsTotal += 1;
    } else if (p.atsOutcome === 'LOSS') {
      atsTotal += 1;
    }
    if (p.pickedOdds !== null && Number.isFinite(p.pickedOdds)) {
      mlProfit += flatStakeMoneylineProfit(
        p.pickedOdds,
        p.won ? 'WIN' : 'LOSS',
      );
      mlStakedCount += 1;
    }
  }

  const exactVigFreeP = exactPoissonBinomialUpperTailP(probs, wins);
  const mc = runSameWeekdayMonteCarlo({
    activePicks: nonPush,
    eligibleUniverse,
    trials: mcTrials,
    seed: mcSeed,
  });

  const winPct = (wins / n) * 100;
  const expectedWinPct = (expectedWins / n) * 100;
  const mlRoiPct =
    mlStakedCount > 0 ? (mlProfit / (mlStakedCount * 100)) * 100 : 0;

  return {
    n,
    wins,
    winPct: Math.round(winPct * 100) / 100,
    expectedWins: Math.round(expectedWins * 100) / 100,
    expectedWinPct: Math.round(expectedWinPct * 100) / 100,
    edgePct: Math.round((winPct - expectedWinPct) * 100) / 100,
    exactVigFreeP: Math.round(exactVigFreeP * 100000) / 100000,
    mcMeanWins: mc.mcMeanWins,
    mcPValue: mc.mcPValue,
    atsWins,
    atsTotal,
    atsWinPct:
      atsTotal > 0 ? Math.round((atsWins / atsTotal) * 10000) / 100 : 0,
    mlProfit: Math.round(mlProfit * 100) / 100,
    mlRoiPct: Math.round(mlRoiPct * 100) / 100,
  };
}
