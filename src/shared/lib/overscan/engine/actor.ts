import { Container, Sprite } from "pixi.js";
import type {
  ActorDirection,
  ScriptEvent,
  SpriteResource,
} from "shared/lib/resources/types";
import { animationMapBySpriteType } from "shared/lib/sprites/helpers";
import type { Graphics } from "./graphics";
import type { CancelToken } from "./scheduler";

export const DIRECTIONS: ActorDirection[] = ["right", "left", "up", "down"];

export const directionVector = (dir: ActorDirection): [number, number] => {
  switch (dir) {
    case "left":
      return [-1, 0];
    case "right":
      return [1, 0];
    case "up":
      return [0, -1];
    default:
      return [0, 1];
  }
};

export const vectorToDirection = (
  dx: number,
  dy: number,
  fallback: ActorDirection,
): ActorDirection => {
  if (dx === 0 && dy === 0) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
};

export const oppositeDirection = (dir: ActorDirection): ActorDirection => {
  switch (dir) {
    case "left":
      return "right";
    case "right":
      return "left";
    case "up":
      return "down";
    default:
      return "up";
  }
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export interface ActorScripts {
  interact: ScriptEvent[];
  start: ScriptEvent[];
  update: ScriptEvent[];
  hit1: ScriptEvent[];
  hit2: ScriptEvent[];
  hit3: ScriptEvent[];
}

export interface ActorOptions {
  id: string;
  name: string;
  isPlayer: boolean;
  sprite?: SpriteResource;
  x: number;
  y: number;
  direction: ActorDirection;
  moveSpeed: number;
  animSpeed: number;
  animate: boolean;
  frame: number;
  pinned: boolean;
  persistent: boolean;
  collisionGroup: string;
  scripts: ActorScripts;
}

/** Special animation slots used by scene controllers (platformer jump etc) */
export type AnimOverride = number | null;

/**
 * A game object: the player, an NPC, a projectile...
 *
 * Coordinates follow GB Studio: (x, y) is the top-left pixel of the
 * actor's bottom-left 8×8 tile. The sprite is drawn up and around it.
 */
export class Actor {
  readonly id: string;
  name: string;
  readonly isPlayer: boolean;
  sprite?: SpriteResource;
  stateIndex = 0;
  x: number;
  y: number;
  direction: ActorDirection;
  moveSpeed: number;
  animSpeed: number;
  animate: boolean;
  frame: number;
  pinned: boolean;
  persistent: boolean;
  collisionGroup: string;
  scripts: ActorScripts;

  /** Hidden actors are not drawn but still update */
  hidden = false;
  /** Inactive actors are removed from play until reactivated */
  active = true;
  collisionsEnabled = true;
  /** True while the actor moved this frame (drives walk animations) */
  moving = false;
  /** Scripted movement in progress */
  scriptMoving = false;
  animOverride: AnimOverride = null;
  /** Set by EVENT_ACTOR_SET_ANIMATE / looping states */
  loopAnim = true;

  updateToken?: CancelToken;

  readonly view: Container;
  private readonly body: Sprite;
  emoteView?: Sprite;
  private animTimer = 0;
  private readonly graphics: Graphics;

  constructor(graphics: Graphics, options: ActorOptions) {
    this.graphics = graphics;
    this.id = options.id;
    this.name = options.name;
    this.isPlayer = options.isPlayer;
    this.sprite = options.sprite;
    this.x = options.x;
    this.y = options.y;
    this.direction = options.direction;
    this.moveSpeed = options.moveSpeed;
    this.animSpeed = options.animSpeed;
    this.animate = options.animate;
    this.frame = options.frame;
    this.pinned = options.pinned;
    this.persistent = options.persistent;
    this.collisionGroup = options.collisionGroup;
    this.scripts = options.scripts;
    this.view = new Container();
    this.body = new Sprite();
    this.view.addChild(this.body);
  }

  /** Collision box in scene pixels */
  get bounds(): Box {
    const s = this.sprite;
    if (!s) return { x: this.x, y: this.y - 8, w: 16, h: 16 };
    return {
      x: this.x + s.boundsX,
      y: this.y + s.boundsY,
      w: s.boundsWidth,
      h: s.boundsHeight,
    };
  }

  /** Centre of the collision box */
  get center(): [number, number] {
    const b = this.bounds;
    return [b.x + b.w / 2, b.y + b.h / 2];
  }

  get tileX(): number {
    return Math.floor(this.x / 8);
  }

  get tileY(): number {
    return Math.floor(this.y / 8);
  }

  setSprite(sprite: SpriteResource | undefined) {
    this.sprite = sprite;
    this.stateIndex = 0;
    this.frame = 0;
    if (sprite) void this.graphics.preloadSpriteFrames(sprite);
  }

  setState(stateName: string): boolean {
    if (!this.sprite) return false;
    const index = this.sprite.states.findIndex((s) => s.name === stateName);
    this.stateIndex = Math.max(0, index);
    this.frame = 0;
    return index >= 0;
  }

  /** Which of the 8 animation slots (and flip) to show right now */
  private currentAnimation(): { index: number; flip: boolean; frames: number } {
    const sprite = this.sprite;
    const state = sprite?.states[this.stateIndex] ?? sprite?.states[0];
    if (!sprite || !state) return { index: 0, flip: false, frames: 1 };
    const slot =
      this.animOverride ??
      DIRECTIONS.indexOf(this.direction) + (this.moving ? 4 : 0);
    const mapped = animationMapBySpriteType(
      state.animations.map((_a, i) => i),
      state.animationType,
      state.flipLeft,
      (item, flip) => ({ index: item ?? 0, flip }),
    )[slot] ?? { index: 0, flip: false };
    const frames = state.animations[mapped.index]?.frames.length ?? 1;
    return { ...mapped, frames: Math.max(1, frames) };
  }

  /** Advance animation, called once per tick */
  updateAnimation(frameCount: number) {
    const { frames } = this.currentAnimation();
    if ((this.animate || this.moving) && frames > 1) {
      // GB Studio anim speeds are tick masks (3, 7, 15...)
      const mask = this.animSpeed >= 255 ? -1 : this.animSpeed;
      if (mask >= 0) {
        this.animTimer++;
        if ((frameCount & mask) === 0) {
          if (this.loopAnim || this.frame < frames - 1) {
            this.frame = (this.frame + 1) % frames;
          }
        }
      }
    } else if (!this.animate && !this.moving && this.animOverride === null) {
      // Fixed frame (set by the actor's frame field)
      this.frame = Math.min(this.frame, frames - 1);
    }
  }

  /** Sync the Pixi view with actor state */
  render(cameraX: number, cameraY: number) {
    const sprite = this.sprite;
    this.view.visible = this.active && !this.hidden && !!sprite;
    if (!sprite || !this.view.visible) return;
    const anim = this.currentAnimation();
    const textures = this.graphics.cachedSpriteFrame(
      sprite,
      this.stateIndex,
      anim.index,
      this.frame,
    );
    if (textures) {
      this.body.texture = anim.flip ? textures.flipped : textures.normal;
    }
    const offsetX =
      Math.min(0, 8 - sprite.canvasWidth / 2) - sprite.canvasOriginX;
    const offsetY = -sprite.canvasHeight + 8 - sprite.canvasOriginY;
    const screenX = this.pinned ? this.x : this.x - cameraX;
    const screenY = this.pinned ? this.y : this.y - cameraY;
    this.view.position.set(
      Math.round(screenX + offsetX),
      Math.round(screenY + offsetY),
    );
    if (this.emoteView) {
      this.emoteView.position.set(Math.round(sprite.canvasWidth / 2 - 8), -16);
    }
  }

  destroy() {
    this.updateToken?.cancel();
    this.view.destroy({ children: true });
  }
}
