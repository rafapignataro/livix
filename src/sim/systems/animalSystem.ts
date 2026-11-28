import type { DecisionScheduler } from '../ai/scheduler';
import { TICKS_PER_HOUR, type WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { PRNG } from '../core/prng';
import {
  ALL_SPECIES,
  SPECIES_SPECS,
  createAnimal,
  findHabitatTile,
  type Animal,
} from '../entities/animal';
import { recordMemory } from '../entities/memory';
import type { Facing, Npc } from '../entities/npc';
import type { Settlement } from '../entities/settlement';
import {
  PEN_MAX_PRODUCE,
  createGrave,
  isDwelling,
  isStructureLit,
  type Structure,
} from '../entities/structure';
import type { WorldGrid } from '../world/grid';

const REPOPULATE_INTERVAL = TICKS_PER_HOUR * 12;
const WOLF_ATTACK_COOLDOWN = 30;
const WOLF_VILLAGE_RAID_START_DAY = 4;

export interface AnimalSystemContext {
  animals: Animal[];
  npcs: Npc[];
  structures: Structure[];
  settlements: Settlement[];
  grid: WorldGrid;
  clock: WorldClock;
  events: EventBus;
  prng: PRNG;
  scheduler: DecisionScheduler;
  nextAnimalId: () => number;
  nextStructureSeq: () => number;
}

/**
 * Advances all wild, domesticated, and nocturnal predator animals with lightweight steering,
 * pen livestock production (eggs/milk/meat), predator deterrence near lit campfires,
 * nocturnal attacks, and ecological repopulation.
 */
export function runAnimalSystem(ctx: AnimalSystemContext): void {
  const { animals, npcs, structures, settlements, grid, clock, events, prng, scheduler } =
    ctx;
  const tick = clock.getTick();
  const day = clock.getDay();
  const year = clock.getYear();
  const daylight = clock.getDaylight();
  const season = clock.getSeason();
  const isNight = daylight <= 0.35;

  const litCampfires = structures.filter(
    (s) => s.kind === 'campfire' && isStructureLit(s)
  );
  const dwellings = structures.filter((s) => isDwelling(s));
  const pens = structures.filter((s) => s.kind === 'pen');
  const livingNpcs = npcs.filter((n) => n.alive);

  for (let i = 0; i < animals.length; i++) {
    const animal = animals[i]!;
    if (!animal.alive) continue;

    animal.prevX = animal.x;
    animal.prevY = animal.y;

    const spec = SPECIES_SPECS[animal.species];

    // 1. Tamed livestock living inside a village pen
    if (animal.tamed && animal.penStructureId) {
      const pen = pens.find((p) => p.id === animal.penStructureId);
      if (!pen) {
        animal.tamed = false;
        animal.penStructureId = null;
        animal.state = 'wandering';
        continue;
      }

      animal.state = 'tamed';

      // Produce renewable eggs/milk/livestock food inside the pen (even through Winter!)
      if (spec.produceIntervalTicks > 0 && pen.penProduceStored < PEN_MAX_PRODUCE) {
        const winterFactor = season === 'winter' ? 0.55 : 1.0;
        animal.produceProgress += winterFactor;
        if (animal.produceProgress >= spec.produceIntervalTicks) {
          animal.produceProgress -= spec.produceIntervalTicks;
          pen.penProduceStored = Math.min(
            PEN_MAX_PRODUCE,
            pen.penProduceStored + spec.produceAmount
          );
        }
      }

      // Gentle grazing inside a 1.5-tile radius around the pen center
      if (
        animal.moveTargetX === null ||
        animal.moveTargetY === null ||
        Math.hypot(animal.moveTargetX - animal.x, animal.moveTargetY - animal.y) < 0.25 ||
        prng.chance(0.03)
      ) {
        animal.moveTargetX = pen.x + prng.float(-1.35, 1.35);
        animal.moveTargetY = pen.y + prng.float(-1.35, 1.35);
      }

      steerAnimal(animal, animal.moveTargetX, animal.moveTargetY, spec.speed * 0.45, grid);
      continue;
    }

    // 2. Nocturnal Predators (Wolves)
    if (animal.category === 'predator') {
      updateWolf(animal, {
        specSpeed: spec.speed,
        isNight,
        day,
        year,
        tick,
        litCampfires,
        dwellings,
        livingNpcs,
        animals,
        settlements,
        structures,
        grid,
        events,
        prng,
        scheduler,
        nextStructureSeq: ctx.nextStructureSeq,
      });
      continue;
    }

    // 3. Wild peaceful animals (huntable ducks/birds & untamed chickens/pigs/cows/horses)
    const nearbyThreat = findNearestThreat(animal, animals, livingNpcs);
    if (nearbyThreat) {
      animal.state = 'fleeing';
      const dx = animal.x - nearbyThreat.x;
      const dy = animal.y - nearbyThreat.y;
      const len = Math.hypot(dx, dy) || 1;
      const tx = animal.x + (dx / len) * 5;
      const ty = animal.y + (dy / len) * 5;
      steerAnimal(animal, tx, ty, spec.speed * 1.35, grid);
      continue;
    }

    animal.state = prng.chance(0.25) ? 'grazing' : 'wandering';
    if (
      animal.moveTargetX === null ||
      animal.moveTargetY === null ||
      Math.hypot(animal.moveTargetX - animal.x, animal.moveTargetY - animal.y) < 0.4 ||
      prng.chance(0.04)
    ) {
      const rx = animal.homeX + prng.float(-7, 7);
      const ry = animal.homeY + prng.float(-7, 7);
      if (grid.isWalkable(Math.round(rx), Math.round(ry))) {
        animal.moveTargetX = rx;
        animal.moveTargetY = ry;
      }
    }

    if (animal.moveTargetX !== null && animal.moveTargetY !== null) {
      steerAnimal(animal, animal.moveTargetX, animal.moveTargetY, spec.speed * 0.65, grid);
    }
  }

  // 4. Clean up dead animals periodically & ecologically repopulate depleted wild species
  if (tick > 0 && tick % REPOPULATE_INTERVAL === 0) {
    for (const pen of pens) {
      pen.penAnimalIds = pen.penAnimalIds.filter((aid) =>
        animals.some((a) => a.id === aid && a.alive && a.penStructureId === pen.id)
      );
    }

    for (const species of ALL_SPECIES) {
      const spec = SPECIES_SPECS[species];
      const wildCount = animals.filter(
        (a) => a.alive && !a.tamed && a.species === species
      ).length;
      if (wildCount >= spec.minWildCount) continue;

      const anchor =
        settlements[0]
          ? { x: settlements[0].centerX, y: settlements[0].centerY }
          : grid.recommendedSpawn;
      const pos = findHabitatTile(grid, species, anchor, prng);
      if (!pos) continue;

      animals.push(
        createAnimal({
          id: ctx.nextAnimalId(),
          species,
          x: pos.x,
          y: pos.y,
        })
      );
    }
  }
}

function updateWolf(
  wolf: Animal,
  ctx: {
    specSpeed: number;
    isNight: boolean;
    day: number;
    year: number;
    tick: number;
    litCampfires: readonly Structure[];
    dwellings: readonly Structure[];
    livingNpcs: readonly Npc[];
    animals: readonly Animal[];
    settlements: readonly Settlement[];
    structures: Structure[];
    grid: WorldGrid;
    events: EventBus;
    prng: PRNG;
    scheduler: DecisionScheduler;
    nextStructureSeq: () => number;
  }
): void {
  const {
    specSpeed,
    isNight,
    day,
    year,
    tick,
    litCampfires,
    dwellings,
    livingNpcs,
    animals,
    settlements,
    structures,
    grid,
    events,
    prng,
    scheduler,
  } = ctx;

  // Lit campfires intimidate wolves away from the center of a lit village
  for (const fire of litCampfires) {
    const distToFire = Math.hypot(fire.x - wolf.x, fire.y - wolf.y);
    if (distToFire < fire.warmthRadius * 0.72) {
      wolf.state = 'fleeing';
      const dx = wolf.x - fire.x;
      const dy = wolf.y - fire.y;
      const len = Math.hypot(dx, dy) || 1;
      steerAnimal(
        wolf,
        wolf.x + (dx / len) * 6,
        wolf.y + (dy / len) * 6,
        specSpeed * 1.25,
        grid
      );
      return;
    }
  }

  // Injured wolf retreats to forest den if a guard approaches
  if (wolf.health < wolf.maxHealth * 0.45) {
    wolf.state = 'fleeing';
    steerAnimal(wolf, wolf.homeX, wolf.homeY, specSpeed * 1.2, grid);
    // Recover slowly when safely resting back at den
    if (Math.hypot(wolf.homeX - wolf.x, wolf.homeY - wolf.y) < 3) {
      wolf.health = Math.min(wolf.maxHealth, wolf.health + 0.3);
    }
    return;
  }

  // Daytime OR early founder grace period: wolves stay secluded in the forest away from villages
  if (!isNight || day < WOLF_VILLAGE_RAID_START_DAY) {
    const distFromDen = Math.hypot(wolf.homeX - wolf.x, wolf.homeY - wolf.y);
    if (distFromDen > 6) {
      wolf.state = 'wandering';
      steerAnimal(wolf, wolf.homeX, wolf.homeY, specSpeed * 0.85, grid);
    } else {
      wolf.state = 'sleeping';
      wolf.health = Math.min(wolf.maxHealth, wolf.health + 0.15);
    }
    return;
  }

  // Nighttime predator hunt: stalk exposed NPCs or wild/untamed animals near village fringes
  wolf.state = 'hunting';

  // Alert nearby guards / cautious villagers as soon as a wolf prowls close to any village
  for (const npc of livingNpcs) {
    if (Math.hypot(npc.x - wolf.x, npc.y - wolf.y) <= 10) {
      if (
        npc.activeTask?.action !== 'guard_attack' &&
        npc.activeTask?.action !== 'flee_predator' &&
        tick - npc.lastInterruptTick >= 22
      ) {
        npc.lastInterruptTick = tick;
        scheduler.requestImmediate(npc.id);
      }
    }
  }

  // Find closest exposed NPC (outside safe house shelter) within 20 tiles
  let targetNpc: Npc | null = null;
  let bestNpcDist = 20;
  for (const npc of livingNpcs) {
    const shelteredInHouse = dwellings.some(
      (d) => Math.hypot(d.x - npc.x, d.y - npc.y) <= 1.7
    );
    if (shelteredInHouse) continue;
    const nearBrightFire = litCampfires.some(
      (f) => Math.hypot(f.x - npc.x, f.y - npc.y) <= f.warmthRadius * 0.65
    );
    if (nearBrightFire) continue;

    const d = Math.hypot(npc.x - wolf.x, npc.y - wolf.y);
    if (d < bestNpcDist) {
      bestNpcDist = d;
      targetNpc = npc;
    }
  }

  if (targetNpc) {
    if (bestNpcDist <= 1.35) {
      if (tick - wolf.attackCooldownTick >= WOLF_ATTACK_COOLDOWN) {
        wolf.attackCooldownTick = tick;
        targetNpc.health = Math.max(0, targetNpc.health - 14);
        recordMemory(targetNpc.memories, {
          kind: 'wolf_attack_trauma',
          day,
          year,
          summary: `Fui atacado por um lobo na noite do Dia ${day}.`,
          valence: -16,
          permanent: true,
          expiresDay: null,
          relatedNpcId: null,
          aiEffect: { group: 'seek_warmth', multiplier: 1.18 },
        });
        events.emit(
          tick,
          day,
          'PREDATOR_ATTACK',
          `Um lobo atacou ${targetNpc.name} durante a noite!`,
          { npcId: targetNpc.id, wolfId: wolf.id }
        );
        scheduler.requestImmediate(targetNpc.id);

        if (targetNpc.health <= 0) {
          targetNpc.alive = false;
          targetNpc.deathDay = day;
          targetNpc.deathCause = 'predator';
          targetNpc.activeTask = null;
          targetNpc.path = [];
          const gx = Math.round(targetNpc.x);
          const gy = Math.round(targetNpc.y);
          const tile = grid.getTile(gx, gy);
          if (tile && grid.isWalkable(gx, gy) && !tile.structureId) {
            const graveId = `grave-${ctx.nextStructureSeq()}`;
            structures.push(
              createGrave(
                graveId,
                gx,
                gy,
                tick,
                targetNpc.id,
                targetNpc.name,
                targetNpc.settlementId
              )
            );
            tile.structureId = graveId;
          }
          events.emit(
            tick,
            day,
            'NPC_DIED',
            `${targetNpc.name} faleceu (ataque de predador) no Dia ${day}.`,
            { npcId: targetNpc.id, cause: 'predator' }
          );
        }
      }
      return;
    }

    steerAnimal(wolf, targetNpc.x, targetNpc.y, specSpeed, grid);
    return;
  }

  // Otherwise stalk a wild peaceful prey animal or prowl toward the outer edge of nearest village
  let prey: Animal | null = null;
  let bestPreyDist = 18;
  for (const a of animals) {
    if (!a.alive || a.category === 'predator' || a.tamed) continue;
    const d = Math.hypot(a.x - wolf.x, a.y - wolf.y);
    if (d < bestPreyDist) {
      bestPreyDist = d;
      prey = a;
    }
  }

  if (prey) {
    if (bestPreyDist <= 1.2) {
      prey.alive = false;
      wolf.health = Math.min(wolf.maxHealth, wolf.health + 12);
      wolf.attackCooldownTick = tick;
      return;
    }
    steerAnimal(wolf, prey.x, prey.y, specSpeed * 0.95, grid);
    return;
  }

  // Prowl toward outer perimeter of the nearest settlement (keeps guards alert!)
  const nearestVillage = settlements.reduce<Settlement | null>((best, s) => {
    if (!best) return s;
    const db = Math.hypot(best.centerX - wolf.x, best.centerY - wolf.y);
    const ds = Math.hypot(s.centerX - wolf.x, s.centerY - wolf.y);
    return ds < db ? s : best;
  }, null);

  if (nearestVillage) {
    const distV = Math.hypot(
      nearestVillage.centerX - wolf.x,
      nearestVillage.centerY - wolf.y
    );
    if (distV > 9.5) {
      steerAnimal(wolf, nearestVillage.centerX, nearestVillage.centerY, specSpeed * 0.78, grid);
      return;
    }
  }

  // Circle softly near current position
  const rx = wolf.x + prng.float(-3, 3);
  const ry = wolf.y + prng.float(-3, 3);
  steerAnimal(wolf, rx, ry, specSpeed * 0.6, grid);
}

function findNearestThreat(
  animal: Animal,
  allAnimals: readonly Animal[],
  livingNpcs: readonly Npc[]
): { x: number; y: number } | null {
  for (const other of allAnimals) {
    if (!other.alive || other.category !== 'predator') continue;
    if (Math.hypot(other.x - animal.x, other.y - animal.y) <= 6.0) {
      return { x: other.x, y: other.y };
    }
  }

  // Huntable wild birds/ducks flush away from approaching hunters
  if (animal.category === 'huntable') {
    for (const npc of livingNpcs) {
      if (
        npc.activeTask?.action === 'hunt_animal' &&
        Math.hypot(npc.x - animal.x, npc.y - animal.y) <= 3.0
      ) {
        return { x: npc.x, y: npc.y };
      }
    }
  }

  return null;
}

function steerAnimal(
  animal: Animal,
  targetX: number,
  targetY: number,
  speed: number,
  grid: WorldGrid
): void {
  const dx = targetX - animal.x;
  const dy = targetY - animal.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.05) return;

  const step = Math.min(speed, dist);
  const nx = animal.x + (dx / dist) * step;
  const ny = animal.y + (dy / dist) * step;

  animal.facing = computeAnimalFacing(dx, dy, animal.facing);

  if (grid.isWalkable(Math.round(nx), Math.round(ny))) {
    animal.x = nx;
    animal.y = ny;
  } else if (grid.isWalkable(Math.round(nx), Math.round(animal.y))) {
    animal.x = nx;
  } else if (grid.isWalkable(Math.round(animal.x), Math.round(ny))) {
    animal.y = ny;
  } else {
    animal.moveTargetX = null;
    animal.moveTargetY = null;
  }
}

function computeAnimalFacing(dx: number, dy: number, fallback: Facing): Facing {
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'e' : 'w';
  return dy > 0 ? 's' : 'n';
}
