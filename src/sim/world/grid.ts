import { TICKS_PER_DAY } from '../core/clock';
import type { TerrainType, Tile, TileCoord } from './types';

export const WEAR_STEP = 0.06;
export const WEAR_TRAIL_THRESHOLD = 0.45;
export const WEAR_DECAY_GRACE_TICKS = TICKS_PER_DAY * 2;
export const WEAR_DECAY_STEP = 0.005;

export interface SerializedGrid {
  width: number;
  height: number;
  recommendedSpawn: TileCoord;
  tiles: Tile[];
}

export class WorldGrid {
  readonly width: number;
  readonly height: number;
  readonly tiles: Tile[];
  recommendedSpawn: TileCoord;

  /** Indices of tiles whose resource or wear changed since last renderer sync. */
  private dirtyResourceTiles = new Set<number>();
  private dirtyWearTiles = new Set<number>();

  constructor(width: number, height: number, tiles: Tile[], recommendedSpawn: TileCoord) {
    this.width = width;
    this.height = height;
    this.tiles = tiles;
    this.recommendedSpawn = recommendedSpawn;
  }

  static deserialize(data: SerializedGrid): WorldGrid {
    const tiles = data.tiles.map((t) => ({
      ...t,
      resource: t.resource ? { ...t.resource } : null,
    }));
    return new WorldGrid(data.width, data.height, tiles, { ...data.recommendedSpawn });
  }

  serialize(): SerializedGrid {
    return {
      width: this.width,
      height: this.height,
      recommendedSpawn: { ...this.recommendedSpawn },
      tiles: this.tiles.map((t) => ({
        ...t,
        resource: t.resource ? { ...t.resource } : null,
      })),
    };
  }

  indexOf(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  getTile(x: number, y: number): Tile | null {
    if (!this.inBounds(x, y)) return null;
    return this.tiles[this.indexOf(x, y)] ?? null;
  }

  getTileByIndex(idx: number): Tile | null {
    return this.tiles[idx] ?? null;
  }

  isWalkable(x: number, y: number): boolean {
    const tile = this.getTile(x, y);
    if (!tile) return false;
    return tile.terrain !== 'water' && tile.terrain !== 'rock';
  }

  /**
   * Movement cost for A* pathfinding.
   * Matches docs/02-architecture.md:
   * - water / rock: Infinity
   * - forest: 1.4
   * - grass / sand / fertile: 1.0
   * - worn trail (wear >= 0.45): down to 0.75 (+20%+ speed bonus)
   */
  getMovementCost(x: number, y: number): number {
    const tile = this.getTile(x, y);
    if (!tile) return Infinity;
    if (tile.terrain === 'water' || tile.terrain === 'rock') return Infinity;

    const baseCost = baseTerrainCost(tile.terrain);
    if (tile.wear <= 0.05) return baseCost;

    // Smoothly lower travel cost as a desire path forms (up to 25% discount at wear = 1)
    const trailDiscount = Math.min(1, tile.wear) * 0.25;
    return Math.max(0.75, baseCost * (1 - trailDiscount));
  }

  /**
   * Increments desire-path wear when an entity steps onto a walkable tile.
   */
  addWear(x: number, y: number, currentTick: number, amount = WEAR_STEP): boolean {
    const tile = this.getTile(x, y);
    if (!tile || tile.terrain === 'water' || tile.terrain === 'rock') return false;

    const prevWear = tile.wear;
    tile.wear = Math.min(1, Math.round((tile.wear + amount) * 1000) / 1000);
    tile.lastVisitedTick = currentTick;

    if (tile.wear !== prevWear) {
      this.dirtyWearTiles.add(this.indexOf(x, y));
      return true;
    }
    return false;
  }

  /**
   * Slowly decays wear on abandoned tiles so unused trails return to grass over days.
   */
  decayWear(currentTick: number): number {
    let decayedCount = 0;
    for (let i = 0; i < this.tiles.length; i++) {
      const tile = this.tiles[i]!;
      if (tile.wear <= 0) continue;
      if (currentTick - tile.lastVisitedTick < WEAR_DECAY_GRACE_TICKS) continue;

      tile.wear = Math.max(0, Math.round((tile.wear - WEAR_DECAY_STEP) * 1000) / 1000);
      this.dirtyWearTiles.add(i);
      decayedCount++;
    }
    return decayedCount;
  }

  markResourceDirty(idx: number): void {
    this.dirtyResourceTiles.add(idx);
  }

  markWearDirty(idx: number): void {
    this.dirtyWearTiles.add(idx);
  }

  consumeDirtyResourceTiles(): number[] {
    if (this.dirtyResourceTiles.size === 0) return [];
    const list = Array.from(this.dirtyResourceTiles);
    this.dirtyResourceTiles.clear();
    return list;
  }

  consumeDirtyWearTiles(): number[] {
    if (this.dirtyWearTiles.size === 0) return [];
    const list = Array.from(this.dirtyWearTiles);
    this.dirtyWearTiles.clear();
    return list;
  }
}

function baseTerrainCost(terrain: TerrainType): number {
  switch (terrain) {
    case 'water':
    case 'rock':
      return Infinity;
    case 'forest':
      return 1.4;
    case 'sand':
      return 1.05;
    case 'grass':
    case 'fertile':
      return 1.0;
  }
}
