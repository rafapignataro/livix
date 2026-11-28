import { Container, Graphics } from 'pixi.js';
import type { Animal } from '../../sim';
import { TILE_SIZE } from '../constants';

interface AnimalVisualNode {
  container: Container;
  body: Graphics;
  lastKey: string;
}

export interface AnimalLayerVisuals {
  sync: (
    animals: readonly Animal[],
    alpha: number,
    daylight: number,
    timeSec: number
  ) => void;
  destroy: () => void;
}

/**
 * Art-Ready Animal Factory.
 * Renders recognizable geometric silhouettes for all 7 species (chicken, pig, cow, horse,
 * duck, wild bird, and nocturnal wolf with glowing night eyes) interpolated smoothly at 60 FPS.
 */
export function createAnimalLayerVisuals(npcLayer: Container): AnimalLayerVisuals {
  const nodes = new Map<number, AnimalVisualNode>();

  const sync = (
    animals: readonly Animal[],
    alpha: number,
    daylight: number,
    timeSec: number
  ) => {
    const activeIds = new Set<number>();
    const clampedAlpha = Math.max(0, Math.min(1, alpha));
    const isNight = daylight <= 0.35;

    for (const animal of animals) {
      if (!animal.alive) continue;
      activeIds.add(animal.id);

      let node = nodes.get(animal.id);
      if (!node) {
        const container = new Container();
        const body = new Graphics();
        container.addChild(body);
        npcLayer.addChild(container);
        node = { container, body, lastKey: '' };
        nodes.set(animal.id, node);
      }

      const ix = animal.prevX + (animal.x - animal.prevX) * clampedAlpha;
      const iy = animal.prevY + (animal.y - animal.prevY) * clampedAlpha;
      const wx = (ix + 0.5) * TILE_SIZE;
      const wy = (iy + 0.5) * TILE_SIZE;

      const moving =
        Math.abs(animal.x - animal.prevX) + Math.abs(animal.y - animal.prevY) > 0.01;
      const hop = moving ? Math.abs(Math.sin(timeSec * 14 + animal.id)) * -1.2 : 0;

      node.container.x = wx;
      node.container.y = wy + hop;
      node.container.zIndex = Math.round(wy);

      const key = `${animal.species}:${animal.facing}:${animal.state}:${isNight ? 'n' : 'd'}`;
      if (node.lastKey !== key) {
        node.lastKey = key;
        drawAnimalGeometry(node.body, animal, isNight);
      }
    }

    for (const [id, node] of nodes.entries()) {
      if (!activeIds.has(id)) {
        npcLayer.removeChild(node.container);
        node.container.destroy({ children: true });
        nodes.delete(id);
      }
    }
  };

  const destroy = () => {
    for (const node of nodes.values()) {
      npcLayer.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    nodes.clear();
  };

  return { sync, destroy };
}

function drawAnimalGeometry(g: Graphics, animal: Animal, isNight: boolean): void {
  g.clear();
  const dirX = animal.facing === 'w' ? -1 : 1;

  // Ground shadow
  g.ellipse(0, 3.2, 4.2, 1.8).fill({ color: 0x000000, alpha: 0.25 });

  switch (animal.species) {
    case 'chicken': {
      g.ellipse(0, 0.5, 3.2, 2.4).fill({ color: 0xf8fafc });
      g.circle(dirX * 2.2, -1.6, 1.6).fill({ color: 0xf8fafc });
      // Red comb & orange beak
      g.rect(dirX * 1.6 - 0.6, -3.5, 1.4, 1.1).fill({ color: 0xef4444 });
      g.rect(dirX * 3.4 - 0.5, -1.8, 1.2, 0.9).fill({ color: 0xf97316 });
      break;
    }
    case 'duck': {
      g.ellipse(0, 0.5, 3.6, 2.3).fill({ color: 0xe2e8f0 });
      g.circle(dirX * 2.6, -1.7, 1.8).fill({ color: 0x15803d });
      g.rect(dirX * 4.0 - 0.5, -1.7, 1.6, 0.9).fill({ color: 0xfacc15 });
      break;
    }
    case 'bird': {
      g.ellipse(0, 0.2, 2.8, 1.9).fill({ color: 0xb45309 });
      g.ellipse(-dirX * 0.6, -0.4, 2.1, 1.1).fill({ color: 0xd97706 });
      g.circle(dirX * 2.1, -1.2, 1.3).fill({ color: 0x92400e });
      g.rect(dirX * 3.2 - 0.4, -1.3, 1.0, 0.7).fill({ color: 0xfde047 });
      break;
    }
    case 'pig': {
      g.roundRect(-4.2, -1.8, 8.4, 5.2, 2.2)
        .fill({ color: 0xf9a8d4 })
        .stroke({ width: 0.6, color: 0x9d174d, alpha: 0.45 });
      g.circle(dirX * 3.8, 0.4, 1.4).fill({ color: 0xf472b6 });
      g.rect(dirX * 2.4 - 0.5, -2.5, 1.3, 1.2).fill({ color: 0xf472b6 });
      break;
    }
    case 'cow': {
      g.roundRect(-5.2, -2.6, 10.4, 6.2, 2.0)
        .fill({ color: 0xf8fafc })
        .stroke({ width: 0.7, color: 0x334155, alpha: 0.5 });
      // Dark spots
      g.rect(-2.5, -1.8, 3.0, 2.8).fill({ color: 0x1e293b });
      g.rect(1.2, 0.5, 2.4, 2.2).fill({ color: 0x1e293b });
      // Head + horns
      g.roundRect(dirX * 4.0 - 1.8, -3.2, 3.6, 3.6, 1).fill({ color: 0xf1f5f9 });
      g.rect(dirX * 4.0 - 1.8, -4.4, 1.0, 1.3).fill({ color: 0xd6d3d1 });
      g.rect(dirX * 4.0 + 0.8, -4.4, 1.0, 1.3).fill({ color: 0xd6d3d1 });
      break;
    }
    case 'horse': {
      // Chestnut body & long neck
      g.roundRect(-5.5, -2.2, 11.0, 5.6, 2.0)
        .fill({ color: 0x92400e })
        .stroke({ width: 0.7, color: 0x451a03, alpha: 0.55 });
      // Legs
      g.rect(-4.2, 2.6, 1.4, 2.4).fill({ color: 0x78350f });
      g.rect(2.8, 2.6, 1.4, 2.4).fill({ color: 0x78350f });
      // Neck & head
      g.roundRect(dirX * 3.8 - 1.5, -6.2, 3.2, 5.2, 1.1).fill({ color: 0x92400e });
      g.roundRect(dirX * 4.8 - 1.4, -6.4, 3.4, 2.4, 1.0).fill({ color: 0x78350f });
      // Dark mane
      g.rect(dirX * 2.5 - 0.6, -5.8, 1.3, 4.2).fill({ color: 0x1c1917 });
      break;
    }
    case 'wolf': {
      const hunting = animal.state === 'hunting';
      g.roundRect(-4.8, -2.0, 9.6, 4.8, 1.8)
        .fill({ color: 0x334155 })
        .stroke({ width: 0.7, color: 0x0f172a, alpha: 0.75 });
      // Pointed head & ears
      g.roundRect(dirX * 3.8 - 1.7, -3.2, 3.6, 3.2, 1.0).fill({ color: 0x475569 });
      g.rect(dirX * 3.2 - 0.5, -4.6, 1.2, 1.5).fill({ color: 0x1e293b });
      // Tail
      g.rect(-dirX * 6.0 - 0.5, -1.4, 2.4, 1.3).fill({ color: 0x1e293b });
      // Glowing amber/crimson eyes at night when prowling!
      const eyeColor = isNight && hunting ? 0xfbbf24 : 0xf87171;
      g.circle(dirX * 4.5, -2.0, isNight && hunting ? 1.2 : 0.8).fill({
        color: eyeColor,
      });
      break;
    }
  }
}
