import type { TerrainType } from '../sim';

export const TILE_SIZE = 16;

export const TERRAIN_PALETTE: Record<TerrainType, [number, number, number]> = {
  water: [44, 110, 152],
  sand: [212, 194, 146],
  grass: [110, 158, 92],
  fertile: [79, 134, 72],
  forest: [58, 108, 62],
  rock: [122, 126, 132],
};

export const PATH_DIRT_COLOR: [number, number, number] = [148, 118, 82];

export const RESOURCE_COLORS = {
  treeTrunk: 0x5d4029,
  treeCanopyDark: 0x264c2d,
  treeCanopyLight: 0x35693d,
  bushLeaf: 0x3b7a3e,
  berryRipe: 0xd9384a,
  sticks: 0x7c5938,
  stoneBase: 0x8f949c,
  stoneHighlight: 0xb6bbc2,
} as const;
