/**
 * Phase 3B.2 — AIX Collective Synchronization & Narrative Burst Deconstructor
 * (`server/oliv/anomalies/aixDeconstructor.mjs`).
 *
 * Classifies GDELT / news / anomaly bursts into physical telemetry vs.
 * synchronized narrative echo clusters with strict epistemic separation:
 *   - `VERIFIED_TELEMETRY`
 *   - `VERIFIED_CORE`
 *   - `EXPERIMENTAL_OPT_IN`
 *   - `VERIFIED_ARITHMETIC_IDENTITY`
 *   - `COMPETING_HYPOTHESIS`
 *   - `QUARANTINED_NOISE`
 */

export const AIX_EPISTEMIC_BADGES = Object.freeze({
  VERIFIED_TELEMETRY: 'VERIFIED_TELEMETRY',
  VERIFIED_CORE: 'VERIFIED_CORE',
  EXPERIMENTAL_OPT_IN: 'EXPERIMENTAL_OPT_IN',
  VERIFIED_ARITHMETIC_IDENTITY: 'VERIFIED_ARITHMETIC_IDENTITY',
  COMPETING_HYPOTHESIS: 'COMPETING_HYPOTHESIS',
  QUARANTINED_NOISE: 'QUARANTINED_NOISE',
});

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'with',
  'from',
  'this',
  'have',
  'were',
  'been',
  'over',
  'into',
  'after',
  'about',
  'near',
  'reports',
  'report',
  'says',
  'said',
  'news',
  'breaking',
  'alert',
]);

function tokenizeTitle(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

/**
 * Evaluate a batch of news/GDELT/anomaly bursts alongside physical sensor hits
 * to separate verified physical telemetry from synchronized media/narrative
 * amplification clusters (`SYNCHRONIZED_NARRATIVE_CLUSTER`).
 */
export function deconstructAixBurst({
  headlines = [],
  physicalCorroborationCount = 0,
  windowMinutes = 120,
} = {}) {
  const items = Array.isArray(headlines) ? headlines : [];
  const tokenDocs = items.map((item) => ({
    title: String(item?.title || item?.headline || item || '').trim(),
    source: String(item?.source || item?.domain || 'unknown').trim(),
    tokens: new Set(tokenizeTitle(item?.title || item?.headline || item || '')),
  }));

  let pairCount = 0;
  let highOverlapPairs = 0;
  const termCounts = new Map();

  for (let i = 0; i < tokenDocs.length; i += 1) {
    for (const tok of tokenDocs[i].tokens) {
      termCounts.set(tok, (termCounts.get(tok) || 0) + 1);
    }
    for (let j = i + 1; j < tokenDocs.length; j += 1) {
      pairCount += 1;
      const a = tokenDocs[i].tokens;
      const b = tokenDocs[j].tokens;
      if (a.size === 0 || b.size === 0) continue;
      let shared = 0;
      for (const t of a) {
        if (b.has(t)) shared += 1;
      }
      const jaccard = shared / Math.max(1, a.size + b.size - shared);
      if (jaccard >= 0.35) highOverlapPairs += 1;
    }
  }

  const narrativeSyncRatio =
    pairCount > 0
      ? Math.round((highOverlapPairs / pairCount) * 1000) / 1000
      : 0;
  const physicalCount = Math.max(0, Number(physicalCorroborationCount) || 0);
  const physicalCorroborationScore = Math.min(
    1,
    Math.round((1 - Math.exp(-physicalCount / 2.5)) * 1000) / 1000,
  );

  const synchronizedKeywords = [...termCounts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([term, count]) => ({ term, count }));

  let clusterType = 'ISOLATED_NOISE';
  let epistemicBadge = AIX_EPISTEMIC_BADGES.COMPETING_HYPOTHESIS;
  let summary =
    'No synchronized narrative echo or physical telemetry convergence detected.';

  if (physicalCount >= 2 && narrativeSyncRatio < 0.45) {
    clusterType = 'PHYSICAL_CORROBORATED';
    epistemicBadge = AIX_EPISTEMIC_BADGES.VERIFIED_TELEMETRY;
    summary = `Corroborated across ${physicalCount} physical sensor feeds with low narrative echo (${(narrativeSyncRatio * 100).toFixed(0)}%).`;
  } else if (physicalCount >= 2 && narrativeSyncRatio >= 0.45) {
    clusterType = 'MIXED_PHYSICAL_AND_NARRATIVE';
    epistemicBadge = AIX_EPISTEMIC_BADGES.EXPERIMENTAL_OPT_IN;
    summary = `Physical telemetry (${physicalCount} feeds) accompanied by elevated narrative synchronization (${(narrativeSyncRatio * 100).toFixed(0)}%).`;
  } else if (
    tokenDocs.length >= 3 &&
    narrativeSyncRatio >= 0.45 &&
    physicalCount === 0
  ) {
    clusterType = 'SYNCHRONIZED_NARRATIVE_CLUSTER';
    epistemicBadge = AIX_EPISTEMIC_BADGES.QUARANTINED_NOISE;
    summary = `High headline phrasing synchronization (${(narrativeSyncRatio * 100).toFixed(0)}%) across ${tokenDocs.length} outlets with 0 physical sensor corroboration — quarantined from physical alert weights.`;
  } else if (physicalCount === 1) {
    clusterType = 'SINGLE_SENSOR_CANDIDATE';
    epistemicBadge = AIX_EPISTEMIC_BADGES.COMPETING_HYPOTHESIS;
    summary =
      'Single physical sensor event awaiting secondary kRing/multi-domain corroboration.';
  }

  return {
    schemaVersion: 'oliv.phase3b2.aix_deconstructor.v1',
    windowMinutes,
    headlineCount: tokenDocs.length,
    physicalCorroborationCount: physicalCount,
    physicalCorroborationScore,
    narrativeSyncRatio,
    clusterType,
    epistemicBadge,
    synchronizedKeywords,
    summary,
  };
}
