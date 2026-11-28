import { TICKS_PER_DAY, type WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { PRNG } from '../core/prng';
import { recordMemory } from '../entities/memory';
import {
  ELDER_MAX_DAYS,
  ELDER_MORTALITY_START_DAYS,
  formatAgeStageLabel,
  formatDeathCauseLabel,
  stageForAgeDays,
  type DeathCause,
  type Npc,
} from '../entities/npc';
import { createGrave, type Structure } from '../entities/structure';
import type { WorldGrid } from '../world/grid';

export interface LifeCycleContext {
  npcs: Npc[];
  structures: Structure[];
  grid: WorldGrid;
  clock: WorldClock;
  events: EventBus;
  prng: PRNG;
  crossedDay: boolean;
  nextStructureSeq: () => number;
}

/**
 * Advances aging (baby -> child -> adult -> elder), tracks health during extreme
 * starvation/hypothermia, and handles natural mortality with graves & history preservation.
 */
export function runLifeCycleSystem(ctx: LifeCycleContext): void {
  const { npcs, structures, grid, clock, events, prng, crossedDay } = ctx;
  const tick = clock.getTick();
  const day = clock.getDay();

  const ageDelta = 1 / TICKS_PER_DAY;

  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i]!;
    if (!npc.alive) continue;

    // 1. Age progression
    npc.ageDays += ageDelta;
    const nextStage = stageForAgeDays(npc.ageDays);
    if (nextStage !== npc.ageStage) {
      npc.ageStage = nextStage;
      events.emit(
        tick,
        day,
        'NPC_AGED_UP',
        `${npc.name} tornou-se ${formatAgeStageLabel(nextStage).toLowerCase()}.`,
        { npcId: npc.id, stage: nextStage }
      );
    }

    // 2. Parental / community care for dependent babies
    if (npc.ageStage === 'baby') {
      careForBaby(npc, npcs, structures);
    }

    // 3. Health & survival failure checks
    if (npc.needs.hunger <= 0.5) {
      npc.health = Math.max(0, npc.health - 0.14);
      if (npc.health <= 0) {
        killNpc(npc, 'starvation', ctx);
        continue;
      }
    } else if (npc.needs.warmth <= 0.5) {
      npc.health = Math.max(0, npc.health - 0.11);
      if (npc.health <= 0) {
        killNpc(npc, 'hypothermia', ctx);
        continue;
      }
    } else if (npc.needs.hunger > 30 && npc.needs.warmth > 25 && npc.health < 100) {
      npc.health = Math.min(100, npc.health + 0.1);
    }

    // 4. Natural old-age mortality check once per day
    if (crossedDay && npc.ageDays >= ELDER_MORTALITY_START_DAYS) {
      const span = Math.max(1, ELDER_MAX_DAYS - ELDER_MORTALITY_START_DAYS);
      const progress = Math.min(1, (npc.ageDays - ELDER_MORTALITY_START_DAYS) / span);
      // Smoothly rises from ~5% daily at 33d to guaranteed by 46d
      const dailyRisk = progress >= 1 ? 1 : 0.05 + progress * progress * 0.45;
      if (prng.chance(dailyRisk)) {
        killNpc(npc, 'old_age', ctx);
      }
    }
  }

  void grid;
}

function careForBaby(
  baby: Npc,
  allNpcs: readonly Npc[],
  structures: readonly Structure[]
): void {
  // Babies stay fed and warm when at least one parent is alive or community food exists
  const hasLivingParent = baby.parentIds.some((pid) =>
    allNpcs.some((n) => n.id === pid && n.alive)
  );
  if (!hasLivingParent) return;

  if (baby.needs.hunger < 45) {
    // Draw from a parent's berries or community stockpile if available
    const parentWithBerries = allNpcs.find(
      (n) => n.alive && baby.parentIds.includes(n.id) && n.inventory.berries > 0
    );
    if (parentWithBerries) {
      parentWithBerries.inventory.berries--;
      baby.needs.hunger = Math.min(100, baby.needs.hunger + 45);
    } else {
      const stockpile = structures.find(
        (s) => s.kind === 'stockpile' && s.storedBerries > 0
      );
      if (stockpile) {
        stockpile.storedBerries--;
        baby.needs.hunger = Math.min(100, baby.needs.hunger + 45);
      } else {
        // Nursing / parental care keeps babies alive during temporary foraging trips
        baby.needs.hunger = Math.min(100, baby.needs.hunger + 0.35);
      }
    }
  }

  if (baby.needs.warmth < 55) {
    baby.needs.warmth = Math.min(100, baby.needs.warmth + 0.45);
  }
  if (baby.needs.social < 60) {
    baby.needs.social = Math.min(100, baby.needs.social + 0.25);
  }
}

function killNpc(npc: Npc, cause: DeathCause, ctx: LifeCycleContext): void {
  const { npcs, structures, grid, clock, events } = ctx;
  const tick = clock.getTick();
  const day = clock.getDay();

  npc.alive = false;
  npc.deathDay = day;
  npc.deathCause = cause;
  npc.activeTask = null;
  npc.path = [];
  npc.activity = 'idle';

  // Free partner bond
  if (npc.partnerId !== null) {
    const partner = npcs.find((n) => n.id === npc.partnerId);
    if (partner && partner.partnerId === npc.id) {
      partner.partnerId = null;
    }
  }

  // Free bed slot in home hut
  if (npc.homeStructureId) {
    const hut = structures.find((s) => s.id === npc.homeStructureId);
    if (hut) {
      hut.residentIds = hut.residentIds.filter((id) => id !== npc.id);
    }
  }

  // Leave a subtle grave marker on the map if tile is unoccupied
  const gx = Math.round(npc.x);
  const gy = Math.round(npc.y);
  const tile = grid.getTile(gx, gy);
  if (tile && grid.isWalkable(gx, gy) && !tile.structureId) {
    const graveId = `grave-${ctx.nextStructureSeq()}`;
    structures.push(
      createGrave(graveId, gx, gy, tick, npc.id, npc.name, npc.settlementId)
    );
    tile.structureId = graveId;
  }

  // Record grief memory in surviving close family (parents, children, partner)
  const year = clock.getYear();
  for (const other of npcs) {
    if (!other.alive || other.id === npc.id) continue;
    const isPartner = other.id === npc.partnerId;
    const isChild = npc.childrenIds.includes(other.id);
    const isParent = npc.parentIds.includes(other.id);
    if (!isPartner && !isChild && !isParent) continue;

    const relationLabel = isPartner
      ? `meu cônjuge ${npc.name}`
      : isChild
        ? `${npc.sex === 'female' ? 'minha mãe' : 'meu pai'} ${npc.name}`
        : `meu filho ${npc.name}`;

    recordMemory(other.memories, {
      kind: 'lost_loved_one',
      day,
      year,
      summary: `Perdi ${relationLabel} no Dia ${day}.`,
      valence: -22,
      permanent: false,
      expiresDay: day + 9,
      relatedNpcId: npc.id,
      aiEffect: { group: 'socialize', multiplier: 1.25 },
    });
  }

  events.emit(
    tick,
    day,
    'NPC_DIED',
    `${npc.name} faleceu (${formatDeathCauseLabel(cause)}) no Dia ${day}.`,
    { npcId: npc.id, cause }
  );
}
