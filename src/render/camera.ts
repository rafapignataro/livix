import type { Container } from 'pixi.js';
import type { TileCoord } from '../sim';
import { TILE_SIZE } from './constants';

export interface VisibleTileBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface WorldClickEvent {
  tile: TileCoord;
  worldTileX: number;
  worldTileY: number;
}

export interface CameraCallbacks {
  onHoverTile?: (coord: TileCoord | null) => void;
  onClickWorld?: (event: WorldClickEvent) => void;
  onShiftDragTile?: (coord: TileCoord) => void;
  onManualPan?: () => void;
}

const MIN_ZOOM = 0.45;
const MAX_ZOOM = 4.5;
const KEY_PAN_SPEED = 460; // screen px per second

export class Camera {
  private readonly worldRoot: Container;
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: CameraCallbacks;
  private worldPxWidth: number;
  private worldPxHeight: number;

  private zoom = 1.6;
  private isDragging = false;
  private dragMoved = false;
  private isShiftPainting = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastHoverKey = '';
  private pressedKeys = new Set<string>();

  constructor(
    worldRoot: Container,
    canvas: HTMLCanvasElement,
    worldTilesWidth: number,
    worldTilesHeight: number,
    callbacks: CameraCallbacks = {}
  ) {
    this.worldRoot = worldRoot;
    this.canvas = canvas;
    this.worldPxWidth = worldTilesWidth * TILE_SIZE;
    this.worldPxHeight = worldTilesHeight * TILE_SIZE;
    this.callbacks = callbacks;

    this.worldRoot.scale.set(this.zoom);
    this.bindEvents();
  }

  setWorldSize(worldTilesWidth: number, worldTilesHeight: number): void {
    this.worldPxWidth = worldTilesWidth * TILE_SIZE;
    this.worldPxHeight = worldTilesHeight * TILE_SIZE;
    this.clampPosition();
  }

  getZoom(): number {
    return this.zoom;
  }

  centerOnTile(tx: number, ty: number, targetZoom?: number): void {
    if (typeof targetZoom === 'number') {
      this.zoom = clamp(targetZoom, MIN_ZOOM, MAX_ZOOM);
      this.worldRoot.scale.set(this.zoom);
    }

    const rect = this.canvas.getBoundingClientRect();
    const viewW = rect.width || window.innerWidth;
    const viewH = rect.height || window.innerHeight;

    const worldX = (tx + 0.5) * TILE_SIZE;
    const worldY = (ty + 0.5) * TILE_SIZE;

    this.worldRoot.x = viewW * 0.5 - worldX * this.zoom;
    this.worldRoot.y = viewH * 0.5 - worldY * this.zoom;
    this.clampPosition();
  }

  /**
   * Smoothly tracks a moving target (e.g. a selected NPC) at 60 FPS.
   */
  followWorldTile(worldTileX: number, worldTileY: number, deltaSeconds: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewW = rect.width || window.innerWidth;
    const viewH = rect.height || window.innerHeight;

    const desiredX = viewW * 0.5 - (worldTileX + 0.5) * TILE_SIZE * this.zoom;
    const desiredY = viewH * 0.5 - (worldTileY + 0.5) * TILE_SIZE * this.zoom;

    const blend = 1 - Math.exp(-8 * deltaSeconds);
    this.worldRoot.x += (desiredX - this.worldRoot.x) * blend;
    this.worldRoot.y += (desiredY - this.worldRoot.y) * blend;
    this.clampPosition();
  }

  /**
   * Called each render frame (60 FPS) to handle smooth keyboard panning (WASD / Arrow keys).
   */
  update(deltaSeconds: number): void {
    if (this.pressedKeys.size === 0) return;

    let dx = 0;
    let dy = 0;
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) dy += 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) dy -= 1;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) dx += 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) dx -= 1;

    if (dx === 0 && dy === 0) return;
    this.callbacks.onManualPan?.();

    const len = Math.hypot(dx, dy);
    const step = KEY_PAN_SPEED * deltaSeconds;
    this.worldRoot.x += (dx / len) * step;
    this.worldRoot.y += (dy / len) * step;
    this.clampPosition();
  }

  screenToWorldTileFloat(
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;

    const worldX = (sx - this.worldRoot.x) / this.zoom;
    const worldY = (sy - this.worldRoot.y) / this.zoom;

    const tx = worldX / TILE_SIZE;
    const ty = worldY / TILE_SIZE;
    const maxTx = this.worldPxWidth / TILE_SIZE;
    const maxTy = this.worldPxHeight / TILE_SIZE;

    if (tx < 0 || ty < 0 || tx >= maxTx || ty >= maxTy) return null;
    return { x: tx, y: ty };
  }

  screenToTile(clientX: number, clientY: number): TileCoord | null {
    const f = this.screenToWorldTileFloat(clientX, clientY);
    if (!f) return null;
    return { x: Math.floor(f.x), y: Math.floor(f.y) };
  }

  getVisibleTileBounds(gridWidth: number, gridHeight: number): VisibleTileBounds {
    const rect = this.canvas.getBoundingClientRect();
    const leftWorld = -this.worldRoot.x / this.zoom;
    const topWorld = -this.worldRoot.y / this.zoom;
    const rightWorld = (rect.width - this.worldRoot.x) / this.zoom;
    const bottomWorld = (rect.height - this.worldRoot.y) / this.zoom;

    return {
      minX: Math.max(0, Math.floor(leftWorld / TILE_SIZE) - 1),
      minY: Math.max(0, Math.floor(topWorld / TILE_SIZE) - 1),
      maxX: Math.min(gridWidth - 1, Math.ceil(rightWorld / TILE_SIZE) + 1),
      maxY: Math.min(gridHeight - 1, Math.ceil(bottomWorld / TILE_SIZE) + 1),
    };
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 1) return;

    if (e.shiftKey && e.button === 0 && this.callbacks.onShiftDragTile) {
      this.isShiftPainting = true;
      const coord = this.screenToTile(e.clientX, e.clientY);
      if (coord) this.callbacks.onShiftDragTile(coord);
      return;
    }

    this.isDragging = true;
    this.dragMoved = false;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.canvas.style.cursor = 'grabbing';
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.isShiftPainting && this.callbacks.onShiftDragTile) {
      const coord = this.screenToTile(e.clientX, e.clientY);
      if (coord) this.callbacks.onShiftDragTile(coord);
      return;
    }

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      if (
        !this.dragMoved &&
        Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) > 4
      ) {
        this.dragMoved = true;
        this.callbacks.onManualPan?.();
      }

      this.worldRoot.x += dx;
      this.worldRoot.y += dy;
      this.clampPosition();
      return;
    }

    if (e.target === this.canvas) {
      const coord = this.screenToTile(e.clientX, e.clientY);
      const key = coord ? `${coord.x},${coord.y}` : '';
      if (key !== this.lastHoverKey) {
        this.lastHoverKey = key;
        this.callbacks.onHoverTile?.(coord);
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.isShiftPainting) {
      this.isShiftPainting = false;
      return;
    }

    if (!this.isDragging) return;
    this.isDragging = false;
    this.canvas.style.cursor = 'grab';

    if (!this.dragMoved && e.target === this.canvas) {
      const f = this.screenToWorldTileFloat(e.clientX, e.clientY);
      if (f) {
        this.callbacks.onClickWorld?.({
          tile: { x: Math.floor(f.x), y: Math.floor(f.y) },
          worldTileX: f.x,
          worldTileY: f.y,
        });
      }
    }
  };

  private handlePointerLeave = (): void => {
    if (this.lastHoverKey !== '') {
      this.lastHoverKey = '';
      this.callbacks.onHoverTile?.(null);
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const worldBeforeX = (sx - this.worldRoot.x) / this.zoom;
    const worldBeforeY = (sy - this.worldRoot.y) / this.zoom;

    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.worldRoot.scale.set(this.zoom);

    this.worldRoot.x = sx - worldBeforeX * this.zoom;
    this.worldRoot.y = sy - worldBeforeY * this.zoom;
    this.clampPosition();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.pressedKeys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.code);
  };

  private clampPosition(): void {
    const rect = this.canvas.getBoundingClientRect();
    const viewW = rect.width || window.innerWidth;
    const viewH = rect.height || window.innerHeight;

    const scaledW = this.worldPxWidth * this.zoom;
    const scaledH = this.worldPxHeight * this.zoom;

    const margin = 120;
    const minX = Math.min(margin, viewW - scaledW - margin);
    const maxX = Math.max(viewW - margin, margin);
    const minY = Math.min(margin, viewH - scaledH - margin);
    const maxY = Math.max(viewH - margin, margin);

    this.worldRoot.x = clamp(this.worldRoot.x, minX, maxX);
    this.worldRoot.y = clamp(this.worldRoot.y, minY, maxY);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
