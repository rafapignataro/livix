import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_SEASON,
  DecisionScheduler,
  PRNG,
  Simulation,
  TICKS_PER_DAY,
  TICKS_PER_HOUR,
  WorldGrid,
  findPath,
  getDominantProfession,
  type Tile,
} from '../index';

describe('Livix Simulation Core — Phases 0 to 4 (Headless)', () => {
  it('generates identical worlds and NPC evolution deterministically from the same seed', () => {
    const simA = new Simulation({ width: 48, height: 48, seed: 'seed-deterministica' });
    const simB = new Simulation({ width: 48, height: 48, seed: 'seed-deterministica' });

    expect(simA.npcs.length).toBe(2);
    expect(simA.settlements.length).toBe(1);
    expect(simA.grid.recommendedSpawn).toEqual(simB.grid.recommendedSpawn);
    expect(simA.getStats()).toEqual(simB.getStats());

    for (let i = 0; i < 300; i++) {
      simA.step();
      simB.step();
    }

    expect(simA.getStats()).toEqual(simB.getStats());
    expect(simA.npcs).toEqual(simB.npcs);
    expect(simA.structures).toEqual(simB.structures);
    expect(simA.settlements).toEqual(simB.settlements);
  });

  it('generates distinct worlds for different seeds', () => {
    const simA = new Simulation({ width: 48, height: 48, seed: 'mundo-alfa' });
    const simB = new Simulation({ width: 48, height: 48, seed: 'mundo-beta' });

    const diffs = simA.grid.tiles.filter(
      (tile, idx) => tile.terrain !== simB.grid.tiles[idx]!.terrain
    ).length;

    expect(diffs).toBeGreaterThan(100);
  });

  it('cycles through all 4 seasons and day/night phases with valid temperatures', () => {
    const sim = new Simulation({ width: 32, height: 32, seed: 'clock-test' });
    const seenPhases = new Set<string>();
    const seenSeasons = new Set<string>();
    let winterMinTemp = 100;
    let summerMaxTemp = -100;

    const ticksPerYear = TICKS_PER_DAY * DAYS_PER_SEASON * 4;
    for (let i = 0; i < ticksPerYear; i += 6) {
      sim.clock.advance(6);
      seenPhases.add(sim.clock.getDayPhase());
      const season = sim.clock.getSeason();
      seenSeasons.add(season);
      const temp = sim.clock.getAmbientTemperature();
      if (season === 'winter') winterMinTemp = Math.min(winterMinTemp, temp);
      if (season === 'summer') summerMaxTemp = Math.max(summerMaxTemp, temp);
    }

    expect(seenPhases.size).toBe(4);
    expect(seenSeasons.size).toBe(4);
    expect(winterMinTemp).toBeLessThan(2);
    expect(summerMaxTemp).toBeGreaterThan(26);
  });

  it('regenerates berry bushes over time and marks dirty tiles for rendering', () => {
    const sim = new Simulation({ width: 48, height: 48, seed: 'regen-test' });
    const bushTile = sim.grid.tiles.find(
      (t) => t.resource?.type === 'berry_bush' && t.resource.amount < t.resource.maxAmount
    );

    expect(bushTile).toBeDefined();
    const initialBerries = bushTile!.resource!.amount;

    for (let i = 0; i < TICKS_PER_HOUR * 12; i++) {
      sim.step();
    }

    expect(bushTile!.resource!.amount).toBeGreaterThan(initialBerries);
    const dirty = sim.grid.consumeDirtyResourceTiles();
    expect(dirty.length).toBeGreaterThan(0);
  });

  it('A* routes around obstacles and converges onto worn Desire Paths', () => {
    const width = 12;
    const height = 9;
    const tiles: Tile[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        tiles.push({
          x,
          y,
          terrain: 'grass',
          elevation: 0.5,
          moisture: 0.5,
          wear: 0,
          lastVisitedTick: 0,
          resource: null,
          structureId: null,
        });
      }
    }

    const grid = new WorldGrid(width, height, tiles, { x: 1, y: 4 });
    for (let y = 2; y <= 6; y++) {
      grid.getTile(5, y)!.terrain = 'water';
    }

    const pathAroundWater = findPath(grid, { x: 2, y: 4 }, { x: 8, y: 4 });
    expect(pathAroundWater).not.toBeNull();
    expect(pathAroundWater!.length).toBeGreaterThan(6);
    for (const step of pathAroundWater!) {
      expect(grid.isWalkable(step.x, step.y)).toBe(true);
    }

    for (let y = 2; y <= 6; y++) {
      grid.getTile(5, y)!.terrain = 'grass';
    }
    for (let x = 1; x <= 10; x++) {
      grid.getTile(x, 5)!.wear = 0.95;
    }

    const trailPreferred = findPath(grid, { x: 1, y: 4 }, { x: 10, y: 4 });
    expect(trailPreferred).not.toBeNull();
    const stepsOnTrail = trailPreferred!.filter((p) => p.y === 5).length;
    expect(stepsOnTrail).toBeGreaterThanOrEqual(7);
  });

  it('schedules staggered AI decisions with priority interrupts and budget cap', () => {
    const scheduler = new DecisionScheduler({
      defaultIntervalTicks: 10,
      maxDecisionsPerTick: 4,
    });

    const entityIds = Array.from({ length: 40 }, (_, i) => i + 1);
    scheduler.requestImmediate(99);
    scheduler.requestImmediate(100);

    const batch = scheduler.collectDueEntities(entityIds, 0);
    expect(batch.length).toBe(4);
    expect(batch[0]).toBe(99);
    expect(batch[1]).toBe(100);
    expect(batch[2]! % 10).toBe(0);
    expect(batch[3]! % 10).toBe(0);
  });

  it('develops memories, mental-map gossip, multi-settlement expansion, and survives 2 full winters (82 days)', () => {
    const sim = new Simulation({ width: 96, height: 96, seed: 'livix-01' });

    for (let i = 0; i < TICKS_PER_DAY * 82; i++) {
      sim.step();
    }

    const stats = sim.getStats();

    // Survived 2 full winters with multi-generational society
    expect(stats.year).toBeGreaterThanOrEqual(3);
    expect(stats.population).toBeGreaterThanOrEqual(10);
    expect(stats.population).toBeLessThanOrEqual(60);
    expect(stats.maxGeneration).toBeGreaterThanOrEqual(3);

    // Phase 3 village infrastructure + emergent professions
    expect(stats.farmsCount).toBeGreaterThanOrEqual(2);
    expect(stats.workshopsCount).toBeGreaterThanOrEqual(1);
    expect(stats.housesCount).toBeGreaterThanOrEqual(1);
    const professions = new Set(
      sim.npcs
        .map((n) => getDominantProfession(n))
        .filter((p) => p !== 'none')
    );
    expect(professions.size).toBeGreaterThanOrEqual(2);

    // Phase 4: Personal memories recorded & shaping mood
    const npcsWithMemories = sim.npcs.filter((n) => n.memories.length >= 2);
    expect(npcsWithMemories.length).toBeGreaterThanOrEqual(8);

    // Phase 4: Mental Map populated and shared via gossip
    const npcsWithMentalMap = sim.npcs.filter((n) => n.mentalMap.length >= 1);
    const gossipSharedCount = sim.npcs.reduce(
      (sum, n) => sum + n.mentalMap.filter((l) => l.source === 'gossip').length,
      0
    );
    expect(npcsWithMentalMap.length).toBeGreaterThanOrEqual(8);
    expect(gossipSharedCount).toBeGreaterThanOrEqual(1);

    // Phase 4: Schism & Territorial Expansion (multiple settlements founded!)
    expect(sim.settlements.length).toBeGreaterThanOrEqual(2);

    // Phase 4: Civilization history timeline recorded daily
    expect(sim.history.length).toBeGreaterThanOrEqual(80);
    expect(stats.wornTiles).toBeGreaterThan(50);

    // Phase 5: Fauna & Ecosystem (pens built, animals tamed, hunting & guarding XP gained)
    expect(stats.pensCount).toBeGreaterThanOrEqual(1);
    expect(stats.tamedAnimalsCount).toBeGreaterThanOrEqual(1);
    expect(stats.wildAnimalsCount).toBeGreaterThanOrEqual(4);
    const totalHuntXp = sim.npcs.reduce((sum, n) => sum + n.skills.hunting, 0);
    const totalHerdXp = sim.npcs.reduce((sum, n) => sum + n.skills.herding, 0);
    const totalGuardXp = sim.npcs.reduce((sum, n) => sum + n.skills.guarding, 0);
    expect(totalHuntXp).toBeGreaterThan(0);
    expect(totalHerdXp).toBeGreaterThan(15);
    expect(totalGuardXp).toBeGreaterThan(0);
  }, 35000);

  it('serializes and deserializes full Phase 4 state (memories, mental map, settlements, history)', () => {
    const sim = new Simulation({ width: 64, height: 64, seed: 'save-load-p4' });
    for (let i = 0; i < TICKS_PER_DAY * 12; i++) {
      sim.step();
    }

    const json = JSON.stringify(sim.serialize());
    const restored = Simulation.deserialize(JSON.parse(json));

    expect(restored.getStats()).toEqual(sim.getStats());
    expect(restored.npcs).toEqual(sim.npcs);
    expect(restored.animals).toEqual(sim.animals);
    expect(restored.structures).toEqual(sim.structures);
    expect(restored.settlements).toEqual(sim.settlements);
    expect(restored.history).toEqual(sim.history);
    expect(restored.relationships.serialize()).toEqual(sim.relationships.serialize());

    for (let i = 0; i < 150; i++) {
      sim.step();
      restored.step();
    }

    expect(restored.getStats()).toEqual(sim.getStats());
    expect(restored.npcs).toEqual(sim.npcs);
  }, 15000);

  it('unifies cross-village couples into one settlement and organically separates estranged couples into ex-partners', () => {
    const sim = new Simulation({ width: 64, height: 64, seed: 'couple-drama' });
    const a = sim.npcs[0]!;
    const b = sim.npcs[1]!;

    // 1. Test Regra de Entrada: singles in two different settlements form a couple and unify into one village
    a.partnerId = null;
    b.partnerId = null;
    sim.settlements.push({
      id: 'settlement-2',
      name: 'Vale Novo',
      centerX: 20,
      centerY: 20,
      foundedDay: 1,
      founderIds: [b.id],
      colorIndex: 1,
    });
    b.settlementId = 'settlement-2';
    sim.relationships.setAffinity(a.id, b.id, 60);

    // Step past one reproduction check interval (45 ticks)
    for (let i = 0; i < 46; i++) {
      sim.step();
    }

    expect(a.partnerId).toBe(b.id);
    expect(b.partnerId).toBe(a.id);
    expect(a.settlementId).toBe(b.settlementId);

    // 2. Test Regra de Drama: affinity falls due to distance/estrangement -> organic separation into exPartnerIds
    b.settlementId = 'settlement-2';
    sim.relationships.setAffinity(a.id, b.id, 14);

    for (let i = 0; i < 50; i++) {
      sim.step();
    }

    expect(a.partnerId).toBeNull();
    expect(b.partnerId).toBeNull();
    expect(a.exPartnerIds).toContain(b.id);
    expect(b.exPartnerIds).toContain(a.id);
    expect(a.memories.some((m) => m.kind === 'couple_separated')).toBe(true);
    expect(
      sim.events.getRecent(50).some((e) => e.type === 'COUPLE_SEPARATED')
    ).toBe(true);

    const familyA = sim.getFamilySummary(a.id);
    expect(familyA?.partner).toBeNull();
    expect(familyA?.exPartners.some((ex) => ex.id === b.id)).toBe(true);
  });

  it('produces uniform PRNG values in [0, 1)', () => {
    const rng = new PRNG('uniformity');
    for (let i = 0; i < 500; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
