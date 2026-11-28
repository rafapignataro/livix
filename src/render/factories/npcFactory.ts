import { Container, Graphics } from 'pixi.js';
import type { AgeStage, Npc, NpcActivity } from '../../sim';
import { TILE_SIZE } from '../constants';

const SKIN_PALETTE = [0xf5d0b5, 0xe8b896, 0xc98f68, 0x8f5b3c] as const;
const HAIR_PALETTE = [0x2b1d14, 0x5c3821, 0xa86b32, 0xd4a44c, 0x1c1e26] as const;
const OUTFIT_PALETTE = [
  0xd96b52, // terracotta tunic
  0x4f86c6, // slate blue tunic
  0x5ca36d, // moss green tunic
  0xc9933b, // ochre tunic
  0x8c6bb1, // plum tunic
] as const;

interface NpcVisualNode {
  container: Container;
  selectionRing: Graphics;
  body: Graphics;
  activityBadge: Graphics;
  lastAppearanceKey: string;
}

export interface NpcLayerVisuals {
  sync: (
    npcs: readonly Npc[],
    alpha: number,
    selectedNpcId: number | null,
    timeSec: number
  ) => void;
  destroy: () => void;
}

/**
 * Art-Ready NPC Factory.
 * Reads strictly semantic NPC state (`ageStage`, `activity`, `facing`, `appearance`) and
 * smoothly interpolates positions at 60 FPS between fixed simulation ticks.
 */
export function createNpcLayerVisuals(npcLayer: Container): NpcLayerVisuals {
  const nodes = new Map<number, NpcVisualNode>();

  const sync = (
    npcs: readonly Npc[],
    alpha: number,
    selectedNpcId: number | null,
    timeSec: number
  ) => {
    const activeIds = new Set<number>();
    const clampedAlpha = Math.max(0, Math.min(1, alpha));

    for (const npc of npcs) {
      if (!npc.alive) continue;
      activeIds.add(npc.id);

      let node = nodes.get(npc.id);
      if (!node) {
        node = createNpcNode();
        npcLayer.addChild(node.container);
        nodes.set(npc.id, node);
      }

      // Smooth 60 FPS lerp between previous tick tile and current tick tile
      const interpX = npc.prevX + (npc.x - npc.prevX) * clampedAlpha;
      const interpY = npc.prevY + (npc.y - npc.prevY) * clampedAlpha;

      const worldX = (interpX + 0.5) * TILE_SIZE;
      const worldY = (interpY + 0.5) * TILE_SIZE;

      // Subtle walking bob
      const bob =
        npc.activity === 'walking' ? Math.abs(Math.sin(timeSec * 12 + npc.id)) * -1.4 : 0;

      node.container.x = worldX;
      node.container.y = worldY + bob;
      node.container.zIndex = Math.round(worldY);

      const isSelected = npc.id === selectedNpcId;
      drawSelectionRing(node.selectionRing, isSelected, timeSec);

      const appearanceKey = `${npc.ageStage}:${npc.facing}:${npc.appearance.skinToneIndex}:${npc.appearance.hairToneIndex}:${npc.appearance.outfitToneIndex}:${npc.activity === 'sleeping' ? 'z' : 'a'}:${npc.inventory.hasTool ? 't' : 'n'}`;
      if (node.lastAppearanceKey !== appearanceKey) {
        node.lastAppearanceKey = appearanceKey;
        drawNpcGeometry(node.body, npc);
      }

      drawActivityBadge(node.activityBadge, npc.activity, timeSec, npc.id);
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

function createNpcNode(): NpcVisualNode {
  const container = new Container();
  const selectionRing = new Graphics();
  const body = new Graphics();
  const activityBadge = new Graphics();

  container.addChild(selectionRing, body, activityBadge);
  return {
    container,
    selectionRing,
    body,
    activityBadge,
    lastAppearanceKey: '',
  };
}

function drawSelectionRing(g: Graphics, selected: boolean, timeSec: number): void {
  g.clear();
  if (!selected) return;
  const pulse = 1 + Math.sin(timeSec * 5) * 0.08;
  g.circle(0, 1, 9.5 * pulse).stroke({ width: 1.5, color: 0xfef08a, alpha: 0.95 });
}

function drawNpcGeometry(g: Graphics, npc: Npc): void {
  g.clear();

  const scale = ageScale(npc.ageStage);
  const outfit =
    OUTFIT_PALETTE[npc.appearance.outfitToneIndex % OUTFIT_PALETTE.length]!;
  const skin = SKIN_PALETTE[npc.appearance.skinToneIndex % SKIN_PALETTE.length]!;
  const hair =
    npc.ageStage === 'elder'
      ? 0xdce2ea
      : HAIR_PALETTE[npc.appearance.hairToneIndex % HAIR_PALETTE.length]!;

  // Ground shadow
  g.ellipse(0, 5.5 * scale, 5 * scale, 2.3 * scale).fill({
    color: 0x000000,
    alpha: 0.32,
  });

  if (npc.ageStage === 'baby') {
    // Cozy swaddled baby silhouette
    g.roundRect(-3.8, -1.5, 7.6, 5.5, 2.5)
      .fill({ color: outfit })
      .stroke({ width: 0.7, color: 0x111827, alpha: 0.45 });
    g.circle(0, -3.2, 2.5).fill({ color: skin });
    return;
  }

  if (npc.activity === 'sleeping') {
    // Curled horizontal silhouette while sleeping
    g.roundRect(-6 * scale, 0, 12 * scale, 6 * scale, 2).fill({ color: outfit });
    g.roundRect(-6 * scale, 0.5, 4.5 * scale, 4.5 * scale, 1.5).fill({ color: skin });
    return;
  }

  // Torso / outfit rectangle
  g.roundRect(-4.2 * scale, -1.5 * scale, 8.4 * scale, 7 * scale, 1.8)
    .fill({ color: outfit })
    .stroke({ width: 0.8, color: 0x111827, alpha: 0.55 });

  // Head
  g.roundRect(-3.4 * scale, -7.2 * scale, 6.8 * scale, 5.8 * scale, 1.6)
    .fill({ color: skin })
    .stroke({ width: 0.7, color: 0x111827, alpha: 0.45 });

  // Hair cap
  g.roundRect(-3.5 * scale, -7.6 * scale, 7.0 * scale, 2.4 * scale, 1).fill({
    color: hair,
  });

  // Directional indicator (eyes / facing marker)
  const eyeColor = 0x18202c;
  if (npc.facing === 's') {
    g.rect(-1.8 * scale, -4.4 * scale, 1.1 * scale, 1.2 * scale).fill({ color: eyeColor });
    g.rect(0.8 * scale, -4.4 * scale, 1.1 * scale, 1.2 * scale).fill({ color: eyeColor });
  } else if (npc.facing === 'e') {
    g.rect(1.5 * scale, -4.4 * scale, 1.2 * scale, 1.2 * scale).fill({ color: eyeColor });
  } else if (npc.facing === 'w') {
    g.rect(-2.7 * scale, -4.4 * scale, 1.2 * scale, 1.2 * scale).fill({ color: eyeColor });
  } else {
    g.rect(-3.2 * scale, -5.6 * scale, 6.4 * scale, 2.4 * scale).fill({ color: hair });
  }

  // Subtle carried tool glint on equipped workers
  if (npc.inventory.hasTool) {
    g.rect(4.2 * scale, 0.2 * scale, 1.6 * scale, 3.8 * scale).fill({ color: 0xe2e8f0 });
  }
}

function drawActivityBadge(
  g: Graphics,
  activity: NpcActivity,
  timeSec: number,
  npcId: number
): void {
  g.clear();
  if (activity === 'idle' || activity === 'walking') return;

  const floatY = -12.5 + Math.sin(timeSec * 4 + npcId) * 1.1;

  // Small dark pill behind semantic icon
  g.circle(0, floatY, 3.6).fill({ color: 0x0f172a, alpha: 0.78 });

  switch (activity) {
    case 'foraging':
    case 'eating':
      // Red berry indicator
      g.circle(0, floatY, 2).fill({ color: 0xf43f5e });
      break;
    case 'chopping':
    case 'building':
      // Wood / build amber bar
      g.rect(-2, floatY - 1.2, 4, 2.4).fill({ color: 0xd97706 });
      break;
    case 'farming':
      // Fresh green sprout for farming
      g.circle(0, floatY, 2).fill({ color: 0x84cc16 });
      break;
    case 'crafting':
      // Bright silver steel glint for workshop crafting
      g.rect(-1.8, floatY - 1.8, 3.6, 3.6).fill({ color: 0xe2e8f0 });
      break;
    case 'hunting':
      // Crimson hunter mark
      g.moveTo(0, floatY - 2.3)
        .lineTo(2.2, floatY + 1.8)
        .lineTo(-2.2, floatY + 1.8)
        .closePath()
        .fill({ color: 0xf43f5e });
      break;
    case 'guarding':
      // Sky-blue guard shield
      g.roundRect(-2, floatY - 2.2, 4, 4.2, 1.2).fill({ color: 0x38bdf8 });
      break;
    case 'herding':
      // Warm amber livestock care icon
      g.circle(0, floatY, 2.1).fill({ color: 0xfacc15 });
      break;
    case 'fleeing':
      // Bright warning flash
      g.rect(-0.8, floatY - 2.4, 1.6, 3.2).fill({ color: 0xfde047 });
      g.circle(0, floatY + 1.8, 0.8).fill({ color: 0xfde047 });
      break;
    case 'sleeping':
      // Soft moonlight blue sleep dot
      g.circle(0, floatY, 2).fill({ color: 0x93c5fd });
      break;
    case 'warming':
      // Warm campfire ember dot
      g.circle(0, floatY, 2).fill({ color: 0xfb923c });
      break;
    case 'talking':
      // Social emerald speech dot
      g.circle(-1.2, floatY, 1).fill({ color: 0x4ade80 });
      g.circle(1.2, floatY, 1).fill({ color: 0x4ade80 });
      break;
  }
}

function ageScale(stage: AgeStage): number {
  switch (stage) {
    case 'baby':
      return 0.6;
    case 'child':
      return 0.8;
    case 'elder':
      return 0.95;
    case 'adult':
      return 1.0;
  }
}
