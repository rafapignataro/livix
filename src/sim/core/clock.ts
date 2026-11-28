export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export const TICKS_PER_SECOND = 10;
export const TICKS_PER_HOUR = 30;
export const HOURS_PER_DAY = 24;
export const TICKS_PER_DAY = TICKS_PER_HOUR * HOURS_PER_DAY; // 720 ticks = 72s at 1x, 7.2s at 10x
export const DAYS_PER_SEASON = 10; // 40 days per full year (~4.8 min at 10x to see all 4 seasons)
export const SEASONS_ORDER: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export interface SerializedClock {
  tick: number;
}

export class WorldClock {
  private tick: number;

  constructor(initialTick = 6 * TICKS_PER_HOUR) {
    // Starts at 06:00 (sunrise on Day 1) so the world opens in morning light
    this.tick = initialTick;
  }

  static deserialize(data: SerializedClock): WorldClock {
    return new WorldClock(data.tick);
  }

  serialize(): SerializedClock {
    return { tick: this.tick };
  }

  advance(ticks = 1): { crossedDay: boolean; previousPhase: DayPhase; currentPhase: DayPhase } {
    const prevDay = this.getDay();
    const previousPhase = this.getDayPhase();
    this.tick += ticks;
    const currentPhase = this.getDayPhase();
    return {
      crossedDay: this.getDay() !== prevDay,
      previousPhase,
      currentPhase,
    };
  }

  getTick(): number {
    return this.tick;
  }

  /** 1-indexed day counter. */
  getDay(): number {
    return Math.floor(this.tick / TICKS_PER_DAY) + 1;
  }

  /** 0..23 hour of the current day. */
  getHour(): number {
    const tickInDay = this.tick % TICKS_PER_DAY;
    return Math.floor(tickInDay / TICKS_PER_HOUR);
  }

  /** 0..59 minute of the current hour. */
  getMinute(): number {
    const tickInHour = this.tick % TICKS_PER_HOUR;
    return Math.floor((tickInHour / TICKS_PER_HOUR) * 60);
  }

  /** Continuous hour in [0, 24). */
  getExactHour(): number {
    return (this.tick % TICKS_PER_DAY) / TICKS_PER_HOUR;
  }

  /** Continuous progress through the day in [0, 1). */
  getDayProgress(): number {
    return (this.tick % TICKS_PER_DAY) / TICKS_PER_DAY;
  }

  getYear(): number {
    const totalSeasons = Math.floor((this.getDay() - 1) / DAYS_PER_SEASON);
    return Math.floor(totalSeasons / SEASONS_ORDER.length) + 1;
  }

  getSeason(): Season {
    const totalSeasons = Math.floor((this.getDay() - 1) / DAYS_PER_SEASON);
    return SEASONS_ORDER[totalSeasons % SEASONS_ORDER.length]!;
  }

  getDayOfSeason(): number {
    return ((this.getDay() - 1) % DAYS_PER_SEASON) + 1;
  }

  getDayPhase(): DayPhase {
    const h = this.getExactHour();
    if (h >= 5 && h < 7.5) return 'dawn';
    if (h >= 7.5 && h < 17.5) return 'day';
    if (h >= 17.5 && h < 20) return 'dusk';
    return 'night';
  }

  /**
   * Normalized daylight intensity in [0, 1].
   * 1.0 during midday, 0.0 during deep night, smooth ramp at dawn and dusk.
   */
  getDaylight(): number {
    const h = this.getExactHour();
    if (h >= 7.5 && h <= 17.5) return 1;
    if (h >= 20 || h <= 5) return 0;
    if (h > 5 && h < 7.5) {
      return smoothstep((h - 5) / 2.5);
    }
    return smoothstep((20 - h) / 2.5);
  }

  /**
   * Ambient temperature in Celsius.
   * Winter brings biting cold (-2°C night, +5°C day), testing village shelters and fuel.
   */
  getAmbientTemperature(): number {
    const seasonBase: Record<Season, number> = {
      spring: 18,
      summer: 25,
      autumn: 13,
      winter: 1,
    };
    const base = seasonBase[this.getSeason()];
    const daylight = this.getDaylight();
    const swing = this.getSeason() === 'winter' ? 7 : 9;
    return Math.round((base - 3.5 + daylight * swing) * 10) / 10;
  }

  formatTime(): string {
    const hh = String(this.getHour()).padStart(2, '0');
    const mm = String(this.getMinute()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

function smoothstep(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
}
