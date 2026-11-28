import { Application, Graphics } from 'pixi.js';
import {
  Simulation,
  TICKS_PER_SECOND,
  cloneNpc,
  getDominantProfession,
  type DayPhase,
  type HistoryPoint,
  type Npc,
  type NpcFamilySummary,
  type ProfessionKind,
  type Season,
  type SerializedSimulation,
  type SettlementSummary,
  type SimEvent,
  type Tile,
  type TileCoord,
  type WorldStats,
} from '../sim';
import { Camera } from './camera';
import { TILE_SIZE } from './constants';
import {
  createAnimalLayerVisuals,
  type AnimalLayerVisuals,
} from './factories/animalFactory';
import {
  createNpcLayerVisuals,
  type NpcLayerVisuals,
} from './factories/npcFactory';
import {
  createResourceLayerVisuals,
  type ResourceLayerVisuals,
} from './factories/resourceFactory';
import {
  createSettlementLayerVisuals,
  type SettlementLayerVisuals,
} from './factories/settlementFactory';
import {
  createStructureLayerVisuals,
  type StructureLayerVisuals,
} from './factories/structureFactory';
import {
  createTileLayerVisuals,
  type TileLayerVisuals,
} from './factories/tileFactory';
import { createWorldLayers, type WorldLayers } from './layers';

export type SimSpeed = 0 | 1 | 2 | 5 | 10;

export const LOCAL_SAVE_KEY = 'livix-save-v6';

export interface NpcRosterEntry {
  id: number;
  name: string;
  generation: number;
  ageStage: Npc['ageStage'];
  profession: ProfessionKind;
  hasTool: boolean;
  mood: number;
  settlementId: string;
  activity: Npc['activity'];
  hunger: number;
  energy: number;
  warmth: number;
}

export interface EngineUiSnapshot {
  stats: WorldStats;
  speed: SimSpeed;
  fps: number;
  zoom: number;
  selectedTile: Tile | null;
  selectedNpc: Npc | null;
  selectedNpcFamily: NpcFamilySummary | null;
  selectedNpcSettlementName: string | null;
  followingNpc: boolean;
  hasLocalSave: boolean;
  settlements: SettlementSummary[];
  professions: Record<ProfessionKind, number>;
  history: readonly HistoryPoint[];
  npcRoster: NpcRosterEntry[];
  recentEvents: readonly SimEvent[];
}

export interface WorldEngineCallbacks {
  onSnapshot?: (snapshot: EngineUiSnapshot) => void;
}

const FIXED_STEP_MS = 1000 / TICKS_PER_SECOND;
const MAX_FRAME_DELTA_MS = 100;
const MAX_SIM_BUDGET_MS_PER_FRAME = 12;
const UI_SYNC_INTERVAL_MS = 120;

/**
 * Coordinates the 3-frequency loop (Render 60 FPS + Fixed Sim Tick + Staggered AI)
 * while strictly keeping PixiJS rendering isolated from `src/sim/`.
 */
export class WorldEngine {
  private readonly host: HTMLElement;
  private readonly callbacks: WorldEngineCallbacks;

  private app: Application | null = null;
  private layers: WorldLayers | null = null;
  private camera: Camera | null = null;
  private tileVisuals: TileLayerVisuals | null = null;
  private resourceVisuals: ResourceLayerVisuals | null = null;
  private structureVisuals: StructureLayerVisuals | null = null;
  private npcVisuals: NpcLayerVisuals | null = null;
  private animalVisuals: AnimalLayerVisuals | null = null;
  private settlementVisuals: SettlementLayerVisuals | null = null;

  private hoverGraphic: Graphics | null = null;
  private selectionGraphic: Graphics | null = null;
  private lightingOverlay: Graphics | null = null;

  private simulation: Simulation;
  private speed: SimSpeed = 1;
  private accumulatorMs = 0;
  private elapsedSec = 0;
  private lastUiSyncMs = 0;
  private lastLightingKey = '';
  private selectedCoord: TileCoord | null = null;
  private selectedNpcId: number | null = null;
  private followingNpc = false;
  private destroyed = false;

  constructor(
    host: HTMLElement,
    initialSeed = 'livix-01',
    callbacks: WorldEngineCallbacks = {}
  ) {
    this.host = host;
    this.callbacks = callbacks;
    this.simulation = new Simulation({ seed: initialSeed });
  }

  async init(): Promise<void> {
    const app = new Application();
    await app.init({
      resizeTo: this.host,
      background: '#0d151c',
      antialias: false,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });

    if (this.destroyed) {
      app.destroy(true);
      return;
    }

    this.app = app;
    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    app.canvas.style.cursor = 'grab';
    this.host.appendChild(app.canvas);

    this.layers = createWorldLayers(app.stage);

    this.hoverGraphic = new Graphics();
    this.selectionGraphic = new Graphics();
    this.layers.vfxLayer.addChild(this.hoverGraphic, this.selectionGraphic);

    this.lightingOverlay = new Graphics();
    this.layers.lightingLayer.addChild(this.lightingOverlay);

    this.structureVisuals = createStructureLayerVisuals(
      this.layers.structureLayer,
      this.layers.vfxLayer
    );
    this.npcVisuals = createNpcLayerVisuals(this.layers.npcLayer);
    this.animalVisuals = createAnimalLayerVisuals(this.layers.npcLayer);
    this.settlementVisuals = createSettlementLayerVisuals(this.layers.vfxLayer);

    this.camera = new Camera(
      this.layers.worldRoot,
      app.canvas,
      this.simulation.grid.width,
      this.simulation.grid.height,
      {
        onHoverTile: (coord) => this.drawHoverBox(coord),
        onManualPan: () => {
          if (this.followingNpc) {
            this.followingNpc = false;
            this.emitSnapshot();
          }
        },
        onClickWorld: ({ tile, worldTileX, worldTileY }) => {
          const hitNpc = this.simulation.findNpcNear(worldTileX, worldTileY, 0.95);
          if (hitNpc) {
            this.selectedNpcId = hitNpc.id;
            this.selectedCoord = null;
            this.drawSelectionBox(null);
            this.emitSnapshot();
            return;
          }

          this.selectedNpcId = null;
          this.followingNpc = false;
          this.selectedCoord = tile;
          this.drawSelectionBox(tile);
          this.emitSnapshot();
        },
        onShiftDragTile: (coord) => {
          if (
            this.simulation.grid.addWear(
              coord.x,
              coord.y,
              this.simulation.clock.getTick(),
              0.18
            )
          ) {
            this.syncDirtyWorldVisuals();
          }
        },
      }
    );

    this.mountCurrentWorld();
    app.ticker.add(this.onFrame);
    this.emitSnapshot();
  }

  setSpeed(speed: SimSpeed): void {
    this.speed = speed;
    if (speed === 0) {
      this.accumulatorMs = 0;
    }
    this.emitSnapshot();
  }

  getSpeed(): SimSpeed {
    return this.speed;
  }

  regenerateWorld(seed: string): void {
    const cleanSeed = seed.trim() || `livix-${Math.floor(Math.random() * 9999)}`;
    this.replaceSimulation(new Simulation({ seed: cleanSeed }));
  }

  saveToLocalStorage(): { day: number; population: number } {
    const payload = JSON.stringify(this.simulation.serialize());
    window.localStorage.setItem(LOCAL_SAVE_KEY, payload);
    const stats = this.simulation.getStats();
    this.emitSnapshot();
    return { day: stats.day, population: stats.population };
  }

  loadFromLocalStorage(): { day: number; population: number } | null {
    const raw = window.localStorage.getItem(LOCAL_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedSimulation;
    const restored = Simulation.deserialize(parsed);
    this.replaceSimulation(restored);
    const stats = restored.getStats();
    return { day: stats.day, population: stats.population };
  }

  exportSaveJson(): string {
    return JSON.stringify(this.simulation.serialize(), null, 2);
  }

  importSaveJson(rawJson: string): { day: number; population: number } {
    const parsed = JSON.parse(rawJson) as SerializedSimulation;
    const restored = Simulation.deserialize(parsed);
    this.replaceSimulation(restored);
    const stats = restored.getStats();
    return { day: stats.day, population: stats.population };
  }

  centerOnSpawn(): void {
    if (!this.camera) return;
    this.followingNpc = false;
    const { x, y } = this.simulation.grid.recommendedSpawn;
    this.camera.centerOnTile(x, y, 1.9);
    this.emitSnapshot();
  }

  focusSettlement(settlementId: string): void {
    if (!this.camera) return;
    const target = this.simulation.settlements.find((s) => s.id === settlementId);
    if (!target) return;
    this.followingNpc = false;
    this.camera.centerOnTile(target.centerX, target.centerY, 1.85);
    this.emitSnapshot();
  }

  selectNpc(npcId: number | null, follow = true): void {
    this.selectedNpcId = npcId;
    this.selectedCoord = null;
    this.drawSelectionBox(null);

    if (npcId !== null) {
      const npc = this.simulation.getNpcById(npcId);
      this.followingNpc = Boolean(follow && npc && npc.alive);
      if (npc && this.camera) {
        this.camera.centerOnTile(npc.x, npc.y, Math.max(this.camera.getZoom(), 2.1));
      }
    } else {
      this.followingNpc = false;
    }
    this.emitSnapshot();
  }

  toggleFollowNpc(): void {
    if (this.selectedNpcId === null) return;
    this.followingNpc = !this.followingNpc;
    this.emitSnapshot();
  }

  clearSelection(): void {
    this.selectedCoord = null;
    this.selectedNpcId = null;
    this.followingNpc = false;
    this.drawSelectionBox(null);
    this.emitSnapshot();
  }

  getSimulation(): Simulation {
    return this.simulation;
  }

  destroy(): void {
    this.destroyed = true;
    if (this.app) {
      this.app.ticker.remove(this.onFrame);
    }
    this.camera?.destroy();
    this.camera = null;
    this.tileVisuals?.destroy();
    this.tileVisuals = null;
    this.resourceVisuals?.destroy();
    this.resourceVisuals = null;
    this.structureVisuals?.destroy();
    this.structureVisuals = null;
    this.npcVisuals?.destroy();
    this.npcVisuals = null;
    this.animalVisuals?.destroy();
    this.animalVisuals = null;
    this.settlementVisuals?.destroy();
    this.settlementVisuals = null;
    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }
  }

  private replaceSimulation(next: Simulation): void {
    this.simulation = next;
    this.accumulatorMs = 0;
    this.selectedCoord = null;
    this.selectedNpcId = null;
    this.followingNpc = false;
    this.drawSelectionBox(null);
    this.mountCurrentWorld();
    this.emitSnapshot();
  }

  private mountCurrentWorld(): void {
    if (!this.layers || !this.camera) return;

    this.tileVisuals?.destroy();
    this.resourceVisuals?.destroy();

    const grid = this.simulation.grid;
    this.tileVisuals = createTileLayerVisuals(grid);
    this.layers.groundLayer.addChild(this.tileVisuals.groundSprite);
    this.layers.pathLayer.addChild(this.tileVisuals.pathSprite);

    this.resourceVisuals = createResourceLayerVisuals(grid, this.layers.resourceLayer);

    this.camera.setWorldSize(grid.width, grid.height);
    this.camera.centerOnTile(grid.recommendedSpawn.x, grid.recommendedSpawn.y, 1.9);
    this.lastLightingKey = '';

    this.structureVisuals?.sync(
      this.simulation.structures,
      this.simulation.clock.getDaylight(),
      this.simulation.clock.getSeason(),
      this.elapsedSec
    );
    this.npcVisuals?.sync(this.simulation.npcs, 1, this.selectedNpcId, this.elapsedSec);
    this.animalVisuals?.sync(
      this.simulation.animals,
      1,
      this.simulation.clock.getDaylight(),
      this.elapsedSec
    );
    this.settlementVisuals?.sync(this.simulation.getSettlementSummaries());
    this.updateLightingOverlay();
  }

  private onFrame = (): void => {
    if (!this.app || !this.camera) return;

    const rawDeltaMs = this.app.ticker.deltaMS;
    const clampedDeltaMs = Math.min(rawDeltaMs, MAX_FRAME_DELTA_MS);
    const deltaSeconds = clampedDeltaMs / 1000;
    this.elapsedSec += deltaSeconds;

    this.camera.update(deltaSeconds);

    if (this.speed > 0) {
      this.accumulatorMs += clampedDeltaMs * this.speed;
      const startTime = performance.now();

      while (this.accumulatorMs >= FIXED_STEP_MS) {
        this.simulation.step();
        this.accumulatorMs -= FIXED_STEP_MS;

        if (performance.now() - startTime >= MAX_SIM_BUDGET_MS_PER_FRAME) {
          this.accumulatorMs = Math.min(this.accumulatorMs, FIXED_STEP_MS * 2);
          break;
        }
      }
    }

    const interpAlpha =
      this.speed === 0 ? 1 : Math.min(1, this.accumulatorMs / FIXED_STEP_MS);

    this.syncDirtyWorldVisuals();
    this.structureVisuals?.sync(
      this.simulation.structures,
      this.simulation.clock.getDaylight(),
      this.simulation.clock.getSeason(),
      this.elapsedSec
    );
    this.npcVisuals?.sync(
      this.simulation.npcs,
      interpAlpha,
      this.selectedNpcId,
      this.elapsedSec
    );
    this.animalVisuals?.sync(
      this.simulation.animals,
      interpAlpha,
      this.simulation.clock.getDaylight(),
      this.elapsedSec
    );

    if (this.followingNpc && this.selectedNpcId !== null) {
      const target = this.simulation.getNpcById(this.selectedNpcId);
      if (target && target.alive) {
        const fx = target.prevX + (target.x - target.prevX) * interpAlpha;
        const fy = target.prevY + (target.y - target.prevY) * interpAlpha;
        this.camera.followWorldTile(fx, fy, deltaSeconds);
      }
    }

    this.updateLightingOverlay();

    const now = performance.now();
    if (now - this.lastUiSyncMs >= UI_SYNC_INTERVAL_MS) {
      this.lastUiSyncMs = now;
      this.settlementVisuals?.sync(this.simulation.getSettlementSummaries());
      this.emitSnapshot();
    }
  };

  private syncDirtyWorldVisuals(): void {
    const grid = this.simulation.grid;
    if (this.tileVisuals) {
      const dirtyWear = grid.consumeDirtyWearTiles();
      if (dirtyWear.length > 0) {
        this.tileVisuals.updateWearTiles(grid, dirtyWear);
      }
    }
    if (this.resourceVisuals) {
      const dirtyResources = grid.consumeDirtyResourceTiles();
      if (dirtyResources.length > 0) {
        this.resourceVisuals.syncDirtyTiles(grid, dirtyResources);
      }
    }
  }

  private updateLightingOverlay(): void {
    if (!this.app || !this.lightingOverlay) return;

    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const daylight = this.simulation.clock.getDaylight();
    const phase = this.simulation.clock.getDayPhase();
    const season = this.simulation.clock.getSeason();

    const quantizedLight = Math.round(daylight * 40) / 40;
    const key = `${w}x${h}:${season}:${phase}:${quantizedLight}`;
    if (key === this.lastLightingKey) return;
    this.lastLightingKey = key;

    const { color, alpha } = computeLightingTint(phase, daylight, season);
    this.lightingOverlay.clear();
    if (alpha > 0.005) {
      this.lightingOverlay.rect(0, 0, w, h).fill({ color, alpha });
    }
  }

  private drawHoverBox(coord: TileCoord | null): void {
    if (!this.hoverGraphic) return;
    this.hoverGraphic.clear();
    if (!coord) return;
    this.hoverGraphic
      .rect(coord.x * TILE_SIZE, coord.y * TILE_SIZE, TILE_SIZE, TILE_SIZE)
      .stroke({ width: 1, color: 0xffffff, alpha: 0.55 });
  }

  private drawSelectionBox(coord: TileCoord | null): void {
    if (!this.selectionGraphic) return;
    this.selectionGraphic.clear();
    if (!coord) return;
    this.selectionGraphic
      .rect(coord.x * TILE_SIZE, coord.y * TILE_SIZE, TILE_SIZE, TILE_SIZE)
      .stroke({ width: 1.5, color: 0xfef08a, alpha: 0.95 });
  }

  private emitSnapshot(): void {
    if (!this.callbacks.onSnapshot) return;

    const selectedTile = this.selectedCoord
      ? this.simulation.getTile(this.selectedCoord.x, this.selectedCoord.y)
      : null;

    const selectedNpc =
      this.selectedNpcId !== null
        ? this.simulation.getNpcById(this.selectedNpcId)
        : null;

    const selectedNpcFamily =
      this.selectedNpcId !== null
        ? this.simulation.getFamilySummary(this.selectedNpcId)
        : null;

    const selectedNpcSettlementName = selectedNpc
      ? this.simulation.getSettlementName(selectedNpc.settlementId)
      : null;

    const npcRoster: NpcRosterEntry[] = this.simulation.npcs
      .filter((n) => n.alive)
      .map((n) => ({
        id: n.id,
        name: n.name,
        generation: n.generation,
        ageStage: n.ageStage,
        profession: getDominantProfession(n),
        hasTool: n.inventory.hasTool,
        mood: n.mood,
        settlementId: n.settlementId,
        activity: n.activity,
        hunger: Math.round(n.needs.hunger),
        energy: Math.round(n.needs.energy),
        warmth: Math.round(n.needs.warmth),
      }));

    let hasLocalSave = false;
    try {
      hasLocalSave = window.localStorage.getItem(LOCAL_SAVE_KEY) !== null;
    } catch {
      hasLocalSave = false;
    }

    this.callbacks.onSnapshot({
      stats: this.simulation.getStats(),
      speed: this.speed,
      fps: this.app ? Math.round(this.app.ticker.FPS) : 0,
      zoom: this.camera ? Math.round(this.camera.getZoom() * 100) / 100 : 1,
      selectedTile: selectedTile
        ? {
            ...selectedTile,
            resource: selectedTile.resource ? { ...selectedTile.resource } : null,
          }
        : null,
      selectedNpc: selectedNpc ? cloneNpc(selectedNpc) : null,
      selectedNpcFamily,
      selectedNpcSettlementName,
      followingNpc: this.followingNpc,
      hasLocalSave,
      settlements: this.simulation.getSettlementSummaries(),
      professions: this.simulation.getProfessionBreakdown(),
      history: this.simulation.history,
      npcRoster,
      recentEvents: this.simulation.events.getRecent(50),
    });
  }
}

function computeLightingTint(
  phase: DayPhase,
  daylight: number,
  season: Season
): { color: number; alpha: number } {
  const darkness = 1 - daylight;

  if (phase === 'day' || darkness <= 0.01) {
    if (season === 'winter') {
      return { color: 0xbfe0ff, alpha: 0.14 };
    }
    if (season === 'autumn') {
      return { color: 0xd97706, alpha: 0.07 };
    }
    return { color: 0x000000, alpha: 0 };
  }

  if (phase === 'dawn') {
    const warmth = Math.sin(daylight * Math.PI);
    if (daylight > 0.35) {
      return {
        color: season === 'winter' ? 0x93c5fd : 0xe68a4c,
        alpha: warmth * 0.17,
      };
    }
    return { color: 0x162244, alpha: darkness * 0.44 };
  }

  if (phase === 'dusk') {
    const warmth = Math.sin(daylight * Math.PI);
    if (daylight > 0.4) {
      return {
        color: season === 'winter' ? 0x60a5fa : 0xd46d3b,
        alpha: warmth * 0.2,
      };
    }
    return { color: 0x121d3b, alpha: darkness * 0.48 };
  }

  return {
    color: season === 'winter' ? 0x0a1c3a : 0x0b1530,
    alpha: season === 'winter' ? 0.52 : 0.48,
  };
}
