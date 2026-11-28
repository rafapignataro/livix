import type { DecisionScheduler } from '../ai/scheduler';
import { TICKS_PER_DAY, type WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { PRNG } from '../core/prng';
import { recordMemory } from '../entities/memory';
import { createChildNpc, type Npc } from '../entities/npc';
import {
  COUPLE_AFFINITY_THRESHOLD,
  REKINDLE_EX_AFFINITY_THRESHOLD,
  SEPARATION_AFFINITY_THRESHOLD,
  canFormCouple,
  type RelationshipGraph,
} from '../entities/relationships';
import type { Settlement } from '../entities/settlement';
import { isDwelling, type Structure } from '../entities/structure';
import type { WorldGrid } from '../world/grid';

const REPRODUCTION_CHECK_INTERVAL = 45;
const BIRTH_COOLDOWN_TICKS = Math.round(TICKS_PER_DAY * 2.1);
const MAX_CHILDREN_PER_COUPLE = 5;
const SOFT_POPULATION_CAP = 50;

export interface ReproductionContext {
  npcs: Npc[];
  structures: Structure[];
  settlements: Settlement[];
  relationships: RelationshipGraph;
  grid: WorldGrid;
  clock: WorldClock;
  events: EventBus;
  prng: PRNG;
  scheduler: DecisionScheduler;
  nextNpcId: () => number;
}

/**
 * Handles organic housing assignment, couple cohesion & organic separation (ex-partners),
 * cross-village couple unification, and self-regulated reproduction.
 */
export function runReproductionSystem(ctx: ReproductionContext): void {
  const { clock } = ctx;
  const tick = clock.getTick();
  if (tick % REPRODUCTION_CHECK_INTERVAL !== 0) return;

  const { npcs, structures, settlements, relationships, grid, events, prng, scheduler } =
    ctx;
  const day = clock.getDay();
  const year = clock.getYear();

  const npcById = new Map<number, Npc>();
  const livingNpcs: Npc[] = [];
  for (const n of npcs) {
    npcById.set(n.id, n);
    if (n.alive) livingNpcs.push(n);
  }

  // 1. Evaluate existing couples: distance/stress/incompatibility can cool affinity -> organic separation
  evaluateCoupleHealthAndSeparations({
    livingNpcs,
    npcById,
    structures,
    relationships,
    tick,
    day,
    year,
    events,
  });

  // 2. Clean up stale dwelling residents and assign unhoused couples/adults inside their settlement
  assignHousing(livingNpcs, structures, npcById);

  // 3. Passive community bonding + organic couple formation (with cross-village unification!)
  const singleAdults = livingNpcs.filter(
    (n) => n.ageStage === 'adult' && n.partnerId === null
  );

  for (let i = 0; i < singleAdults.length; i++) {
    const a = singleAdults[i]!;
    if (a.partnerId !== null) continue;

    for (let j = i + 1; j < singleAdults.length; j++) {
      const b = singleAdults[j]!;
      if (b.partnerId !== null) continue;
      if (!canFormCouple(a, b, livingNpcs, npcById)) continue;

      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist <= 10) {
        relationships.adjustAffinity(a.id, b.id, 2.2);
      }

      const aff = relationships.getAffinity(a.id, b.id);
      const isExPair =
        a.exPartnerIds.includes(b.id) || b.exPartnerIds.includes(a.id);
      const requiredAffinity = isExPair
        ? REKINDLE_EX_AFFINITY_THRESHOLD
        : COUPLE_AFFINITY_THRESHOLD;

      if (aff >= requiredAffinity) {
        a.partnerId = b.id;
        b.partnerId = a.id;
        relationships.setAffinity(a.id, b.id, Math.max(aff, 70));

        // Regra de entrada: if couple spans two different settlements, unify into one village
        let relocationNote = '';
        if (a.settlementId !== b.settlementId) {
          const { mover, targetSettlementId } = chooseCoupleRelocation(
            a,
            b,
            livingNpcs,
            structures
          );
          relocateNpcToSettlement(mover, targetSettlementId, structures, npcById);
          const targetName =
            settlements.find((s) => s.id === targetSettlementId)?.name ?? 'nova vila';
          relocationNote = ` ${mover.name} mudou-se para ${targetName}.`;
        }

        // Share a dwelling in their now-unified settlement if either owns one
        const sharedHomeId =
          a.homeStructureId &&
          structures.some(
            (s) => s.id === a.homeStructureId && s.settlementId === a.settlementId
          )
            ? a.homeStructureId
            : b.homeStructureId &&
                structures.some(
                  (s) => s.id === b.homeStructureId && s.settlementId === b.settlementId
                )
              ? b.homeStructureId
              : null;

        if (sharedHomeId) {
          const home = structures.find((s) => s.id === sharedHomeId);
          if (home) {
            if (!home.residentIds.includes(a.id)) home.residentIds.push(a.id);
            if (!home.residentIds.includes(b.id)) home.residentIds.push(b.id);
            a.homeStructureId = home.id;
            b.homeStructureId = home.id;
          }
        }

        events.emit(
          tick,
          day,
          'COUPLE_FORMED',
          `${a.name} e ${b.name} formaram um casal!${relocationNote}`,
          { npcA: a.id, npcB: b.id }
        );

        recordMemory(a.memories, {
          kind: 'couple_formed',
          day,
          year,
          summary: `Formei família com ${b.name}.`,
          valence: 18,
          permanent: true,
          expiresDay: null,
          relatedNpcId: b.id,
          aiEffect: null,
        });
        recordMemory(b.memories, {
          kind: 'couple_formed',
          day,
          year,
          summary: `Formei família com ${a.name}.`,
          valence: 18,
          permanent: true,
          expiresDay: null,
          relatedNpcId: a.id,
          aiEffect: null,
        });
        break;
      }
    }
  }

  // 4. Self-regulated reproduction
  const livingPop = livingNpcs.length;
  if (livingPop >= SOFT_POPULATION_CAP) return;

  const storedBerries = structures.reduce(
    (sum, s) => sum + (s.kind === 'stockpile' ? s.storedBerries : 0),
    0
  );
  const carriedBerries = livingNpcs.reduce((sum, n) => sum + n.inventory.berries, 0);
  const hasFoodMargin =
    storedBerries + carriedBerries >= Math.max(2, Math.floor(livingPop * 0.45));
  if (!hasFoodMargin) return;

  const capacityFactor = Math.max(
    0.05,
    1 - Math.pow(livingPop / SOFT_POPULATION_CAP, 1.6)
  );

  for (const mother of livingNpcs) {
    if (mother.sex !== 'female') continue;
    if (mother.ageStage !== 'adult' || mother.ageDays >= 26) continue;
    if (mother.partnerId === null) continue;
    if (mother.childrenIds.length >= MAX_CHILDREN_PER_COUPLE) continue;
    if (tick - mother.lastChildBirthTick < BIRTH_COOLDOWN_TICKS) continue;

    const father = npcById.get(mother.partnerId);
    if (!father || !father.alive || father.ageStage !== 'adult') continue;
    // Only reproduce when both partners live in the same settlement
    if (father.settlementId !== mother.settlementId) continue;

    const homeHut = mother.homeStructureId
      ? structures.find((s) => s.id === mother.homeStructureId && isDwelling(s))
      : null;
    if (!homeHut) continue;

    const motherStable =
      mother.needs.hunger >= 48 &&
      mother.needs.warmth >= 45 &&
      mother.needs.energy >= 32;
    const fatherStable =
      father.needs.hunger >= 45 &&
      father.needs.warmth >= 42 &&
      father.needs.energy >= 30;
    if (!motherStable || !fatherStable) continue;

    const birthProb = 0.24 * capacityFactor;
    if (!prng.chance(birthProb)) continue;

    const spawnPos = findBirthTile(grid, homeHut.x, homeHut.y);
    const childId = ctx.nextNpcId();
    const child = createChildNpc({
      id: childId,
      parentA: mother,
      parentB: father,
      existingNpcs: npcs,
      bornDay: day,
      x: spawnPos.x,
      y: spawnPos.y,
      homeStructureId: homeHut.id,
      prng,
    });

    npcs.push(child);
    npcById.set(child.id, child);
    mother.childrenIds.push(child.id);
    father.childrenIds.push(child.id);
    mother.lastChildBirthTick = tick;
    father.lastChildBirthTick = tick;

    if (!homeHut.residentIds.includes(child.id)) {
      homeHut.residentIds.push(child.id);
    }

    relationships.setAffinity(child.id, mother.id, 88);
    relationships.setAffinity(child.id, father.id, 88);
    for (const sibId of mother.childrenIds) {
      if (sibId !== child.id) {
        relationships.setAffinity(child.id, sibId, 62);
      }
    }

    scheduler.requestImmediate(child.id);

    recordMemory(mother.memories, {
      kind: 'child_born',
      day,
      year,
      summary: `Nasceu meu filho ${child.name} (G${child.generation}).`,
      valence: 20,
      permanent: true,
      expiresDay: null,
      relatedNpcId: child.id,
      aiEffect: null,
    });
    recordMemory(father.memories, {
      kind: 'child_born',
      day,
      year,
      summary: `Nasceu meu filho ${child.name} (G${child.generation}).`,
      valence: 20,
      permanent: true,
      expiresDay: null,
      relatedNpcId: child.id,
      aiEffect: null,
    });

    events.emit(
      tick,
      day,
      'NPC_BORN',
      `Nasceu ${child.name} (G${child.generation}), filho de ${mother.name} e ${father.name}!`,
      { childId: child.id, generation: child.generation }
    );

    break;
  }
}

/**
 * Regra de drama: tracks relationship health for existing couples.
 * Prolonged separation across villages, severe mutual stress, or strong personality friction
 * cools affinity; if affinity falls to SEPARATION_AFFINITY_THRESHOLD, the couple separates cleanly
 * into ex-partners (`exPartnerIds`), freeing both to rebuild their lives.
 */
function evaluateCoupleHealthAndSeparations(params: {
  livingNpcs: readonly Npc[];
  npcById: ReadonlyMap<number, Npc>;
  structures: readonly Structure[];
  relationships: RelationshipGraph;
  tick: number;
  day: number;
  year: number;
  events: EventBus;
}): void {
  const { livingNpcs, npcById, structures, relationships, tick, day, year, events } =
    params;

  for (const a of livingNpcs) {
    if (a.partnerId === null || a.id > a.partnerId) continue;
    const b = npcById.get(a.partnerId);
    if (!b || !b.alive || b.partnerId !== a.id) continue;

    const sameVillage = a.settlementId === b.settlementId;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const friction =
      Math.abs(a.traits.diligence - b.traits.diligence) +
      Math.abs(a.traits.sociability - b.traits.sociability) +
      Math.abs(a.traits.caution - b.traits.caution);

    let delta = 0;
    if (!sameVillage || dist > 20) {
      delta = -4.0;
    } else if (a.mood < 40 && b.mood < 40) {
      delta = -2.4;
    } else if (friction > 2.2 && (a.mood < 58 || b.mood < 58)) {
      delta = -1.6;
    } else if (dist <= 10 && a.mood >= 62 && b.mood >= 62) {
      delta = 0.4;
    }

    if (delta !== 0) {
      relationships.adjustAffinity(a.id, b.id, delta);
    }

    const currentAff = relationships.getAffinity(a.id, b.id);
    if (currentAff <= SEPARATION_AFFINITY_THRESHOLD) {
      // Organic breakup -> ex-partners
      a.partnerId = null;
      b.partnerId = null;

      if (!a.exPartnerIds.includes(b.id)) a.exPartnerIds.push(b.id);
      if (!b.exPartnerIds.includes(a.id)) b.exPartnerIds.push(a.id);

      // One ex-partner moves out of the shared dwelling so they don't keep sharing a bed
      if (a.homeStructureId && a.homeStructureId === b.homeStructureId) {
        const sharedHome = structures.find((s) => s.id === b.homeStructureId);
        if (sharedHome) {
          sharedHome.residentIds = sharedHome.residentIds.filter((id) => id !== b.id);
        }
        b.homeStructureId = null;
      }

      const reason = !sameVillage
        ? 'a distância entre vilas'
        : 'desgaste na convivência';

      recordMemory(a.memories, {
        kind: 'couple_separated',
        day,
        year,
        summary: `Separei-me de ${b.name} no Dia ${day} (${reason}).`,
        valence: -16,
        permanent: false,
        expiresDay: day + 7,
        relatedNpcId: b.id,
        aiEffect: { group: 'explore', multiplier: 1.2 },
      });
      recordMemory(b.memories, {
        kind: 'couple_separated',
        day,
        year,
        summary: `Separei-me de ${a.name} no Dia ${day} (${reason}).`,
        valence: -16,
        permanent: false,
        expiresDay: day + 7,
        relatedNpcId: a.id,
        aiEffect: { group: 'explore', multiplier: 1.2 },
      });

      events.emit(
        tick,
        day,
        'COUPLE_SEPARATED',
        `${a.name} e ${b.name} se separaram (${reason}).`,
        { npcA: a.id, npcB: b.id }
      );
    }
  }
}

function chooseCoupleRelocation(
  a: Npc,
  b: Npc,
  livingNpcs: readonly Npc[],
  structures: readonly Structure[]
): { mover: Npc; targetSettlementId: string } {
  const aHasHome = Boolean(
    a.homeStructureId &&
      structures.some((s) => s.id === a.homeStructureId && isDwelling(s))
  );
  const bHasHome = Boolean(
    b.homeStructureId &&
      structures.some((s) => s.id === b.homeStructureId && isDwelling(s))
  );

  // Partner without a dwelling moves to join the partner who already has shelter
  if (aHasHome && !bHasHome) {
    return { mover: b, targetSettlementId: a.settlementId };
  }
  if (bHasHome && !aHasHome) {
    return { mover: a, targetSettlementId: b.settlementId };
  }

  // Otherwise move toward the less crowded settlement to balance populations naturally
  const popA = livingNpcs.filter((n) => n.settlementId === a.settlementId).length;
  const popB = livingNpcs.filter((n) => n.settlementId === b.settlementId).length;
  if (popA <= popB) {
    return { mover: b, targetSettlementId: a.settlementId };
  }
  return { mover: a, targetSettlementId: b.settlementId };
}

function relocateNpcToSettlement(
  mover: Npc,
  targetSettlementId: string,
  structures: readonly Structure[],
  npcById: ReadonlyMap<number, Npc>
): void {
  const moveOne = (npc: Npc) => {
    if (npc.homeStructureId) {
      const oldHome = structures.find((s) => s.id === npc.homeStructureId);
      if (oldHome) {
        oldHome.residentIds = oldHome.residentIds.filter((id) => id !== npc.id);
      }
      npc.homeStructureId = null;
    }
    npc.settlementId = targetSettlementId;
  };

  moveOne(mover);

  // Bring dependent young children (babies/children) along with the relocating parent
  for (const childId of mover.childrenIds) {
    const child = npcById.get(childId);
    if (
      child &&
      child.alive &&
      (child.ageStage === 'baby' || child.ageStage === 'child')
    ) {
      moveOne(child);
    }
  }
}

function assignHousing(
  livingNpcs: readonly Npc[],
  structures: readonly Structure[],
  npcById: ReadonlyMap<number, Npc>
): void {
  const huts = structures.filter((s) => isDwelling(s));
  if (huts.length === 0) return;

  for (const hut of huts) {
    hut.residentIds = hut.residentIds.filter((id) => {
      const resident = npcById.get(id);
      return Boolean(
        resident &&
          resident.alive &&
          resident.homeStructureId === hut.id &&
          resident.settlementId === hut.settlementId
      );
    });
  }

  for (const npc of livingNpcs) {
    if (npc.ageStage !== 'adult' && npc.ageStage !== 'elder') continue;
    if (npc.homeStructureId !== null) continue;

    const partner = npc.partnerId !== null ? npcById.get(npc.partnerId) : null;

    if (
      partner &&
      partner.alive &&
      partner.settlementId === npc.settlementId &&
      partner.homeStructureId
    ) {
      const partnerHut = huts.find(
        (h) => h.id === partner.homeStructureId && h.settlementId === npc.settlementId
      );
      if (partnerHut) {
        npc.homeStructureId = partnerHut.id;
        if (!partnerHut.residentIds.includes(npc.id)) {
          partnerHut.residentIds.push(npc.id);
        }
        continue;
      }
    }

    const localHuts = huts.filter((h) => h.settlementId === npc.settlementId);
    const emptyHut = localHuts.find((h) => h.residentIds.length === 0);
    const openHut =
      emptyHut ?? localHuts.find((h) => h.residentIds.length < h.maxResidents);

    if (openHut) {
      npc.homeStructureId = openHut.id;
      openHut.residentIds.push(npc.id);
      if (
        partner &&
        partner.alive &&
        partner.settlementId === npc.settlementId &&
        !partner.homeStructureId
      ) {
        partner.homeStructureId = openHut.id;
        openHut.residentIds.push(partner.id);
      }
    }
  }

  for (const npc of livingNpcs) {
    if (npc.ageStage !== 'adult' || npc.partnerId === null || !npc.homeStructureId) continue;
    const currentHut = huts.find((h) => h.id === npc.homeStructureId);
    if (!currentHut) continue;

    const livesWithParents = npc.parentIds.some((pid) => currentHut.residentIds.includes(pid));
    if (!livesWithParents) continue;

    const emptyHut = huts.find(
      (h) => h.settlementId === npc.settlementId && h.residentIds.length === 0
    );
    if (!emptyHut) continue;

    const partner = npcById.get(npc.partnerId);
    currentHut.residentIds = currentHut.residentIds.filter(
      (id) => id !== npc.id && id !== partner?.id
    );
    npc.homeStructureId = emptyHut.id;
    emptyHut.residentIds.push(npc.id);

    if (partner && partner.alive && partner.settlementId === npc.settlementId) {
      if (partner.homeStructureId && partner.homeStructureId !== emptyHut.id) {
        const oldPartnerHut = huts.find((h) => h.id === partner.homeStructureId);
        if (oldPartnerHut) {
          oldPartnerHut.residentIds = oldPartnerHut.residentIds.filter(
            (id) => id !== partner.id
          );
        }
      }
      partner.homeStructureId = emptyHut.id;
      emptyHut.residentIds.push(partner.id);
    }
  }
}

function findBirthTile(
  grid: WorldGrid,
  hx: number,
  hy: number
): { x: number; y: number } {
  const offsets: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [dx, dy] of offsets) {
    if (grid.isWalkable(hx + dx, hy + dy)) {
      return { x: hx + dx, y: hy + dy };
    }
  }
  return { x: hx, y: hy };
}
