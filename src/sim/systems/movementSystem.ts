import type { Animal } from '../entities/animal';
import type { Facing, Npc } from '../entities/npc';
import type { WorldGrid } from '../world/grid';

/** Base movement speed in tiles per tick on standard grass (cost = 1.0). */
export const BASE_MOVE_SPEED_TILES_PER_TICK = 0.24;

/**
 * Advances NPCs along their current A* path, respecting dynamic tile costs,
 * life stage speed, horse stable mobility bonus, and Desire Path wear stamping.
 */
export function runMovementSystem(
  npcs: readonly Npc[],
  grid: WorldGrid,
  currentTick: number,
  animals: readonly Animal[] = []
): void {
  // Settlements that have tamed at least one horse in a pen/stable grant +25% mobility to hunters/guards/explorers
  const settlementsWithHorses = new Set<string>();
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i]!;
    if (a.alive && a.tamed && a.species === 'horse' && a.settlementId) {
      settlementsWithHorses.add(a.settlementId);
    }
  }

  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i]!;
    if (!npc.alive) continue;

    // Record previous coordinates for 60 FPS lerp interpolation in the renderer
    npc.prevX = npc.x;
    npc.prevY = npc.y;

    if (npc.path.length === 0) continue;

    const currentTileX = Math.round(npc.x);
    const currentTileY = Math.round(npc.y);
    const tileCost = grid.getMovementCost(currentTileX, currentTileY);
    const effectiveCost = Number.isFinite(tileCost) ? tileCost : 1.0;

    const stageSpeed =
      npc.ageStage === 'baby'
        ? 0.42
        : npc.ageStage === 'child'
          ? 0.86
          : npc.ageStage === 'elder'
            ? 0.72
            : 1.0;
    const fatigueFactor = npc.needs.energy < 20 ? 0.75 : 1.0;
    const activeAction = npc.activeTask?.action;
    const horseBonus =
      npc.ageStage === 'adult' &&
      settlementsWithHorses.has(npc.settlementId) &&
      (activeAction === 'hunt_animal' ||
        activeAction === 'guard_attack' ||
        activeAction === 'patrol_village' ||
        activeAction === 'tame_animal')
        ? 1.25
        : 1.0;
    const fleeSprint = activeAction === 'flee_predator' ? 1.25 : 1.0;

    let remainingMove =
      (BASE_MOVE_SPEED_TILES_PER_TICK / effectiveCost) *
      stageSpeed *
      fatigueFactor *
      horseBonus *
      fleeSprint;

    while (remainingMove > 0 && npc.path.length > 0) {
      const next = npc.path[0]!;
      const dx = next.x - npc.x;
      const dy = next.y - npc.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= 0.0001) {
        npc.path.shift();
        continue;
      }

      npc.facing = computeFacing(dx, dy, npc.facing);
      npc.activity = 'walking';

      if (dist <= remainingMove) {
        npc.x = next.x;
        npc.y = next.y;
        remainingMove -= dist;
        npc.path.shift();

        // Stamp Desire Path wear every time an NPC steps onto a tile!
        grid.addWear(next.x, next.y, currentTick, npc.ageStage === 'baby' ? 0.015 : undefined);
      } else {
        const ratio = remainingMove / dist;
        npc.x += dx * ratio;
        npc.y += dy * ratio;
        remainingMove = 0;
      }
    }
  }
}

function computeFacing(dx: number, dy: number, fallback: Facing): Facing {
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? 'e' : 'w';
  }
  return dy > 0 ? 's' : 'n';
}
