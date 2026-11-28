import type { DecisionScheduler } from '../ai/scheduler';
import type { WorldClock } from '../core/clock';
import { computeNpcMood, recordMemory } from '../entities/memory';
import type { Npc } from '../entities/npc';
import { isDwelling, isStructureLit, type Structure } from '../entities/structure';

const INTERRUPT_COOLDOWN_TICKS = 28;

/**
 * Updates vital needs (Hunger, Energy, Warmth, Social) for every living NPC
 * and fires urgent interrupts into the DecisionScheduler when a need turns critical.
 */
export function runNeedsSystem(
  npcs: readonly Npc[],
  structures: readonly Structure[],
  clock: WorldClock,
  scheduler: DecisionScheduler
): void {
  const tick = clock.getTick();
  const daylight = clock.getDaylight();
  const ambientTemp = clock.getAmbientTemperature();
  const isWinter = clock.getSeason() === 'winter';

  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i]!;
    if (!npc.alive) continue;

    // 1. Hunger decays steadily (babies/children eat slightly less than working adults)
    const stageFoodScale =
      npc.ageStage === 'baby' ? 0.55 : npc.ageStage === 'child' ? 0.78 : 1.0;
    const hungerDrain =
      (npc.activity === 'sleeping' ? 0.058 : 0.092) * stageFoodScale;
    npc.needs.hunger = clamp100(npc.needs.hunger - hungerDrain);

    // 2. Energy decays when awake (faster during heavy physical labor)
    if (npc.activity !== 'sleeping') {
      const heavyWork =
        npc.activity === 'chopping' ||
        npc.activity === 'building' ||
        npc.activity === 'farming';
      const nightFatigue = daylight < 0.2 ? 0.02 : 0;
      const energyDrain = (heavyWork ? 0.1 : 0.07) + nightFatigue;
      npc.needs.energy = clamp100(npc.needs.energy - energyDrain);
    }

    // 3. Warmth responds to lit campfires, huts/houses, and seasonal ambient temperature
    const shelterTier = getWarmShelterTier(npc, structures);
    if (shelterTier === 'house') {
      npc.needs.warmth = clamp100(npc.needs.warmth + 0.6);
    } else if (shelterTier === 'warm') {
      npc.needs.warmth = clamp100(npc.needs.warmth + 0.45);
    } else if (ambientTemp >= 18) {
      if (npc.needs.warmth < 88) {
        npc.needs.warmth = clamp100(npc.needs.warmth + 0.09);
      }
    } else {
      // Outdoors in autumn/winter/night drains warmth faster the colder it is
      const baseChill = Math.max(0.08, (18 - ambientTemp) * (isWinter ? 0.026 : 0.036));
      const cappedChill = Math.min(0.45, baseChill);
      npc.needs.warmth = clamp100(npc.needs.warmth - cappedChill);
    }

    // 4. Social decays slowly when isolated, recovers passively near another NPC
    if (npc.activity !== 'talking') {
      const hasCompany = hasNearbyCompany(npc, npcs, 3.8);
      if (hasCompany) {
        npc.needs.social = clamp100(npc.needs.social + 0.05);
      } else {
        npc.needs.social = clamp100(npc.needs.social - 0.04);
      }
    }

    // 5. Record life-shaping trauma memories & update derived mood
    const day = clock.getDay();
    const year = clock.getYear();
    if (npc.needs.hunger < 12 && npc.ageStage !== 'baby') {
      recordMemory(npc.memories, {
        kind: 'starved_trauma',
        day,
        year,
        summary: `Passei muita fome no Ano ${year} — nunca mais quero faltar comida.`,
        valence: -16,
        permanent: true,
        expiresDay: null,
        relatedNpcId: null,
        aiEffect: { group: 'hoard_food', multiplier: 1.28 },
      });
    }
    if (npc.needs.warmth < 14 && isWinter && npc.ageStage !== 'baby') {
      recordMemory(npc.memories, {
        kind: 'winter_frost_trauma',
        day,
        year,
        summary: `Enfrentei um frio terrível no Inverno do Ano ${year}.`,
        valence: -16,
        permanent: true,
        expiresDay: null,
        relatedNpcId: null,
        aiEffect: { group: 'seek_warmth', multiplier: 1.28 },
      });
    }

    const needsAvg =
      (npc.needs.hunger + npc.needs.energy + npc.needs.warmth + npc.needs.social) * 0.25;
    npc.mood = computeNpcMood(needsAvg, npc.memories, day);

    // 6. Critical interrupts (babies are cared for passively)
    if (
      npc.ageStage !== 'baby' &&
      tick - npc.lastInterruptTick >= INTERRUPT_COOLDOWN_TICKS
    ) {
      const action = npc.activeTask?.action;
      const hungryEmergency =
        npc.needs.hunger < 25 &&
        action !== 'eat_carried' &&
        action !== 'eat_from_stockpile' &&
        action !== 'forage_berries' &&
        action !== 'harvest_farm';
      const exhaustedEmergency =
        npc.needs.energy < 16 && action !== 'rest_sleep';
      const coldEmergency =
        npc.needs.warmth < 28 &&
        action !== 'warm_up' &&
        action !== 'rest_sleep' &&
        action !== 'build_campfire' &&
        action !== 'refuel_campfire';

      if (hungryEmergency || exhaustedEmergency || coldEmergency) {
        npc.lastInterruptTick = tick;
        scheduler.requestImmediate(npc.id);
      }
    }
  }
}

export function isNearLitCampfire(
  npc: Npc,
  structures: readonly Structure[]
): boolean {
  for (let i = 0; i < structures.length; i++) {
    const s = structures[i]!;
    if (!isStructureLit(s)) continue;
    if (Math.hypot(s.x - npc.x, s.y - npc.y) <= s.warmthRadius) return true;
  }
  return false;
}

export function getWarmShelterTier(
  npc: Npc,
  structures: readonly Structure[]
): 'house' | 'warm' | 'none' {
  let foundWarm = false;
  for (let i = 0; i < structures.length; i++) {
    const s = structures[i]!;
    if (s.kind === 'house') {
      if (Math.hypot(s.x - npc.x, s.y - npc.y) <= s.warmthRadius) return 'house';
    } else if (s.kind === 'campfire' && isStructureLit(s)) {
      if (Math.hypot(s.x - npc.x, s.y - npc.y) <= s.warmthRadius) foundWarm = true;
    } else if (isDwelling(s)) {
      if (Math.hypot(s.x - npc.x, s.y - npc.y) <= s.warmthRadius) foundWarm = true;
    }
  }
  return foundWarm ? 'warm' : 'none';
}

export function isNearWarmShelter(
  npc: Npc,
  structures: readonly Structure[]
): boolean {
  return getWarmShelterTier(npc, structures) !== 'none';
}

function hasNearbyCompany(
  npc: Npc,
  allNpcs: readonly Npc[],
  radius: number
): boolean {
  const r2 = radius * radius;
  for (let i = 0; i < allNpcs.length; i++) {
    const other = allNpcs[i]!;
    if (!other.alive || other.id === npc.id) continue;
    const dx = other.x - npc.x;
    const dy = other.y - npc.y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}
