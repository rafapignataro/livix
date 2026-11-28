import type { WorldGrid } from './grid';
import type { TileCoord } from './types';

export interface PathfindingOptions {
  /** Maximum nodes expanded before aborting (keeps worst-case CPU strictly bounded). */
  maxExpansions?: number;
  /** Stop once within this Manhattan/Chebyshev radius of goal (useful for adjacent interactions). */
  stopDistance?: number;
}

interface HeapNode {
  idx: number;
  f: number;
}

const CARDINAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * Custom A* pathfinder on WorldGrid that respects obstacles and dynamic terrain/trail costs.
 * Because worn Desire Paths cost 0.75 vs 1.0 on grass and 1.4 in forest, paths naturally
 * converge onto existing trails and reinforce them over time.
 */
export function findPath(
  grid: WorldGrid,
  start: TileCoord,
  goal: TileCoord,
  options: PathfindingOptions = {}
): TileCoord[] | null {
  const maxExpansions = options.maxExpansions ?? 1800;
  const stopDistance = options.stopDistance ?? 0;

  if (!grid.inBounds(start.x, start.y) || !grid.inBounds(goal.x, goal.y)) {
    return null;
  }

  if (Math.abs(start.x - goal.x) + Math.abs(start.y - goal.y) <= stopDistance) {
    return [];
  }

  // If exact goal is requested and unwalkable, no path exists
  if (stopDistance === 0 && !grid.isWalkable(goal.x, goal.y)) {
    return null;
  }

  const totalTiles = grid.width * grid.height;
  const gScore = new Float32Array(totalTiles);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(totalTiles);
  cameFrom.fill(-1);
  const closed = new Uint8Array(totalTiles);

  const startIdx = grid.indexOf(start.x, start.y);
  const goalIdx = grid.indexOf(goal.x, goal.y);

  gScore[startIdx] = 0;

  const openHeap = new MinHeap();
  // Admissible heuristic: minimum possible tile cost is 0.75 (well-worn trail)
  openHeap.push({ idx: startIdx, f: heuristic(start.x, start.y, goal.x, goal.y) });

  let expansions = 0;

  while (openHeap.size > 0 && expansions < maxExpansions) {
    const current = openHeap.pop()!;
    const curIdx = current.idx;

    if (closed[curIdx] === 1) continue;
    closed[curIdx] = 1;
    expansions++;

    const cx = curIdx % grid.width;
    const cy = Math.floor(curIdx / grid.width);

    if (
      curIdx === goalIdx ||
      (stopDistance > 0 && Math.abs(cx - goal.x) + Math.abs(cy - goal.y) <= stopDistance)
    ) {
      return reconstructPath(cameFrom, curIdx, startIdx, grid.width);
    }

    const curG = gScore[curIdx]!;

    for (let d = 0; d < CARDINAL_DIRS.length; d++) {
      const [dx, dy] = CARDINAL_DIRS[d]!;
      const nx = cx + dx;
      const ny = cy + dy;
      if (!grid.inBounds(nx, ny)) continue;

      const nIdx = grid.indexOf(nx, ny);
      if (closed[nIdx] === 1) continue;

      const stepCost = grid.getMovementCost(nx, ny);
      if (!Number.isFinite(stepCost)) continue;

      const tentativeG = curG + stepCost;
      if (tentativeG < gScore[nIdx]!) {
        cameFrom[nIdx] = curIdx;
        gScore[nIdx] = tentativeG;
        const f = tentativeG + heuristic(nx, ny, goal.x, goal.y);
        openHeap.push({ idx: nIdx, f });
      }
    }
  }

  return null;
}

function heuristic(x1: number, y1: number, x2: number, y2: number): number {
  return (Math.abs(x1 - x2) + Math.abs(y1 - y2)) * 0.75;
}

function reconstructPath(
  cameFrom: Int32Array,
  endIdx: number,
  startIdx: number,
  width: number
): TileCoord[] {
  const reversed: TileCoord[] = [];
  let cur = endIdx;
  while (cur !== -1 && cur !== startIdx) {
    reversed.push({ x: cur % width, y: Math.floor(cur / width) });
    cur = cameFrom[cur]!;
  }
  reversed.reverse();
  return reversed;
}

class MinHeap {
  private data: HeapNode[] = [];

  get size(): number {
    return this.data.length;
  }

  push(node: HeapNode): void {
    this.data.push(node);
    this.bubbleUp(this.data.length - 1);
  }

  pop(): HeapNode | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0]!;
    const last = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(idx: number): void {
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.data[idx]!.f >= this.data[parent]!.f) break;
      const tmp = this.data[parent]!;
      this.data[parent] = this.data[idx]!;
      this.data[idx] = tmp;
      idx = parent;
    }
  }

  private sinkDown(idx: number): void {
    const len = this.data.length;
    while (true) {
      const left = idx * 2 + 1;
      const right = left + 1;
      let smallest = idx;

      if (left < len && this.data[left]!.f < this.data[smallest]!.f) {
        smallest = left;
      }
      if (right < len && this.data[right]!.f < this.data[smallest]!.f) {
        smallest = right;
      }
      if (smallest === idx) break;

      const tmp = this.data[smallest]!;
      this.data[smallest] = this.data[idx]!;
      this.data[idx] = tmp;
      idx = smallest;
    }
  }
}
