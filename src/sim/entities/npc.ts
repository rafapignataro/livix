import type { PRNG } from '../core/prng';
import type { TileCoord } from '../world/types';
import type { KnownLocation, NpcMemory } from './memory';

export type AgeStage = 'baby' | 'child' | 'adult' | 'elder';
export type Facing = 'n' | 's' | 'e' | 'w';
export type DeathCause = 'old_age' | 'starvation' | 'hypothermia' | 'predator';

export type SkillKey =
  | 'foraging'
  | 'woodcutting'
  | 'building'
  | 'farming'
  | 'stewardship'
  | 'hunting'
  | 'guarding'
  | 'herding';

export type NpcSkills = Record<SkillKey, number>;

export type ProfessionKind =
  | 'none'
  | 'gatherer'
  | 'woodcutter'
  | 'builder'
  | 'farmer'
  | 'steward'
  | 'hunter'
  | 'guard'
  | 'herder';

export type NpcActivity =
  | 'idle'
  | 'walking'
  | 'foraging'
  | 'chopping'
  | 'building'
  | 'farming'
  | 'crafting'
  | 'hunting'
  | 'guarding'
  | 'herding'
  | 'fleeing'
  | 'eating'
  | 'sleeping'
  | 'talking'
  | 'warming';

export type ActionKind =
  | 'eat_carried'
  | 'eat_from_stockpile'
  | 'forage_berries'
  | 'deposit_resources'
  | 'rest_sleep'
  | 'warm_up'
  | 'socialize'
  | 'gather_wood'
  | 'build_campfire'
  | 'refuel_campfire'
  | 'build_stockpile'
  | 'build_hut'
  | 'upgrade_hut'
  | 'build_farm'
  | 'harvest_farm'
  | 'build_workshop'
  | 'craft_tool'
  | 'equip_tool'
  | 'hunt_animal'
  | 'build_pen'
  | 'tame_animal'
  | 'tend_pen'
  | 'guard_attack'
  | 'patrol_village'
  | 'flee_predator'
  | 'wander';

/**
 * Vital needs in [0, 100]: 100 = fully satisfied, 0 = critical emergency.
 */
export interface NpcNeeds {
  hunger: number;
  energy: number;
  warmth: number;
  social: number;
}

/**
 * Continuous personality traits in [-1, 1], inherited with small mutation across generations.
 */
export interface NpcTraits {
  /** -1 = Preguiçoso, +1 = Trabalhador */
  diligence: number;
  /** -1 = Solitário, +1 = Sociável */
  sociability: number;
  /** -1 = Caseiro, +1 = Explorador */
  curiosity: number;
  /** -1 = Imprudente, +1 = Cauteloso */
  caution: number;
}

/**
 * Semantic genetic appearance indices (mapped to colors/sprites ONLY inside src/render/).
 */
export interface NpcAppearance {
  skinToneIndex: number;
  hairToneIndex: number;
  outfitToneIndex: number;
}

export interface NpcInventory {
  berries: number;
  wood: number;
  hasTool: boolean;
}

export interface DecisionBreakdown {
  action: ActionKind;
  label: string;
  score: number;
  reason: string;
  chosen: boolean;
}

export interface ActiveTask {
  action: ActionKind;
  label: string;
  targetTile: TileCoord | null;
  targetNpcId: number | null;
  targetStructureId: string | null;
  targetAnimalId?: number | null;
  /** Remaining work ticks once arrived at the target. */
  workTicksRemaining: number;
  workTicksTotal: number;
  /** Whether the NPC has started executing the work portion (vs still walking). */
  working: boolean;
  startedTick: number;
}

export interface Npc {
  id: number;
  name: string;
  sex: 'female' | 'male';
  ageStage: AgeStage;
  /** Age in simulated days (used for biological milestones). */
  ageDays: number;
  /** Health in [0, 100]; drops only during severe starvation or hypothermia. */
  health: number;
  alive: boolean;
  bornDay: number;
  deathDay: number | null;
  deathCause: DeathCause | null;

  /** Genealogy & family bonds */
  generation: number;
  parentIds: number[];
  partnerId: number | null;
  exPartnerIds: number[];
  childrenIds: number[];
  settlementId: string;
  homeStructureId: string | null;
  lastChildBirthTick: number;

  /** Continuous tile-space coordinates (e.g. 56.5, 52.0). */
  x: number;
  y: number;
  /** Previous tick coordinates used by renderer for 60 FPS lerp interpolation. */
  prevX: number;
  prevY: number;

  facing: Facing;
  activity: NpcActivity;

  needs: NpcNeeds;
  /** Derived mood in [0, 100] shaped by needs + personal memories. */
  mood: number;
  traits: NpcTraits;
  skills: NpcSkills;
  memories: NpcMemory[];
  mentalMap: KnownLocation[];
  appearance: NpcAppearance;
  inventory: NpcInventory;

  /** Current A* path (sequence of tile coordinates to step through). */
  path: TileCoord[];
  activeTask: ActiveTask | null;
  /** Last Utility AI decision scores for transparent inspection in NpcInspector. */
  lastDecisionBreakdown: DecisionBreakdown[];
  lastDecisionTick: number;
  /** Cooldown tick to avoid spam-interrupting urgent tasks. */
  lastInterruptTick: number;
}

/** Life-stage thresholds in virtual days (calibrated so generations & seasons align cleanly). */
export const BABY_MAX_DAYS = 2;
export const CHILD_MAX_DAYS = 6;
export const ADULT_MAX_DAYS = 30;
export const ELDER_MORTALITY_START_DAYS = 35;
export const ELDER_MAX_DAYS = 48;

export const SKILL_KEYS: readonly SkillKey[] = [
  'foraging',
  'woodcutting',
  'building',
  'farming',
  'stewardship',
  'hunting',
  'guarding',
  'herding',
];

const PROFESSION_THRESHOLD_XP = 12;

const FEMALE_NAMES = [
  'Lina',
  'Maira',
  'Sora',
  'Elena',
  'Nara',
  'Kira',
  'Talia',
  'Iara',
  'Clara',
  'Ayla',
  'Maya',
  'Flora',
  'Yara',
  'Vera',
  'Nina',
  'Dora',
  'Luna',
  'Iris',
  'Lia',
  'Alba',
  'Cora',
  'Freya',
  'Zara',
  'Bela',
] as const;

const MALE_NAMES = [
  'Theo',
  'Kael',
  'Bento',
  'Davi',
  'Orin',
  'Ruan',
  'Caio',
  'Gael',
  'Lucca',
  'Milo',
  'Ravi',
  'Enzo',
  'Noa',
  'Hugo',
  'Otto',
  'Levi',
  'Tito',
  'Breno',
  'Ciro',
  'Iago',
  'Nilo',
  'Téo',
  'Yuri',
  'Vitor',
] as const;

export function emptySkills(): NpcSkills {
  return {
    foraging: 0,
    woodcutting: 0,
    building: 0,
    farming: 0,
    stewardship: 0,
    hunting: 0,
    guarding: 0,
    herding: 0,
  };
}

/**
 * Derives an NPC's emergent profession purely from their dominant accumulated skill XP.
 */
export function getDominantProfession(npc: Npc): ProfessionKind {
  if (npc.ageStage === 'baby' || npc.ageStage === 'child') return 'none';

  let bestSkill: SkillKey | null = null;
  let bestXp = PROFESSION_THRESHOLD_XP;

  for (const key of SKILL_KEYS) {
    if (npc.skills[key] >= bestXp) {
      bestXp = npc.skills[key];
      bestSkill = key;
    }
  }

  switch (bestSkill) {
    case 'foraging':
      return 'gatherer';
    case 'woodcutting':
      return 'woodcutter';
    case 'building':
      return 'builder';
    case 'farming':
      return 'farmer';
    case 'stewardship':
      return 'steward';
    case 'hunting':
      return 'hunter';
    case 'guarding':
      return 'guard';
    case 'herding':
      return 'herder';
    default:
      return 'none';
  }
}

export function getSkillLevel(xp: number): number {
  return Math.min(5, Math.floor(xp / 20) + 1);
}

/**
 * Utility AI reinforcement multiplier derived from skill XP (1.0 -> 1.65).
 * Causes natural specialization without scripted job assignments.
 */
export function skillAffinityMultiplier(xp: number): number {
  return 1 + Math.min(100, Math.max(0, xp)) * 0.0065;
}

/**
 * Work duration speed multiplier from skill + optional tool (faster completion).
 */
export function computeWorkSpeedFactor(xp: number, hasTool: boolean): number {
  const skillBonus = 1 + Math.min(100, xp) * 0.0045;
  const toolBonus = hasTool ? 1.3 : 1.0;
  return skillBonus * toolBonus;
}

export function pickUniqueName(
  sex: 'female' | 'male',
  existingNpcs: readonly Npc[],
  prng: PRNG
): string {
  const pool = sex === 'female' ? FEMALE_NAMES : MALE_NAMES;
  const usedNames = new Set(existingNpcs.map((n) => n.name));
  const unused = pool.filter((name) => !usedNames.has(name));
  if (unused.length > 0) {
    return prng.pick(unused);
  }
  const base = prng.pick(pool);
  const count = existingNpcs.filter((n) => n.name.startsWith(base)).length;
  return `${base} ${toRoman(count + 1)}`;
}

export function createFounderCouple(
  prng: PRNG,
  walkableNearSpawn: (offsetX: number, offsetY: number) => TileCoord
): Npc[] {
  const nameA = prng.pick(FEMALE_NAMES);
  const nameB = prng.pick(MALE_NAMES);

  const posA = walkableNearSpawn(-1, 0);
  const posB = walkableNearSpawn(1, 0);

  const founderA = createNpc({
    id: 1,
    name: nameA,
    sex: 'female',
    ageStage: 'adult',
    ageDays: 10,
    bornDay: 1,
    generation: 1,
    parentIds: [],
    partnerId: 2,
    x: posA.x,
    y: posA.y,
    traits: {
      diligence: round2(prng.float(0.15, 0.75)),
      sociability: round2(prng.float(0.1, 0.7)),
      curiosity: round2(prng.float(-0.2, 0.55)),
      caution: round2(prng.float(0.2, 0.8)),
    },
    appearance: {
      skinToneIndex: prng.int(0, 3),
      hairToneIndex: prng.int(0, 4),
      outfitToneIndex: 0,
    },
    initialBerries: 1,
  });

  const founderB = createNpc({
    id: 2,
    name: nameB,
    sex: 'male',
    ageStage: 'adult',
    ageDays: 11,
    bornDay: 1,
    generation: 1,
    parentIds: [],
    partnerId: 1,
    x: posB.x,
    y: posB.y,
    traits: {
      diligence: round2(prng.float(0.25, 0.85)),
      sociability: round2(prng.float(-0.1, 0.65)),
      curiosity: round2(prng.float(0.15, 0.8)),
      caution: round2(prng.float(-0.15, 0.5)),
    },
    appearance: {
      skinToneIndex: prng.int(0, 3),
      hairToneIndex: prng.int(0, 4),
      outfitToneIndex: 1,
    },
    initialBerries: 1,
  });

  return [founderA, founderB];
}

export function createChildNpc(params: {
  id: number;
  parentA: Npc;
  parentB: Npc;
  existingNpcs: readonly Npc[];
  bornDay: number;
  x: number;
  y: number;
  homeStructureId: string | null;
  prng: PRNG;
}): Npc {
  const { id, parentA, parentB, existingNpcs, bornDay, x, y, homeStructureId, prng } =
    params;

  // Keep small founding villages demographically balanced so a random same-sex streak never extinguishes G2
  const siblingSexes = parentA.childrenIds
    .map((cid) => existingNpcs.find((n) => n.id === cid))
    .filter((n): n is Npc => Boolean(n && n.alive))
    .map((n) => n.sex);
  let sex: 'female' | 'male';
  if (
    siblingSexes.length >= 1 &&
    existingNpcs.filter((n) => n.alive).length <= 10 &&
    siblingSexes.every((s) => s === siblingSexes[0])
  ) {
    sex = siblingSexes[0] === 'female' ? 'male' : 'female';
  } else {
    sex = prng.chance(0.5) ? 'female' : 'male';
  }
  const name = pickUniqueName(sex, existingNpcs, prng);

  const inheritTrait = (a: number, b: number): number => {
    const blend = prng.float(0.35, 0.65);
    const base = a * blend + b * (1 - blend);
    const mutation = prng.float(-0.18, 0.18);
    return round2(Math.max(-1, Math.min(1, base + mutation)));
  };

  const inheritIndex = (a: number, b: number, maxExclusive: number): number => {
    if (prng.chance(0.15)) {
      return prng.int(0, maxExclusive - 1);
    }
    return prng.chance(0.5) ? a : b;
  };

  const traits: NpcTraits = {
    diligence: inheritTrait(parentA.traits.diligence, parentB.traits.diligence),
    sociability: inheritTrait(parentA.traits.sociability, parentB.traits.sociability),
    curiosity: inheritTrait(parentA.traits.curiosity, parentB.traits.curiosity),
    caution: inheritTrait(parentA.traits.caution, parentB.traits.caution),
  };

  const appearance: NpcAppearance = {
    skinToneIndex: inheritIndex(
      parentA.appearance.skinToneIndex,
      parentB.appearance.skinToneIndex,
      4
    ),
    hairToneIndex: inheritIndex(
      parentA.appearance.hairToneIndex,
      parentB.appearance.hairToneIndex,
      5
    ),
    outfitToneIndex: prng.int(0, 4),
  };

  const generation = Math.max(parentA.generation, parentB.generation) + 1;

  return createNpc({
    id,
    name,
    sex,
    ageStage: 'baby',
    ageDays: 0,
    bornDay,
    generation,
    parentIds: [parentA.id, parentB.id],
    partnerId: null,
    settlementId: parentA.settlementId,
    homeStructureId,
    x,
    y,
    traits,
    appearance,
    initialBerries: 0,
  });
}

function createNpc(params: {
  id: number;
  name: string;
  sex: 'female' | 'male';
  ageStage: AgeStage;
  ageDays: number;
  bornDay: number;
  generation: number;
  parentIds: number[];
  partnerId: number | null;
  settlementId?: string;
  homeStructureId?: string | null;
  x: number;
  y: number;
  traits: NpcTraits;
  appearance: NpcAppearance;
  initialBerries: number;
}): Npc {
  return {
    id: params.id,
    name: params.name,
    sex: params.sex,
    ageStage: params.ageStage,
    ageDays: params.ageDays,
    health: 100,
    alive: true,
    bornDay: params.bornDay,
    deathDay: null,
    deathCause: null,
    generation: params.generation,
    parentIds: [...params.parentIds],
    partnerId: params.partnerId,
    exPartnerIds: [],
    childrenIds: [],
    settlementId: params.settlementId ?? 'settlement-1',
    homeStructureId: params.homeStructureId ?? null,
    lastChildBirthTick: -10000,
    x: params.x,
    y: params.y,
    prevX: params.x,
    prevY: params.y,
    facing: 's',
    activity: 'idle',
    needs: {
      hunger: 84,
      energy: 92,
      warmth: 88,
      social: 80,
    },
    mood: 82,
    traits: params.traits,
    skills: emptySkills(),
    memories: [],
    mentalMap: [],
    appearance: params.appearance,
    inventory: {
      berries: params.initialBerries,
      wood: 0,
      hasTool: false,
    },
    path: [],
    activeTask: null,
    lastDecisionBreakdown: [],
    lastDecisionTick: -1,
    lastInterruptTick: -100,
  };
}

export function stageForAgeDays(ageDays: number): AgeStage {
  if (ageDays < BABY_MAX_DAYS) return 'baby';
  if (ageDays < CHILD_MAX_DAYS) return 'child';
  if (ageDays < ADULT_MAX_DAYS) return 'adult';
  return 'elder';
}

export function ageDaysToDisplayYears(ageDays: number): number {
  return Math.floor(ageDays * 1.9);
}

export function cloneNpc(npc: Npc): Npc {
  return {
    ...npc,
    parentIds: [...npc.parentIds],
    exPartnerIds: [...npc.exPartnerIds],
    childrenIds: [...npc.childrenIds],
    needs: { ...npc.needs },
    traits: { ...npc.traits },
    skills: { ...npc.skills },
    memories: npc.memories.map((m) => ({
      ...m,
      aiEffect: m.aiEffect ? { ...m.aiEffect } : null,
    })),
    mentalMap: npc.mentalMap.map((k) => ({ ...k })),
    appearance: { ...npc.appearance },
    inventory: { ...npc.inventory },
    path: npc.path.map((p) => ({ ...p })),
    activeTask: npc.activeTask
      ? {
          ...npc.activeTask,
          targetTile: npc.activeTask.targetTile ? { ...npc.activeTask.targetTile } : null,
        }
      : null,
    lastDecisionBreakdown: npc.lastDecisionBreakdown.map((d) => ({ ...d })),
  };
}

export function formatProfessionLabel(profession: ProfessionKind): string {
  switch (profession) {
    case 'gatherer':
      return 'Coletor';
    case 'woodcutter':
      return 'Lenhador';
    case 'builder':
      return 'Construtor';
    case 'farmer':
      return 'Agricultor';
    case 'steward':
      return 'Despenseiro';
    case 'hunter':
      return 'Caçador';
    case 'guard':
      return 'Guarda';
    case 'herder':
      return 'Criador';
    case 'none':
      return 'Aprendiz';
  }
}

export function formatSkillLabel(skill: SkillKey): string {
  switch (skill) {
    case 'foraging':
      return 'Coleta';
    case 'woodcutting':
      return 'Lenha';
    case 'building':
      return 'Construção';
    case 'farming':
      return 'Agricultura';
    case 'stewardship':
      return 'Estoque';
    case 'hunting':
      return 'Caça';
    case 'guarding':
      return 'Guarda';
    case 'herding':
      return 'Pecuária';
  }
}

export function formatAgeStageLabel(stage: AgeStage): string {
  switch (stage) {
    case 'baby':
      return 'Bebê';
    case 'child':
      return 'Criança';
    case 'adult':
      return 'Adulto';
    case 'elder':
      return 'Idoso';
  }
}

export function formatDeathCauseLabel(cause: DeathCause): string {
  switch (cause) {
    case 'old_age':
      return 'velhice';
    case 'starvation':
      return 'inanição';
    case 'hypothermia':
      return 'hipotermia';
    case 'predator':
      return 'ataque de predador';
  }
}

export function formatTraitLabel(axis: keyof NpcTraits, value: number): string {
  if (axis === 'diligence') {
    if (value >= 0.35) return 'Trabalhador';
    if (value <= -0.35) return 'Tranquilo';
    return 'Equilibrado';
  }
  if (axis === 'sociability') {
    if (value >= 0.35) return 'Sociável';
    if (value <= -0.35) return 'Solitário';
    return 'Reservado';
  }
  if (axis === 'curiosity') {
    if (value >= 0.35) return 'Explorador';
    if (value <= -0.35) return 'Caseiro';
    return 'Observador';
  }
  if (value >= 0.35) return 'Cauteloso';
  if (value <= -0.35) return 'Audacioso';
  return 'Prudente';
}

export function formatActivityLabel(activity: NpcActivity): string {
  switch (activity) {
    case 'idle':
      return 'Ocioso';
    case 'walking':
      return 'Caminhando';
    case 'foraging':
      return 'Colhendo frutas';
    case 'chopping':
      return 'Coletando madeira';
    case 'building':
      return 'Construindo';
    case 'farming':
      return 'Cultivando horta';
    case 'crafting':
      return 'Forjando ferramenta';
    case 'hunting':
      return 'Caçando';
    case 'guarding':
      return 'Protegendo a vila';
    case 'herding':
      return 'Cuidando de animais';
    case 'fleeing':
      return 'Fugindo de predador';
    case 'eating':
      return 'Comendo';
    case 'sleeping':
      return 'Dormindo';
    case 'talking':
      return 'Conversando';
    case 'warming':
      return 'Aquecendo-se';
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toRoman(n: number): string {
  const numerals: Array<[number, string]> = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rem = n;
  let out = '';
  for (const [val, sym] of numerals) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out || String(n);
}
