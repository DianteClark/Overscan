import type { Box } from "./actor";

export const COLLISION_TOP = 0x1;
export const COLLISION_BOTTOM = 0x2;
export const COLLISION_LEFT = 0x4;
export const COLLISION_RIGHT = 0x8;
export const COLLISION_ALL = 0xf;
export const TILE_PROPS = 0xf0;
export const TILE_PROP_LADDER = 0x10;

/**
 * Tile collision map for a scene. Values use GB Studio's flags: the low
 * four bits say which sides of a tile are solid, the high four bits hold
 * tile properties (ladders, slopes).
 */
export class CollisionMap {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  private readonly tiles: number[];

  constructor(tiles: number[], width: number, height: number, tileSize = 8) {
    this.tiles = tiles;
    this.width = width;
    this.height = height;
    this.tileSize = tileSize;
  }

  get pixelWidth() {
    return this.width * this.tileSize;
  }

  get pixelHeight() {
    return this.height * this.tileSize;
  }

  /** Raw tile value, tiles outside the map are solid */
  at(tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) {
      return COLLISION_ALL;
    }
    return this.tiles[ty * this.width + tx] ?? 0;
  }

  /** Same as `at` but tiles above the map are open (for jumping) */
  atOpenTop(tx: number, ty: number): number {
    if (ty < 0 && tx >= 0 && tx < this.width) return 0;
    return this.at(tx, ty);
  }

  isLadder(tx: number, ty: number): boolean {
    const v = this.at(tx, ty);
    return (v & TILE_PROPS) === TILE_PROP_LADDER && (v & COLLISION_ALL) === 0;
  }

  /** Tiles covered by a pixel box */
  tileRange(box: Box) {
    const s = this.tileSize;
    return {
      x0: Math.floor(box.x / s),
      y0: Math.floor(box.y / s),
      x1: Math.floor((box.x + box.w - 1) / s),
      y1: Math.floor((box.y + box.h - 1) / s),
    };
  }

  /**
   * Would a box moving in a direction hit a wall?
   * Checks the side flag that faces the movement direction.
   */
  blocksMove(box: Box, dx: number, dy: number): boolean {
    const moved = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
    const r = this.tileRange(moved);
    const before = this.tileRange(box);
    for (let ty = r.y0; ty <= r.y1; ty++) {
      for (let tx = r.x0; tx <= r.x1; tx++) {
        // Only tiles newly entered can block
        const wasInside =
          tx >= before.x0 &&
          tx <= before.x1 &&
          ty >= before.y0 &&
          ty <= before.y1;
        if (wasInside) continue;
        const v = this.atOpenTop(tx, ty);
        if (dx > 0 && v & COLLISION_LEFT) return true;
        if (dx < 0 && v & COLLISION_RIGHT) return true;
        if (dy > 0 && v & COLLISION_TOP) return true;
        if (dy < 0 && v & COLLISION_BOTTOM) return true;
      }
    }
    return false;
  }
}
