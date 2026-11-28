import { TICKS_PER_HOUR, type WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import type { WorldGrid } from '../world/grid';

const WEAR_DECAY_CHECK_INTERVAL = TICKS_PER_HOUR * 6;

export interface WorldSystemMetrics {
  regeneratedUnitsThisTick: number;
}

/**
 * Advances passive world processes:
 * - Natural resource regeneration (berries ripen faster in daylight, pause in winter)
 * - Slow regrowth of grass over abandoned desire paths
 */
export function runWorldSystem(
  grid: WorldGrid,
  clock: WorldClock,
  events: EventBus
): WorldSystemMetrics {
  const tick = clock.getTick();
  const season = clock.getSeason();
  const daylight = clock.getDaylight();

  let regeneratedUnitsThisTick = 0;

  // Growth multiplier: vibrant during day, slow at night, dormant in winter (Phase 3 ready)
  const seasonFactor = season === 'winter' ? 0 : season === 'autumn' ? 0.65 : 1.0;
  const growthStep = seasonFactor * (0.35 + daylight * 0.95);

  if (growthStep > 0) {
    for (let i = 0; i < grid.tiles.length; i++) {
      const tile = grid.tiles[i]!;
      const res = tile.resource;
      if (!res || res.regenIntervalTicks <= 0) continue;
      if (res.amount >= res.maxAmount) continue;

      res.regenProgress += growthStep;
      if (res.regenProgress >= res.regenIntervalTicks) {
        res.regenProgress -= res.regenIntervalTicks;
        res.amount = Math.min(res.maxAmount, res.amount + 1);
        grid.markResourceDirty(i);
        regeneratedUnitsThisTick++;
      }
    }
  }

  if (regeneratedUnitsThisTick > 0 && tick % (TICKS_PER_HOUR * 4) === 0) {
    events.emit(
      tick,
      clock.getDay(),
      'RESOURCE_REGENERATED',
      `A floresta floresceu (+${regeneratedUnitsThisTick} recursos regenerados).`,
      { count: regeneratedUnitsThisTick }
    );
  }

  // Periodic decay of unused trails
  if (tick > 0 && tick % WEAR_DECAY_CHECK_INTERVAL === 0) {
    grid.decayWear(tick);
  }

  return { regeneratedUnitsThisTick };
}
