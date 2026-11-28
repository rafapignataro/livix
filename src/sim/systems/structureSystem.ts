import type { WorldClock } from '../core/clock';
import type { EventBus } from '../core/events';
import { isStructureLit, type Structure } from '../entities/structure';
import type { WorldGrid } from '../world/grid';

/** Fuel burned per tick (~43 fuel per full 24h day in mild seasons). */
export const CAMPFIRE_BURN_PER_TICK = 0.06;

/**
 * Updates active structures each tick:
 * - Burns campfire fuel (slightly faster in winter cold)
 * - Grows crops on farm plots during Spring/Summer/Autumn (faster on fertile soil; dormant in Winter)
 */
export function runStructureSystem(
  structures: readonly Structure[],
  grid: WorldGrid,
  clock: WorldClock,
  events: EventBus
): void {
  const season = clock.getSeason();
  const daylight = clock.getDaylight();

  const burnRate =
    season === 'winter' ? CAMPFIRE_BURN_PER_TICK * 1.2 : CAMPFIRE_BURN_PER_TICK;

  const cropSeasonFactor =
    season === 'winter'
      ? 0
      : season === 'summer'
        ? 1.35
        : season === 'spring'
          ? 1.15
          : 0.7;

  for (let i = 0; i < structures.length; i++) {
    const s = structures[i]!;

    if (s.kind === 'campfire') {
      const wasLit = isStructureLit(s);
      if (!wasLit) continue;

      s.fuel = Math.max(0, Math.round((s.fuel - burnRate) * 1000) / 1000);

      if (wasLit && !isStructureLit(s)) {
        events.emit(
          clock.getTick(),
          clock.getDay(),
          'CAMPFIRE_EXTINGUISHED',
          'A fogueira da clareira apagou por falta de lenha.',
          { structureId: s.id }
        );
      }
    } else if (s.kind === 'farm') {
      if (cropSeasonFactor <= 0) continue;
      if (s.cropYield >= s.maxCropYield) continue;

      const tile = grid.getTile(s.x, s.y);
      const fertilityBoost = tile?.terrain === 'fertile' ? 1.35 : 0.95;
      const lightBoost = 0.4 + daylight * 0.9;
      // Reaches 100% maturity in ~1.2–1.6 days on fertile soil in Spring/Summer
      s.cropProgress = Math.min(
        100,
        s.cropProgress + 0.14 * cropSeasonFactor * fertilityBoost * lightBoost
      );

      if (s.cropProgress >= 100) {
        s.cropYield = Math.min(s.maxCropYield, s.cropYield + 5);
        s.cropProgress = 100;
      }
    }
  }
}
