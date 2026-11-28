import type { DayPhase, Season } from './clock';

export type SimEventType =
  | 'WORLD_CREATED'
  | 'COUPLE_ARRIVED'
  | 'DAY_STARTED'
  | 'PHASE_CHANGED'
  | 'SEASON_CHANGED'
  | 'RESOURCE_REGENERATED'
  | 'STRUCTURE_BUILT'
  | 'STRUCTURE_UPGRADED'
  | 'CAMPFIRE_REFUELED'
  | 'CAMPFIRE_EXTINGUISHED'
  | 'FARM_HARVESTED'
  | 'TOOL_CRAFTED'
  | 'NPC_SOCIALIZED'
  | 'GOSSIP_SHARED'
  | 'COUPLE_FORMED'
  | 'COUPLE_SEPARATED'
  | 'NPC_BORN'
  | 'NPC_AGED_UP'
  | 'NPC_DIED'
  | 'SETTLEMENT_FOUNDED'
  | 'ANIMAL_TAMED'
  | 'ANIMAL_HUNTED'
  | 'PREDATOR_ATTACK'
  | 'PREDATOR_REPELLED';

export interface SimEvent {
  id: number;
  tick: number;
  day: number;
  type: SimEventType;
  message: string;
  payload?: Record<string, string | number | boolean>;
}

export type EventListener = (event: SimEvent) => void;

export class EventBus {
  private events: SimEvent[] = [];
  private nextId = 1;
  private readonly maxHistory: number;
  private listeners = new Set<EventListener>();

  constructor(maxHistory = 300) {
    this.maxHistory = maxHistory;
  }

  emit(
    tick: number,
    day: number,
    type: SimEventType,
    message: string,
    payload?: Record<string, string | number | boolean>
  ): SimEvent {
    const event: SimEvent = {
      id: this.nextId++,
      tick,
      day,
      type,
      message,
      payload,
    };

    this.events.push(event);
    if (this.events.length > this.maxHistory) {
      this.events.shift();
    }

    for (const listener of this.listeners) {
      listener(event);
    }

    return event;
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecent(limit = 50): readonly SimEvent[] {
    return this.events.slice(-limit);
  }

  serialize(): { nextId: number; events: SimEvent[] } {
    return {
      nextId: this.nextId,
      events: this.events.map((e) => ({ ...e, payload: e.payload ? { ...e.payload } : undefined })),
    };
  }

  static deserialize(data: { nextId: number; events: SimEvent[] }, maxHistory = 300): EventBus {
    const bus = new EventBus(maxHistory);
    bus.nextId = data.nextId;
    bus.events = data.events.slice(-maxHistory);
    return bus;
  }
}

export function formatPhaseLabel(phase: DayPhase): string {
  switch (phase) {
    case 'dawn':
      return 'Amanhecer';
    case 'day':
      return 'Dia';
    case 'dusk':
      return 'Entardecer';
    case 'night':
      return 'Noite';
  }
}

export function formatSeasonLabel(season: Season): string {
  switch (season) {
    case 'spring':
      return 'Primavera';
    case 'summer':
      return 'Verão';
    case 'autumn':
      return 'Outono';
    case 'winter':
      return 'Inverno';
  }
}
