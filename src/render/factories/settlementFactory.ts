import { Container, Graphics, Text } from 'pixi.js';
import type { SettlementSummary } from '../../sim';
import { TILE_SIZE } from '../constants';

const SETTLEMENT_ACCENTS = [0xf5c542, 0x38bdf8, 0x4ade80, 0xf472b6] as const;

interface SettlementBannerNode {
  container: Container;
  ring: Graphics;
  pill: Graphics;
  label: Text;
  lastKey: string;
}

export interface SettlementLayerVisuals {
  sync: (settlements: readonly SettlementSummary[]) => void;
  destroy: () => void;
}

/**
 * Art-Ready Settlement Banner Factory.
 * Displays each village's name, population badge, and subtle plaza marker in world space.
 */
export function createSettlementLayerVisuals(
  vfxLayer: Container
): SettlementLayerVisuals {
  const nodes = new Map<string, SettlementBannerNode>();

  const sync = (settlements: readonly SettlementSummary[]) => {
    const activeIds = new Set<string>();

    for (const s of settlements) {
      activeIds.add(s.id);
      let node = nodes.get(s.id);

      if (!node) {
        node = createBannerNode(s);
        vfxLayer.addChild(node.container);
        nodes.set(s.id, node);
      }

      const cx = (s.centerX + 0.5) * TILE_SIZE;
      const cy = (s.centerY + 0.5) * TILE_SIZE;
      node.container.x = cx;
      node.container.y = cy;

      const key = `${s.name}:${s.population}`;
      if (node.lastKey !== key) {
        node.lastKey = key;
        const accent =
          SETTLEMENT_ACCENTS[s.colorIndex % SETTLEMENT_ACCENTS.length]!;
        node.label.text = `${s.name} (${s.population})`;
        const padX = 6;
        const padY = 3;
        const w = node.label.width + padX * 2;
        const h = node.label.height + padY * 2;

        node.pill.clear();
        node.pill
          .roundRect(-w * 0.5, -26 - h * 0.5, w, h, 4)
          .fill({ color: 0x0d151c, alpha: 0.78 })
          .stroke({ width: 1, color: accent, alpha: 0.75 });
        node.label.x = -node.label.width * 0.5;
        node.label.y = -26 - node.label.height * 0.5;
      }
    }

    for (const [id, node] of nodes.entries()) {
      if (!activeIds.has(id)) {
        vfxLayer.removeChild(node.container);
        node.container.destroy({ children: true });
        nodes.delete(id);
      }
    }
  };

  const destroy = () => {
    for (const node of nodes.values()) {
      vfxLayer.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    nodes.clear();
  };

  return { sync, destroy };
}

function createBannerNode(s: SettlementSummary): SettlementBannerNode {
  const container = new Container();
  const accent = SETTLEMENT_ACCENTS[s.colorIndex % SETTLEMENT_ACCENTS.length]!;

  const ring = new Graphics();
  ring
    .circle(0, 0, TILE_SIZE * 1.15)
    .stroke({ width: 1, color: accent, alpha: 0.4 });

  const pill = new Graphics();
  const label = new Text({
    text: s.name,
    style: {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      fontSize: 9,
      fontWeight: '600',
      fill: 0xf8fafc,
    },
    resolution: 2,
  });

  container.addChild(ring, pill, label);
  return {
    container,
    ring,
    pill,
    label,
    lastKey: '',
  };
}
