import type { ActorDirection, ScriptEvent } from "shared/lib/resources/types";
import { Actor, boxesOverlap, directionVector } from "./actor";
import { COLLISION_ALL, COLLISION_TOP } from "./collision";
import type { Input } from "./input";
import type { SceneRuntime } from "./scene";

/** What a scene controller needs from the game */
export interface ControllerHost {
  input: Input;
  frameCount: number;
  field(key: string, fallback: number): number;
  /** Start a blocking script (player can't move while it runs) */
  runBlocking(events: ScriptEvent[], self?: Actor): void;
  /** Player touched an actor in a collision group */
  onPlayerHit(actor: Actor): void;
}

/** GB Studio velocities are stored in 1/4096 px per frame */
const VEL = 1 / 4096;

export interface SceneController {
  update(scene: SceneRuntime, host: ControllerHost): void;
}

const tryInteract = (
  scene: SceneRuntime,
  host: ControllerHost,
  target: Actor | undefined,
): boolean => {
  if (!target || target.scripts.interact.length === 0) return false;
  const player = scene.player;
  if (
    !target.pinned &&
    target.sprite &&
    target.sprite.states[0]?.animationType !== "fixed"
  ) {
    target.direction = faceToward(target, player);
  }
  host.runBlocking(target.scripts.interact, target);
  return true;
};

const faceToward = (actor: Actor, other: Actor): ActorDirection => {
  const dx = other.x - actor.x;
  const dy = other.y - actor.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
};

const checkHits = (scene: SceneRuntime, host: ControllerHost) => {
  const player = scene.player;
  for (const actor of scene.actors) {
    if (
      actor === player ||
      !actor.active ||
      !actor.collisionGroup ||
      !actor.collisionsEnabled
    ) {
      continue;
    }
    if (boxesOverlap(actor.bounds, player.bounds)) {
      host.onPlayerHit(actor);
    }
  }
};

const checkTriggers = (scene: SceneRuntime, host: ControllerHost) => {
  const probe = scene.triggerProbe(scene.player);
  for (const trigger of scene.triggers) {
    const inside = boxesOverlap(probe, trigger.box);
    if (inside && !trigger.inside) {
      trigger.inside = true;
      if (trigger.data.script.length > 0) {
        host.runBlocking(trigger.data.script);
      }
    } else if (!inside && trigger.inside) {
      trigger.inside = false;
      if (trigger.data.leaveScript?.length > 0) {
        host.runBlocking(trigger.data.leaveScript);
      }
    }
  }
};

const heldDirection = (input: Input): ActorDirection | null => {
  if (input.isHeld("left")) return "left";
  if (input.isHeld("right")) return "right";
  if (input.isHeld("up")) return "up";
  if (input.isHeld("down")) return "down";
  return null;
};

/**
 * Top down RPG movement: the player walks tile to tile on a grid.
 */
export class TopDownController implements SceneController {
  private stepRemaining = 0;
  private stepDir: ActorDirection = "down";

  update(scene: SceneRuntime, host: ControllerHost) {
    const player = scene.player;
    const input = host.input;
    const grid = host.field("topdown_grid", 8);
    const speed = Math.max(0.25, player.moveSpeed);

    if (this.stepRemaining <= 0) {
      player.moving = false;
      if (input.isPressed("a")) {
        if (tryInteract(scene, host, scene.actorInFront(player))) return;
      }
      const dir = heldDirection(input);
      if (dir) {
        player.direction = dir;
        const [vx, vy] = directionVector(dir);
        if (scene.canMove(player, vx * grid, vy * grid)) {
          this.stepRemaining = grid;
          this.stepDir = dir;
        }
      }
    }

    if (this.stepRemaining > 0) {
      const [vx, vy] = directionVector(this.stepDir);
      const step = Math.min(speed, this.stepRemaining);
      player.x += vx * step;
      player.y += vy * step;
      this.stepRemaining -= step;
      player.moving = true;
      if (this.stepRemaining <= 0) {
        player.x = Math.round(player.x);
        player.y = Math.round(player.y);
        checkTriggers(scene, host);
      }
    }
    checkHits(scene, host);
    scene.updateCamera();
  }
}

/**
 * Free 8-way movement with acceleration (GB Studio "Adventure").
 */
export class AdventureController implements SceneController {
  private vx = 0;
  private vy = 0;

  update(scene: SceneRuntime, host: ControllerHost) {
    const player = scene.player;
    const input = host.input;
    const maxVel = host.field("adv_walk_vel", 4096) * VEL;
    const acc = host.field("adv_walk_acc", 1024) * VEL;
    const dec = host.field("adv_dec", 1024) * VEL;

    if (input.isPressed("a")) {
      if (tryInteract(scene, host, scene.actorInFront(player, 4))) return;
    }
    const ix = (input.isHeld("right") ? 1 : 0) - (input.isHeld("left") ? 1 : 0);
    const iy = (input.isHeld("down") ? 1 : 0) - (input.isHeld("up") ? 1 : 0);
    const approach = (v: number, target: number) =>
      v < target
        ? Math.min(target, v + acc)
        : Math.max(target, v - (target === 0 ? dec : acc));
    this.vx = approach(this.vx, ix * maxVel);
    this.vy = approach(this.vy, iy * maxVel);
    if (ix !== 0 || iy !== 0) {
      player.direction =
        ix !== 0 && Math.abs(this.vx) >= Math.abs(this.vy)
          ? ix < 0
            ? "left"
            : "right"
          : iy < 0
            ? "up"
            : "down";
    }
    moveWithCollision(scene, player, this.vx, this.vy, (hitX, hitY) => {
      if (hitX) this.vx = 0;
      if (hitY) this.vy = 0;
    });
    player.moving = Math.abs(this.vx) > 0.05 || Math.abs(this.vy) > 0.05;
    checkTriggers(scene, host);
    checkHits(scene, host);
    scene.updateCamera();
  }
}

/** Move pixel by pixel so fast actors never tunnel through walls */
const moveWithCollision = (
  scene: SceneRuntime,
  actor: Actor,
  dx: number,
  dy: number,
  onHit: (hitX: boolean, hitY: boolean) => void,
) => {
  let hitX = false;
  let hitY = false;
  const stepAxis = (amount: number, axis: "x" | "y") => {
    let remaining = amount;
    while (Math.abs(remaining) > 0.0001) {
      const step = Math.sign(remaining) * Math.min(1, Math.abs(remaining));
      const sx = axis === "x" ? step : 0;
      const sy = axis === "y" ? step : 0;
      if (!scene.canMove(actor, sx, sy, false)) {
        if (axis === "x") {
          hitX = true;
          actor.x = Math.round(actor.x);
        } else {
          hitY = true;
          actor.y = Math.round(actor.y);
        }
        return;
      }
      if (axis === "x") actor.x += sx;
      else actor.y += sy;
      remaining -= step;
    }
  };
  stepAxis(dx, "x");
  stepAxis(dy, "y");
  if (hitX || hitY) onHit(hitX, hitY);
};

/**
 * Side scrolling platformer physics using GB Studio's engine fields.
 */
export class PlatformController implements SceneController {
  private vx = 0;
  private vy = 0;
  private grounded = false;
  private coyote = 0;
  private jumpBuffer = 0;
  private holdFrames = 0;
  private onLadder = false;

  private isSolidBelow(scene: SceneRuntime, player: Actor): boolean {
    const b = player.bounds;
    const r = scene.collisions.tileRange({
      x: b.x,
      y: b.y + b.h,
      w: b.w,
      h: 1,
    });
    const bottom = b.y + b.h;
    for (let tx = r.x0; tx <= r.x1; tx++) {
      const v = scene.collisions.at(tx, r.y0);
      if (v & COLLISION_TOP && bottom === r.y0 * 8) return true;
    }
    return false;
  }

  update(scene: SceneRuntime, host: ControllerHost) {
    const player = scene.player;
    const input = host.input;
    const f = (k: string, d: number) => host.field(k, d);
    const running = f("FEAT_PLATFORM_RUN", 1) && input.isHeld("b");
    const walkVel =
      f(running ? "plat_run_vel" : "plat_walk_vel", running ? 10496 : 6400) *
      VEL;
    const acc =
      f(running ? "plat_run_acc" : "plat_walk_acc", running ? 228 : 152) *
      VEL *
      2;
    const dec = f(this.grounded ? "plat_dec" : "plat_air_dec", 208) * VEL * 2;
    const grav = f("plat_grav", 1792) * VEL;
    const holdGrav = f("plat_hold_grav", 512) * VEL;
    const maxFall = f("plat_max_fall_vel", 20000) * VEL;
    const jumpVel = f("plat_jump_vel", 16384) * VEL;
    const climbVel = f("plat_climb_vel", 4000) * VEL;

    // Interact with overlapping actors
    if (input.isPressed("a") || input.isPressed("up")) {
      const touching = scene
        .actorsInBox(player.bounds, player)
        .find((a) => a.scripts.interact.length > 0 && !a.collisionGroup);
      if (touching && tryInteract(scene, host, touching)) return;
    }

    // Ladders
    const [pcx, pcy] = player.center;
    const ladderHere = scene.collisions.isLadder(
      Math.floor(pcx / 8),
      Math.floor(pcy / 8),
    );
    if (
      !this.onLadder &&
      ladderHere &&
      (input.isHeld("up") || input.isHeld("down"))
    ) {
      this.onLadder = true;
      player.x = Math.floor(pcx / 8) * 8 - 4;
    }
    if (this.onLadder) {
      this.vx = 0;
      this.vy = 0;
      const dy = (input.isHeld("down") ? 1 : 0) - (input.isHeld("up") ? 1 : 0);
      moveWithCollision(scene, player, 0, dy * climbVel, () => undefined);
      player.moving = dy !== 0;
      player.animOverride = null;
      player.direction = "up";
      if (
        !scene.collisions.isLadder(
          Math.floor(pcx / 8),
          Math.floor(player.center[1] / 8),
        ) ||
        input.isPressed("a") ||
        input.isHeld("left") ||
        input.isHeld("right")
      ) {
        this.onLadder = false;
        if (input.isPressed("a")) this.vy = -jumpVel;
      }
      checkTriggers(scene, host);
      checkHits(scene, host);
      scene.updateCamera();
      return;
    }

    // Horizontal
    const ix = (input.isHeld("right") ? 1 : 0) - (input.isHeld("left") ? 1 : 0);
    if (ix !== 0) {
      player.direction = ix < 0 ? "left" : "right";
      const target = ix * walkVel;
      if (Math.sign(this.vx) !== ix && this.vx !== 0) {
        this.vx += ix * f("plat_turn_acc", 712) * VEL * 2;
      } else {
        this.vx =
          Math.abs(this.vx) < Math.abs(target)
            ? this.vx + ix * acc
            : this.vx -
              ix * Math.min(dec, Math.abs(this.vx) - Math.abs(target));
      }
    } else if (this.vx !== 0) {
      const s = Math.sign(this.vx);
      this.vx -= s * Math.min(Math.abs(this.vx), dec);
    }

    // Jumping
    this.jumpBuffer = input.isPressed("a")
      ? f("plat_jump_buffer_frames", 2) + 1
      : Math.max(0, this.jumpBuffer - 1);
    this.coyote = this.grounded
      ? f("plat_coyote_frames", 2) + 1
      : Math.max(0, this.coyote - 1);
    if (f("FEAT_PLATFORM_JUMP", 1) && this.jumpBuffer > 0 && this.coyote > 0) {
      this.vy = -jumpVel;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.grounded = false;
      this.holdFrames = 0;
    }

    // Gravity (lighter while holding jump on the way up)
    const holding = input.isHeld("a") && this.vy < 0;
    this.vy = Math.min(maxFall, this.vy + (holding ? holdGrav : grav));
    this.holdFrames++;

    // Drop through one way platforms
    const dropThrough =
      input.isHeld("down") && input.isPressed("a") && this.grounded;
    if (dropThrough) {
      player.y += 1;
      this.vy = 1;
    }

    moveWithCollision(scene, player, this.vx, 0, (hitX) => {
      if (hitX) this.vx = 0;
    });

    // Vertical with one way platform support
    const wasBottom = player.bounds.y + player.bounds.h;
    let landed = false;
    moveWithCollision(scene, player, 0, this.vy, (_hx, hitY) => {
      if (hitY) {
        if (this.vy > 0) landed = true;
        this.vy = 0;
      }
    });
    // Platforms that are only solid from the top
    if (!landed && this.vy >= 0) {
      const b = player.bounds;
      const bottom = b.y + b.h;
      const r = scene.collisions.tileRange({
        x: b.x,
        y: bottom - 1,
        w: b.w,
        h: 1,
      });
      for (let tx = r.x0; tx <= r.x1; tx++) {
        const v = scene.collisions.at(tx, r.y0);
        const tileTop = r.y0 * 8;
        if (
          (v & COLLISION_ALL) === COLLISION_TOP &&
          wasBottom <= tileTop &&
          bottom > tileTop
        ) {
          player.y -= bottom - tileTop;
          this.vy = 0;
          landed = true;
          break;
        }
      }
    }
    this.grounded =
      landed ||
      (this.vy === 0 &&
        (this.isSolidBelow(scene, player) ||
          !scene.canMove(player, 0, 1, false)));

    // Animation: 0/1 idle, 2/3 jump, 4/5 walk (platform_player sprites)
    const facing = player.direction === "left" ? 1 : 0;
    const state = player.sprite?.states[player.stateIndex];
    if (state?.animationType === "platform_player") {
      if (!this.grounded) player.animOverride = 2 + facing;
      else if (Math.abs(this.vx) > 0.1) player.animOverride = 4 + facing;
      else player.animOverride = facing;
      player.moving = Math.abs(this.vx) > 0.1 || !this.grounded;
    } else {
      player.animOverride = null;
      player.moving = Math.abs(this.vx) > 0.1;
    }

    // Fell out of the world: stop at the bottom
    if (player.y > scene.pixelHeight + 32) {
      player.y = scene.pixelHeight + 32;
      this.vy = 0;
    }

    checkTriggers(scene, host);
    checkHits(scene, host);
    scene.updateCamera();
  }

  bounce(height: "low" | "medium" | "high") {
    this.vy = -({ low: 2.5, medium: 3.5, high: 5 }[height] ?? 3);
    this.grounded = false;
  }
}

/**
 * Point and click: the player is a cursor moved around the screen.
 */
export class PointNClickController implements SceneController {
  update(scene: SceneRuntime, host: ControllerHost) {
    const cursor = scene.player;
    const input = host.input;
    const speed = 1.5 * Math.max(0.5, cursor.moveSpeed);
    const ix = (input.isHeld("right") ? 1 : 0) - (input.isHeld("left") ? 1 : 0);
    const iy = (input.isHeld("down") ? 1 : 0) - (input.isHeld("up") ? 1 : 0);
    cursor.x = Math.max(
      0,
      Math.min(scene.pixelWidth - 8, cursor.x + ix * speed),
    );
    cursor.y = Math.max(
      8,
      Math.min(scene.pixelHeight - 1, cursor.y + iy * speed),
    );
    cursor.moving = false;
    const point = { x: cursor.x, y: cursor.y - 8, w: 1, h: 1 };
    const hover = scene
      .actorsInBox(point, cursor)
      .find((a) => a.scripts.interact.length > 0);
    const trigger = scene.triggers.find((t) => boxesOverlap(point, t.box));
    cursor.animOverride = hover || trigger ? 1 : 0;
    if (input.isPressed("a")) {
      if (hover) {
        host.runBlocking(hover.scripts.interact, hover);
      } else if (trigger && trigger.data.script.length > 0) {
        host.runBlocking(trigger.data.script);
      }
    }
    scene.updateCamera();
  }
}

/**
 * Shoot 'em up: the camera scrolls on its own and the player flies
 * freely inside the screen.
 */
export class ShmupController implements SceneController {
  update(scene: SceneRuntime, host: ControllerHost) {
    const player = scene.player;
    const input = host.input;
    const scroll = host.field("shooter_scroll_speed", 32) / 64;
    const maxX = Math.max(0, scene.pixelWidth - scene.screenWidth);
    scene.cameraX = Math.min(maxX, scene.cameraX + scroll);
    scene.cameraY = scene.clampCamera(0, scene.pixelHeight, scene.screenHeight);
    const speed = Math.max(1, player.moveSpeed) * 1.25;
    const ix = (input.isHeld("right") ? 1 : 0) - (input.isHeld("left") ? 1 : 0);
    const iy = (input.isHeld("down") ? 1 : 0) - (input.isHeld("up") ? 1 : 0);
    if (scene.cameraX < maxX) player.x += scroll;
    player.x = Math.max(
      scene.cameraX,
      Math.min(scene.cameraX + scene.screenWidth - 16, player.x + ix * speed),
    );
    player.y = Math.max(
      scene.cameraY + 16,
      Math.min(scene.cameraY + scene.screenHeight - 8, player.y + iy * speed),
    );
    player.moving = ix !== 0 || iy !== 0;
    checkTriggers(scene, host);
    checkHits(scene, host);
  }
}

/** Logo / static scenes: nothing for the player to do */
export class StaticController implements SceneController {
  update(scene: SceneRuntime) {
    scene.updateCamera();
  }
}

export const createController = (type: string): SceneController => {
  switch (type) {
    case "TOPDOWN":
      return new TopDownController();
    case "PLATFORM":
      return new PlatformController();
    case "ADVENTURE":
      return new AdventureController();
    case "POINTNCLICK":
      return new PointNClickController();
    case "SHMUP":
      return new ShmupController();
    default:
      return new StaticController();
  }
};
