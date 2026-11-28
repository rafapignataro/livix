import { Container, Graphics } from 'pixi.js';
import { isStructureLit, type Season, type Structure } from '../../sim';
import { TILE_SIZE } from '../constants';

interface StructureVisualNode {
  kind: Structure['kind'];
  container: Container;
  base: Graphics;
  dynamic: Graphics;
  glow: Graphics;
  lastKey: string;
}

export interface StructureLayerVisuals {
  sync: (
    structures: readonly Structure[],
    daylight: number,
    season: Season,
    timeSec: number
  ) => void;
  destroy: () => void;
}

/**
 * Art-Ready Structure Factory.
 * Renders semantic structures:
 * - campfire (stones + logs + flickering flame + warm night glow)
 * - stockpile (wooden platform + visual berry & timber piles)
 * - hut (wooden cabin + pitched roof + lit night window)
 * - house (upgraded reinforced cottage + red tile roof + chimney + twin lit windows)
 * - farm (tilled soil beds + seasonal crops growing from sprout to golden harvest / winter frost)
 * - workshop (timber forge shed + slate roof + anvil & tools indicator)
 * - grave (quiet stone headstone)
 */
export function createStructureLayerVisuals(
  structureLayer: Container,
  vfxLayer: Container
): StructureLayerVisuals {
  const nodes = new Map<string, StructureVisualNode>();

  const sync = (
    structures: readonly Structure[],
    daylight: number,
    season: Season,
    timeSec: number
  ) => {
    const activeIds = new Set<string>();

    for (const structure of structures) {
      activeIds.add(structure.id);
      let node = nodes.get(structure.id);

      // If a hut was upgraded to a house in-place, rebuild its visual node
      if (node && node.kind !== structure.kind) {
        structureLayer.removeChild(node.container);
        vfxLayer.removeChild(node.glow);
        node.container.destroy({ children: true });
        node.glow.destroy();
        nodes.delete(structure.id);
        node = undefined;
      }

      if (!node) {
        node = buildStructureNode(structure);
        structureLayer.addChild(node.container);
        vfxLayer.addChild(node.glow);
        nodes.set(structure.id, node);
      }

      const cx = (structure.x + 0.5) * TILE_SIZE;
      const cy = (structure.y + 0.5) * TILE_SIZE;
      node.container.x = cx;
      node.container.y = cy;
      node.glow.x = cx;
      node.glow.y = cy;

      if (structure.kind === 'campfire') {
        const lit = isStructureLit(structure);
        updateCampfireFlame(node.dynamic, node.glow, structure, lit, daylight, timeSec);
      } else if (structure.kind === 'stockpile') {
        const key = `${structure.storedBerries}:${structure.storedWood}`;
        if (node.lastKey !== key) {
          node.lastKey = key;
          updateStockpileCargo(node.dynamic, structure);
        }
      } else if (structure.kind === 'hut' || structure.kind === 'house') {
        const nightBucket = daylight < 0.45 ? 1 : 0;
        const occupied = structure.residentIds.length > 0 ? 1 : 0;
        const key = `${structure.kind}:${nightBucket}:${occupied}`;
        if (node.lastKey !== key) {
          node.lastKey = key;
          updateDwellingLighting(
            node.dynamic,
            node.glow,
            structure.kind,
            occupied === 1 && nightBucket === 1
          );
        }
      } else if (structure.kind === 'farm') {
        const stage =
          season === 'winter'
            ? -1
            : structure.cropYield > 0
              ? 3
              : structure.cropProgress >= 60
                ? 2
                : structure.cropProgress >= 30
                  ? 1
                  : 0;
        const key = `farm:${stage}`;
        if (node.lastKey !== key) {
          node.lastKey = key;
          updateFarmCrops(node.dynamic, stage);
        }
      } else if (structure.kind === 'workshop') {
        const key = `ws:${structure.toolsStock}`;
        if (node.lastKey !== key) {
          node.lastKey = key;
          updateWorkshopTools(node.dynamic, structure.toolsStock);
        }
      } else if (structure.kind === 'pen') {
        const key = `pen:${structure.penProduceStored}:${structure.penAnimalIds.length}`;
        if (node.lastKey !== key) {
          node.lastKey = key;
          updatePenProduce(node.dynamic, structure.penProduceStored);
        }
      }
    }

    for (const [id, node] of nodes.entries()) {
      if (!activeIds.has(id)) {
        structureLayer.removeChild(node.container);
        vfxLayer.removeChild(node.glow);
        node.container.destroy({ children: true });
        node.glow.destroy();
        nodes.delete(id);
      }
    }
  };

  const destroy = () => {
    for (const node of nodes.values()) {
      structureLayer.removeChild(node.container);
      vfxLayer.removeChild(node.glow);
      node.container.destroy({ children: true });
      node.glow.destroy();
    }
    nodes.clear();
  };

  return { sync, destroy };
}

function buildStructureNode(structure: Structure): StructureVisualNode {
  const container = new Container();
  const base = new Graphics();
  const dynamic = new Graphics();
  const glow = new Graphics();

  if (structure.kind === 'campfire') {
    const stones: Array<[number, number]> = [
      [-5, -2],
      [0, -5],
      [5, -2],
      [4, 4],
      [-4, 4],
    ];
    for (const [sx, sy] of stones) {
      base.circle(sx, sy, 2.2).fill({ color: 0x7c8590 });
    }
    base.rect(-5, -1, 10, 2.5).fill({ color: 0x6b4423 });
    base.rect(-1.5, -4.5, 3, 9).fill({ color: 0x59371b });
  } else if (structure.kind === 'stockpile') {
    base.rect(-8, -7, 16, 15).fill({ color: 0x000000, alpha: 0.22 });
    base
      .roundRect(-7.5, -7.5, 15, 14, 1.5)
      .fill({ color: 0x7c5a38 })
      .stroke({ width: 1, color: 0x4a331d });
    base.rect(-7, -2.5, 14, 0.8).fill({ color: 0x5d4126, alpha: 0.6 });
    base.rect(-7, 2.5, 14, 0.8).fill({ color: 0x5d4126, alpha: 0.6 });
  } else if (structure.kind === 'hut') {
    base.ellipse(0, 8, 11, 4).fill({ color: 0x000000, alpha: 0.26 });
    base
      .rect(-9, -2, 18, 10)
      .fill({ color: 0x9c7248 })
      .stroke({ width: 1, color: 0x4e351c });
    base
      .moveTo(0, -11.5)
      .lineTo(11, -1.5)
      .lineTo(-11, -1.5)
      .closePath()
      .fill({ color: 0x6f4328 })
      .stroke({ width: 1, color: 0x422514 });
    base.rect(-2.5, 2, 5, 6).fill({ color: 0x382315 });
  } else if (structure.kind === 'house') {
    // Larger upgraded timber-and-stone house with chimney & terracotta roof
    base.ellipse(0, 9, 13, 4.5).fill({ color: 0x000000, alpha: 0.3 });
    // Chimney
    base
      .rect(5.5, -13, 3.5, 7)
      .fill({ color: 0x64748b })
      .stroke({ width: 0.8, color: 0x334155 });
    // Stone foundation + timber walls
    base
      .rect(-11, -2.5, 22, 11.5)
      .fill({ color: 0xb5916b })
      .stroke({ width: 1, color: 0x4e351c });
    base.rect(-11, 6, 22, 3).fill({ color: 0x78716c });
    // Terracotta pitched roof
    base
      .moveTo(0, -13.5)
      .lineTo(13, -2)
      .lineTo(-13, -2)
      .closePath()
      .fill({ color: 0x9a3412 })
      .stroke({ width: 1, color: 0x5c1d0a });
    // Door
    base.rect(-2.5, 2, 5, 7).fill({ color: 0x3b2313 });
  } else if (structure.kind === 'farm') {
    // Tilled fertile soil garden bed with wooden border
    base
      .roundRect(-7.5, -7.5, 15, 15, 1.5)
      .fill({ color: 0x5c3d24 })
      .stroke({ width: 1, color: 0x3e2715 });
    // Furrows
    base.rect(-6, -4, 12, 1.5).fill({ color: 0x462d19 });
    base.rect(-6, 0, 12, 1.5).fill({ color: 0x462d19 });
    base.rect(-6, 4, 12, 1.5).fill({ color: 0x462d19 });
  } else if (structure.kind === 'workshop') {
    // Timber workshop with slate roof and anvil
    base.ellipse(0, 8.5, 12, 4).fill({ color: 0x000000, alpha: 0.28 });
    base
      .rect(-10, -2, 20, 10)
      .fill({ color: 0x856343 })
      .stroke({ width: 1, color: 0x3f2b18 });
    base
      .rect(-11.5, -7.5, 23, 6)
      .fill({ color: 0x475569 })
      .stroke({ width: 1, color: 0x1e293b });
    // Workbench / anvil silhouette
    base.rect(-6, 2, 5, 4).fill({ color: 0x334155 });
    base.rect(-7, 1, 7, 1.8).fill({ color: 0x94a3b8 });
  } else if (structure.kind === 'pen') {
    // Cozy fenced timber livestock pen with golden hay patch
    base
      .roundRect(-15, -15, 30, 30, 3)
      .fill({ color: 0x715a38, alpha: 0.35 })
      .stroke({ width: 2, color: 0x855830 });
    // Corner fence posts
    const posts: Array<[number, number]> = [
      [-15, -15],
      [0, -15],
      [15, -15],
      [15, 0],
      [15, 15],
      [0, 15],
      [-15, 15],
      [-15, 0],
    ];
    for (const [px, py] of posts) {
      base.rect(px - 1.5, py - 1.5, 3, 3).fill({ color: 0x5c3a1e });
    }
    // Hay pile in one corner
    base.ellipse(-8, -8, 4.5, 3).fill({ color: 0xd9a441, alpha: 0.85 });
  } else if (structure.kind === 'grave') {
    base.ellipse(0, 5, 5, 2).fill({ color: 0x000000, alpha: 0.2 });
    base
      .roundRect(-3.5, -4, 7, 9, 2.5)
      .fill({ color: 0x94a3b8 })
      .stroke({ width: 0.8, color: 0x475569 });
    base.rect(-1.5, -1, 3, 1).fill({ color: 0x475569 });
  }

  container.addChild(base, dynamic);
  return {
    kind: structure.kind,
    container,
    base,
    dynamic,
    glow,
    lastKey: '',
  };
}

function updateFarmCrops(g: Graphics, stage: number): void {
  g.clear();
  const rows = [-4.2, -0.2, 3.8];

  if (stage === -1) {
    // Winter frost blanket over dormant beds
    g.roundRect(-6.5, -6.5, 13, 13, 1).fill({ color: 0xdbeafe, alpha: 0.45 });
    return;
  }

  if (stage === 0) return;

  for (const ry of rows) {
    for (let x = -5; x <= 4; x += 3) {
      if (stage === 1) {
        // Young sprouts
        g.rect(x, ry, 2, 2).fill({ color: 0x65a30d });
      } else if (stage === 2) {
        // Lush leafy crops
        g.rect(x, ry - 0.5, 2.4, 2.6).fill({ color: 0x4ade80 });
      } else {
        // Golden ripe harvest ready!
        g.rect(x, ry - 1, 2.5, 3).fill({ color: 0x22c55e });
        g.circle(x + 1.2, ry - 0.8, 1.3).fill({ color: 0xfacc15 });
      }
    }
  }
}

function updatePenProduce(g: Graphics, stored: number): void {
  g.clear();
  if (stored <= 0) return;
  // Little wooden basket with eggs / milk jugs ready for the Herder
  g.roundRect(6, 6, 7, 6, 1.5).fill({ color: 0x92400e });
  const dots = Math.min(4, Math.ceil(stored / 3));
  for (let i = 0; i < dots; i++) {
    g.circle(7.8 + (i % 2) * 3, 7.8 + Math.floor(i / 2) * 2.4, 1.1).fill({
      color: 0xfef9c3,
    });
  }
}

function updateWorkshopTools(g: Graphics, toolsStock: number): void {
  g.clear();
  const count = Math.min(4, toolsStock);
  for (let i = 0; i < count; i++) {
    g.rect(2 + i * 2, 1.5, 1.2, 5).fill({ color: 0xcbd5e1 });
  }
}

function updateStockpileCargo(g: Graphics, s: Structure): void {
  g.clear();
  const woodStacks = Math.min(4, Math.ceil(s.storedWood / 8));
  for (let i = 0; i < woodStacks; i++) {
    g.rect(-6, 2 - i * 2.2, 5.5, 1.8).fill({ color: 0x52341a });
  }
  const berryDots = Math.min(6, Math.ceil(s.storedBerries / 8));
  const pos: Array<[number, number]> = [
    [2, 3],
    [5, 3],
    [3.5, 0.5],
    [2, -2],
    [5, -2],
    [3.5, -4.5],
  ];
  for (let i = 0; i < berryDots; i++) {
    const [bx, by] = pos[i]!;
    g.circle(bx, by, 1.4).fill({ color: 0xe11d48 });
  }
}

function updateDwellingLighting(
  g: Graphics,
  glow: Graphics,
  kind: 'hut' | 'house',
  litWindow: boolean
): void {
  g.clear();
  glow.clear();

  const winColor = litWindow ? 0xfde047 : 0x2a1f18;
  if (kind === 'house') {
    g.rect(-8.5, 1, 3.2, 3.2).fill({ color: winColor });
    g.rect(5.3, 1, 3.2, 3.2).fill({ color: winColor });
    if (litWindow) {
      glow.circle(0, 2, TILE_SIZE * 2.8).fill({ color: 0xfbbf24, alpha: 0.18 });
    }
  } else {
    g.rect(4, 1, 3, 3).fill({ color: winColor });
    if (litWindow) {
      glow.circle(0, 2, TILE_SIZE * 2.1).fill({ color: 0xfbbf24, alpha: 0.14 });
    }
  }
}

function updateCampfireFlame(
  flame: Graphics,
  glow: Graphics,
  structure: Structure,
  lit: boolean,
  daylight: number,
  timeSec: number
): void {
  flame.clear();
  glow.clear();

  if (!lit) {
    flame.circle(0, 0, 2.2).fill({ color: 0x3b3532, alpha: 0.85 });
    return;
  }

  const fuelRatio = Math.max(0.25, structure.fuel / structure.maxFuel);
  const flicker = 0.88 + Math.sin(timeSec * 11 + structure.x) * 0.14;
  const h = (5.5 + fuelRatio * 3.5) * flicker;
  const w = (4.0 + fuelRatio * 2.0) * (0.95 + Math.cos(timeSec * 9) * 0.08);

  flame
    .moveTo(0, -h)
    .lineTo(w * 0.65, 2)
    .lineTo(-w * 0.65, 2)
    .closePath()
    .fill({ color: 0xf97316, alpha: 0.95 });

  flame
    .moveTo(0, -h * 0.58)
    .lineTo(w * 0.34, 1.5)
    .lineTo(-w * 0.34, 1.5)
    .closePath()
    .fill({ color: 0xfef08a, alpha: 0.96 });

  const nightStrength = 1 - daylight;
  const glowRadius = structure.warmthRadius * TILE_SIZE * (0.72 + flicker * 0.06);
  const outerAlpha = (0.06 + nightStrength * 0.22) * fuelRatio;
  const innerAlpha = (0.09 + nightStrength * 0.24) * fuelRatio;

  glow.circle(0, 0, glowRadius).fill({ color: 0xf59e0b, alpha: outerAlpha });
  glow.circle(0, 0, glowRadius * 0.48).fill({ color: 0xfde68a, alpha: innerAlpha });
}
