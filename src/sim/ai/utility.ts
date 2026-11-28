import type { PRNG } from '../core/prng';
import type { ActionKind, DecisionBreakdown } from '../entities/npc';

export interface ScoredCandidate<TContext = unknown> {
  action: ActionKind;
  label: string;
  score: number;
  reason: string;
  isEmergency?: boolean;
  payload: TContext;
}

/**
 * Quadratic urgency response curve:
 * Low deficit produces minimal urgency; critical deficit shoots rapidly toward 1.0+.
 * `needValue` is in [0, 100] where 0 = critical emergency, 100 = completely full.
 */
export function urgencyCurve(needValue: number, exponent = 2.2): number {
  const deficit = clamp01((100 - needValue) / 100);
  return Math.pow(deficit, exponent);
}

/**
 * Smooth distance penalty factor in [0.35, 1.0].
 * Nearby targets score close to 1.0; far targets are discounted gently.
 */
export function distanceModifier(distanceTiles: number, halfDropDistance = 24): number {
  const safeDist = Math.max(0, distanceTiles);
  return Math.max(0.35, 1 / (1 + safeDist / halfDropDistance));
}

/**
 * Converts a continuous personality trait in [-1, 1] into a clean multiplicative weight.
 * E.g. strength = 0.25 maps [-1, 1] -> [0.75, 1.25].
 */
export function traitWeight(traitValue: number, strength = 0.25): number {
  return Math.max(0.5, 1 + traitValue * strength);
}

/**
 * Weighted Top-K selection using deterministic PRNG:
 * - If the best candidate is an emergency or clearly dominant (score >= 0.78), pick it deterministically.
 * - Otherwise, sample among up to Top-K candidates within 85% of the best score to produce organic variety.
 */
export function selectActionCandidate<T>(
  candidates: readonly ScoredCandidate<T>[],
  prng: PRNG,
  topK = 3
): { chosen: ScoredCandidate<T> | null; breakdown: DecisionBreakdown[] } {
  if (candidates.length === 0) {
    return { chosen: null, breakdown: [] };
  }

  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const top = sorted[0]!;

  let chosen = top;

  if (!top.isEmergency && top.score < 0.78 && top.score > 0.05) {
    const threshold = top.score * 0.85;
    const pool = sorted
      .slice(0, topK)
      .filter((c) => c.score >= threshold && c.score > 0.01);

    if (pool.length > 1) {
      let totalWeight = 0;
      for (const c of pool) {
        totalWeight += c.score * c.score;
      }
      let roll = prng.next() * totalWeight;
      for (const c of pool) {
        roll -= c.score * c.score;
        if (roll <= 0) {
          chosen = c;
          break;
        }
      }
    }
  }

  const breakdown: DecisionBreakdown[] = sorted.slice(0, 6).map((c) => ({
    action: c.action,
    label: c.label,
    score: Math.round(c.score * 1000) / 1000,
    reason: c.reason,
    chosen: c === chosen,
  }));

  return { chosen, breakdown };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
