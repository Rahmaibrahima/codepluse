'use strict';

const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const SEV_W = { high: 5, medium: 2, low: 0.5 };

/**
 * Health score (0-100) = 40% code quality + 35% maintainability + 25% reliability.
 *   Code quality    : weighted smell density per 100 lines of code.
 *   Maintainability : complexity, method size, duplication, comments, god classes.
 *   Reliability     : swallowed exceptions, very complex / deeply nested code (and CI failures, if known).
 */
function computeHealth(metrics, smells, ci) {
  const code = Math.max(1, metrics.lines.code);
  const weighted = smells.reduce((a, s) => a + SEV_W[s.severity], 0);
  const density = weighted / Math.max(1, code / 100);
  const codeQuality = clamp(100 - density * 10);

  const god = smells.filter((s) => s.type === 'GOD_CLASS').length;
  const cr = metrics.commentRatio;
  const maintainability = clamp(
    100
    - clamp((metrics.avgComplexity - 3) * 5, 0, 30)
    - clamp((metrics.avgMethodLoc - 15) * 0.8, 0, 25)
    - clamp((metrics.duplication.percent || 0) * 1.5, 0, 25)
    - (cr < 3 ? 10 : cr < 8 ? 5 : 0)
    - clamp(god * 5, 0, 15),
  );

  const t = metrics.smellsByType;
  let reliability = clamp(100 - (t.EMPTY_CATCH || 0) * 8 - smells.filter((s) => s.type === 'HIGH_COMPLEXITY' && s.severity === 'high').length * 4
    - (t.HIGH_COMPLEXITY || 0) * 1.5 - (t.DEEP_NESTING || 0) * 2);
  if (ci && ci.total >= 3) reliability = clamp(reliability - (1 - ci.successRate) * 30);

  const overall = Math.round(codeQuality * 0.4 + maintainability * 0.35 + reliability * 0.25);
  const status = healthStatus(overall);
  return { overall, codeQuality: Math.round(codeQuality), maintainability: Math.round(maintainability), reliability: Math.round(reliability), status };
}

/**
 * Maps a 0-100 health score to a status label (SRS FR-14):
 *   score >= 80 -> 'healthy'   |   60 <= score < 80 -> 'attention'   |   score < 60 -> 'risk'
 */
function healthStatus(score) {
  if (score >= 80) return 'healthy';
  if (score >= 60) return 'attention';
  return 'risk';
}

module.exports = { computeHealth, healthStatus };
