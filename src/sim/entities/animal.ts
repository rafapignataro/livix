import type { PRNG } from '../core/prng';
import type { WorldGrid } from '../world/grid';
import type { Facing } from './npc';

export type AnimalCategory = 'domesticable' | 'huntable' | 'predator';

export type AnimalSpecies =
  | 'chicken'
  | 'pig'
  | 'cow'
  | 'horse'
  | 'duck'
  | 'bird'
  | 'wolf';

export type AnimalState =
  | 'wandering'
  | 'grazing'
  | 'fleeing'
  | 'hunting'
  | 'tamed'
  | 'sleeping';

export interface Animal {
  id: number;
  species: AnimalSpecies;
  category: AnimalCategory;
  state: AnimalState;
  alive: boolean;

  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facing: Facing;

  health: number;
  maxHealth: number;
  /** Food units yielded when hunted or butchered. */
  meatYield: number;

  /** Domestication & livestock pen linkage. */
  tamed: boolean;
  penStructureId: string | null;
  settlementId: string | null;
  /** Accumulated ticks toward producing eggs/milk in a pen. */
  produceProgress: number;
  /** Tick cooldown between predator attacks. */
  attackCooldownTick: number;
  /** Preferred natural territory center (wild animals gravitate nearby). */
  homeX: number;
  homeY: number;
  /** Local steering destination for smooth low-CPU movement. */
  moveTargetX: number | null;
  moveTargetY: number | null;
}

export interface SpeciesSpec {
  species: AnimalSpecies;
  category: AnimalCategory;
  label: string;
  maxHealth: number;
  speed: number;
  meatYield: number;
  /** Ticks to produce 1 unit of renewable food in a pen (0 = does not passively produce). */
  produceIntervalTicks: number;
  produceAmount: number;
  initialCount: number;
  minWildCount: number;
}

export const SPECIES_SPECS: Record<AnimalSpecies, SpeciesSpec> = {
  chicken: {
    species: 'chicken',
    category: 'domesticable',
    label: 'Galinha',
    maxHealth: 24,
    speed: 0.14,
    meatYield: 2,
    produceIntervalTicks: 240, // eggs every ~8 in-game hours
    produceAmount: 2,
    initialCount: 8,
    minWildCount: 3,
  },
  pig: {
    species: 'pig',
    category: 'domesticable',
    label: 'Porco',
    maxHealth: 42,
    speed: 0.13,
    meatYield: 5,
    produceIntervalTicks: 420,
    produceAmount: 3,
    initialCount: 5,
    minWildCount: 2,
  },
  cow: {
    species: 'cow',
    category: 'domesticable',
    label: 'Vaca',
    maxHealth: 64,
    speed: 0.11,
    meatYield: 6,
    produceIntervalTicks: 300, // milk every ~10 in-game hours
    produceAmount: 3,
    initialCount: 5,
    minWildCount: 2,
  },
  horse: {
    species: 'horse',
    category: 'domesticable',
    label: 'Cavalo',
    maxHealth: 70,
    speed: 0.22,
    meatYield: 4,
    produceIntervalTicks: 0, // Grants settlement mobility bonus instead of milk/eggs
    produceAmount: 0,
    initialCount: 4,
    minWildCount: 2,
  },
  duck: {
    species: 'duck',
    category: 'huntable',
    label: 'Pato',
    maxHealth: 20,
    speed: 0.16,
    meatYield: 3,
    produceIntervalTicks: 0,
    produceAmount: 0,
    initialCount: 8,
    minWildCount: 4,
  },
  bird: {
    species: 'bird',
    category: 'huntable',
    label: 'Ave silvestre',
    maxHealth: 16,
    speed: 0.19,
    meatYield: 2,
    produceIntervalTicks: 0,
    produceAmount: 0,
    initialCount: 8,
    minWildCount: 4,
  },
  wolf: {
    species: 'wolf',
    category: 'predator',
    label: 'Lobo',
    maxHealth: 52,
    speed: 0.21,
    meatYield: 3,
    produceIntervalTicks: 0,
    produceAmount: 0,
    initialCount: 4,
    minWildCount: 2,
  },
};

export const ALL_SPECIES: readonly AnimalSpecies[] = [
  'chicken',
  'pig',
  'cow',
  'horse',
  'duck',
  'bird',
  'wolf',
];

export function createAnimal(params: {
  id: number;
  species: AnimalSpecies;
  x: number;
  y: number;
  tamed?: boolean;
  penStructureId?: string | null;
  settlementId?: string | null;
}): Animal {
  const spec = SPECIES_SPECS[params.species];
  return {
    id: params.id,
    species: params.species,
    category: spec.category,
    state: params.tamed ? 'tamed' : 'wandering',
    alive: true,
    x: params.x,
    y: params.y,
    prevX: params.x,
    prevY: params.y,
    facing: 's',
    health: spec.maxHealth,
    maxHealth: spec.maxHealth,
    meatYield: spec.meatYield,
    tamed: Boolean(params.tamed),
    penStructureId: params.penStructureId ?? null,
    settlementId: params.settlementId ?? null,
    produceProgress: 0,
    attackCooldownTick: -100,
    homeX: params.x,
    homeY: params.y,
    moveTargetX: null,
    moveTargetY: null,
  };
}

export function cloneAnimal(animal: Animal): Animal {
  return { ...animal };
}

export function formatSpeciesLabel(species: AnimalSpecies): string {
  return SPECIES_SPECS[species].label;
}

/**
 * Populates the procedural world deterministically with domesticable animals,
 * wild huntable birds/ducks, and nocturnal forest wolves far from the initial clearing.
 */
export function spawnInitialFauna(
  grid: WorldGrid,
  prng: PRNG,
  nextId: () => number
): Animal[] {
  const animals: Animal[] = [];
  const spawn = grid.recommendedSpawn;

  // Scale slightly for small test maps vs full 96x96 worlds
  const areaScale = Math.max(0.45, Math.min(1.2, (grid.width * grid.height) / (80 * 80)));

  for (const species of ALL_SPECIES) {
    const spec = SPECIES_SPECS[species];
    const targetCount = Math.max(2, Math.round(spec.initialCount * areaScale));

    for (let c = 0; c < targetCount; c++) {
      const pos = findHabitatTile(grid, species, spawn, prng);
      if (!pos) continue;
      animals.push(
        createAnimal({
          id: nextId(),
          species,
          x: pos.x,
          y: pos.y,
        })
      );
    }
  }

  return animals;
}

export function findHabitatTile(
  grid: WorldGrid,
  species: AnimalSpecies,
  avoidCenter: { x: number; y: number },
  prng: PRNG
): { x: number; y: number } | null {
  const minDistFromSpawn = species === 'wolf' ? Math.min(20, Math.floor(grid.width * 0.25)) : 4;

  for (let attempt = 0; attempt < 60; attempt++) {
    const x = prng.int(3, grid.width - 4);
    const y = prng.int(3, grid.height - 4);
    const tile = grid.getTile(x, y);
    if (!tile || !grid.isWalkable(x, y) || tile.structureId) continue;

    const dist = Math.hypot(x - avoidCenter.x, y - avoidCenter.y);
    if (dist < minDistFromSpawn) continue;

    if (species === 'duck') {
      // Ducks love shorelines (sand / fertile / grass right beside water)
      if (tile.terrain === 'sand' || isAdjacentToWater(grid, x, y)) {
        return { x, y };
      }
      continue;
    }

    if (species === 'wolf') {
      if (tile.terrain === 'forest' || (attempt > 30 && tile.terrain === 'grass')) {
        return { x, y };
      }
      continue;
    }

    // Chickens, pigs, cows, horses, birds love grass / fertile clearings (and forest edges)
    if (
      tile.terrain === 'grass' ||
      tile.terrain === 'fertile' ||
      (attempt > 35 && tile.terrain === 'forest')
    ) {
      return { x, y };
    }
  }

  return null;
}

function isAdjacentToWater(grid: WorldGrid, x: number, y: number): boolean {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (grid.getTile(x + dx, y + dy)?.terrain === 'water') return true;
    }
  }
  return false;
}
