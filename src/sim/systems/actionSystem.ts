import { evaluateNpcActions } from '../ai/actions';
import type { DecisionScheduler } from '../ai/scheduler';
import type { WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { PRNG } from '../core/prng';
import { formatSpeciesLabel, type Animal } from '../entities/animal';
import { recordMemory, rememberLocation } from '../entities/memory';
import {
  computeWorkSpeedFactor,
  type ActiveTask,
  type ActionKind,
  type Npc,
  type NpcActivity,
  type SkillKey,
} from '../entities/npc';
import type { RelationshipGraph } from '../entities/relationships';
import type { Settlement } from '../entities/settlement';
import {
  CAMPFIRE_WOOD_COST,
  CAMPFIRE_WOOD_FUEL_VALUE,
  FARM_WOOD_COST,
  HOUSE_UPGRADE_WOOD_COST,
  HUT_WOOD_COST,
  PEN_WOOD_COST,
  STOCKPILE_WOOD_COST,
  TOOL_CRAFT_WOOD_COST,
  WORKSHOP_WOOD_COST,
  createCampfire,
  createFarm,
  createHut,
  createPen,
  createStockpile,
  createWorkshop,
  upgradeHutToHouse,
  type Structure,
} from '../entities/structure';
import type { WorldGrid } from '../world/grid';
import { findPath } from '../world/pathfinding';
import { getWarmShelterTier, isNearWarmShelter } from './needsSystem';

const MAX_PATH_COMPUTATIONS_PER_TICK = 14;
const MENTOR_RADIUS = 6.5;

export interface ActionSystemContext {
  npcs: Npc[];
  animals: Animal[];
  structures: Structure[];
  settlements: Settlement[];
  relationships: RelationshipGraph;
  grid: WorldGrid;
  clock: WorldClock;
  events: EventBus;
  prng: PRNG;
  scheduler: DecisionScheduler;
  nextStructureSeq: () => number;
}

/**
 * Runs staggered Utility AI evaluations and advances each NPC's active task,
 * awarding skill XP (with elder/mentor bonuses) and tool-boosted work efficiency.
 */
export function runActionSystem(ctx: ActionSystemContext): void {
  const {
    npcs,
    animals,
    structures,
    settlements,
    relationships,
    grid,
    clock,
    prng,
    scheduler,
  } = ctx;
  const tick = clock.getTick();

  const livingIds: number[] = [];
  const npcById = new Map<number, Npc>();
  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i]!;
    npcById.set(npc.id, npc);
    if (!npc.alive) continue;
    livingIds.push(npc.id);
    if (!npc.activeTask) {
      scheduler.requestImmediate(npc.id);
    }
  }

  const dueIds = scheduler.collectDueEntities(livingIds, tick);
  let pathBudget = MAX_PATH_COMPUTATIONS_PER_TICK;

  for (let i = 0; i < dueIds.length; i++) {
    const npc = npcById.get(dueIds[i]!);
    if (!npc || !npc.alive) continue;

    const { task, breakdown, bestScore } = evaluateNpcActions({
      npc,
      allNpcs: npcs,
      animals,
      structures,
      settlements,
      relationships,
      grid,
      clock,
      prng,
    });

    if (!task) continue;

    const isSameAction = npc.activeTask?.action === task.action;
    const shouldSwitch =
      !npc.activeTask ||
      (!isSameAction &&
        (bestScore >= 0.85 ||
          (npc.activeTask.action === 'wander' && task.action !== 'wander') ||
          !isCriticalActionInProgress(npc.activeTask)));

    if (shouldSwitch) {
      npc.lastDecisionBreakdown = breakdown;
      npc.lastDecisionTick = tick;

      // Apply skill + tool speed factor to physical work durations
      const skill = skillForAction(task.action);
      if (skill) {
        const speed = computeWorkSpeedFactor(
          npc.skills[skill],
          npc.inventory.hasTool
        );
        const scaled = Math.max(6, Math.round(task.workTicksTotal / speed));
        task.workTicksTotal = scaled;
        task.workTicksRemaining = scaled;
      }

      assignTask(npc, task, grid, () => {
        if (pathBudget <= 0) return false;
        pathBudget--;
        return true;
      });
    } else if (npc.lastDecisionBreakdown.length === 0) {
      npc.lastDecisionBreakdown = breakdown;
      npc.lastDecisionTick = tick;
    }
  }

  // 2. Execute active tasks for all living NPCs
  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i]!;
    if (!npc.alive) continue;

    const task = npc.activeTask;
    if (!task) {
      npc.activity = 'idle';
      continue;
    }

    if (task.action === 'socialize' && task.targetNpcId !== null && !task.working) {
      const partner = npcById.get(task.targetNpcId);
      if (!partner || !partner.alive) {
        finishTask(npc, scheduler);
        continue;
      }
      const dist = Math.hypot(partner.x - npc.x, partner.y - npc.y);
      if (dist <= 1.8) {
        npc.path = [];
        task.working = true;
      } else if (npc.path.length === 0 && pathBudget > 0) {
        pathBudget--;
        const p = findPath(
          grid,
          { x: Math.round(npc.x), y: Math.round(npc.y) },
          { x: Math.round(partner.x), y: Math.round(partner.y) },
          { stopDistance: 1 }
        );
        if (p && p.length > 0) {
          npc.path = p;
        } else {
          finishTask(npc, scheduler);
          continue;
        }
      }
    }

    // Track moving target animal for hunting, taming, or guard interception
    if (
      (task.action === 'hunt_animal' ||
        task.action === 'tame_animal' ||
        task.action === 'guard_attack') &&
      task.targetAnimalId != null &&
      !task.working
    ) {
      const animal = animals.find((a) => a.id === task.targetAnimalId && a.alive);
      if (!animal || (task.action === 'tame_animal' && animal.tamed)) {
        finishTask(npc, scheduler);
        continue;
      }
      const dist = Math.hypot(animal.x - npc.x, animal.y - npc.y);
      const reach = task.action === 'hunt_animal' ? 2.4 : 2.1;
      if (dist <= reach) {
        npc.path = [];
        task.working = true;
      } else if (npc.path.length === 0 && pathBudget > 0) {
        pathBudget--;
        const p = findPath(
          grid,
          { x: Math.round(npc.x), y: Math.round(npc.y) },
          { x: Math.round(animal.x), y: Math.round(animal.y) },
          { stopDistance: 1 }
        );
        if (p && p.length > 0) {
          npc.path = p;
        } else {
          finishTask(npc, scheduler);
          continue;
        }
      }
    }

    if (!task.working) {
      if (npc.path.length > 0) {
        npc.activity = 'walking';
        continue;
      }

      if (task.targetTile) {
        const dist = Math.hypot(task.targetTile.x - npc.x, task.targetTile.y - npc.y);
        if (dist > 1.85) {
          if (pathBudget > 0) {
            pathBudget--;
            const stopDistance = needsAdjacencyOnly(task.action) ? 1 : 0;
            const repath = findPath(
              grid,
              { x: Math.round(npc.x), y: Math.round(npc.y) },
              task.targetTile,
              { stopDistance }
            );
            if (repath && repath.length > 0) {
              npc.path = repath;
              npc.activity = 'walking';
              continue;
            }
          }
          finishTask(npc, scheduler);
          continue;
        }
      }

      task.working = true;
    }

    npc.activity = activityForAction(task.action);
    applyContinuousWorkEffect(npc, task, npcById, structures);

    task.workTicksRemaining--;
    if (task.workTicksRemaining <= 0) {
      applyTaskCompletion(npc, task, npcById, ctx);
      finishTask(npc, scheduler);
    }
  }

  // 3. Organic proximity chatter (villagers gathered near campfires/stockpiles share mental maps & opinions)
  if (tick > 0 && tick % 120 === 0) {
    runProximityGossip(npcs, relationships, clock.getDay(), clock.getYear());
  }
}

function runProximityGossip(
  npcs: readonly Npc[],
  relationships: RelationshipGraph,
  day: number,
  year: number
): void {
  const awake = npcs.filter(
    (n) => n.alive && n.ageStage !== 'baby' && n.activity !== 'sleeping'
  );
  for (let i = 0; i < awake.length; i++) {
    const a = awake[i]!;
    if (a.mentalMap.length === 0) continue;

    for (let j = i + 1; j < awake.length; j++) {
      const b = awake[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 3.6) continue;

      // Share one known resource/settlement location via gossip
      const sharedLoc = a.mentalMap[a.mentalMap.length - 1];
      if (sharedLoc) {
        const learned = rememberLocation(b.mentalMap, {
          ...sharedLoc,
          discoveredDay: day,
          source: 'gossip',
        });
        if (learned) {
          relationships.adjustAffinity(a.id, b.id, 1.5);
          const topThird = relationships
            .getTopRelations(a.id, npcs, 2)
            .find((r) => r.npcId !== b.id && Math.abs(r.affinity) >= 35);
          if (topThird) {
            relationships.adjustAffinity(
              b.id,
              topThird.npcId,
              topThird.affinity > 0 ? 2 : -2
            );
            recordMemory(b.memories, {
              kind: 'heard_gossip',
              day,
              year,
              summary: `${a.name} me contou sobre novos recursos e falou de ${topThird.name}.`,
              valence: 4,
              permanent: false,
              expiresDay: day + 5,
              relatedNpcId: topThird.npcId,
              aiEffect: null,
            });
          }
        }
      }
      break;
    }
  }
}

function assignTask(
  npc: Npc,
  task: ActiveTask,
  grid: WorldGrid,
  consumePathBudget: () => boolean
): void {
  npc.activeTask = task;
  npc.path = [];

  if (!task.targetTile) {
    task.working = true;
    npc.activity = activityForAction(task.action);
    return;
  }

  const stopDistance = needsAdjacencyOnly(task.action) ? 1 : 0;
  const dist =
    Math.abs(Math.round(npc.x) - task.targetTile.x) +
    Math.abs(Math.round(npc.y) - task.targetTile.y);

  if (dist <= stopDistance) {
    task.working = true;
    npc.activity = activityForAction(task.action);
    return;
  }

  if (consumePathBudget()) {
    const path = findPath(
      grid,
      { x: Math.round(npc.x), y: Math.round(npc.y) },
      task.targetTile,
      { stopDistance }
    );
    if (path && path.length > 0) {
      npc.path = path;
      npc.activity = 'walking';
      return;
    }
    if (path && path.length === 0) {
      task.working = true;
      npc.activity = activityForAction(task.action);
      return;
    }
  }

  npc.activeTask = null;
  npc.activity = 'idle';
}

function applyContinuousWorkEffect(
  npc: Npc,
  task: ActiveTask,
  npcById: ReadonlyMap<number, Npc>,
  structures: readonly Structure[]
): void {
  if (task.action === 'rest_sleep') {
    const targetStruct = task.targetStructureId
      ? structures.find((s) => s.id === task.targetStructureId)
      : null;
    const rate =
      targetStruct?.kind === 'house'
        ? 1.55
        : targetStruct?.kind === 'hut'
          ? 1.25
          : isNearWarmShelter(npc, structures)
            ? 0.95
            : 0.78;
    npc.needs.energy = clamp100(npc.needs.energy + rate);
    if (npc.needs.energy >= 98) {
      task.workTicksRemaining = 0;
    }
  } else if (task.action === 'warm_up') {
    const tier = getWarmShelterTier(npc, structures);
    if (tier !== 'none') {
      npc.needs.warmth = clamp100(
        npc.needs.warmth + (tier === 'house' ? 1.5 : 1.18)
      );
      if (npc.needs.warmth >= 96) {
        task.workTicksRemaining = 0;
      }
    } else {
      task.workTicksRemaining = 0;
    }
  } else if (task.action === 'socialize') {
    npc.needs.social = clamp100(npc.needs.social + 0.95);
    const partner =
      task.targetNpcId !== null ? npcById.get(task.targetNpcId) : null;
    if (partner && partner.alive && Math.hypot(partner.x - npc.x, partner.y - npc.y) <= 2.8) {
      partner.needs.social = clamp100(partner.needs.social + 0.7);
    }
    if (npc.needs.social >= 96) {
      task.workTicksRemaining = 0;
    }
  }
}

function applyTaskCompletion(
  npc: Npc,
  task: ActiveTask,
  npcById: ReadonlyMap<number, Npc>,
  ctx: ActionSystemContext
): void {
  const { grid, structures, relationships, clock, events, npcs } = ctx;
  const tick = clock.getTick();
  const day = clock.getDay();

  switch (task.action) {
    case 'eat_carried': {
      if (npc.inventory.berries > 0) {
        npc.inventory.berries--;
        npc.needs.hunger = clamp100(npc.needs.hunger + 38);
      }
      break;
    }
    case 'eat_from_stockpile': {
      const pile = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'stockpile'
      );
      if (pile && pile.storedBerries > 0) {
        pile.storedBerries--;
        npc.needs.hunger = clamp100(npc.needs.hunger + 38);
        if (pile.storedBerries >= 8 && npc.inventory.berries < 2) {
          pile.storedBerries--;
          npc.inventory.berries++;
        }
      }
      break;
    }
    case 'forage_berries': {
      if (!task.targetTile) break;
      const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
      if (tile?.resource?.type === 'berry_bush' && tile.resource.amount > 0) {
        const skillBonus = npc.skills.foraging >= 35 ? 1 : 0;
        const harvested = Math.min(3 + skillBonus, tile.resource.amount);
        tile.resource.amount -= harvested;
        grid.markResourceDirty(grid.indexOf(tile.x, tile.y));

        if (npc.needs.hunger < 72) {
          npc.needs.hunger = clamp100(npc.needs.hunger + 38);
          if (harvested > 1) {
            npc.inventory.berries = Math.min(6, npc.inventory.berries + (harvested - 1));
          }
        } else {
          npc.inventory.berries = Math.min(6, npc.inventory.berries + harvested);
        }
        awardSkillXp(npc, 'foraging', 4.5, npcs);
        rememberLocation(npc.mentalMap, {
          kind: 'berries',
          x: tile.x,
          y: tile.y,
          discoveredDay: day,
          source: 'seen',
        });
      }
      break;
    }
    case 'harvest_farm': {
      const farm = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'farm'
      );
      if (farm && farm.cropYield > 0) {
        const skillBonus = npc.skills.farming >= 30 ? 2 : 0;
        const harvested = farm.cropYield + skillBonus;
        farm.cropYield = 0;
        farm.cropProgress = 12;

        // Eat if hungry, carry up to backpack limit, and route surplus straight to nearest stockpile
        let remaining = harvested;
        if (npc.needs.hunger < 75 && remaining > 0) {
          npc.needs.hunger = clamp100(npc.needs.hunger + 40);
          remaining--;
        }
        const toBag = Math.min(remaining, Math.max(0, 6 - npc.inventory.berries));
        npc.inventory.berries += toBag;
        remaining -= toBag;

        if (remaining > 0) {
          const pile = structures.find(
            (s) => s.kind === 'stockpile' && s.storedBerries < s.maxStoredBerries
          );
          if (pile) {
            pile.storedBerries = Math.min(
              pile.maxStoredBerries,
              pile.storedBerries + remaining
            );
          }
        }

        awardSkillXp(npc, 'farming', 7.5, npcs);
        events.emit(
          tick,
          day,
          'FARM_HARVESTED',
          `${npc.name} colheu +${harvested} alimentos da horta.`,
          { npcId: npc.id, yield: harvested }
        );
      }
      break;
    }
    case 'deposit_resources': {
      const pile = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'stockpile'
      );
      if (!pile) break;
      let deposited = 0;
      if (npc.inventory.berries > 1) {
        const toStore = Math.min(
          npc.inventory.berries - 1,
          pile.maxStoredBerries - pile.storedBerries
        );
        if (toStore > 0) {
          npc.inventory.berries -= toStore;
          pile.storedBerries += toStore;
          deposited += toStore;
        }
      }
      if (npc.inventory.wood > 0) {
        const toStoreWood = Math.min(
          npc.inventory.wood,
          pile.maxStoredWood - pile.storedWood
        );
        if (toStoreWood > 0) {
          npc.inventory.wood -= toStoreWood;
          pile.storedWood += toStoreWood;
          deposited += toStoreWood;
        }
      }
      if (deposited > 0) {
        awardSkillXp(npc, 'stewardship', 3.5 + deposited * 0.5, npcs);
      }
      break;
    }
    case 'gather_wood': {
      if (!task.targetTile) break;
      const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
      if (
        tile?.resource &&
        (tile.resource.type === 'tree' || tile.resource.type === 'sticks') &&
        tile.resource.amount > 0
      ) {
        const skillBonus = npc.skills.woodcutting >= 35 ? 1 : 0;
        const gained = (tile.resource.type === 'tree' ? 2 : 1) + skillBonus;
        const taken = Math.min(gained, tile.resource.amount);
        tile.resource.amount -= taken;
        npc.inventory.wood = Math.min(5, npc.inventory.wood + taken);
        grid.markResourceDirty(grid.indexOf(tile.x, tile.y));
        awardSkillXp(npc, 'woodcutting', 5.0, npcs);
        if (tile.resource.type === 'tree') {
          rememberLocation(npc.mentalMap, {
            kind: 'trees',
            x: tile.x,
            y: tile.y,
            discoveredDay: day,
            source: 'seen',
          });
        }
      }
      break;
    }
    case 'build_campfire': {
      const existing = structures.find(
        (s) => s.kind === 'campfire' && s.settlementId === npc.settlementId
      );
      if (!existing && task.targetTile && consumeWood(npc, structures, CAMPFIRE_WOOD_COST)) {
        const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
        if (tile && grid.isWalkable(tile.x, tile.y) && !tile.structureId) {
          const id = `campfire-${ctx.nextStructureSeq()}`;
          structures.push(
            createCampfire(id, tile.x, tile.y, tick, npc.id, npc.settlementId)
          );
          tile.structureId = id;
          awardSkillXp(npc, 'building', 8.0, npcs);
          recordMemory(npc.memories, {
            kind: 'built_landmark',
            day,
            year: clock.getYear(),
            summary: 'Acendi a primeira fogueira da vila!',
            valence: 16,
            permanent: true,
            expiresDay: null,
            relatedNpcId: null,
            aiEffect: { group: 'build', multiplier: 1.15 },
          });
          events.emit(
            tick,
            day,
            'STRUCTURE_BUILT',
            `${npc.name} acendeu a primeira fogueira na clareira!`,
            { npcId: npc.id, structureId: id, kind: 'campfire' }
          );
        }
      }
      break;
    }
    case 'build_stockpile': {
      if (task.targetTile && consumeWood(npc, structures, STOCKPILE_WOOD_COST)) {
        const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
        if (tile && grid.isWalkable(tile.x, tile.y) && !tile.structureId) {
          const id = `stockpile-${ctx.nextStructureSeq()}`;
          structures.push(
            createStockpile(id, tile.x, tile.y, tick, npc.id, npc.settlementId)
          );
          tile.structureId = id;
          awardSkillXp(npc, 'building', 8.5, npcs);
          events.emit(
            tick,
            day,
            'STRUCTURE_BUILT',
            `${npc.name} montou um depósito comunitário.`,
            { npcId: npc.id, structureId: id, kind: 'stockpile' }
          );
        }
      }
      break;
    }
    case 'build_hut': {
      if (task.targetTile && consumeWood(npc, structures, HUT_WOOD_COST)) {
        const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
        if (tile && grid.isWalkable(tile.x, tile.y) && !tile.structureId) {
          const id = `hut-${ctx.nextStructureSeq()}`;
          const initialResidents: number[] = [];
          if (!npc.homeStructureId) {
            npc.homeStructureId = id;
            initialResidents.push(npc.id);
            const partner =
              npc.partnerId !== null ? npcById.get(npc.partnerId) : null;
            if (
              partner &&
              partner.alive &&
              partner.settlementId === npc.settlementId &&
              !partner.homeStructureId
            ) {
              partner.homeStructureId = id;
              initialResidents.push(partner.id);
            }
          }
          structures.push(
            createHut(id, tile.x, tile.y, tick, npc.id, initialResidents, npc.settlementId)
          );
          tile.structureId = id;
          awardSkillXp(npc, 'building', 10.0, npcs);
          events.emit(
            tick,
            day,
            'STRUCTURE_BUILT',
            `${npc.name} construiu uma nova cabana!`,
            { npcId: npc.id, structureId: id, kind: 'hut' }
          );
        }
      }
      break;
    }
    case 'upgrade_hut': {
      const hut = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'hut'
      );
      if (hut && consumeWood(npc, structures, HOUSE_UPGRADE_WOOD_COST)) {
        upgradeHutToHouse(hut);
        awardSkillXp(npc, 'building', 13.0, npcs);
        recordMemory(npc.memories, {
          kind: 'built_landmark',
          day,
          year: clock.getYear(),
          summary: `Ergui uma Casa Melhorada no Ano ${clock.getYear()}.`,
          valence: 14,
          permanent: true,
          expiresDay: null,
          relatedNpcId: null,
          aiEffect: { group: 'build', multiplier: 1.12 },
        });
        events.emit(
          tick,
          day,
          'STRUCTURE_UPGRADED',
          `${npc.name} melhorou uma cabana para Casa Melhorada!`,
          { npcId: npc.id, structureId: hut.id }
        );
      }
      break;
    }
    case 'build_farm': {
      if (task.targetTile && consumeWood(npc, structures, FARM_WOOD_COST)) {
        const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
        if (tile && grid.isWalkable(tile.x, tile.y) && !tile.structureId) {
          const id = `farm-${ctx.nextStructureSeq()}`;
          structures.push(createFarm(id, tile.x, tile.y, tick, npc.id, npc.settlementId));
          tile.structureId = id;
          awardSkillXp(npc, 'farming', 9.0, npcs);
          events.emit(
            tick,
            day,
            'STRUCTURE_BUILT',
            `${npc.name} preparou uma nova horta comunitária!`,
            { npcId: npc.id, structureId: id, kind: 'farm' }
          );
        }
      }
      break;
    }
    case 'build_workshop': {
      const existing = structures.find(
        (s) => s.kind === 'workshop' && s.settlementId === npc.settlementId
      );
      if (!existing && task.targetTile && consumeWood(npc, structures, WORKSHOP_WOOD_COST)) {
        const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
        if (tile && grid.isWalkable(tile.x, tile.y) && !tile.structureId) {
          const id = `workshop-${ctx.nextStructureSeq()}`;
          structures.push(
            createWorkshop(id, tile.x, tile.y, tick, npc.id, npc.settlementId)
          );
          tile.structureId = id;
          awardSkillXp(npc, 'building', 12.0, npcs);
          recordMemory(npc.memories, {
            kind: 'built_landmark',
            day,
            year: clock.getYear(),
            summary: `Construí a Oficina da vila no Ano ${clock.getYear()}!`,
            valence: 18,
            permanent: true,
            expiresDay: null,
            relatedNpcId: null,
            aiEffect: { group: 'build', multiplier: 1.15 },
          });
          events.emit(
            tick,
            day,
            'STRUCTURE_BUILT',
            `${npc.name} construiu a Oficina da vila!`,
            { npcId: npc.id, structureId: id, kind: 'workshop' }
          );
        }
      }
      break;
    }
    case 'craft_tool': {
      const workshop = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'workshop'
      );
      if (
        workshop &&
        workshop.toolsStock < workshop.maxToolsStock &&
        consumeWood(npc, structures, TOOL_CRAFT_WOOD_COST)
      ) {
        workshop.toolsStock++;
        awardSkillXp(npc, 'building', 7.0, npcs);
        events.emit(
          tick,
          day,
          'TOOL_CRAFTED',
          `${npc.name} forjou uma nova ferramenta na oficina.`,
          { npcId: npc.id, structureId: workshop.id }
        );
      }
      break;
    }
    case 'equip_tool': {
      const workshop = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'workshop'
      );
      if (workshop && workshop.toolsStock > 0 && !npc.inventory.hasTool) {
        workshop.toolsStock--;
        npc.inventory.hasTool = true;
      }
      break;
    }
    case 'build_pen': {
      if (task.targetTile && consumeWood(npc, structures, PEN_WOOD_COST)) {
        const tile = grid.getTile(task.targetTile.x, task.targetTile.y);
        if (tile && grid.isWalkable(tile.x, tile.y) && !tile.structureId) {
          const id = `pen-${ctx.nextStructureSeq()}`;
          structures.push(createPen(id, tile.x, tile.y, tick, npc.id, npc.settlementId));
          tile.structureId = id;
          awardSkillXp(npc, 'herding', 8.5, npcs);
          events.emit(
            tick,
            day,
            'STRUCTURE_BUILT',
            `${npc.name} construiu um curral para animais!`,
            { npcId: npc.id, structureId: id, kind: 'pen' }
          );
        }
      }
      break;
    }
    case 'tame_animal': {
      const pen = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'pen'
      );
      const animal =
        task.targetAnimalId != null
          ? ctx.animals.find((a) => a.id === task.targetAnimalId && a.alive && !a.tamed)
          : null;
      if (pen && animal && pen.penAnimalIds.length < pen.maxPenAnimals) {
        animal.tamed = true;
        animal.state = 'tamed';
        animal.penStructureId = pen.id;
        animal.settlementId = npc.settlementId;
        animal.x = pen.x;
        animal.y = pen.y;
        animal.prevX = pen.x;
        animal.prevY = pen.y;
        animal.moveTargetX = null;
        animal.moveTargetY = null;
        pen.penAnimalIds.push(animal.id);

        awardSkillXp(npc, 'herding', 11.0, npcs);
        recordMemory(npc.memories, {
          kind: 'tamed_animal',
          day,
          year: clock.getYear(),
          summary: `Domestiquei ${formatSpeciesLabel(animal.species).toLowerCase()} para o curral da vila!`,
          valence: 12,
          permanent: true,
          expiresDay: null,
          relatedNpcId: null,
          aiEffect: null,
        });
        events.emit(
          tick,
          day,
          'ANIMAL_TAMED',
          `${npc.name} domesticou ${formatSpeciesLabel(animal.species).toLowerCase()} e levou para o curral!`,
          { npcId: npc.id, species: animal.species }
        );
      }
      break;
    }
    case 'tend_pen': {
      const pen = structures.find(
        (s) => s.id === task.targetStructureId && s.kind === 'pen'
      );
      if (pen && pen.penProduceStored > 0) {
        const bonus = npc.skills.herding >= 30 ? 1 : 0;
        let collected = pen.penProduceStored + bonus;
        pen.penProduceStored = 0;

        if (npc.needs.hunger < 76 && collected > 0) {
          npc.needs.hunger = clamp100(npc.needs.hunger + 38);
          collected--;
        }
        const toBag = Math.min(collected, Math.max(0, 6 - npc.inventory.berries));
        npc.inventory.berries += toBag;
        collected -= toBag;

        if (collected > 0) {
          const pile = structures.find(
            (s) =>
              s.kind === 'stockpile' &&
              s.settlementId === npc.settlementId &&
              s.storedBerries < s.maxStoredBerries
          );
          if (pile) {
            pile.storedBerries = Math.min(
              pile.maxStoredBerries,
              pile.storedBerries + collected
            );
          }
        }
        awardSkillXp(npc, 'herding', 7.0, npcs);
      }
      break;
    }
    case 'hunt_animal': {
      const animal =
        task.targetAnimalId != null
          ? ctx.animals.find((a) => a.id === task.targetAnimalId && a.alive && !a.tamed)
          : null;
      if (animal && Math.hypot(animal.x - npc.x, animal.y - npc.y) <= 3.8) {
        animal.alive = false;
        const skillBonus = npc.skills.hunting >= 30 ? 1 : 0;
        let meat = animal.meatYield + skillBonus;

        if (npc.needs.hunger < 76 && meat > 0) {
          npc.needs.hunger = clamp100(npc.needs.hunger + 42);
          meat--;
        }
        const toBag = Math.min(meat, Math.max(0, 6 - npc.inventory.berries));
        npc.inventory.berries += toBag;
        meat -= toBag;

        if (meat > 0) {
          const pile = structures.find(
            (s) =>
              s.kind === 'stockpile' &&
              s.settlementId === npc.settlementId &&
              s.storedBerries < s.maxStoredBerries
          );
          if (pile) {
            pile.storedBerries = Math.min(
              pile.maxStoredBerries,
              pile.storedBerries + meat
            );
          }
        }

        awardSkillXp(npc, 'hunting', 9.0, npcs);
        events.emit(
          tick,
          day,
          'ANIMAL_HUNTED',
          `${npc.name} caçou ${formatSpeciesLabel(animal.species).toLowerCase()} (+${animal.meatYield + skillBonus} alimento).`,
          { npcId: npc.id, species: animal.species }
        );
      }
      break;
    }
    case 'guard_attack': {
      const wolf =
        task.targetAnimalId != null
          ? ctx.animals.find(
              (a) => a.id === task.targetAnimalId && a.alive && a.category === 'predator'
            )
          : null;
      if (wolf && Math.hypot(wolf.x - npc.x, wolf.y - npc.y) <= 3.5) {
        const dmg =
          22 +
          Math.round(npc.skills.guarding * 0.25) +
          (npc.inventory.hasTool ? 12 : 0);
        wolf.health = Math.max(0, wolf.health - dmg);
        awardSkillXp(npc, 'guarding', 11.5, npcs);

        if (wolf.health <= 0) {
          wolf.alive = false;
          npc.inventory.berries = Math.min(6, npc.inventory.berries + wolf.meatYield);
          recordMemory(npc.memories, {
            kind: 'defended_village',
            day,
            year: clock.getYear(),
            summary: `Abati um lobo e protegi a vila na noite do Dia ${day}!`,
            valence: 18,
            permanent: true,
            expiresDay: null,
            relatedNpcId: null,
            aiEffect: { group: 'explore', multiplier: 1.12 },
          });
          events.emit(
            tick,
            day,
            'PREDATOR_REPELLED',
            `${npc.name} abateu um lobo e protegeu a vila!`,
            { npcId: npc.id, killed: true }
          );
        } else {
          wolf.state = 'fleeing';
          events.emit(
            tick,
            day,
            'PREDATOR_REPELLED',
            `${npc.name} enfrentou e afugentou um lobo da vila!`,
            { npcId: npc.id, killed: false }
          );
        }
      }
      break;
    }
    case 'patrol_village': {
      awardSkillXp(npc, 'guarding', 3.8, npcs);
      break;
    }
    case 'flee_predator': {
      break;
    }
    case 'refuel_campfire': {
      const fire = structures.find((s) => s.id === task.targetStructureId);
      if (fire && consumeWood(npc, structures, 1)) {
        const wasOut = fire.fuel <= 0.5;
        fire.fuel = Math.min(fire.maxFuel, fire.fuel + CAMPFIRE_WOOD_FUEL_VALUE);
        awardSkillXp(npc, 'woodcutting', 2.5, npcs);
        events.emit(
          tick,
          day,
          'CAMPFIRE_REFUELED',
          wasOut
            ? `${npc.name} reacendeu a fogueira da clareira.`
            : `${npc.name} colocou mais lenha na fogueira.`,
          { npcId: npc.id, structureId: fire.id }
        );
      }
      break;
    }
    case 'socialize': {
      const partner =
        task.targetNpcId !== null ? npcById.get(task.targetNpcId) : null;
      if (partner && partner.alive) {
        const traitDiff =
          Math.abs(npc.traits.sociability - partner.traits.sociability) +
          Math.abs(npc.traits.diligence - partner.traits.diligence);
        const gain = Math.max(8, Math.round(18 - traitDiff * 3));
        const newAffinity = relationships.adjustAffinity(npc.id, partner.id, gain);

        // 1. Mental Map sharing (gossip propagation of known resources & settlements)
        let sharedLocations = 0;
        for (const loc of npc.mentalMap.slice(-3)) {
          if (
            rememberLocation(partner.mentalMap, {
              ...loc,
              discoveredDay: day,
              source: 'gossip',
            })
          ) {
            sharedLocations++;
          }
        }
        for (const loc of partner.mentalMap.slice(-3)) {
          if (
            rememberLocation(npc.mentalMap, {
              ...loc,
              discoveredDay: day,
              source: 'gossip',
            })
          ) {
            sharedLocations++;
          }
        }

        // 2. Social opinion gossip about a third villager
        const year = clock.getYear();
        const topThird = relationships
          .getTopRelations(npc.id, npcs, 3)
          .find((r) => r.npcId !== partner.id && Math.abs(r.affinity) >= 35);
        if (topThird) {
          const nudge = topThird.affinity > 0 ? 4 : -4;
          relationships.adjustAffinity(partner.id, topThird.npcId, nudge);
          if (sharedLocations > 0) {
            recordMemory(partner.memories, {
              kind: 'heard_gossip',
              day,
              year,
              summary: `${npc.name} compartilhou notícias sobre ${topThird.name} e novos recursos.`,
              valence: 4,
              permanent: false,
              expiresDay: day + 5,
              relatedNpcId: topThird.npcId,
              aiEffect: null,
            });
          }
        }

        // 3. Close friendship milestone memory
        if (newAffinity >= 75 && partner.id !== npc.partnerId && !npc.parentIds.includes(partner.id)) {
          recordMemory(npc.memories, {
            kind: 'made_close_friend',
            day,
            year,
            summary: `Tornei-me grande amigo de ${partner.name}.`,
            valence: 12,
            permanent: true,
            expiresDay: null,
            relatedNpcId: partner.id,
            aiEffect: null,
          });
        }
      }
      break;
    }
    case 'rest_sleep':
    case 'warm_up':
    case 'wander':
      break;
  }
}

/**
 * Awards skill XP with Knowledge Transmission (Mentorship):
 * - Nearby Elder grants +35% wisdom bonus.
 * - Nearby experienced villager (+14 XP ahead in the same skill) grants +55% apprenticeship bonus.
 */
function awardSkillXp(
  npc: Npc,
  skill: SkillKey,
  baseXp: number,
  allNpcs: readonly Npc[]
): void {
  let multiplier = 1.0;
  let hasElderNearby = false;
  let hasMasterNearby = false;

  for (let i = 0; i < allNpcs.length; i++) {
    const other = allNpcs[i]!;
    if (!other.alive || other.id === npc.id) continue;
    const dist = Math.hypot(other.x - npc.x, other.y - npc.y);
    if (dist > MENTOR_RADIUS) continue;

    if (other.ageStage === 'elder') {
      hasElderNearby = true;
    }
    if (other.skills[skill] >= npc.skills[skill] + 14) {
      hasMasterNearby = true;
    }
  }

  if (hasElderNearby) multiplier += 0.35;
  if (hasMasterNearby) multiplier += 0.55;

  npc.skills[skill] = Math.min(
    100,
    Math.round((npc.skills[skill] + baseXp * multiplier) * 10) / 10
  );
}

function consumeWood(
  npc: Npc,
  structures: readonly Structure[],
  cost: number
): boolean {
  const localPiles = structures.filter(
    (s) => s.kind === 'stockpile' && s.settlementId === npc.settlementId
  );
  const totalAvailable =
    npc.inventory.wood + localPiles.reduce((sum, s) => sum + s.storedWood, 0);
  if (totalAvailable < cost) return false;

  let remaining = cost;
  const fromBag = Math.min(npc.inventory.wood, remaining);
  npc.inventory.wood -= fromBag;
  remaining -= fromBag;

  for (const pile of localPiles) {
    if (remaining <= 0) break;
    const fromPile = Math.min(pile.storedWood, remaining);
    pile.storedWood -= fromPile;
    remaining -= fromPile;
  }
  return remaining === 0;
}

function finishTask(npc: Npc, scheduler: DecisionScheduler): void {
  npc.activeTask = null;
  npc.path = [];
  npc.activity = 'idle';
  scheduler.requestImmediate(npc.id);
}

function skillForAction(action: ActionKind): SkillKey | null {
  switch (action) {
    case 'forage_berries':
      return 'foraging';
    case 'gather_wood':
    case 'refuel_campfire':
      return 'woodcutting';
    case 'build_campfire':
    case 'build_stockpile':
    case 'build_hut':
    case 'upgrade_hut':
    case 'build_workshop':
    case 'craft_tool':
      return 'building';
    case 'build_farm':
    case 'harvest_farm':
      return 'farming';
    case 'deposit_resources':
      return 'stewardship';
    case 'hunt_animal':
      return 'hunting';
    case 'guard_attack':
    case 'patrol_village':
      return 'guarding';
    case 'build_pen':
    case 'tame_animal':
    case 'tend_pen':
      return 'herding';
    default:
      return null;
  }
}

function isCriticalActionInProgress(task: ActiveTask): boolean {
  return (
    task.action === 'eat_carried' ||
    task.action === 'eat_from_stockpile' ||
    task.action === 'forage_berries' ||
    task.action === 'harvest_farm' ||
    task.action === 'rest_sleep' ||
    task.action === 'warm_up' ||
    task.action === 'build_campfire' ||
    task.action === 'build_stockpile' ||
    task.action === 'build_hut' ||
    task.action === 'upgrade_hut' ||
    task.action === 'build_farm' ||
    task.action === 'build_pen' ||
    task.action === 'tame_animal' ||
    task.action === 'guard_attack' ||
    task.action === 'flee_predator' ||
    task.action === 'build_workshop'
  );
}

function needsAdjacencyOnly(action: ActionKind): boolean {
  return (
    action === 'forage_berries' ||
    action === 'eat_from_stockpile' ||
    action === 'deposit_resources' ||
    action === 'gather_wood' ||
    action === 'build_campfire' ||
    action === 'build_stockpile' ||
    action === 'build_hut' ||
    action === 'upgrade_hut' ||
    action === 'build_farm' ||
    action === 'harvest_farm' ||
    action === 'build_pen' ||
    action === 'tame_animal' ||
    action === 'tend_pen' ||
    action === 'hunt_animal' ||
    action === 'guard_attack' ||
    action === 'build_workshop' ||
    action === 'craft_tool' ||
    action === 'equip_tool' ||
    action === 'refuel_campfire' ||
    action === 'socialize'
  );
}

function activityForAction(action: ActionKind): NpcActivity {
  switch (action) {
    case 'eat_carried':
    case 'eat_from_stockpile':
      return 'eating';
    case 'forage_berries':
      return 'foraging';
    case 'build_farm':
    case 'harvest_farm':
      return 'farming';
    case 'craft_tool':
    case 'equip_tool':
      return 'crafting';
    case 'deposit_resources':
    case 'build_campfire':
    case 'build_stockpile':
    case 'build_hut':
    case 'upgrade_hut':
    case 'build_workshop':
    case 'refuel_campfire':
      return 'building';
    case 'gather_wood':
      return 'chopping';
    case 'hunt_animal':
      return 'hunting';
    case 'guard_attack':
    case 'patrol_village':
      return 'guarding';
    case 'build_pen':
    case 'tame_animal':
    case 'tend_pen':
      return 'herding';
    case 'flee_predator':
      return 'fleeing';
    case 'rest_sleep':
      return 'sleeping';
    case 'warm_up':
      return 'warming';
    case 'socialize':
      return 'talking';
    case 'wander':
      return 'idle';
  }
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}
