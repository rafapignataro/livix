/**
 * Deterministic PRNG (mulberry32) so any simulation can be reproduced from a seed.
 * Zero external dependencies, serializable internal state.
 */

export function hashSeed(seed: string | number): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (Math.floor(seed) >>> 0) || 0x9e3779b9;
  }

  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 0x9e3779b9;
}

export class PRNG {
  private state: number;

  constructor(seed: string | number) {
    this.state = hashSeed(seed);
  }

  static fromState(state: number): PRNG {
    const rng = new PRNG(0);
    rng.state = state >>> 0;
    return rng;
  }

  getState(): number {
    return this.state >>> 0;
  }

  /** Returns a float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a float in [min, max). */
  float(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Returns an integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /** Returns true with probability p in [0, 1]. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Picks one item uniformly from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    return items[Math.floor(this.next() * items.length)]!;
  }

  /** Creates an independent deterministic PRNG derived from the current seed + salt. */
  fork(salt: string): PRNG {
    return new PRNG(`${this.state}:${salt}`);
  }
}
