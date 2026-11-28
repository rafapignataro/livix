import type { DecisionScheduler } from '../ai/scheduler';
import type { WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { PRNG } from '../core/prng';
import { recordMemory, rememberLocation } from '../entities/memory';
import type { Npc } from '../entities/npc';
import type { RelationshipGraph } from '../entities/relationships';
import {
  createSettlement,
  generateSettlementName,
  type Settlement,
} from '../entities/settlement';
import { createCampfire, type Structure } from '../entities/structure';
import type { WorldGrid } from '../world/grid';
import { findPath } from '../world/pathfinding';
import type { TileCoord } from '../world/types';

const SCHISM_CHECK_INTERVAL = 180; // every 6 in-game hours
const MAX_SETTLEMENTS = 4;
const CROWDED_SETTLEMENT_THRESHOLD = 14;
const MIN_SETTLEMENT_DISTANCE = 18;
const MAX_SETTLEMENT_DISTANCE = 36;

export interface SettlementSystemContext {
  npcs: Npc[];
  structures: Structure[];
  settlements: Settlement[];
  relationships: RelationshipGraph;
  grid: WorldGrid;
  clock: WorldClock;
  events: EventBus;
  prng: PRNG;
  scheduler: DecisionScheduler;
  nextSettlementSeq: () => number;
  nextStructureSeq: () => number;
}

/**
 * Monitors settlement crowding and social friction:
 * When a village grows dense (or exploratory / low-affinity couples seek room),
 * a pioneer couple (and their young children) migrates to a distant fertile clearing
 * and founds a new settlement — naturally forging long connecting Desire Paths!
 */
export function runSettlementSystem(ctx: SettlementSystemContext): void {
  const { clock, settlements } = ctx;
  const tick = clock.getTick();
  if (tick === 0 || tick % SCHISM_CHECK_INTERVAL !== 0) return;
  if (settlements.length >= MAX_SETTLEMENTS) return;
  if (clock.getSeason() === 'winter') return; // Pioneers wait for mild weather to migrate

  const { npcs, structures, relationships, grid, events, prng, scheduler } = ctx;
  const day = clock.getDay();
  const year = clock.getYear();

  const npcById = new Map<number, Npc>();
  for (const n of npcs) npcById.set(n.id, n);

  for (const settlement of settlements) {
    const residents = npcs.filter(
      (n) => n.alive && n.settlementId === settlement.id
    );
    if (residents.length < CROWDED_SETTLEMENT_THRESHOLD) continue;

    // Pick a pioneer couple (preferring higher curiosity or lower average village affinity)
    let bestCouple: { a: Npc; b: Npc; score: number } | null = null;
    for (const a of residents) {
      if (a.sex !== 'female' || a.ageStage !== 'adult' || a.partnerId === null) continue;
      const b = npcById.get(a.partnerId);
      if (!b || !b.alive || b.ageStage !== 'adult' || b.settlementId !== settlement.id) {
        continue;
      }
      if (a.needs.hunger < 50 || b.needs.hunger < 50) continue;

      const avgCuriosity = (a.traits.curiosity + b.traits.curiosity) * 0.5;
      const avgAffinityWithVillage = computeAvgVillageAffinity(
        a,
        residents,
        relationships
      );
      const lowAffinityPush = avgAffinityWithVillage < 15 ? 0.35 : 0;
      const score = avgCuriosity + lowAffinityPush + prng.float(0, 0.25);

      if (!bestCouple || score > bestCouple.score) {
        bestCouple = { a, b, score };
      }
    }

    if (!bestCouple) continue;

    // Locate a reachable, fertile new clearing well separated from existing villages
    const newSite = findNewSettlementSite(
      grid,
      settlement,
      settlements
    );
    if (!newSite) continue;

    // Verify pioneers can actually walk from old settlement to new clearing
    const route = findPath(
      grid,
      { x: Math.round(bestCouple.a.x), y: Math.round(bestCouple.a.y) },
      newSite,
      { maxExpansions: 4500 }
    );
    if (!route || route.length === 0) continue;

    // Found the new settlement!
    const newId = `settlement-${ctx.nextSettlementSeq()}`;
    const newName = generateSettlementName(settlements, prng);
    const created = createSettlement({
      id: newId,
      name: newName,
      centerX: newSite.x,
      centerY: newSite.y,
      foundedDay: day,
      founderIds: [bestCouple.a.id, bestCouple.b.id],
      colorIndex: settlements.length % 4,
    });
    settlements.push(created);

    // Light the pioneer campfire at the new clearing so the new village anchors immediately
    const fireTile = grid.getTile(newSite.x, newSite.y);
    if (fireTile && !fireTile.structureId) {
      const fireId = `campfire-${ctx.nextStructureSeq()}`;
      structures.push(
        createCampfire(fireId, newSite.x, newSite.y, tick, bestCouple.a.id, newId)
      );
      fireTile.structureId = fireId;
    }

    // Move the couple + their dependent children (babies/children) into the new settlement
    const migrants: Npc[] = [bestCouple.a, bestCouple.b];
    for (const childId of bestCouple.a.childrenIds) {
      const child = npcById.get(childId);
      if (
        child &&
        child.alive &&
        (child.ageStage === 'baby' || child.ageStage === 'child')
      ) {
        migrants.push(child);
      }
    }

    for (const m of migrants) {
      // Release old dwelling slot
      if (m.homeStructureId) {
        const oldHome = structures.find((s) => s.id === m.homeStructureId);
        if (oldHome) {
          oldHome.residentIds = oldHome.residentIds.filter((id) => id !== m.id);
        }
        m.homeStructureId = null;
      }

      m.settlementId = newId;
      m.inventory.berries = Math.max(m.inventory.berries, 3);
      m.inventory.wood = Math.max(m.inventory.wood, 3);

      // Give pioneers a walking path to the new clearing (carving a long Desire Path between villages!)
      const mRoute = findPath(
        grid,
        { x: Math.round(m.x), y: Math.round(m.y) },
        newSite,
        { maxExpansions: 4500, stopDistance: 1 }
      );
      m.path = mRoute ?? [];
      m.activeTask = {
        action: 'wander',
        label: `Migrando para ${newName}`,
        targetTile: { ...newSite },
        targetNpcId: null,
        targetStructureId: null,
        workTicksRemaining: 10,
        workTicksTotal: 10,
        working: !mRoute || mRoute.length === 0,
        startedTick: tick,
      };

      rememberLocation(m.mentalMap, {
        kind: 'settlement',
        x: newSite.x,
        y: newSite.y,
        discoveredDay: day,
        source: 'seen',
        label: newName,
      });

      recordMemory(m.memories, {
        kind: 'founded_settlement',
        day,
        year,
        summary: `Parti de ${settlement.name} e fundei o assentamento ${newName}!`,
        valence: 24,
        permanent: true,
        expiresDay: null,
        relatedNpcId: m.id === bestCouple.a.id ? bestCouple.b.id : bestCouple.a.id,
        aiEffect: { group: 'explore', multiplier: 1.2 },
      });

      scheduler.requestImmediate(m.id);
    }

    events.emit(
      tick,
      day,
      'SETTLEMENT_FOUNDED',
      `${bestCouple.a.name} e ${bestCouple.b.name} migraram de ${settlement.name} e fundaram ${newName}!`,
      { settlementId: newId, name: newName }
    );

    // At most one schism per check
    return;
  }
}

function computeAvgVillageAffinity(
  npc: Npc,
  residents: readonly Npc[],
  relationships: RelationshipGraph
): number {
  let sum = 0;
  let count = 0;
  for (const other of residents) {
    if (other.id === npc.id || other.id === npc.partnerId) continue;
    sum += relationships.getAffinity(npc.id, other.id);
    count++;
  }
  return count > 0 ? sum / count : 0;
}

function findNewSettlementSite(
  grid: WorldGrid,
  origin: Settlement,
  allSettlements: readonly Settlement[]
): TileCoord | null {
  let best: TileCoord | null = null;
  let bestScore = -Infinity;

  const margin = 8;
  for (let y = margin; y < grid.height - margin; y += 3) {
    for (let x = margin; x < grid.width - margin; x += 3) {
      const tile = grid.getTile(x, y);
      if (!tile || !grid.isWalkable(x, y)) continue;
      if (tile.terrain !== 'grass' && tile.terrain !== 'fertile') continue;
      if (tile.resource !== null || tile.structureId !== null) continue;

      const distToOrigin = Math.hypot(x - origin.centerX, y - origin.centerY);
      if (distToOrigin < MIN_SETTLEMENT_DISTANCE || distToOrigin > MAX_SETTLEMENT_DISTANCE) {
        continue;
      }

      const tooCloseToAny = allSettlements.some(
        (s) => Math.hypot(x - s.centerX, y - s.centerY) < MIN_SETTLEMENT_DISTANCE
      );
      if (tooCloseToAny) continue;

      let berries = 0;
      let trees = 0;
      let fertile = 0;
      for (let dy = -6; dy <= 6; dy += 2) {
        for (let dx = -6; dx <= 6; dx += 2) {
          const t = grid.getTile(x + dx, y + dy);
          if (!t) continue;
          if (t.terrain === 'fertile') fertile++;
          if (t.resource?.type === 'berry_bush') berries++;
          if (t.resource?.type === 'tree') trees++;
        }
      }

      if (berries < 1 || trees < 2) continue;

      const score = berries * 6 + trees * 2 + fertile * 2 - Math.abs(distToOrigin - 24) * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }

  return best;
}
