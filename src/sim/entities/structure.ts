export type StructureKind =
  | 'campfire'
  | 'stockpile'
  | 'hut'
  | 'house'
  | 'farm'
  | 'workshop'
  | 'pen'
  | 'grave';

export interface Structure {
  id: string;
  kind: StructureKind;
  settlementId: string;
  x: number;
  y: number;
  /** Campfire fuel remaining in [0, maxFuel]. */
  fuel: number;
  maxFuel: number;
  /** Radius in tiles that receives campfire/hut/house warmth. */
  warmthRadius: number;
  /** Shared stockpile inventory. */
  storedBerries: number;
  storedWood: number;
  maxStoredBerries: number;
  maxStoredWood: number;
  /** Farm crop growth in [0, 100] and ready harvest units. */
  cropProgress: number;
  cropYield: number;
  maxCropYield: number;
  /** Workshop crafted tools available for villagers to equip. */
  toolsStock: number;
  maxToolsStock: number;
  /** Livestock pen / stable residents & stored renewable food (eggs/milk). */
  penAnimalIds: number[];
  maxPenAnimals: number;
  penProduceStored: number;
  /** Hut / House resident NPC IDs & maximum beds. */
  residentIds: number[];
  maxResidents: number;
  /** Grave metadata (when kind === 'grave'). */
  deceasedNpcId: number | null;
  deceasedName: string | null;
  builtTick: number;
  builtByNpcId: number;
}

export const CAMPFIRE_WOOD_COST = 3;
export const CAMPFIRE_MAX_FUEL = 100;
export const CAMPFIRE_INITIAL_FUEL = 88;
export const CAMPFIRE_WOOD_FUEL_VALUE = 40;
export const CAMPFIRE_WARMTH_RADIUS = 7.0;

export const STOCKPILE_WOOD_COST = 4;
export const STOCKPILE_MAX_BERRIES = 140;
export const STOCKPILE_MAX_WOOD = 120;

export const HUT_WOOD_COST = 5;
export const HUT_MAX_RESIDENTS = 4;
export const HUT_WARMTH_RADIUS = 2.8;

export const HOUSE_UPGRADE_WOOD_COST = 6;
export const HOUSE_MAX_RESIDENTS = 6;
export const HOUSE_WARMTH_RADIUS = 4.0;

export const FARM_WOOD_COST = 3;
export const FARM_MAX_YIELD = 7;

export const WORKSHOP_WOOD_COST = 6;
export const WORKSHOP_MAX_TOOLS = 16;
export const TOOL_CRAFT_WOOD_COST = 2;

export const PEN_WOOD_COST = 5;
export const PEN_MAX_ANIMALS = 6;
export const PEN_MAX_PRODUCE = 18;

function baseStructure(
  id: string,
  kind: StructureKind,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  settlementId = 'settlement-1'
): Structure {
  return {
    id,
    kind,
    settlementId,
    x,
    y,
    fuel: 0,
    maxFuel: 0,
    warmthRadius: 0,
    storedBerries: 0,
    storedWood: 0,
    maxStoredBerries: 0,
    maxStoredWood: 0,
    cropProgress: 0,
    cropYield: 0,
    maxCropYield: 0,
    toolsStock: 0,
    maxToolsStock: 0,
    penAnimalIds: [],
    maxPenAnimals: 0,
    penProduceStored: 0,
    residentIds: [],
    maxResidents: 0,
    deceasedNpcId: null,
    deceasedName: null,
    builtTick,
    builtByNpcId,
  };
}

export function createCampfire(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'campfire', x, y, builtTick, builtByNpcId, settlementId),
    fuel: CAMPFIRE_INITIAL_FUEL,
    maxFuel: CAMPFIRE_MAX_FUEL,
    warmthRadius: CAMPFIRE_WARMTH_RADIUS,
  };
}

export function createStockpile(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'stockpile', x, y, builtTick, builtByNpcId, settlementId),
    maxStoredBerries: STOCKPILE_MAX_BERRIES,
    maxStoredWood: STOCKPILE_MAX_WOOD,
  };
}

export function createHut(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  initialResidents: number[] = [],
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'hut', x, y, builtTick, builtByNpcId, settlementId),
    warmthRadius: HUT_WARMTH_RADIUS,
    residentIds: [...initialResidents],
    maxResidents: HUT_MAX_RESIDENTS,
  };
}

export function upgradeHutToHouse(hut: Structure): void {
  hut.kind = 'house';
  hut.maxResidents = HOUSE_MAX_RESIDENTS;
  hut.warmthRadius = HOUSE_WARMTH_RADIUS;
}

export function createFarm(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'farm', x, y, builtTick, builtByNpcId, settlementId),
    cropProgress: 18,
    cropYield: 0,
    maxCropYield: FARM_MAX_YIELD,
  };
}

export function createWorkshop(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'workshop', x, y, builtTick, builtByNpcId, settlementId),
    toolsStock: 2, // Comes stocked with 2 starter hand tools
    maxToolsStock: WORKSHOP_MAX_TOOLS,
  };
}

export function createPen(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  builtByNpcId: number,
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'pen', x, y, builtTick, builtByNpcId, settlementId),
    maxPenAnimals: PEN_MAX_ANIMALS,
    penAnimalIds: [],
    penProduceStored: 0,
  };
}

export function createGrave(
  id: string,
  x: number,
  y: number,
  builtTick: number,
  deceasedNpcId: number,
  deceasedName: string,
  settlementId = 'settlement-1'
): Structure {
  return {
    ...baseStructure(id, 'grave', x, y, builtTick, deceasedNpcId, settlementId),
    deceasedNpcId,
    deceasedName,
  };
}

export function isStructureLit(structure: Structure): boolean {
  return structure.kind === 'campfire' && structure.fuel > 0.5;
}

export function isDwelling(structure: Structure): boolean {
  return structure.kind === 'hut' || structure.kind === 'house';
}

export function cloneStructure(structure: Structure): Structure {
  return {
    ...structure,
    residentIds: [...structure.residentIds],
    penAnimalIds: [...(structure.penAnimalIds ?? [])],
  };
}
