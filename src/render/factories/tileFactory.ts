import { Sprite, Texture } from 'pixi.js';
import type { Tile, WorldGrid } from '../../sim';
import { PATH_DIRT_COLOR, TERRAIN_PALETTE, TILE_SIZE } from '../constants';

export interface TileLayerVisuals {
  groundSprite: Sprite;
  pathSprite: Sprite;
  updateWearTiles: (grid: WorldGrid, tileIndices: readonly number[]) => void;
  destroy: () => void;
}

/**
 * Art-Ready Tile Factory.
 * Phase 0 implementation renders semantic terrain + desire-path wear to crisp canvas textures
 * (single draw call per layer at 60 FPS). Future art pass can swap this module to tilesets
 * without touching simulation or camera code.
 */
export function createTileLayerVisuals(grid: WorldGrid): TileLayerVisuals {
  const pxWidth = grid.width * TILE_SIZE;
  const pxHeight = grid.height * TILE_SIZE;

  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = pxWidth;
  groundCanvas.height = pxHeight;
  const groundCtx = groundCanvas.getContext('2d')!;

  const pathCanvas = document.createElement('canvas');
  pathCanvas.width = pxWidth;
  pathCanvas.height = pxHeight;
  const pathCtx = pathCanvas.getContext('2d')!;

  for (let i = 0; i < grid.tiles.length; i++) {
    const tile = grid.tiles[i]!;
    drawGroundTile(groundCtx, tile);
    if (tile.wear > 0.02) {
      drawWearTile(pathCtx, tile);
    }
  }

  const groundTexture = Texture.from(groundCanvas);
  groundTexture.source.scaleMode = 'nearest';
  const groundSprite = new Sprite(groundTexture);

  const pathTexture = Texture.from(pathCanvas);
  pathTexture.source.scaleMode = 'nearest';
  const pathSprite = new Sprite(pathTexture);

  const updateWearTiles = (g: WorldGrid, tileIndices: readonly number[]) => {
    if (tileIndices.length === 0) return;
    for (const idx of tileIndices) {
      const tile = g.getTileByIndex(idx);
      if (!tile) continue;
      pathCtx.clearRect(tile.x * TILE_SIZE, tile.y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      if (tile.wear > 0.02) {
        drawWearTile(pathCtx, tile);
      }
    }
    pathTexture.source.update();
  };

  const destroy = () => {
    groundSprite.destroy({ texture: true, textureSource: true });
    pathSprite.destroy({ texture: true, textureSource: true });
  };

  return { groundSprite, pathSprite, updateWearTiles, destroy };
}

function drawGroundTile(ctx: CanvasRenderingContext2D, tile: Tile): void {
  const base = TERRAIN_PALETTE[tile.terrain];
  // Subtle elevation shading + deterministic micro-variation so the terrain looks organic
  const elevOffset =
    tile.terrain === 'water'
      ? (tile.elevation - 0.25) * 95
      : (tile.elevation - 0.5) * 28;
  const checker = ((tile.x * 37 + tile.y * 17) & 7) - 3.5;

  const r = clampByte(base[0] + elevOffset + checker * 1.1);
  const g = clampByte(base[1] + elevOffset + checker * 1.1);
  const b = clampByte(base[2] + elevOffset * 0.8 + checker * 0.9);

  const px = tile.x * TILE_SIZE;
  const py = tile.y * TILE_SIZE;

  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

  // Subtle shoreline shimmer or fertile soil speckles
  if (tile.terrain === 'fertile' && ((tile.x * 13 + tile.y * 29) % 5 === 0)) {
    ctx.fillStyle = 'rgba(42, 74, 38, 0.24)';
    ctx.fillRect(px + 3, py + 4, 3, 2);
    ctx.fillRect(px + 10, py + 11, 2, 2);
  } else if (tile.terrain === 'water' && ((tile.x * 7 + tile.y * 11) % 6 === 0)) {
    ctx.fillStyle = 'rgba(180, 224, 245, 0.16)';
    ctx.fillRect(px + 2, py + 7, 6, 1);
  }
}

function drawWearTile(ctx: CanvasRenderingContext2D, tile: Tile): void {
  const px = tile.x * TILE_SIZE;
  const py = tile.y * TILE_SIZE;
  const alpha = Math.min(0.85, tile.wear * 0.85);
  const [r, g, b] = PATH_DIRT_COLOR;

  ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
  // Softer inset dirt path that fills out as wear approaches 1.0
  const inset = tile.wear >= 0.5 ? 1 : 2;
  ctx.fillRect(px + inset, py + inset, TILE_SIZE - inset * 2, TILE_SIZE - inset * 2);
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}
