import { DecisionScheduler } from './ai/scheduler';
import {
  TICKS_PER_SECOND,
  WorldClock,
  type DayPhase,
  type Season,
  type SerializedClock,
} from './core/clock';
import {
  EventBus,
  formatPhaseLabel,
  formatSeasonLabel,
  type SimEvent,
} from './core/events';
import { pushHistoryPoint, type HistoryPoint } from './core/history';
import { PRNG } from './core/prng';
import {
  cloneAnimal,
  spawnInitialFauna,
  type Animal,
} from './entities/animal';
import {
  cloneNpc,
  createFounderCouple,
  getDominantProfession,
  type Npc,
  type ProfessionKind,
} from './entities/npc';
import {
  RelationshipGraph,
  type SerializedRelationships,
} from './entities/relationships';
import {
  cloneSettlement,
  createSettlement,
  generateSettlementName,
  type Settlement,
} from './entities/settlement';
import {
  cloneStructure,
  isStructureLit,
  type Structure,
} from './entities/structure';
import { runActionSystem } from './systems/actionSystem';
import { runAnimalSystem } from './systems/animalSystem';
import { runLifeCycleSystem } from './systems/lifeCycleSystem';
import { runMovementSystem } from './systems/movementSystem';
import { runNeedsSystem } from './systems/needsSystem';
import { runReproductionSystem } from './systems/reproductionSystem';
import { runSettlementSystem } from './systems/settlementSystem';
import { runStructureSystem } from './systems/structureSystem';
import { runWorldSystem } from './systems/worldSystem';
import {
  DEFAULT_WORLD_HEIGHT,
  DEFAULT_WORLD_WIDTH,
  generateWorld,
} from './world/generator';
import { WorldGrid, type SerializedGrid } from './world/grid';
import type { Tile, TileCoord, WorldConfig } from './world/types';

export const SIMULATION_SAVE_VERSION = 6;

export interface WorldStats {
  tick: number;
  day: number;
  year: number;
  season: Season;
  dayOfSeason: number;
  timeFormatted: string;
  dayPhase: DayPhase;
  daylight: number;
  ambientTemperature: number;
  population: number;
  totalEverBorn: number;
  deceasedCount: number;
  maxGeneration: number;
  settlementsCount: number;
  litCampfires: number;
  hutsCount: number;
  housesCount: number;
  farmsCount: number;
  pensCount: number;
  workshopsCount: number;
  toolsAvailable: number;
  equippedTools: number;
  stockpilesCount: number;
  storedBerries: number;
  storedWood: number;
  wildAnimalsCount: number;
  tamedAnimalsCount: number;
  wolvesCount: number;
  totalStructures: number;
  totalTrees: number;
  totalBerryBushes: number;
  totalBerries: number;
  wornTiles: number;
  seed: string;
}

export interface SettlementSummary {
  id: string;
  name: string;
  centerX: number;
  centerY: number;
  foundedDay: number;
  population: number;
  homesCount: number;
  farmsCount: number;
  pensCount: number;
  colorIndex: number;
}

export interface FamilyMemberRef {
  id: number;
  name: string;
  alive: boolean;
  generation: number;
  ageStage: Npc['ageStage'];
}

export interface NpcFamilySummary {
  parents: FamilyMemberRef[];
  partner: FamilyMemberRef | null;
  exPartners: FamilyMemberRef[];
  children: FamilyMemberRef[];
  topRelations: Array<{
    npcId: number;
    name: string;
    affinity: number;
    alive: boolean;
  }>;
}

export interface SerializedSimulation {
  version: number;
  config: WorldConfig;
  prngState: number;
  clock: SerializedClock;
  grid: SerializedGrid;
  npcs: Npc[];
  animals: Animal[];
  structures: Structure[];
  settlements: Settlement[];
  relationships: SerializedRelationships;
  history: HistoryPoint[];
  nextNpcId: number;
  nextAnimalId: number;
  structureSeq: number;
  settlementSeq: number;
  events: { nextId: number; events: SimEvent[] };
}

/**
 * Pure TypeScript simulation facade.
 * Zero dependencies on DOM, React, or PixiJS — can run headless in Node/Vitest or a Web Worker.
 */
export class Simulation {
  readonly config: WorldConfig;
  readonly prng: PRNG;
  readonly clock: WorldClock;
  readonly events: EventBus;
  readonly grid: WorldGrid;
  readonly scheduler: DecisionScheduler;
  readonly npcs: Npc[];
  readonly animals: Animal[];
  readonly structures: Structure[];
  readonly settlements: Settlement[];
  readonly relationships: RelationshipGraph;
  readonly history: HistoryPoint[];

  private nextNpcId = 3;
  private nextAnimalId = 1;
  private structureSeq = 1;
  private settlementSeq = 2;
  private lastSeason: Season;

  constructor(config?: Partial<WorldConfig>) {
    this.config = {
      width: config?.width ?? DEFAULT_WORLD_WIDTH,
      height: config?.height ?? DEFAULT_WORLD_HEIGHT,
      seed: config?.seed ?? 'livix-01',
    };

    this.prng = new PRNG(this.config.seed);
    this.clock = new WorldClock();
    this.events = new EventBus(500);
    this.grid = generateWorld(this.config, this.prng);
    this.scheduler = new DecisionScheduler({
      defaultIntervalTicks: 20,
      maxDecisionsPerTick: 24,
    });
    this.structures = [];
    this.relationships = new RelationshipGraph();
    this.history = [];
    this.lastSeason = this.clock.getSeason();

    const nameRng = this.prng.fork('settlements');
    const firstName = generateSettlementName([], nameRng);
    this.settlements = [
      createSettlement({
        id: 'settlement-1',
        name: firstName,
        centerX: this.grid.recommendedSpawn.x,
        centerY: this.grid.recommendedSpawn.y,
        foundedDay: 1,
        founderIds: [1, 2],
        colorIndex: 0,
      }),
    ];

    const founderRng = this.prng.fork('founders');
    this.npcs = createFounderCouple(founderRng, (offsetX, offsetY) =>
      this.findWalkableNearSpawn(offsetX, offsetY)
    );

    const faunaRng = this.prng.fork('fauna');
    this.animals = spawnInitialFauna(this.grid, faunaRng, () => this.nextAnimalId++);

    if (this.npcs.length >= 2) {
      this.relationships.setAffinity(this.npcs[0]!.id, this.npcs[1]!.id, 78);
    }

    for (const npc of this.npcs) {
      this.scheduler.requestImmediate(npc.id);
    }

    this.events.emit(
      this.clock.getTick(),
      this.clock.getDay(),
      'WORLD_CREATED',
      `Mundo gerado (${this.config.width}×${this.config.height}) com seed "${this.config.seed}" e ${this.animals.length} animais.`,
      { seed: this.config.seed }
    );

    if (this.npcs.length >= 2) {
      this.events.emit(
        this.clock.getTick(),
        this.clock.getDay(),
        'COUPLE_ARRIVED',
        `${this.npcs[0]!.name} e ${this.npcs[1]!.name} fundaram ${firstName} na clareira inicial.`
      );
    }

    this.recordDailyHistory();
  }

  private static createEmptyForDeserialize(data: SerializedSimulation): Simulation {
    const sim = Object.create(Simulation.prototype) as Simulation;
    (sim as { config: WorldConfig }).config = { ...data.config };
    (sim as { prng: PRNG }).prng = PRNG.fromState(data.prngState);
    (sim as { clock: WorldClock }).clock = WorldClock.deserialize(data.clock);
    (sim as { events: EventBus }).events = EventBus.deserialize(data.events, 500);
    (sim as { grid: WorldGrid }).grid = WorldGrid.deserialize(data.grid);
    (sim as { scheduler: DecisionScheduler }).scheduler = new DecisionScheduler({
      defaultIntervalTicks: 20,
      maxDecisionsPerTick: 24,
    });
    (sim as { npcs: Npc[] }).npcs = data.npcs.map((n) =>
      cloneNpc({
        ...n,
        exPartnerIds: n.exPartnerIds ?? [],
        skills: {
          foraging: n.skills.foraging ?? 0,
          woodcutting: n.skills.woodcutting ?? 0,
          building: n.skills.building ?? 0,
          farming: n.skills.farming ?? 0,
          stewardship: n.skills.stewardship ?? 0,
          hunting: n.skills.hunting ?? 0,
          guarding: n.skills.guarding ?? 0,
          herding: n.skills.herding ?? 0,
        },
      })
    );
    (sim as { animals: Animal[] }).animals = (data.animals ?? []).map(cloneAnimal);
    (sim as { structures: Structure[] }).structures = data.structures.map(cloneStructure);
    (sim as { settlements: Settlement[] }).settlements =
      data.settlements.map(cloneSettlement);
    (sim as { relationships: RelationshipGraph }).relationships =
      RelationshipGraph.deserialize(data.relationships);
    (sim as { history: HistoryPoint[] }).history = data.history.map((h) => ({ ...h }));
    (sim as unknown as { nextNpcId: number }).nextNpcId = data.nextNpcId;
    (sim as unknown as { nextAnimalId: number }).nextAnimalId = data.nextAnimalId ?? 1;
    (sim as unknown as { structureSeq: number }).structureSeq = data.structureSeq;
    (sim as unknown as { settlementSeq: number }).settlementSeq = data.settlementSeq;
    (sim as unknown as { lastSeason: Season }).lastSeason = sim.clock.getSeason();
    return sim;
  }

  static deserialize(data: SerializedSimulation): Simulation {
    if (!data || data.version !== SIMULATION_SAVE_VERSION) {
      throw new Error(
        `Versão de save incompatível (${data?.version ?? 'desconhecida'}; esperado v${SIMULATION_SAVE_VERSION}).`
      );
    }
    return Simulation.createEmptyForDeserialize(data);
  }

  serialize(): SerializedSimulation {
    return {
      version: SIMULATION_SAVE_VERSION,
      config: { ...this.config },
      prngState: this.prng.getState(),
      clock: this.clock.serialize(),
      grid: this.grid.serialize(),
      npcs: this.npcs.map(cloneNpc),
      animals: this.animals.map(cloneAnimal),
      structures: this.structures.map(cloneStructure),
      settlements: this.settlements.map(cloneSettlement),
      relationships: this.relationships.serialize(),
      history: this.history.map((h) => ({ ...h })),
      nextNpcId: this.nextNpcId,
      nextAnimalId: this.nextAnimalId,
      structureSeq: this.structureSeq,
      settlementSeq: this.settlementSeq,
      events: this.events.serialize(),
    };
  }

  step(): void {
    const transition = this.clock.advance(1);
    const tick = this.clock.getTick();
    const day = this.clock.getDay();

    if (transition.crossedDay) {
      this.events.emit(tick, day, 'DAY_STARTED', `Início do Dia ${day}.`);
      this.recordDailyHistory();
    }

    if (transition.previousPhase !== transition.currentPhase) {
      this.events.emit(
        tick,
        day,
        'PHASE_CHANGED',
        `O mundo entrou no período: ${formatPhaseLabel(transition.currentPhase)}.`,
        { phase: transition.currentPhase }
      );
    }

    const season = this.clock.getSeason();
    if (season !== this.lastSeason) {
      this.lastSeason = season;
      this.events.emit(
        tick,
        day,
        'SEASON_CHANGED',
        `Nova estação: ${formatSeasonLabel(season)} (Ano ${this.clock.getYear()}).`,
        { season }
      );
    }

    // 1. Passive world systems (resource regen, desire-path decay)
    runWorldSystem(this.grid, this.clock, this.events);

    // 2. Active structures (campfire fuel burn, farm crop growth)
    runStructureSystem(this.structures, this.grid, this.clock, this.events);

    // 3. Fauna & Ecosystem (wild herds, pen production, nocturnal wolves)
    runAnimalSystem({
      animals: this.animals,
      npcs: this.npcs,
      structures: this.structures,
      settlements: this.settlements,
      grid: this.grid,
      clock: this.clock,
      events: this.events,
      prng: this.prng,
      scheduler: this.scheduler,
      nextAnimalId: () => this.nextAnimalId++,
      nextStructureSeq: () => this.structureSeq++,
    });

    // 4. Biology: aging, baby care, health, grief memories & mortality
    runLifeCycleSystem({
      npcs: this.npcs,
      structures: this.structures,
      grid: this.grid,
      clock: this.clock,
      events: this.events,
      prng: this.prng,
      crossedDay: transition.crossedDay,
      nextStructureSeq: () => this.structureSeq++,
    });

    // 5. Housing assignment, couple cohesion/separation & self-regulated births
    runReproductionSystem({
      npcs: this.npcs,
      structures: this.structures,
      settlements: this.settlements,
      relationships: this.relationships,
      grid: this.grid,
      clock: this.clock,
      events: this.events,
      prng: this.prng,
      scheduler: this.scheduler,
      nextNpcId: () => this.nextNpcId++,
    });

    // 6. Schism & territorial expansion (founding new settlements)
    runSettlementSystem({
      npcs: this.npcs,
      structures: this.structures,
      settlements: this.settlements,
      relationships: this.relationships,
      grid: this.grid,
      clock: this.clock,
      events: this.events,
      prng: this.prng,
      scheduler: this.scheduler,
      nextSettlementSeq: () => this.settlementSeq++,
      nextStructureSeq: () => this.structureSeq++,
    });

    // 7. NPC vital needs, trauma memories, mood & critical interrupts
    runNeedsSystem(this.npcs, this.structures, this.clock, this.scheduler);

    // 8. Movement along A* paths + horse mobility bonus + Desire Path wear stamping
    runMovementSystem(this.npcs, this.grid, tick, this.animals);

    // 9. Staggered Utility AI, hunting/guarding/herding, mental map, gossip & tasks
    runActionSystem({
      npcs: this.npcs,
      animals: this.animals,
      structures: this.structures,
      settlements: this.settlements,
      relationships: this.relationships,
      grid: this.grid,
      clock: this.clock,
      events: this.events,
      prng: this.prng,
      scheduler: this.scheduler,
      nextStructureSeq: () => this.structureSeq++,
    });
  }

  getTile(x: number, y: number): Tile | null {
    return this.grid.getTile(x, y);
  }

  getNpcById(id: number): Npc | null {
    return this.npcs.find((n) => n.id === id) ?? null;
  }

  getSettlementName(settlementId: string): string {
    return (
      this.settlements.find((s) => s.id === settlementId)?.name ?? 'Sem vila'
    );
  }

  getSettlementSummaries(): SettlementSummary[] {
    return this.settlements.map((s) => {
      const pop = this.npcs.filter(
        (n) => n.alive && n.settlementId === s.id
      ).length;
      const homesCount = this.structures.filter(
        (st) => st.settlementId === s.id && (st.kind === 'hut' || st.kind === 'house')
      ).length;
      const farmsCount = this.structures.filter(
        (st) => st.settlementId === s.id && st.kind === 'farm'
      ).length;
      const pensCount = this.structures.filter(
        (st) => st.settlementId === s.id && st.kind === 'pen'
      ).length;
      return {
        id: s.id,
        name: s.name,
        centerX: s.centerX,
        centerY: s.centerY,
        foundedDay: s.foundedDay,
        population: pop,
        homesCount,
        farmsCount,
        pensCount,
        colorIndex: s.colorIndex,
      };
    });
  }

  getProfessionBreakdown(): Record<ProfessionKind, number> {
    const counts: Record<ProfessionKind, number> = {
      gatherer: 0,
      woodcutter: 0,
      builder: 0,
      farmer: 0,
      steward: 0,
      hunter: 0,
      guard: 0,
      herder: 0,
      none: 0,
    };
    for (const npc of this.npcs) {
      if (!npc.alive) continue;
      counts[getDominantProfession(npc)]++;
    }
    return counts;
  }

  getFamilySummary(npcId: number): NpcFamilySummary | null {
    const npc = this.getNpcById(npcId);
    if (!npc) return null;

    const toRef = (id: number): FamilyMemberRef | null => {
      const m = this.getNpcById(id);
      if (!m) return null;
      return {
        id: m.id,
        name: m.name,
        alive: m.alive,
        generation: m.generation,
        ageStage: m.ageStage,
      };
    };

    const parents = npc.parentIds
      .map(toRef)
      .filter((r): r is FamilyMemberRef => r !== null);
    const partner = npc.partnerId !== null ? toRef(npc.partnerId) : null;
    const exPartners = npc.exPartnerIds
      .map(toRef)
      .filter((r): r is FamilyMemberRef => r !== null);
    const children = npc.childrenIds
      .map(toRef)
      .filter((r): r is FamilyMemberRef => r !== null);

    return {
      parents,
      partner,
      exPartners,
      children,
      topRelations: this.relationships.getTopRelations(npcId, this.npcs, 5),
    };
  }

  findNpcNear(worldTileX: number, worldTileY: number, radiusTiles = 0.9): Npc | null {
    let best: Npc | null = null;
    let bestDist = radiusTiles;

    for (const npc of this.npcs) {
      if (!npc.alive) continue;
      const dist = Math.hypot(npc.x + 0.5 - worldTileX, npc.y + 0.5 - worldTileY);
      if (dist <= bestDist) {
        bestDist = dist;
        best = npc;
      }
    }
    return best;
  }

  getTicksPerSecond(): number {
    return TICKS_PER_SECOND;
  }

  getStats(): WorldStats {
    let totalTrees = 0;
    let totalBerryBushes = 0;
    let totalBerries = 0;
    let wornTiles = 0;

    for (let i = 0; i < this.grid.tiles.length; i++) {
      const tile = this.grid.tiles[i]!;
      if (tile.wear >= 0.25) wornTiles++;
      if (!tile.resource) continue;
      if (tile.resource.type === 'tree' && tile.resource.amount > 0) {
        totalTrees++;
      } else if (tile.resource.type === 'berry_bush') {
        totalBerryBushes++;
        totalBerries += tile.resource.amount;
      }
    }

    let population = 0;
    let deceasedCount = 0;
    let maxGeneration = 1;
    let equippedTools = 0;
    for (const npc of this.npcs) {
      if (npc.alive) {
        population++;
        if (npc.inventory.hasTool) equippedTools++;
      } else {
        deceasedCount++;
      }
      if (npc.generation > maxGeneration) maxGeneration = npc.generation;
    }

    let wildAnimalsCount = 0;
    let tamedAnimalsCount = 0;
    let wolvesCount = 0;
    for (const animal of this.animals) {
      if (!animal.alive) continue;
      if (animal.category === 'predator') wolvesCount++;
      else if (animal.tamed) tamedAnimalsCount++;
      else wildAnimalsCount++;
    }

    let litCampfires = 0;
    let hutsCount = 0;
    let housesCount = 0;
    let farmsCount = 0;
    let pensCount = 0;
    let workshopsCount = 0;
    let toolsAvailable = 0;
    let stockpilesCount = 0;
    let storedBerries = 0;
    let storedWood = 0;

    for (const s of this.structures) {
      if (s.kind === 'campfire' && isStructureLit(s)) litCampfires++;
      else if (s.kind === 'hut') hutsCount++;
      else if (s.kind === 'house') housesCount++;
      else if (s.kind === 'farm') farmsCount++;
      else if (s.kind === 'pen') pensCount++;
      else if (s.kind === 'workshop') {
        workshopsCount++;
        toolsAvailable += s.toolsStock;
      } else if (s.kind === 'stockpile') {
        stockpilesCount++;
        storedBerries += s.storedBerries;
        storedWood += s.storedWood;
      }
    }

    return {
      tick: this.clock.getTick(),
      day: this.clock.getDay(),
      year: this.clock.getYear(),
      season: this.clock.getSeason(),
      dayOfSeason: this.clock.getDayOfSeason(),
      timeFormatted: this.clock.formatTime(),
      dayPhase: this.clock.getDayPhase(),
      daylight: this.clock.getDaylight(),
      ambientTemperature: this.clock.getAmbientTemperature(),
      population,
      totalEverBorn: this.npcs.length,
      deceasedCount,
      maxGeneration,
      settlementsCount: this.settlements.length,
      litCampfires,
      hutsCount,
      housesCount,
      farmsCount,
      pensCount,
      workshopsCount,
      toolsAvailable,
      equippedTools,
      stockpilesCount,
      storedBerries,
      storedWood,
      wildAnimalsCount,
      tamedAnimalsCount,
      wolvesCount,
      totalStructures: this.structures.length,
      totalTrees,
      totalBerryBushes,
      totalBerries,
      wornTiles,
      seed: this.config.seed,
    };
  }

  private recordDailyHistory(): void {
    const st = this.getStats();
    pushHistoryPoint(this.history, {
      day: st.day,
      year: st.year,
      season: st.season,
      population: st.population,
      totalEverBorn: st.totalEverBorn,
      deceasedCount: st.deceasedCount,
      settlementsCount: st.settlementsCount,
      maxGeneration: st.maxGeneration,
      storedBerries: st.storedBerries,
      dwellingsCount: st.hutsCount + st.housesCount,
    });
  }

  private findWalkableNearSpawn(offsetX: number, offsetY: number): TileCoord {
    const base = this.grid.recommendedSpawn;
    const targetX = base.x + offsetX;
    const targetY = base.y + offsetY;
    if (this.grid.isWalkable(targetX, targetY)) {
      return { x: targetX, y: targetY };
    }
    for (let r = 1; r <= 5; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = base.x + dx;
          const y = base.y + dy;
          if (this.grid.isWalkable(x, y)) return { x, y };
        }
      }
    }
    return { ...base };
  }
}
