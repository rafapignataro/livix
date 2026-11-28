import type { Npc } from './npc';

export interface SerializedRelationships {
  /** Key format: "minId:maxId" -> affinity in [-100, 100]. */
  affinities: Record<string, number>;
}

export const COUPLE_AFFINITY_THRESHOLD = 45;
export const REKINDLE_EX_AFFINITY_THRESHOLD = 72;
export const SEPARATION_AFFINITY_THRESHOLD = 12;

/**
 * Symmetric social relationship graph between NPCs (-100 to +100) plus kinship helpers.
 */
export class RelationshipGraph {
  private affinities = new Map<string, number>();

  static deserialize(data: SerializedRelationships): RelationshipGraph {
    const graph = new RelationshipGraph();
    for (const [key, val] of Object.entries(data.affinities)) {
      graph.affinities.set(key, clampAffinity(val));
    }
    return graph;
  }

  serialize(): SerializedRelationships {
    const affinities: Record<string, number> = {};
    for (const [key, val] of this.affinities.entries()) {
      affinities[key] = Math.round(val * 10) / 10;
    }
    return { affinities };
  }

  getAffinity(idA: number, idB: number): number {
    if (idA === idB) return 100;
    return this.affinities.get(pairKey(idA, idB)) ?? 0;
  }

  setAffinity(idA: number, idB: number, value: number): void {
    if (idA === idB) return;
    this.affinities.set(pairKey(idA, idB), clampAffinity(value));
  }

  adjustAffinity(idA: number, idB: number, delta: number): number {
    if (idA === idB) return 100;
    const next = clampAffinity(this.getAffinity(idA, idB) + delta);
    this.affinities.set(pairKey(idA, idB), next);
    return next;
  }

  getTopRelations(
    npcId: number,
    allNpcs: readonly Npc[],
    limit = 5
  ): Array<{ npcId: number; name: string; affinity: number; alive: boolean }> {
    const list: Array<{ npcId: number; name: string; affinity: number; alive: boolean }> =
      [];
    for (const other of allNpcs) {
      if (other.id === npcId) continue;
      const aff = this.getAffinity(npcId, other.id);
      if (Math.abs(aff) < 1) continue;
      list.push({
        npcId: other.id,
        name: other.name,
        affinity: Math.round(aff),
        alive: other.alive,
      });
    }
    list.sort((a, b) => b.affinity - a.affinity);
    return list.slice(0, limit);
  }
}

export function isDirectLineage(a: Npc, b: Npc): boolean {
  if (a.parentIds.includes(b.id) || b.parentIds.includes(a.id)) return true;
  if (a.childrenIds.includes(b.id) || b.childrenIds.includes(a.id)) return true;
  return false;
}

export function areSiblings(a: Npc, b: Npc): boolean {
  if (a.parentIds.length === 0 || b.parentIds.length === 0) return false;
  for (const pid of a.parentIds) {
    if (b.parentIds.includes(pid)) return true;
  }
  return false;
}

export function areGrandparentGrandchild(
  a: Npc,
  b: Npc,
  npcById: ReadonlyMap<number, Npc>
): boolean {
  for (const pid of a.parentIds) {
    const parent = npcById.get(pid);
    if (parent && parent.parentIds.includes(b.id)) return true;
  }
  for (const pid of b.parentIds) {
    const parent = npcById.get(pid);
    if (parent && parent.parentIds.includes(a.id)) return true;
  }
  return false;
}

/**
 * Checks whether two living single adults can form a couple:
 * - Always forbids direct parent/child and grandparent/grandchild.
 * - Avoids siblings whenever any unrelated eligible adult exists in the village,
 *   allowing the G2 founding generation (children of the single starting couple)
 *   to continue the lineage cleanly without extinction.
 */
export function canFormCouple(
  a: Npc,
  b: Npc,
  allNpcs: readonly Npc[],
  npcById: ReadonlyMap<number, Npc>
): boolean {
  if (!a.alive || !b.alive || a.id === b.id) return false;
  if (a.ageStage !== 'adult' || b.ageStage !== 'adult') return false;
  if (a.partnerId !== null || b.partnerId !== null) return false;
  if (a.sex === b.sex) return false;
  if (isDirectLineage(a, b)) return false;
  if (areGrandparentGrandchild(a, b, npcById)) return false;

  if (areSiblings(a, b)) {
    // Allow siblings ONLY when no non-sibling single opposite-sex adult exists (G2 founder bottleneck)
    const hasNonSiblingOption = allNpcs.some(
      (other) =>
        other.alive &&
        other.id !== a.id &&
        other.ageStage === 'adult' &&
        other.partnerId === null &&
        other.sex !== a.sex &&
        !isDirectLineage(a, other) &&
        !areGrandparentGrandchild(a, other, npcById) &&
        !areSiblings(a, other)
    );
    if (hasNonSiblingOption) return false;
  }

  return true;
}

function pairKey(idA: number, idB: number): string {
  return idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
}

function clampAffinity(v: number): number {
  return Math.max(-100, Math.min(100, v));
}
