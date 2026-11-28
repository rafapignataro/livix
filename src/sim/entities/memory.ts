export type MemoryKind =
  | 'starved_trauma'
  | 'winter_frost_trauma'
  | 'lost_loved_one'
  | 'child_born'
  | 'couple_formed'
  | 'couple_separated'
  | 'built_landmark'
  | 'founded_settlement'
  | 'made_close_friend'
  | 'heard_gossip'
  | 'defended_village'
  | 'wolf_attack_trauma'
  | 'tamed_animal';

export type MemoryWeightGroup =
  | 'hoard_food'
  | 'seek_warmth'
  | 'socialize'
  | 'build'
  | 'explore';

export interface MemoryWeightEffect {
  group: MemoryWeightGroup;
  /** Multiplicative modifier applied in Utility AI (e.g. 1.28 = +28%). */
  multiplier: number;
}

export interface NpcMemory {
  id: number;
  kind: MemoryKind;
  day: number;
  year: number;
  summary: string;
  /** Mood impact in [-30, +30]. */
  valence: number;
  permanent: boolean;
  /** Simulation day when temporary memory fades (null if permanent). */
  expiresDay: number | null;
  relatedNpcId: number | null;
  aiEffect: MemoryWeightEffect | null;
}

export interface KnownLocation {
  kind: 'berries' | 'trees' | 'settlement';
  x: number;
  y: number;
  discoveredDay: number;
  source: 'seen' | 'gossip';
  label?: string;
}

export const MAX_MEMORIES_PER_NPC = 20;
export const MAX_MENTAL_MAP_ENTRIES = 14;

/**
 * Adds a memory to an NPC, deduplicating recent/permanent identical kinds
 * and capping memory history while preserving permanent life-shaping memories.
 */
export function recordMemory(
  memories: NpcMemory[],
  entry: Omit<NpcMemory, 'id'>
): boolean {
  // Prevent spam of identical permanent trauma or same-day duplicate memory
  const duplicate = memories.find(
    (m) =>
      m.kind === entry.kind &&
      m.relatedNpcId === entry.relatedNpcId &&
      (entry.permanent ? m.permanent : Math.abs(m.day - entry.day) <= 3)
  );
  if (duplicate) return false;

  const nextId =
    memories.length > 0 ? Math.max(...memories.map((m) => m.id)) + 1 : 1;

  memories.push({ ...entry, id: nextId });

  if (memories.length > MAX_MEMORIES_PER_NPC) {
    // Evict oldest non-permanent memory first
    const tempIdx = memories.findIndex((m) => !m.permanent);
    if (tempIdx !== -1) {
      memories.splice(tempIdx, 1);
    } else {
      memories.shift();
    }
  }

  return true;
}

/**
 * Computes multiplicative Utility AI weight modifier from an NPC's active memories.
 */
export function getMemoryWeightMultiplier(
  memories: readonly NpcMemory[],
  group: MemoryWeightGroup,
  currentDay: number
): number {
  let mult = 1.0;
  for (let i = 0; i < memories.length; i++) {
    const m = memories[i]!;
    if (!m.aiEffect || m.aiEffect.group !== group) continue;
    if (!m.permanent && m.expiresDay !== null && currentDay > m.expiresDay) continue;
    mult *= m.aiEffect.multiplier;
  }
  return Math.max(0.65, Math.min(1.65, mult));
}

/**
 * Computes current NPC mood in [0, 100] from vital needs + active personal memories.
 */
export function computeNpcMood(
  needsAvg: number,
  memories: readonly NpcMemory[],
  currentDay: number
): number {
  let memoryBonus = 0;
  for (let i = 0; i < memories.length; i++) {
    const m = memories[i]!;
    if (!m.permanent && m.expiresDay !== null && currentDay > m.expiresDay) continue;
    // Permanent memories leave a subtle lifelong emotional echo (40%), fresh ones hit full strength
    const weight = m.permanent && currentDay - m.day > 10 ? 0.35 : 1.0;
    memoryBonus += m.valence * weight;
  }
  const clampedBonus = Math.max(-35, Math.min(30, memoryBonus));
  return Math.round(Math.max(0, Math.min(100, needsAvg * 0.85 + 15 + clampedBonus)));
}

/**
 * Records a discovered or gossip-learned location into an NPC's mental map.
 */
export function rememberLocation(
  mentalMap: KnownLocation[],
  loc: KnownLocation
): boolean {
  const existing = mentalMap.find(
    (k) =>
      k.kind === loc.kind &&
      Math.abs(k.x - loc.x) <= 2 &&
      Math.abs(k.y - loc.y) <= 2
  );
  if (existing) {
    existing.discoveredDay = Math.max(existing.discoveredDay, loc.discoveredDay);
    return false;
  }

  mentalMap.push({ ...loc });
  if (mentalMap.length > MAX_MENTAL_MAP_ENTRIES) {
    mentalMap.shift();
  }
  return true;
}

export function formatMoodLabel(mood: number): string {
  if (mood >= 82) return 'Radiante';
  if (mood >= 65) return 'Contente';
  if (mood >= 48) return 'Sereno';
  if (mood >= 32) return 'Inquieto';
  return 'Abalado';
}

export function formatWeightEffectLabel(effect: MemoryWeightEffect): string {
  const pct = Math.round((effect.multiplier - 1) * 100);
  const sign = pct >= 0 ? `+${pct}%` : `${pct}%`;
  switch (effect.group) {
    case 'hoard_food':
      return `Estocar comida ${sign}`;
    case 'seek_warmth':
      return `Buscar calor ${sign}`;
    case 'socialize':
      return `Convívio social ${sign}`;
    case 'build':
      return `Construção ${sign}`;
    case 'explore':
      return `Exploração ${sign}`;
  }
}
