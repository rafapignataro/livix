import type { WorldClock } from '../core/clock';
import type { PRNG } from '../core/prng';
import { formatSpeciesLabel, type Animal } from '../entities/animal';
import { getMemoryWeightMultiplier } from '../entities/memory';
import {
  skillAffinityMultiplier,
  type ActiveTask,
  type Npc,
} from '../entities/npc';
import {
  canFormCouple,
  type RelationshipGraph,
} from '../entities/relationships';
import type { Settlement } from '../entities/settlement';
import {
  CAMPFIRE_WOOD_COST,
  FARM_WOOD_COST,
  HOUSE_UPGRADE_WOOD_COST,
  HUT_WOOD_COST,
  PEN_WOOD_COST,
  STOCKPILE_WOOD_COST,
  TOOL_CRAFT_WOOD_COST,
  WORKSHOP_WOOD_COST,
  isDwelling,
  isStructureLit,
  type Structure,
} from '../entities/structure';
import type { WorldGrid } from '../world/grid';
import type { TileCoord } from '../world/types';
import {
  distanceModifier,
  selectActionCandidate,
  traitWeight,
  urgencyCurve,
  type ScoredCandidate,
} from './utility';

export interface ActionEvaluationContext {
  npc: Npc;
  allNpcs: readonly Npc[];
  animals: readonly Animal[];
  structures: readonly Structure[];
  settlements: readonly Settlement[];
  relationships: RelationshipGraph;
  grid: WorldGrid;
  clock: WorldClock;
  prng: PRNG;
}

export interface ActionPayload {
  targetTile: TileCoord | null;
  targetNpcId: number | null;
  targetStructureId: string | null;
  targetAnimalId?: number | null;
  workTicks: number;
}

const MAX_CARRIED_BERRIES = 6;
const MAX_CARRIED_WOOD = 5;

export function evaluateNpcActions(ctx: ActionEvaluationContext): {
  task: ActiveTask | null;
  breakdown: Npc['lastDecisionBreakdown'];
  bestScore: number;
} {
  const {
    npc,
    allNpcs,
    animals,
    structures,
    settlements,
    relationships,
    grid,
    clock,
    prng,
  } = ctx;
  const candidates: Array<ScoredCandidate<ActionPayload>> = [];

  const day = clock.getDay();
  const season = clock.getSeason();
  const isAutumn = season === 'autumn';
  const isWinter = season === 'winter';
  const isNightOrDusk =
    clock.getDayPhase() === 'night' || clock.getDayPhase() === 'dusk';

  // Scope village infrastructure to the NPC's own settlement so new colonies grow independently
  const mySettlement =
    settlements.find((s) => s.id === npc.settlementId) ?? settlements[0] ?? null;
  const settlementAnchor: TileCoord = mySettlement
    ? { x: mySettlement.centerX, y: mySettlement.centerY }
    : grid.recommendedSpawn;

  const localStructures = structures.filter(
    (s) => s.settlementId === npc.settlementId
  );
  const campfire = localStructures.find((s) => s.kind === 'campfire') ?? null;
  const campfireLit = campfire ? isStructureLit(campfire) : false;
  const stockpiles = localStructures.filter((s) => s.kind === 'stockpile');
  const dwellings = localStructures.filter((s) => isDwelling(s));
  const hutsOnly = localStructures.filter((s) => s.kind === 'hut');
  const farms = localStructures.filter((s) => s.kind === 'farm');
  const pens = localStructures.filter((s) => s.kind === 'pen');
  const workshop = localStructures.find((s) => s.kind === 'workshop') ?? null;

  const homeDwelling = npc.homeStructureId
    ? structures.find((h) => h.id === npc.homeStructureId && isDwelling(h)) ?? null
    : null;

  const npcTile = { x: Math.round(npc.x), y: Math.round(npc.y) };

  // Personal memory modifiers shaping future Utility AI weights
  const memFoodBoost = getMemoryWeightMultiplier(npc.memories, 'hoard_food', day);
  const memWarmthBoost = getMemoryWeightMultiplier(npc.memories, 'seek_warmth', day);
  const memSocialBoost = getMemoryWeightMultiplier(npc.memories, 'socialize', day);
  const memBuildBoost = getMemoryWeightMultiplier(npc.memories, 'build', day);
  const memExploreBoost = getMemoryWeightMultiplier(npc.memories, 'explore', day);

  // Babies stay close to home shelter and focus on resting & gentle play
  if (npc.ageStage === 'baby') {
    const anchor = homeDwelling
      ? { x: homeDwelling.x, y: homeDwelling.y }
      : campfire
        ? { x: campfire.x, y: campfire.y }
        : grid.recommendedSpawn;

    const sleepScore = 0.2 + urgencyCurve(npc.needs.energy, 1.8) * 0.9;
    candidates.push({
      action: 'rest_sleep',
      label: 'Cochilar no abrigo',
      score: sleepScore,
      reason: 'Bebê descansando perto da família',
      payload: {
        targetTile:
          Math.hypot(anchor.x - npc.x, anchor.y - npc.y) > 2.2
            ? findOpenTileNear(grid, anchor, 1, prng)
            : null,
        targetNpcId: null,
        targetStructureId: homeDwelling?.id ?? null,
        workTicks: 40,
      },
    });

    const spot = findOpenTileNear(grid, anchor, 2, prng);
    if (spot) {
      candidates.push({
        action: 'wander',
        label: 'Brincar perto de casa',
        score: 0.25,
        reason: 'Engatinhando próximo à cabana',
        payload: {
          targetTile: spot,
          targetNpcId: null,
          targetStructureId: null,
          workTicks: 18,
        },
      });
    }

    const { chosen, breakdown } = selectActionCandidate(candidates, prng, 2);
    return toEvalResult(chosen, breakdown, clock.getTick());
  }

  const isWorkingAge = npc.ageStage === 'adult' || npc.ageStage === 'elder';
  const livingNpcs = allNpcs.filter(
    (n) => n.alive && n.settlementId === npc.settlementId
  );
  const livingPop = Math.max(1, livingNpcs.length);
  const totalStockpileWood = stockpiles.reduce((sum, s) => sum + s.storedWood, 0);
  const totalStockpileBerries = stockpiles.reduce(
    (sum, s) => sum + s.storedBerries,
    0
  );
  const availableWood = npc.inventory.wood + totalStockpileWood;

  const nearestStockpileWithBerries = findNearestStructure(
    stockpiles.filter((s) => s.storedBerries > 0),
    npc.x,
    npc.y
  );
  const nearestStockpileWithRoom = findNearestStructure(
    stockpiles.filter(
      (s) => s.storedBerries < s.maxStoredBerries || s.storedWood < s.maxStoredWood
    ),
    npc.x,
    npc.y
  );
  const nearestRipeFarm = findNearestStructure(
    farms.filter((f) => f.cropYield > 0),
    npc.x,
    npc.y
  );

  // Emergent profession multipliers from accumulated skill XP
  const forageSkillBoost = skillAffinityMultiplier(npc.skills.foraging);
  const woodSkillBoost = skillAffinityMultiplier(npc.skills.woodcutting);
  const buildSkillBoost = skillAffinityMultiplier(npc.skills.building);
  const farmSkillBoost = skillAffinityMultiplier(npc.skills.farming);
  const stewardSkillBoost = skillAffinityMultiplier(npc.skills.stewardship);
  const huntSkillBoost = skillAffinityMultiplier(npc.skills.hunting);
  const guardSkillBoost = skillAffinityMultiplier(npc.skills.guarding);
  const herdSkillBoost = skillAffinityMultiplier(npc.skills.herding);

  // --- Immediate Predator Threat Response (Guard Defense vs Flee) ---
  const nearbyWolf = findNearestAnimal(
    animals,
    (a) =>
      a.category === 'predator' &&
      (Math.hypot(a.x - npc.x, a.y - npc.y) <= 13 ||
        Math.hypot(a.x - settlementAnchor.x, a.y - settlementAnchor.y) <= 15),
    npc.x,
    npc.y
  );

  if (nearbyWolf) {
    const wolfDist = Math.hypot(nearbyWolf.x - npc.x, nearbyWolf.y - npc.y);
    const canFight =
      npc.ageStage === 'adult' &&
      npc.health >= 45 &&
      (npc.traits.caution <= 0.35 ||
        npc.skills.guarding >= 10 ||
        npc.inventory.hasTool);

    if (canFight) {
      const braveryBoost = traitWeight(-npc.traits.caution, 0.35);
      const toolBoost = npc.inventory.hasTool ? 1.2 : 1.0;
      const score =
        1.15 *
        braveryBoost *
        guardSkillBoost *
        toolBoost *
        distanceModifier(wolfDist, 20);
      candidates.push({
        action: 'guard_attack',
        label: 'Defender vila contra lobo',
        score,
        reason: 'Predador rondando a vila — interceptando a ameaça!',
        isEmergency: true,
        payload: {
          targetTile: { x: Math.round(nearbyWolf.x), y: Math.round(nearbyWolf.y) },
          targetNpcId: null,
          targetStructureId: null,
          targetAnimalId: nearbyWolf.id,
          workTicks: 10,
        },
      });
    } else if (wolfDist <= 8.5) {
      const safeRefuge =
        homeDwelling ?? (campfire && campfireLit ? campfire : null);
      if (safeRefuge && Math.hypot(safeRefuge.x - npc.x, safeRefuge.y - npc.y) > 2.2) {
        candidates.push({
          action: 'flee_predator',
          label: 'Fugir para abrigo seguro',
          score: 1.25,
          reason: 'Lobo muito próximo — correndo para a fogueira/casa!',
          isEmergency: true,
          payload: {
            targetTile: { x: safeRefuge.x, y: safeRefuge.y },
            targetNpcId: null,
            targetStructureId: safeRefuge.id,
            targetAnimalId: nearbyWolf.id,
            workTicks: 12,
          },
        });
      }
    }
  }

  // Seasonal stockpiling urgency (Autumn warns village to stock food & wood for Winter!)
  const foodTarget = isAutumn
    ? Math.max(18, livingPop * 5.2)
    : Math.max(8, livingPop * 3.0);
  const villageNeedsFood = totalStockpileBerries < foodTarget;

  // 1. Eat carried berries
  if (npc.inventory.berries > 0 && npc.needs.hunger < 84) {
    const hungerUrgency = urgencyCurve(npc.needs.hunger, 1.9);
    const cautionBoost = traitWeight(npc.traits.caution, 0.12);
    const score = (0.16 + hungerUrgency * 1.32) * cautionBoost;
    candidates.push({
      action: 'eat_carried',
      label: 'Comer frutas da mochila',
      score,
      reason:
        npc.needs.hunger < 30
          ? 'Fome crítica — comendo estoque imediato'
          : 'Bateu fome e já tem alimento consigo',
      isEmergency: npc.needs.hunger < 28,
      payload: {
        targetTile: null,
        targetNpcId: null,
        targetStructureId: null,
        workTicks: 10,
      },
    });
  }

  // 2. Eat from community stockpile (lifeline during Winter!)
  if (nearestStockpileWithBerries && npc.needs.hunger < 78) {
    const dist = Math.hypot(
      nearestStockpileWithBerries.x - npc.x,
      nearestStockpileWithBerries.y - npc.y
    );
    const hungerUrgency = urgencyCurve(npc.needs.hunger, 1.9);
    const winterBoost = isWinter ? 1.3 : 1.0;
    const score =
      (0.12 + hungerUrgency * 1.25) * winterBoost * distanceModifier(dist, 26);
    candidates.push({
      action: 'eat_from_stockpile',
      label: 'Comer do depósito',
      score,
      reason: isWinter
        ? 'Inverno — consumindo reservas estocadas'
        : 'Pegando alimento do estoque comunitário',
      isEmergency: npc.needs.hunger < 26,
      payload: {
        targetTile: {
          x: nearestStockpileWithBerries.x,
          y: nearestStockpileWithBerries.y,
        },
        targetNpcId: null,
        targetStructureId: nearestStockpileWithBerries.id,
        workTicks: 12,
      },
    });
  }

  // 3. Harvest ripe farm plots (high food yield; builds Farming profession!)
  if (nearestRipeFarm && npc.inventory.berries < MAX_CARRIED_BERRIES) {
    const dist = Math.hypot(nearestRipeFarm.x - npc.x, nearestRipeFarm.y - npc.y);
    const hungerUrgency = urgencyCurve(npc.needs.hunger, 2.0);
    const autumnBoost = isAutumn ? 1.35 : 1.0;
    const base =
      (villageNeedsFood ? 0.46 : 0.22) + hungerUrgency * 1.1;
    const score =
      base *
      farmSkillBoost *
      memFoodBoost *
      autumnBoost *
      traitWeight(npc.traits.diligence, 0.25) *
      distanceModifier(dist, 28);

    candidates.push({
      action: 'harvest_farm',
      label: 'Colher horta',
      score,
      reason: isAutumn
        ? 'Colhendo plantação para reforçar o estoque de inverno'
        : 'Horta madura pronta para colheita',
      isEmergency: npc.needs.hunger < 25,
      payload: {
        targetTile: { x: nearestRipeFarm.x, y: nearestRipeFarm.y },
        targetNpcId: null,
        targetStructureId: nearestRipeFarm.id,
        workTicks: 20,
      },
    });
  }

  // 4. Forage berries from wild bushes (also consults NPC's mental map!)
  const bushCoord =
    findNearestResourceTile(grid, npcTile, 'berry_bush', 36) ??
    findResourceFromMentalMap(grid, npc, 'berries', 'berry_bush');
  if (
    bushCoord &&
    (npc.needs.hunger < 85 || npc.inventory.berries < MAX_CARRIED_BERRIES)
  ) {
    const dist = Math.hypot(bushCoord.x - npc.x, bushCoord.y - npc.y);
    const hungerUrgency = urgencyCurve(npc.needs.hunger, 2.0);
    const autumnBoost = isAutumn ? 1.32 : 1.0;
    const shelterFirstDampener = dwellings.length === 0 && npc.needs.hunger > 45 ? 0.45 : 1.0;
    const stockDesire =
      villageNeedsFood && npc.inventory.berries < MAX_CARRIED_BERRIES
        ? 0.3 * traitWeight(npc.traits.caution, 0.32) * autumnBoost * shelterFirstDampener * memFoodBoost
        : npc.inventory.berries < 2
          ? 0.16 * traitWeight(npc.traits.caution, 0.25) * shelterFirstDampener * memFoodBoost
          : 0;
    const base = hungerUrgency * 1.16 + stockDesire;
    const coldPenalty =
      (isNightOrDusk || isWinter) && npc.needs.hunger > 36 ? 0.55 : 1.0;
    const score =
      base * forageSkillBoost * distanceModifier(dist, 28) * coldPenalty;

    if (score > 0.05) {
      candidates.push({
        action: 'forage_berries',
        label: 'Colher frutas silvestres',
        score,
        reason:
          npc.needs.hunger < 40
            ? 'Fome alta — buscando frutas próximas'
            : isAutumn
              ? 'Outono — estocando frutas antes do inverno'
              : 'Abastecendo a vila com frutas',
        isEmergency: npc.needs.hunger < 25,
        payload: {
          targetTile: bushCoord,
          targetNpcId: null,
          targetStructureId: null,
          workTicks: 16,
        },
      });
    }
  }

  // 5. Deposit surplus resources into community stockpile (builds Stewardship profession!)
  if (
    nearestStockpileWithRoom &&
    (npc.inventory.berries >= 3 || npc.inventory.wood >= 3)
  ) {
    const dist = Math.hypot(
      nearestStockpileWithRoom.x - npc.x,
      nearestStockpileWithRoom.y - npc.y
    );
    const loadRatio =
      (Math.max(0, npc.inventory.berries - 1) + npc.inventory.wood) / 7;
    const autumnBoost = isAutumn ? 1.25 : 1.0;
    const score =
      (0.24 + loadRatio * 0.44) *
      stewardSkillBoost *
      autumnBoost *
      traitWeight(npc.traits.diligence, 0.22) *
      distanceModifier(dist, 26);

    candidates.push({
      action: 'deposit_resources',
      label: 'Organizar no depósito',
      score,
      reason: isAutumn
        ? 'Guardando provisões para enfrentar o inverno'
        : 'Armazenando excedente no depósito comunitário',
      payload: {
        targetTile: {
          x: nearestStockpileWithRoom.x,
          y: nearestStockpileWithRoom.y,
        },
        targetNpcId: null,
        targetStructureId: nearestStockpileWithRoom.id,
        workTicks: 10,
      },
    });
  }

  // 6. Rest / sleep (prefers own house/hut first, then lit campfire)
  if (npc.needs.energy < 82) {
    const sleepUrgency = urgencyCurve(npc.needs.energy, 2.1);
    const nightBoost = isNightOrDusk ? 1.4 : 0.7;
    const lazyBoost = traitWeight(-npc.traits.diligence, 0.16);
    const score = (0.04 + sleepUrgency * 1.12) * nightBoost * lazyBoost;

    let restTarget: TileCoord | null = null;
    let restStructureId: string | null = null;
    let restLabel = 'Descansar / dormir';

    if (homeDwelling) {
      restStructureId = homeDwelling.id;
      restLabel =
        homeDwelling.kind === 'house' ? 'Dormir em casa' : 'Dormir na cabana';
      if (Math.hypot(homeDwelling.x - npc.x, homeDwelling.y - npc.y) > 1.8) {
        restTarget = findOpenTileNear(
          grid,
          { x: homeDwelling.x, y: homeDwelling.y },
          1,
          prng
        );
      }
    } else if (campfire && campfireLit) {
      restStructureId = campfire.id;
      restLabel = 'Dormir perto da fogueira';
      if (Math.hypot(campfire.x - npc.x, campfire.y - npc.y) > 3.2) {
        restTarget = findOpenTileNear(grid, { x: campfire.x, y: campfire.y }, 2, prng);
      }
    }

    candidates.push({
      action: 'rest_sleep',
      label: restLabel,
      score,
      reason:
        npc.needs.energy < 24
          ? 'Exaustão — precisa dormir agora'
          : homeDwelling
            ? 'Descansando protegido no abrigo'
            : 'Recuperando energia',
      isEmergency: npc.needs.energy < 20,
      payload: {
        targetTile: restTarget,
        targetNpcId: null,
        targetStructureId: restStructureId,
        workTicks: 48,
      },
    });
  }

  // 7. Warm up beside lit campfire or inside house/hut (critical during Winter!)
  const warmAnchor =
    homeDwelling && homeDwelling.kind === 'house'
      ? homeDwelling
      : campfire && campfireLit
        ? campfire
        : homeDwelling;

  if (warmAnchor && npc.needs.warmth < (isWinter ? 86 : 80)) {
    const coldUrgency = urgencyCurve(npc.needs.warmth, 1.9);
    const dist = Math.hypot(warmAnchor.x - npc.x, warmAnchor.y - npc.y);
    const weatherBoost = isWinter ? 1.45 : isNightOrDusk ? 1.25 : 0.85;
    const score =
      (0.06 + coldUrgency * 1.28) *
      weatherBoost *
      memWarmthBoost *
      traitWeight(npc.traits.caution, 0.2) *
      distanceModifier(dist, 30);

    const warmSpot =
      dist <= 2.2
        ? null
        : findOpenTileNear(grid, { x: warmAnchor.x, y: warmAnchor.y }, 2, prng);

    candidates.push({
      action: 'warm_up',
      label:
        warmAnchor.kind === 'house'
          ? 'Aquecer-se em casa'
          : warmAnchor.kind === 'hut'
            ? 'Abrigar-se na cabana'
            : 'Aquecer-se na fogueira',
      score,
      reason:
        npc.needs.warmth < 32
          ? 'Frio intenso — buscando abrigo térmico'
          : isWinter
            ? 'Inverno rigoroso — mantendo-se aquecido'
            : 'Aproveitando o calor',
      isEmergency: npc.needs.warmth < 28,
      payload: {
        targetTile: warmSpot,
        targetNpcId: null,
        targetStructureId: warmAnchor.id,
        workTicks: 26,
      },
    });
  }

  // --- Village economy, tools, farms, upgrades & wood (Adults & Elders) ---
  const desiredStockpiles = Math.max(1, Math.ceil(livingPop / 18));
  const needsStockpile = Boolean(campfire) && stockpiles.length < desiredStockpiles;

  const totalDwellingCapacity = dwellings.reduce(
    (sum, h) => sum + h.maxResidents,
    0
  );
  const couplesWithoutHome = countCouplesWithoutOwnHome(livingNpcs, dwellings);
  const needsHut =
    Boolean(campfire) &&
    stockpiles.length >= 1 &&
    (couplesWithoutHome > 0 || livingPop >= totalDwellingCapacity - 1);

  const desiredFarms =
    livingPop >= 4 ? Math.min(8, Math.max(2, Math.floor(livingPop / 4))) : 0;
  const needsFarm =
    Boolean(campfire) &&
    stockpiles.length >= 1 &&
    dwellings.length >= 1 &&
    farms.length < desiredFarms &&
    !isWinter;

  const needsWorkshop =
    Boolean(campfire) &&
    !workshop &&
    dwellings.length >= 2 &&
    livingPop >= 5;

  const desiredPens =
    livingPop >= 4 ? Math.min(3, Math.max(1, Math.floor(livingPop / 9))) : 0;
  const needsPen =
    Boolean(campfire) &&
    stockpiles.length >= 1 &&
    dwellings.length >= 1 &&
    pens.length < desiredPens;

  const canUpgradeHut =
    Boolean(workshop) &&
    hutsOnly.length > 0 &&
    livingPop >= 6 &&
    availableWood >= HOUSE_UPGRADE_WOOD_COST;

  if (isWorkingAge) {
    // 8. Equip a tool from the workshop (+30% speed on wood/build/farm!)
    if (!npc.inventory.hasTool && workshop && workshop.toolsStock > 0) {
      const dist = Math.hypot(workshop.x - npc.x, workshop.y - npc.y);
      const score = 0.62 * distanceModifier(dist, 30);
      candidates.push({
        action: 'equip_tool',
        label: 'Pegar ferramenta na oficina',
        score,
        reason: 'Equipando ferramenta para trabalhar 30% mais rápido',
        payload: {
          targetTile: { x: workshop.x, y: workshop.y },
          targetNpcId: null,
          targetStructureId: workshop.id,
          workTicks: 8,
        },
      });
    }

    // 9. Build first campfire
    if (!campfire && availableWood >= CAMPFIRE_WOOD_COST) {
      const buildSpot = findBuildSpot(grid, settlementAnchor, structures, 0, 5);
      if (buildSpot) {
        const dist = Math.hypot(buildSpot.x - npc.x, buildSpot.y - npc.y);
        const score =
          (0.8 + (isNightOrDusk ? 0.2 : 0)) *
          buildSkillBoost *
          memBuildBoost *
          traitWeight(npc.traits.diligence, 0.2) *
          distanceModifier(dist, 32);

        candidates.push({
          action: 'build_campfire',
          label: 'Construir fogueira',
          score,
          reason: 'Acendendo o marco central da vila',
          payload: {
            targetTile: buildSpot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 26,
          },
        });
      }
    }

    // 10. Build community stockpile
    if (needsStockpile && availableWood >= STOCKPILE_WOOD_COST) {
      const center = campfire ?? settlementAnchor;
      const spot = findBuildSpot(grid, center, structures, 2, 8);
      if (spot) {
        const dist = Math.hypot(spot.x - npc.x, spot.y - npc.y);
        const score =
          0.66 *
          buildSkillBoost *
          memBuildBoost *
          traitWeight(npc.traits.diligence, 0.22) *
          distanceModifier(dist, 30);

        candidates.push({
          action: 'build_stockpile',
          label: 'Construir depósito',
          score,
          reason: 'Expandindo capacidade de armazenamento da vila',
          payload: {
            targetTile: spot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 28,
          },
        });
      }
    }

    // 11. Build hut
    if (needsHut && availableWood >= HUT_WOOD_COST) {
      const center = campfire ?? settlementAnchor;
      const spot = findBuildSpot(grid, center, structures, 3, 16);
      if (spot) {
        const dist = Math.hypot(spot.x - npc.x, spot.y - npc.y);
        const firstShelterBoost = dwellings.length === 0 ? 0.22 : 0;
        const personalNeedBoost = !homeDwelling ? 0.16 : 0;
        const score =
          (0.64 + firstShelterBoost + personalNeedBoost) *
          buildSkillBoost *
          memBuildBoost *
          traitWeight(npc.traits.diligence, 0.22) *
          distanceModifier(dist, 32);

        candidates.push({
          action: 'build_hut',
          label: 'Construir cabana',
          score,
          reason:
            couplesWithoutHome > 0
              ? 'Erguendo abrigo para uma família crescer'
              : 'Expandindo moradias da vila',
          payload: {
            targetTile: spot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 34,
          },
        });
      }
    }

    // 12. Build farm on fertile soil (guarantees food surplus for winters!)
    if (needsFarm && availableWood >= FARM_WOOD_COST) {
      const center = campfire ?? settlementAnchor;
      const spot = findFarmSpot(grid, center, structures, 16);
      if (spot) {
        const dist = Math.hypot(spot.x - npc.x, spot.y - npc.y);
        const score =
          (0.58 + (villageNeedsFood ? 0.16 : 0)) *
          farmSkillBoost *
          traitWeight(npc.traits.diligence, 0.22) *
          distanceModifier(dist, 30);

        candidates.push({
          action: 'build_farm',
          label: 'Criar horta',
          score,
          reason: 'Abrindo plantação em solo fértil para alimentar a vila',
          payload: {
            targetTile: spot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 28,
          },
        });
      }
    }

    // 13. Build workshop (unlocks tools and house upgrades!)
    if (needsWorkshop && availableWood >= WORKSHOP_WOOD_COST) {
      const center = campfire ?? settlementAnchor;
      const spot = findBuildSpot(grid, center, structures, 3, 12);
      if (spot) {
        const dist = Math.hypot(spot.x - npc.x, spot.y - npc.y);
        const score =
          0.6 *
          buildSkillBoost *
          traitWeight(npc.traits.diligence, 0.25) *
          distanceModifier(dist, 30);

        candidates.push({
          action: 'build_workshop',
          label: 'Construir oficina',
          score,
          reason: 'Montando oficina para produzir ferramentas simples',
          payload: {
            targetTile: spot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 36,
          },
        });
      }
    }

    // 13b. Build livestock pen / stable (unlocks domestication & eggs/milk/horses!)
    if (needsPen && availableWood >= PEN_WOOD_COST) {
      const center = campfire ?? settlementAnchor;
      const spot = findBuildSpot(grid, center, structures, 3, 14);
      if (spot) {
        const dist = Math.hypot(spot.x - npc.x, spot.y - npc.y);
        const score =
          0.58 *
          herdSkillBoost *
          memBuildBoost *
          traitWeight(npc.traits.diligence, 0.22) *
          distanceModifier(dist, 30);
        candidates.push({
          action: 'build_pen',
          label: 'Construir curral',
          score,
          reason: 'Cercando espaço para domesticar animais da região',
          payload: {
            targetTile: spot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 28,
          },
        });
      }
    }

    // 13c. Tend livestock pen (collect eggs/milk/livestock food; builds Herder profession!)
    const penWithProduce = findNearestStructure(
      pens.filter((p) => p.penProduceStored >= 2),
      npc.x,
      npc.y
    );
    if (penWithProduce && (villageNeedsFood || npc.needs.hunger < 75 || penWithProduce.penProduceStored >= 6)) {
      const dist = Math.hypot(penWithProduce.x - npc.x, penWithProduce.y - npc.y);
      const winterBoost = isWinter ? 1.35 : 1.0;
      const score =
        (0.44 + urgencyCurve(npc.needs.hunger, 2.0) * 0.85) *
        herdSkillBoost *
        memFoodBoost *
        winterBoost *
        distanceModifier(dist, 28);
      candidates.push({
        action: 'tend_pen',
        label: 'Coletar produção do curral',
        score,
        reason: 'Recolhendo ovos e leite dos animais domesticados',
        payload: {
          targetTile: { x: penWithProduce.x, y: penWithProduce.y },
          targetNpcId: null,
          targetStructureId: penWithProduce.id,
          workTicks: 14,
        },
      });
    }

    // 13d. Tame nearby domesticable animal (chicken, pig, cow, horse) into an open pen
    const penWithSpace = findNearestStructure(
      pens.filter((p) => p.penAnimalIds.length < p.maxPenAnimals),
      npc.x,
      npc.y
    );
    if (penWithSpace && !isNightOrDusk) {
      const wildDomesticable = findNearestAnimal(
        animals,
        (a) =>
          a.category === 'domesticable' &&
          !a.tamed &&
          Math.hypot(a.x - npc.x, a.y - npc.y) <= 34,
        npc.x,
        npc.y
      );
      if (wildDomesticable) {
        const dist = Math.hypot(wildDomesticable.x - npc.x, wildDomesticable.y - npc.y);
        const emptyPenBoost = penWithSpace.penAnimalIds.length < 2 ? 0.16 : 0;
        const score =
          (0.42 + emptyPenBoost) *
          herdSkillBoost *
          traitWeight(npc.traits.caution, 0.15) *
          distanceModifier(dist, 30);
        candidates.push({
          action: 'tame_animal',
          label: `Domesticar ${formatSpeciesLabel(wildDomesticable.species).toLowerCase()}`,
          score,
          reason: `Guiando ${formatSpeciesLabel(wildDomesticable.species).toLowerCase()} para o curral da vila`,
          payload: {
            targetTile: {
              x: Math.round(wildDomesticable.x),
              y: Math.round(wildDomesticable.y),
            },
            targetNpcId: null,
            targetStructureId: penWithSpace.id,
            targetAnimalId: wildDomesticable.id,
            workTicks: 18,
          },
        });
      }
    }

    // 13e. Hunt wild ducks & birds (crucial winter protein; builds Hunter profession!)
    if (npc.inventory.berries < MAX_CARRIED_BERRIES && npc.needs.energy > 28) {
      const wildPrey = findNearestAnimal(
        animals,
        (a) =>
          a.category === 'huntable' &&
          !a.tamed &&
          Math.hypot(a.x - npc.x, a.y - npc.y) <= 34,
        npc.x,
        npc.y
      );
      if (wildPrey) {
        const dist = Math.hypot(wildPrey.x - npc.x, wildPrey.y - npc.y);
        const winterBoost = isWinter ? 1.55 : isAutumn ? 1.2 : 1.0;
        const hungerUrgency = urgencyCurve(npc.needs.hunger, 1.95);
        const base = (villageNeedsFood ? 0.36 : 0.18) + hungerUrgency * 1.05;
        const toolBoost = npc.inventory.hasTool ? 1.15 : 1.0;
        const score =
          base *
          huntSkillBoost *
          memFoodBoost *
          winterBoost *
          toolBoost *
          traitWeight(npc.traits.curiosity, 0.25) *
          traitWeight(-npc.traits.caution, 0.18) *
          distanceModifier(dist, 30);
        if (score > 0.08) {
          candidates.push({
            action: 'hunt_animal',
            label: `Caçar ${formatSpeciesLabel(wildPrey.species).toLowerCase()}`,
            score,
            reason: isWinter
              ? 'Inverno sem frutas — caçando para alimentar a vila'
              : 'Caçando aves silvestres para reforçar o estoque',
            isEmergency: npc.needs.hunger < 26 && isWinter,
            payload: {
              targetTile: { x: Math.round(wildPrey.x), y: Math.round(wildPrey.y) },
              targetNpcId: null,
              targetStructureId: null,
              targetAnimalId: wildPrey.id,
              workTicks: 14,
            },
          });
        }
      }
    }

    // 13f. Nighttime village patrol (builds Guard profession & deters nocturnal wolves!)
    if (
      isNightOrDusk &&
      day >= 4 &&
      livingPop >= 4 &&
      npc.ageStage === 'adult' &&
      npc.needs.energy > 35 &&
      npc.needs.warmth > 35 &&
      (npc.traits.caution <= 0.15 || npc.skills.guarding >= 10)
    ) {
      const patrolAngle = (clock.getTick() * 0.05 + npc.id * 1.7) % (Math.PI * 2);
      const px = Math.round(settlementAnchor.x + Math.cos(patrolAngle) * 7.5);
      const py = Math.round(settlementAnchor.y + Math.sin(patrolAngle) * 7.5);
      const patrolSpot = grid.isWalkable(px, py)
        ? { x: px, y: py }
        : findOpenTileNear(grid, settlementAnchor, 8, prng);
      if (patrolSpot) {
        const score =
          0.32 *
          guardSkillBoost *
          traitWeight(-npc.traits.caution, 0.32) *
          (npc.inventory.hasTool ? 1.15 : 1.0);
        candidates.push({
          action: 'patrol_village',
          label: 'Patrulhar a vila à noite',
          score,
          reason: 'Vigiando os arredores contra lobos noturnos',
          payload: {
            targetTile: patrolSpot,
            targetNpcId: null,
            targetStructureId: null,
            workTicks: 18,
          },
        });
      }
    }

    // 14. Craft tools at workshop when unequipped adults exist
    if (workshop && availableWood >= TOOL_CRAFT_WOOD_COST) {
      const adultsWithoutTools = livingNpcs.filter(
        (n) => (n.ageStage === 'adult' || n.ageStage === 'elder') && !n.inventory.hasTool
      ).length;
      if (
        workshop.toolsStock < Math.min(workshop.maxToolsStock, adultsWithoutTools)
      ) {
        const dist = Math.hypot(workshop.x - npc.x, workshop.y - npc.y);
        const score =
          0.46 *
          buildSkillBoost *
          traitWeight(npc.traits.diligence, 0.25) *
          distanceModifier(dist, 28);
        candidates.push({
          action: 'craft_tool',
          label: 'Produzir ferramenta',
          score,
          reason: 'Forjando ferramentas na oficina para aumentar produtividade',
          payload: {
            targetTile: { x: workshop.x, y: workshop.y },
            targetNpcId: null,
            targetStructureId: workshop.id,
            workTicks: 24,
          },
        });
      }
    }

    // 15. Upgrade hut into an insulated improved house
    if (canUpgradeHut) {
      const targetHut =
        (homeDwelling?.kind === 'hut' ? homeDwelling : hutsOnly[0]!) ?? null;
      if (targetHut) {
        const dist = Math.hypot(targetHut.x - npc.x, targetHut.y - npc.y);
        const winterPrepBoost = isAutumn || isWinter ? 1.25 : 1.0;
        const score =
          0.48 *
          winterPrepBoost *
          buildSkillBoost *
          traitWeight(npc.traits.caution, 0.2) *
          distanceModifier(dist, 30);

        candidates.push({
          action: 'upgrade_hut',
          label: 'Melhorar cabana para casa',
          score,
          reason: 'Reforçando abrigo térmico e capacidade familiar',
          payload: {
            targetTile: { x: targetHut.x, y: targetHut.y },
            targetNpcId: null,
            targetStructureId: targetHut.id,
            workTicks: 38,
          },
        });
      }
    }

    // 16. Refuel campfire
    if (campfire && campfire.fuel < (isWinter ? 72 : 60) && availableWood >= 1) {
      const dist = Math.hypot(campfire.x - npc.x, campfire.y - npc.y);
      const fuelDeficit = (75 - campfire.fuel) / 75;
      const coldBoost = isWinter ? 1.55 : isNightOrDusk ? 1.35 : 0.9;
      const unlitBoost = !campfireLit ? 0.45 : 0;
      const score =
        (0.3 + fuelDeficit * 0.54 + unlitBoost) *
        coldBoost *
        woodSkillBoost *
        traitWeight(npc.traits.caution, 0.2) *
        distanceModifier(dist, 30);

      candidates.push({
        action: 'refuel_campfire',
        label: campfireLit ? 'Reabastecer fogueira' : 'Reacender fogueira',
        score,
        reason: !campfireLit
          ? 'A fogueira apagou — levando lenha urgente'
          : isWinter
            ? 'Inverno — mantendo a fogueira bem abastecida'
            : 'Mantendo o fogo aceso na clareira',
        payload: {
          targetTile: { x: campfire.x, y: campfire.y },
          targetNpcId: null,
          targetStructureId: campfire.id,
          workTicks: 12,
        },
      });
    }

    // 17. Gather wood (only urgently when village actually LACKS wood for a pending build/fire!)
    const lacksCampfireWood = !campfire && availableWood < CAMPFIRE_WOOD_COST;
    const lacksStockpileWood = needsStockpile && availableWood < STOCKPILE_WOOD_COST;
    const lacksHutWood = needsHut && availableWood < HUT_WOOD_COST;
    const lacksFarmWood = needsFarm && availableWood < FARM_WOOD_COST;
    const lacksPenWood = needsPen && availableWood < PEN_WOOD_COST;
    const lacksWorkshopWood = needsWorkshop && availableWood < WORKSHOP_WOOD_COST;
    const lacksUpgradeWood =
      Boolean(workshop) && hutsOnly.length > 0 && livingPop >= 6 && availableWood < HOUSE_UPGRADE_WOOD_COST;
    const lacksAnyBuildWood =
      lacksCampfireWood ||
      lacksStockpileWood ||
      lacksHutWood ||
      lacksFarmWood ||
      lacksPenWood ||
      lacksWorkshopWood;

    const woodTarget = isAutumn
      ? Math.max(22, livingPop * 2.2)
      : Math.max(10, livingPop * 1.3);
    const woodDemand =
      lacksAnyBuildWood ||
      lacksUpgradeWood ||
      (campfire && campfire.fuel < 70 && availableWood < 3) ||
      totalStockpileWood < woodTarget;

    if (npc.inventory.wood < MAX_CARRIED_WOOD) {
      const woodTile =
        findNearestResourceTile(grid, npcTile, 'sticks', 22) ??
        findNearestResourceTile(grid, npcTile, 'tree', 38) ??
        findResourceFromMentalMap(grid, npc, 'trees', 'tree');

      if (woodTile) {
        const dist = Math.hypot(woodTile.x - npc.x, woodTile.y - npc.y);
        const baseNeed = lacksCampfireWood
          ? 0.68
          : lacksHutWood && dwellings.length === 0
            ? 0.64
            : lacksAnyBuildWood
              ? 0.5
              : woodDemand
                ? 0.28
                : 0.07;
        const nightPenalty = isNightOrDusk && campfireLit ? 0.5 : 1.0;
        const energyGate = npc.needs.energy < 25 ? 0.35 : 1.0;
        const score =
          baseNeed *
          woodSkillBoost *
          traitWeight(npc.traits.diligence, 0.28) *
          distanceModifier(dist, 28) *
          nightPenalty *
          energyGate;

        if (score > 0.05) {
          const resType = grid.getTile(woodTile.x, woodTile.y)?.resource?.type;
          candidates.push({
            action: 'gather_wood',
            label: resType === 'sticks' ? 'Coletar gravetos' : 'Cortar madeira',
            score,
            reason: !campfire
              ? 'Juntando madeira para a primeira fogueira'
              : needsWorkshop
                ? 'Coletando madeira para construir a oficina'
                : needsHut
                  ? 'Coletando madeira para erguer novas moradias'
                  : 'Abastecendo a vila com lenha e madeira',
            payload: {
              targetTile: woodTile,
              targetNpcId: null,
              targetStructureId: null,
              workTicks: resType === 'sticks' ? 12 : 24,
            },
          });
        }
      }
    }
  }

  // 18. Socialize
  const partner = pickSocialTarget(npc, allNpcs, relationships);
  if (partner && npc.needs.social < 88 && partner.activity !== 'sleeping') {
    const dist = Math.hypot(partner.x - npc.x, partner.y - npc.y);
    const socialUrgency = urgencyCurve(npc.needs.social, 1.75);
    const eveningBonus = clock.getDayPhase() === 'dusk' ? 1.25 : 1.0;
    const romanceBoost =
      npc.ageStage === 'adult' &&
      npc.partnerId === null &&
      partner.ageStage === 'adult' &&
      partner.partnerId === null &&
      partner.sex !== npc.sex
        ? 0.16
        : 0;
    const score =
      (0.11 + romanceBoost + socialUrgency * 0.85) *
      memSocialBoost *
      traitWeight(npc.traits.sociability, 0.35) *
      eveningBonus *
      distanceModifier(dist, 24);

    if (score > 0.08) {
      candidates.push({
        action: 'socialize',
        label: `Conversar com ${partner.name}`,
        score,
        reason:
          romanceBoost > 0
            ? `Aproximando-se de ${partner.name}`
            : `Mantendo laços com ${partner.name}`,
        payload: {
          targetTile: { x: Math.round(partner.x), y: Math.round(partner.y) },
          targetNpcId: partner.id,
          targetStructureId: null,
          workTicks: 22,
        },
      });
    }
  }

  // 19. Wander / explore nearby
  const anchor = homeDwelling
    ? { x: homeDwelling.x, y: homeDwelling.y }
    : campfire
      ? { x: campfire.x, y: campfire.y }
      : settlementAnchor;
  const wanderRadius =
    npc.ageStage === 'child'
      ? 6
      : isWinter
        ? 5
        : Math.round(7 + (npc.traits.curiosity + 1) * 5);
  const wanderSpot = findOpenTileNear(grid, anchor, wanderRadius, prng);
  if (wanderSpot) {
    const score =
      (isNightOrDusk || isWinter ? 0.05 : 0.11) *
      memExploreBoost *
      traitWeight(npc.traits.curiosity, 0.35);
    candidates.push({
      action: 'wander',
      label: npc.ageStage === 'child' ? 'Brincar pela vila' : 'Explorar arredores',
      score,
      reason: 'Necessidades estáveis — circulando pela vila',
      payload: {
        targetTile: wanderSpot,
        targetNpcId: null,
        targetStructureId: null,
        workTicks: 10,
      },
    });
  }

  const { chosen, breakdown } = selectActionCandidate(candidates, prng, 3);
  return toEvalResult(chosen, breakdown, clock.getTick());
}

function toEvalResult(
  chosen: ScoredCandidate<ActionPayload> | null,
  breakdown: Npc['lastDecisionBreakdown'],
  tick: number
): {
  task: ActiveTask | null;
  breakdown: Npc['lastDecisionBreakdown'];
  bestScore: number;
} {
  if (!chosen) {
    return { task: null, breakdown: [], bestScore: 0 };
  }

  const task: ActiveTask = {
    action: chosen.action,
    label: chosen.label,
    targetTile: chosen.payload.targetTile ? { ...chosen.payload.targetTile } : null,
    targetNpcId: chosen.payload.targetNpcId,
    targetStructureId: chosen.payload.targetStructureId,
    targetAnimalId: chosen.payload.targetAnimalId ?? null,
    workTicksRemaining: chosen.payload.workTicks,
    workTicksTotal: chosen.payload.workTicks,
    working: chosen.payload.targetTile === null,
    startedTick: tick,
  };

  return { task, breakdown, bestScore: chosen.score };
}

function countCouplesWithoutOwnHome(
  allNpcs: readonly Npc[],
  dwellings: readonly Structure[]
): number {
  let count = 0;
  for (const n of allNpcs) {
    if (!n.alive || n.sex !== 'female' || n.partnerId === null) continue;
    if (!n.homeStructureId) {
      count++;
      continue;
    }
    const home = dwellings.find((h) => h.id === n.homeStructureId);
    if (home && n.parentIds.some((pid) => home.residentIds.includes(pid))) {
      count++;
    }
  }
  return count;
}

function pickSocialTarget(
  npc: Npc,
  allNpcs: readonly Npc[],
  relationships: RelationshipGraph
): Npc | null {
  const npcById = new Map<number, Npc>();
  for (const n of allNpcs) npcById.set(n.id, n);

  let best: Npc | null = null;
  let bestScore = -Infinity;

  for (const other of allNpcs) {
    if (!other.alive || other.id === npc.id || other.ageStage === 'baby') continue;
    if (other.activity === 'sleeping') continue;

    const dist = Math.hypot(other.x - npc.x, other.y - npc.y);
    if (dist > 28) continue;

    const aff = relationships.getAffinity(npc.id, other.id);
    const eligibleMate = canFormCouple(npc, other, allNpcs, npcById);
    const score =
      (eligibleMate ? 30 : 0) +
      (other.id === npc.partnerId ? 15 : 0) +
      aff * 0.25 -
      dist * 1.1;

    if (score > bestScore) {
      bestScore = score;
      best = other;
    }
  }

  return best;
}

function findNearestAnimal(
  animals: readonly Animal[],
  predicate: (a: Animal) => boolean,
  x: number,
  y: number
): Animal | null {
  let best: Animal | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i]!;
    if (!a.alive || !predicate(a)) continue;
    const dx = a.x - x;
    const dy = a.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = a;
    }
  }
  return best;
}

function findNearestStructure(
  list: readonly Structure[],
  x: number,
  y: number
): Structure | null {
  let best: Structure | null = null;
  let bestDistSq = Infinity;
  for (const s of list) {
    const dx = s.x - x;
    const dy = s.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = s;
    }
  }
  return best;
}

function findResourceFromMentalMap(
  grid: WorldGrid,
  npc: Npc,
  locKind: 'berries' | 'trees',
  resType: 'berry_bush' | 'tree'
): TileCoord | null {
  let best: TileCoord | null = null;
  let bestDistSq = Infinity;
  for (const loc of npc.mentalMap) {
    if (loc.kind !== locKind) continue;
    const tile = grid.getTile(loc.x, loc.y);
    if (!tile?.resource || tile.resource.type !== resType || tile.resource.amount <= 0) {
      continue;
    }
    const dx = loc.x - npc.x;
    const dy = loc.y - npc.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = { x: loc.x, y: loc.y };
    }
  }
  return best;
}

function findNearestResourceTile(
  grid: WorldGrid,
  origin: TileCoord,
  type: 'berry_bush' | 'tree' | 'sticks',
  maxRadius: number
): TileCoord | null {
  let best: TileCoord | null = null;
  let bestDistSq = Infinity;

  const minX = Math.max(0, origin.x - maxRadius);
  const maxX = Math.min(grid.width - 1, origin.x + maxRadius);
  const minY = Math.max(0, origin.y - maxRadius);
  const maxY = Math.min(grid.height - 1, origin.y + maxRadius);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const tile = grid.getTile(x, y);
      if (!tile || !tile.resource) continue;
      if (tile.resource.type !== type || tile.resource.amount <= 0) continue;
      if (!grid.isWalkable(x, y)) continue;

      const dx = x - origin.x;
      const dy = y - origin.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = { x, y };
      }
    }
  }

  return best;
}

function findFarmSpot(
  grid: WorldGrid,
  anchor: TileCoord,
  structures: readonly Structure[],
  maxRadius: number
): TileCoord | null {
  // Prefer fertile soil first; fall back to open grass if no fertile tile nearby
  let fallback: TileCoord | null = null;

  for (let r = 2; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = anchor.x + dx;
        const y = anchor.y + dy;
        const tile = grid.getTile(x, y);
        if (!tile || !grid.isWalkable(x, y)) continue;
        if (tile.structureId !== null) continue;
        if (tile.resource && tile.resource.amount > 0) continue;

        const tooCloseToBuilding = structures.some(
          (s) =>
            s.kind !== 'grave' &&
            s.kind !== 'farm' &&
            Math.abs(s.x - x) <= 1 &&
            Math.abs(s.y - y) <= 1
        );
        if (tooCloseToBuilding) continue;

        if (tile.terrain === 'fertile') {
          return { x, y };
        }
        if (!fallback && tile.terrain === 'grass') {
          fallback = { x, y };
        }
      }
    }
  }
  return fallback;
}

function findBuildSpot(
  grid: WorldGrid,
  anchor: TileCoord,
  structures: readonly Structure[],
  minRadius: number,
  maxRadius: number
): TileCoord | null {
  for (let r = minRadius; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = anchor.x + dx;
        const y = anchor.y + dy;
        const tile = grid.getTile(x, y);
        if (!tile || !grid.isWalkable(x, y)) continue;
        if (tile.structureId !== null) continue;
        if (tile.resource && tile.resource.amount > 0) continue;
        if (tile.terrain !== 'grass' && tile.terrain !== 'fertile' && tile.terrain !== 'sand') {
          continue;
        }

        const tooClose = structures.some(
          (s) => s.kind !== 'grave' && Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1
        );
        if (tooClose) continue;

        return { x, y };
      }
    }
  }
  return null;
}

function findOpenTileNear(
  grid: WorldGrid,
  center: TileCoord,
  radius: number,
  prng: PRNG
): TileCoord | null {
  for (let attempt = 0; attempt < 18; attempt++) {
    const x = center.x + prng.int(-radius, radius);
    const y = center.y + prng.int(-radius, radius);
    const tile = grid.getTile(x, y);
    if (!tile || !grid.isWalkable(x, y) || tile.structureId) continue;
    return { x, y };
  }
  return null;
}
