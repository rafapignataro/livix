import type { PRNG } from '../core/prng';

export interface Settlement {
  id: string;
  name: string;
  centerX: number;
  centerY: number;
  foundedDay: number;
  founderIds: number[];
  colorIndex: number;
}

const MASC_PREFIXES = ['Vale', 'Bosque', 'Refúgio', 'Recanto', 'Campo'] as const;
const MASC_SUFFIXES = [
  'Verde',
  'Manso',
  'Alto',
  'Sereno',
  'Dourado',
  'Novo',
  'Antigo',
  'do Sol',
  'das Águas',
  'das Brisas',
] as const;

const FEM_PREFIXES = ['Clareira', 'Vila', 'Margem', 'Aldeia'] as const;
const FEM_SUFFIXES = [
  'Verde',
  'Mansa',
  'Alta',
  'Serena',
  'Dourada',
  'Nova',
  'Antiga',
  'do Sol',
  'das Águas',
  'das Brisas',
] as const;

export function generateSettlementName(
  existing: readonly Settlement[],
  prng: PRNG
): string {
  const used = new Set(existing.map((s) => s.name));
  for (let attempt = 0; attempt < 24; attempt++) {
    const candidate = prng.chance(0.55)
      ? `${prng.pick(MASC_PREFIXES)} ${prng.pick(MASC_SUFFIXES)}`
      : `${prng.pick(FEM_PREFIXES)} ${prng.pick(FEM_SUFFIXES)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `Assentamento ${existing.length + 1}`;
}

export function createSettlement(params: {
  id: string;
  name: string;
  centerX: number;
  centerY: number;
  foundedDay: number;
  founderIds: number[];
  colorIndex: number;
}): Settlement {
  return {
    id: params.id,
    name: params.name,
    centerX: params.centerX,
    centerY: params.centerY,
    foundedDay: params.foundedDay,
    founderIds: [...params.founderIds],
    colorIndex: params.colorIndex,
  };
}

export function cloneSettlement(s: Settlement): Settlement {
  return {
    ...s,
    founderIds: [...s.founderIds],
  };
}
