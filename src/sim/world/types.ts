/**
 * Semantic data models for the world grid.
 * Strictly zero rendering details (no hex colors, no sprites, no Pixi types).
 */

export type TerrainType = 'water' | 'sand' | 'grass' | 'fertile' | 'forest' | 'rock';

export type ResourceType = 'tree' | 'berry_bush' | 'sticks' | 'stone_node';

export interface TileResource {
  type: ResourceType;
  amount: number;
  maxAmount: number;
  /** Accumulated ticks toward regenerating +1 resource unit. */
  regenProgress: number;
  /** Number of ticks required to regenerate +1 unit (0 = does not passively regen). */
  regenIntervalTicks: number;
}

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  /** Normalized elevation in [0, 1]. */
  elevation: number;
  /** Normalized moisture in [0, 1]. */
  moisture: number;
  /** Desire path wear in [0, 1]. Higher values form dirt trails and lower travel cost. */
  wear: number;
  /** Last simulation tick an NPC stepped on this tile. */
  lastVisitedTick: number;
  resource: TileResource | null;
  /** Future structure reference (Phase 1+ campfire, hut, stockpile, farm). */
  structureId: string | null;
}

export interface TileCoord {
  x: number;
  y: number;
}

export interface WorldConfig {
  width: number;
  height: number;
  seed: string;
}
