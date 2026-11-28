/**
 * Staggered AI Decision Scheduler (3rd tier of the 3-frequency loop).
 *
 * Ensures NPCs do NOT evaluate Utility AI every tick:
 * - Immediate interrupts (critical hunger, freezing, finished current task) go to a priority queue.
 * - Periodic re-evaluations are staggered by entity id modulo `defaultIntervalTicks`.
 * - Each tick consumes at most `maxDecisionsPerTick` to prevent CPU spikes with 100+ NPCs.
 */

export interface SchedulerConfig {
  defaultIntervalTicks: number;
  maxDecisionsPerTick: number;
}

export const DEFAULT_SCHEDULER_CONFIG: SchedulerConfig = {
  defaultIntervalTicks: 20,
  maxDecisionsPerTick: 16,
};

export class DecisionScheduler {
  readonly config: SchedulerConfig;
  private immediateQueue: number[] = [];
  private immediateSet = new Set<number>();
  private lastTickEvaluatedCount = 0;

  constructor(config: Partial<SchedulerConfig> = {}) {
    this.config = { ...DEFAULT_SCHEDULER_CONFIG, ...config };
  }

  /**
   * Enqueues an entity for high-priority decision re-evaluation on the next tick.
   */
  requestImmediate(entityId: number): void {
    if (this.immediateSet.has(entityId)) return;
    this.immediateSet.add(entityId);
    this.immediateQueue.push(entityId);
  }

  /**
   * Returns true if an entity's periodic heartbeat falls on this tick.
   */
  isHeartbeatDue(entityId: number, currentTick: number): boolean {
    const interval = this.config.defaultIntervalTicks;
    return entityId % interval === currentTick % interval;
  }

  /**
   * Collects up to `maxDecisionsPerTick` entity IDs to evaluate on the current tick,
   * prioritizing urgent interrupts before periodic heartbeats.
   */
  collectDueEntities(allEntityIds: readonly number[], currentTick: number): number[] {
    const selected: number[] = [];
    const seen = new Set<number>();
    const budget = this.config.maxDecisionsPerTick;

    // 1. Drain urgent interrupts first
    while (this.immediateQueue.length > 0 && selected.length < budget) {
      const id = this.immediateQueue.shift()!;
      this.immediateSet.delete(id);
      if (!seen.has(id)) {
        seen.add(id);
        selected.push(id);
      }
    }

    // 2. Fill remaining budget with staggered periodic heartbeats
    for (let i = 0; i < allEntityIds.length && selected.length < budget; i++) {
      const id = allEntityIds[i]!;
      if (seen.has(id)) continue;
      if (this.isHeartbeatDue(id, currentTick)) {
        seen.add(id);
        selected.push(id);
      }
    }

    this.lastTickEvaluatedCount = selected.length;
    return selected;
  }

  getLastTickEvaluatedCount(): number {
    return this.lastTickEvaluatedCount;
  }

  getPendingInterruptCount(): number {
    return this.immediateQueue.length;
  }
}
