import { createNoise2D } from 'simplex-noise';
import { TICKS_PER_HOUR } from '../core/clock';
import { PRNG } from '../core/prng';
import { WorldGrid } from './grid';
import type { TerrainType, Tile, TileCoord, TileResource, WorldConfig } from './types';

export const DEFAULT_WORLD_WIDTH = 96;
export const DEFAULT_WORLD_HEIGHT = 96;

/**
 * Generates a deterministic 2D organic map using Simplex Noise (elevation + moisture).
 * Produces lakes/rivers, sandy shores, grassy clearings, fertile soil, forests, rock outcrops,
 * and renewable resources (berry bushes, trees, sticks, stone nodes).
 */
export function generateWorld(config: WorldConfig, prng: PRNG): WorldGrid {
  const { width, height } = config;

  const elevRng = prng.fork('elevation');
  const moistRng = prng.fork('moisture');
  const detailRng = prng.fork('detail');
  const resourceRng = prng.fork('resources');

  const elevNoise = createNoise2D(() => elevRng.next());
  const moistNoise = createNoise2D(() => moistRng.next());
  const detailNoise = createNoise2D(() => detailRng.next());

  const tiles: Tile[] = new Array(width * height);

  // First pass: elevation, moisture, and base terrain
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const ny = y / height;

      // Multi-octave FBM elevation
      const e1 = elevNoise(nx * 2.6, ny * 2.6) * 0.62;
      const e2 = elevNoise(nx * 5.8 + 13.7, ny * 5.8 - 7.3) * 0.28;
      const e3 = elevNoise(nx * 12.0 - 4.1, ny * 12.0 + 9.2) * 0.1;
      let elevation = (e1 + e2 + e3 + 1) * 0.5;

      // Subtle valley shaping: gently lower edges so map borders naturally become water/shore
      const dx = (nx - 0.5) * 2;
      const dy = (ny - 0.5) * 2;
      const edgeDist = Math.sqrt(dx * dx + dy * dy);
      const edgeFalloff = Math.max(0, edgeDist - 0.72) * 0.58;
      elevation = clamp01(elevation - edgeFalloff);

      // Multi-octave moisture
      const m1 = moistNoise(nx * 3.1 + 31.4, ny * 3.1 + 19.2) * 0.7;
      const m2 = moistNoise(nx * 7.4 - 11.8, ny * 7.4 + 27.5) * 0.3;
      const moisture = clamp01((m1 + m2 + 1) * 0.5);

      const terrain = classifyTerrain(elevation, moisture);

      tiles[y * width + x] = {
        x,
        y,
        terrain,
        elevation: Math.round(elevation * 1000) / 1000,
        moisture: Math.round(moisture * 1000) / 1000,
        wear: 0,
        lastVisitedTick: 0,
        resource: null,
        structureId: null,
      };
    }
  }

  // Second pass: boost fertility near fresh water & refine shorelines
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = tiles[y * width + x]!;
      if (tile.terrain !== 'grass' && tile.terrain !== 'sand') continue;

      const nearWater = hasTerrainInRadius(tiles, width, height, x, y, 'water', 2);
      if (nearWater && tile.terrain === 'grass' && tile.moisture > 0.42) {
        tile.terrain = 'fertile';
      }
    }
  }

  // Third pass: scatter natural resources deterministically
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = tiles[y * width + x]!;
      const clump = (detailNoise(x * 0.16 + 5.2, y * 0.16 - 3.8) + 1) * 0.5;
      tile.resource = rollInitialResource(tile.terrain, clump, resourceRng);
    }
  }

  // Fourth pass: find an inviting clearing for the future starting couple
  const recommendedSpawn = findRecommendedSpawn(tiles, width, height);

  return new WorldGrid(width, height, tiles, recommendedSpawn);
}

function classifyTerrain(elevation: number, moisture: number): TerrainType {
  if (elevation < 0.31) return 'water';
  if (elevation < 0.36) return 'sand';
  if (elevation > 0.77) return 'rock';
  if (moisture > 0.59 && elevation >= 0.42 && elevation <= 0.74) return 'forest';
  if (moisture > 0.55 && elevation < 0.48) return 'fertile';
  return 'grass';
}

function rollInitialResource(
  terrain: TerrainType,
  clump: number,
  rng: PRNG
): TileResource | null {
  switch (terrain) {
    case 'forest': {
      if (rng.chance(0.46 + clump * 0.22)) {
        return {
          type: 'tree',
          amount: rng.int(4, 6),
          maxAmount: 6,
          regenProgress: 0,
          regenIntervalTicks: TICKS_PER_HOUR * 28,
        };
      }
      if (rng.chance(0.08)) {
        return {
          type: 'sticks',
          amount: rng.int(1, 3),
          maxAmount: 3,
          regenProgress: 0,
          regenIntervalTicks: TICKS_PER_HOUR * 18,
        };
      }
      if (rng.chance(0.05)) {
        return createBerryBush(rng);
      }
      return null;
    }
    case 'fertile': {
      if (rng.chance(0.14 + clump * 0.12)) {
        return createBerryBush(rng);
      }
      if (rng.chance(0.04)) {
        return {
          type: 'tree',
          amount: rng.int(3, 5),
          maxAmount: 5,
          regenProgress: 0,
          regenIntervalTicks: TICKS_PER_HOUR * 32,
        };
      }
      return null;
    }
    case 'grass': {
      if (rng.chance(0.035 + clump * 0.03)) {
        return createBerryBush(rng);
      }
      if (rng.chance(0.045)) {
        return {
          type: 'tree',
          amount: rng.int(3, 5),
          maxAmount: 5,
          regenProgress: 0,
          regenIntervalTicks: TICKS_PER_HOUR * 32,
        };
      }
      if (rng.chance(0.02)) {
        return {
          type: 'sticks',
          amount: rng.int(1, 2),
          maxAmount: 3,
          regenProgress: 0,
          regenIntervalTicks: TICKS_PER_HOUR * 22,
        };
      }
      return null;
    }
    case 'rock': {
      if (rng.chance(0.22)) {
        return {
          type: 'stone_node',
          amount: rng.int(4, 8),
          maxAmount: 8,
          regenProgress: 0,
          regenIntervalTicks: 0,
        };
      }
      return null;
    }
    case 'water':
    case 'sand':
      return null;
  }
}

function createBerryBush(rng: PRNG): TileResource {
  const maxAmount = 5;
  // Some bushes start partially grown (1..5) so regeneration is visible right away
  const initialAmount = rng.int(1, maxAmount);
  return {
    type: 'berry_bush',
    amount: initialAmount,
    maxAmount,
    regenProgress: rng.int(0, TICKS_PER_HOUR * 2),
    regenIntervalTicks: TICKS_PER_HOUR * 6, // +1 berry every ~6 in-game hours in good light
  };
}

function hasTerrainInRadius(
  tiles: Tile[],
  width: number,
  height: number,
  cx: number,
  cy: number,
  target: TerrainType,
  radius: number
): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      if (tiles[y * width + x]!.terrain === target) return true;
    }
  }
  return false;
}

function findRecommendedSpawn(tiles: Tile[], width: number, height: number): TileCoord {
  const centerX = Math.floor(width / 2);
  const centerY = Math.floor(height / 2);
  let bestScore = -Infinity;
  let bestCoord: TileCoord = { x: centerX, y: centerY };

  const margin = Math.min(10, Math.floor(Math.min(width, height) / 4));

  for (let y = margin; y < height - margin; y += 2) {
    for (let x = margin; x < width - margin; x += 2) {
      const tile = tiles[y * width + x]!;
      if (tile.terrain !== 'grass' && tile.terrain !== 'fertile') continue;
      if (tile.resource !== null) continue;

      let berriesNearby = 0;
      let treesNearby = 0;
      let waterNearby = 0;
      let openTiles = 0;

      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const t = tiles[(y + dy) * width + (x + dx)];
          if (!t) continue;
          if (t.terrain === 'water') waterNearby++;
          if (t.terrain === 'grass' || t.terrain === 'fertile') openTiles++;
          if (t.resource?.type === 'berry_bush') berriesNearby++;
          if (t.resource?.type === 'tree') treesNearby++;
        }
      }

      const distToCenter = Math.hypot(x - centerX, y - centerY);
      const score =
        Math.min(berriesNearby, 8) * 5 +
        Math.min(treesNearby, 15) * 1.5 +
        (waterNearby > 0 ? 12 : 0) +
        Math.min(openTiles, 50) * 0.4 -
        distToCenter * 0.25;

      if (score > bestScore) {
        bestScore = score;
        bestCoord = { x, y };
      }
    }
  }

  return bestCoord;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
