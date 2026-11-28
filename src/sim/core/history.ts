import type { Season } from './clock';

export interface HistoryPoint {
  day: number;
  year: number;
  season: Season;
  population: number;
  totalEverBorn: number;
  deceasedCount: number;
  settlementsCount: number;
  maxGeneration: number;
  storedBerries: number;
  dwellingsCount: number;
}

export const MAX_HISTORY_POINTS = 240;

export function pushHistoryPoint(
  history: HistoryPoint[],
  point: HistoryPoint
): void {
  const last = history[history.length - 1];
  if (last && last.day === point.day) {
    history[history.length - 1] = point;
    return;
  }
  history.push(point);
  if (history.length > MAX_HISTORY_POINTS) {
    history.shift();
  }
}
