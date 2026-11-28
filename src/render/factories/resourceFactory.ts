import { Container, Sprite, Texture } from 'pixi.js';
import type { TileResource, WorldGrid } from '../../sim';
import { RESOURCE_COLORS, TILE_SIZE } from '../constants';

interface ResourceTextureAtlas {
  tree: Texture;
  sticks: Texture;
  stoneNode: Texture;
  berryBushes: Texture[]; // indexed by berry count 0..5
  destroy: () => void;
}

export interface ResourceLayerVisuals {
  syncDirtyTiles: (grid: WorldGrid, tileIndices: readonly number[]) => void;
  destroy: () => void;
}

/**
 * Art-Ready Resource Factory.
 * Generates cached procedural textures for each semantic resource state (e.g. berry bush 0..5)
 * and renders sprites batched on WebGL. Future art pass only replaces `buildResourceTextures()`.
 */
export function createResourceLayerVisuals(
  grid: WorldGrid,
  layer: Container
): ResourceLayerVisuals {
  const atlas = buildResourceTextures();
  const spritesByTile = new Map<number, Sprite>();

  const syncTile = (idx: number, resource: TileResource | null, x: number, y: number) => {
    const existing = spritesByTile.get(idx);

    if (!resource || (resource.type !== 'berry_bush' && resource.amount <= 0)) {
      if (existing) {
        layer.removeChild(existing);
        existing.destroy();
        spritesByTile.delete(idx);
      }
      return;
    }

    const texture = pickTexture(atlas, resource);
    if (existing) {
      existing.texture = texture;
      return;
    }

    const sprite = new Sprite(texture);
    sprite.x = x * TILE_SIZE;
    sprite.y = y * TILE_SIZE;
    layer.addChild(sprite);
    spritesByTile.set(idx, sprite);
  };

  for (let i = 0; i < grid.tiles.length; i++) {
    const tile = grid.tiles[i]!;
    if (tile.resource) {
      syncTile(i, tile.resource, tile.x, tile.y);
    }
  }

  const syncDirtyTiles = (g: WorldGrid, tileIndices: readonly number[]) => {
    for (const idx of tileIndices) {
      const tile = g.getTileByIndex(idx);
      if (!tile) continue;
      syncTile(idx, tile.resource, tile.x, tile.y);
    }
  };

  const destroy = () => {
    for (const sprite of spritesByTile.values()) {
      layer.removeChild(sprite);
      sprite.destroy();
    }
    spritesByTile.clear();
    atlas.destroy();
  };

  return { syncDirtyTiles, destroy };
}

function pickTexture(atlas: ResourceTextureAtlas, resource: TileResource): Texture {
  switch (resource.type) {
    case 'tree':
      return atlas.tree;
    case 'sticks':
      return atlas.sticks;
    case 'stone_node':
      return atlas.stoneNode;
    case 'berry_bush': {
      const count = Math.max(0, Math.min(atlas.berryBushes.length - 1, resource.amount));
      return atlas.berryBushes[count]!;
    }
  }
}

function buildResourceTextures(): ResourceTextureAtlas {
  const tree = makeCanvasTexture((ctx) => {
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(3, 12, 10, 3);
    // Trunk
    ctx.fillStyle = hex(RESOURCE_COLORS.treeTrunk);
    ctx.fillRect(6, 9, 4, 5);
    // Canopy dark base
    ctx.fillStyle = hex(RESOURCE_COLORS.treeCanopyDark);
    ctx.fillRect(2, 2, 12, 9);
    // Canopy highlight
    ctx.fillStyle = hex(RESOURCE_COLORS.treeCanopyLight);
    ctx.fillRect(4, 2, 8, 5);
  });

  const sticks = makeCanvasTexture((ctx) => {
    ctx.fillStyle = hex(RESOURCE_COLORS.sticks);
    ctx.fillRect(3, 10, 9, 2);
    ctx.fillRect(5, 7, 7, 2);
  });

  const stoneNode = makeCanvasTexture((ctx) => {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(3, 12, 10, 2);
    ctx.fillStyle = hex(RESOURCE_COLORS.stoneBase);
    ctx.fillRect(3, 5, 10, 8);
    ctx.fillStyle = hex(RESOURCE_COLORS.stoneHighlight);
    ctx.fillRect(4, 5, 6, 3);
  });

  const berryPositions: Array<[number, number]> = [
    [5, 6],
    [10, 7],
    [7, 10],
    [10, 10],
    [6, 8],
  ];

  const berryBushes: Texture[] = [];
  for (let count = 0; count <= 5; count++) {
    berryBushes.push(
      makeCanvasTexture((ctx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(3, 12, 10, 2);
        ctx.fillStyle = hex(RESOURCE_COLORS.bushLeaf);
        ctx.fillRect(3, 5, 10, 8);
        ctx.fillStyle = '#4e914f';
        ctx.fillRect(4, 5, 7, 4);

        ctx.fillStyle = hex(RESOURCE_COLORS.berryRipe);
        for (let b = 0; b < count; b++) {
          const [bx, by] = berryPositions[b]!;
          ctx.fillRect(bx, by, 2, 2);
        }
      })
    );
  }

  return {
    tree,
    sticks,
    stoneNode,
    berryBushes,
    destroy: () => {
      tree.destroy(true);
      sticks.destroy(true);
      stoneNode.destroy(true);
      for (const tex of berryBushes) {
        tex.destroy(true);
      }
    },
  };
}

function makeCanvasTexture(draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  return texture;
}

function hex(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}
