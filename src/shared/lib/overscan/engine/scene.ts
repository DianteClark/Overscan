import { Container, Sprite, Graphics as PixiGraphics } from "pixi.js";
import { flattenTilemapLayers } from "shared/lib/tiles/sceneTilemapReferences";
import type {
  ActorDirection,
  SceneResource,
  ScriptEvent,
  TriggerResource,
} from "shared/lib/resources/types";
import { Actor, Box, boxesOverlap, directionVector } from "./actor";
import { CollisionMap } from "./collision";
import {
  resolveActorPrefab,
  resolveTriggerPrefab,
  type OverscanGameData,
} from "./data";
import { nearestTexture, type Graphics } from "./graphics";
import type { Button } from "./input";
import type { CancelToken } from "./scheduler";

export interface SceneTrigger {
  data: TriggerResource;
  box: Box;
  inside: boolean;
}

export interface Projectile {
  actor: Actor;
  vx: number;
  vy: number;
  life: number;
  mask: string[];
  group: string;
  destroyOnHit: boolean;
}

export interface InputScript {
  buttons: Button[];
  events: ScriptEvent[];
  running: boolean;
  override: boolean;
}

export interface TimerScript {
  id: number;
  interval: number;
  counter: number;
  events: ScriptEvent[];
  running: boolean;
}

export interface SpawnOptions {
  x: number;
  y: number;
  direction: ActorDirection;
}

/**
 * Runtime state for the scene currently being played.
 */
export class SceneRuntime {
  readonly data: SceneResource;
  readonly type: string;
  readonly collisions: CollisionMap;
  readonly world = new Container();
  readonly actorLayer = new Container();
  readonly actors: Actor[] = [];
  readonly triggers: SceneTrigger[] = [];
  readonly projectiles: Projectile[] = [];
  readonly inputScripts: InputScript[] = [];
  readonly timers: TimerScript[] = [];
  player: Actor;
  cameraX = 0;
  cameraY = 0;
  cameraLocked = false;
  shakeFrames = 0;
  shakeMagnitude = 0;
  shakeDirection = "diagonal";
  /** Cancelled when the scene ends: stops every script started in it */
  readonly token: CancelToken;
  readonly screenWidth: number;
  readonly screenHeight: number;
  private readonly graphics: Graphics;
  private readonly bg = new Sprite();
  /** Editable background for tile painted scenes (supports tile swaps) */
  private bgCanvas?: HTMLCanvasElement;
  private tilesetImages = new Map<string, HTMLCanvasElement>();
  private readonly gameData: OverscanGameData;

  constructor(
    data: SceneResource,
    game: OverscanGameData,
    graphics: Graphics,
    token: CancelToken,
    spawn: SpawnOptions,
  ) {
    this.data = data;
    this.type = data.type;
    this.graphics = graphics;
    this.gameData = game;
    this.token = token;
    this.screenWidth = game.profile.screen.width;
    this.screenHeight = game.profile.screen.height;
    this.collisions = new CollisionMap(
      data.collisions ?? [],
      data.width,
      data.height,
      game.profile.tileSize,
    );
    this.world.addChild(this.bg);
    this.world.addChild(this.actorLayer);

    const spriteById = (id: string) => game.sprites.find((s) => s.id === id);

    // Player
    const playerSpriteId =
      game.settings.defaultPlayerSprites?.[data.type] ??
      Object.values(game.settings.defaultPlayerSprites ?? {})[0];
    this.player = new Actor(graphics, {
      id: "player",
      name: "Player",
      isPlayer: true,
      sprite:
        data.type === "LOGO" ? undefined : spriteById(playerSpriteId ?? ""),
      x: spawn.x * 8,
      y: spawn.y * 8,
      direction: spawn.direction,
      moveSpeed: game.settings.startMoveSpeed || 1,
      animSpeed: game.settings.startAnimSpeed ?? 15,
      animate: false,
      frame: 0,
      pinned: false,
      persistent: true,
      collisionGroup: "",
      scripts: {
        interact: [],
        start: [],
        update: [],
        hit1: [],
        hit2: [],
        hit3: [],
      },
    });
    this.addActor(this.player);

    // Scene actors
    for (const raw of data.actors) {
      const actor = resolveActorPrefab(raw, game.actorPrefabs);
      const unit = actor.coordinateType === "pixels" ? 1 : 8;
      this.addActor(
        new Actor(graphics, {
          id: actor.id,
          name: actor.name,
          isPlayer: false,
          sprite: spriteById(actor.spriteSheetId),
          x: actor.x * unit,
          y: actor.y * unit,
          direction: actor.direction,
          moveSpeed: actor.moveSpeed ?? 1,
          animSpeed: actor.animSpeed ?? 15,
          animate: actor.animate,
          frame: actor.frame ?? 0,
          pinned: actor.isPinned,
          persistent: actor.persistent,
          collisionGroup: actor.collisionGroup ?? "",
          scripts: {
            interact: actor.script ?? [],
            start: actor.startScript ?? [],
            update: actor.updateScript ?? [],
            hit1: actor.hit1Script ?? [],
            hit2: actor.hit2Script ?? [],
            hit3: actor.hit3Script ?? [],
          },
        }),
      );
    }

    for (const raw of data.triggers) {
      const trigger = resolveTriggerPrefab(raw, game.triggerPrefabs);
      const box = {
        x: trigger.x * 8,
        y: trigger.y * 8,
        w: trigger.width * 8,
        h: trigger.height * 8,
      };
      this.triggers.push({ data: trigger, box, inside: false });
    }
  }

  /** Load the background and every sprite used by actors */
  async load(game: OverscanGameData) {
    const background = game.backgrounds.find(
      (b) => b.id === this.data.backgroundId,
    );
    const tilemap = this.data.tilemap;
    const hasTilemap =
      !!tilemap &&
      tilemap.layers.some((l) => l.visible && l.tiles.some((t) => t));
    if (hasTilemap && tilemap) {
      await this.buildTilemapBackground();
    } else if (background) {
      this.bg.texture = await this.graphics.texture(
        "backgrounds",
        background.filename,
        "none",
        background.plugin,
      );
    }
    await Promise.all(
      this.actors.flatMap((a) =>
        a.sprite ? [this.graphics.preloadSpriteFrames(a.sprite)] : [],
      ),
    );
    // Don't fire triggers the player spawns inside
    for (const trigger of this.triggers) {
      trigger.inside = boxesOverlap(
        this.triggerProbe(this.player),
        trigger.box,
      );
    }
    this.updateCamera(true);
  }

  private async tilesetImage(id: string) {
    const cached = this.tilesetImages.get(id);
    if (cached) return cached;
    const tileset = this.gameData.tilesets.find((t) => t.id === id);
    if (!tileset) return undefined;
    const image = await this.graphics.image(
      "tilesets",
      tileset.filename,
      "none",
      tileset.plugin,
    );
    this.tilesetImages.set(id, image);
    return image;
  }

  /** Draw a tile painted scene (GB Studio 4.3 tile layers) into a canvas */
  private async buildTilemapBackground() {
    const tilemap = this.data.tilemap;
    if (!tilemap) return;
    const { width, height } = this.data;
    const canvas = document.createElement("canvas");
    canvas.width = width * 8;
    canvas.height = height * 8;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle =
      this.gameData.profile.colors.model === "gameboy" ? "#e0f8cf" : "#000000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Absolute tile index -> tileset
    const lookup: { id: string; offset: number; width: number }[] = [];
    let offset = 0;
    for (const t of tilemap.tilesets) {
      lookup.push({ id: t.id, offset, width: Math.max(1, t.width) });
      offset += Math.max(0, t.width) * Math.max(0, t.height);
    }
    await Promise.all(tilemap.tilesets.map((t) => this.tilesetImage(t.id)));
    const tiles = flattenTilemapLayers(tilemap, width, height);
    const colors = tilemap.tileColors ?? [];
    tiles.forEach((value, cell) => {
      if (!value) return;
      const abs = value - 1;
      let entry = lookup[0];
      for (const e of lookup) if (abs >= e.offset) entry = e;
      if (!entry) return;
      const image = this.tilesetImages.get(entry.id);
      if (!image) return;
      const index = abs - entry.offset;
      this.drawTile(
        ctx,
        image,
        entry.width,
        index,
        (cell % width) * 8,
        Math.floor(cell / width) * 8,
        colors[cell] ?? 0,
      );
    });
    this.bgCanvas = canvas;
    this.bg.texture = nearestTexture(canvas);
  }

  private drawTile(
    ctx: CanvasRenderingContext2D,
    image: HTMLCanvasElement,
    tilesetWidth: number,
    index: number,
    x: number,
    y: number,
    attr: number,
  ) {
    const sx = (index % tilesetWidth) * 8;
    const sy = Math.floor(index / tilesetWidth) * 8;
    const flipX = !!(attr & 0x20);
    const flipY = !!(attr & 0x40);
    ctx.save();
    ctx.translate(x + (flipX ? 8 : 0), y + (flipY ? 8 : 0));
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.clearRect(0, 0, 8, 8);
    ctx.drawImage(image, sx, sy, 8, 8, 0, 0, 8, 8);
    ctx.restore();
  }

  /**
   * Swap a background tile at runtime (EVENT_REPLACE_TILE_XY). Works on
   * tile painted scenes and on image backgrounds alike.
   */
  async replaceTile(
    x: number,
    y: number,
    tilesetId: string,
    tileIndex: number,
    size: 1 | 2 = 1,
  ) {
    const image = await this.tilesetImage(tilesetId);
    const tileset = this.gameData.tilesets.find((t) => t.id === tilesetId);
    if (!image || !tileset) return;
    if (!this.bgCanvas) {
      // Convert the image background into an editable canvas on first use
      const source = this.bg.texture?.source?.resource as
        CanvasImageSource | undefined;
      const canvas = document.createElement("canvas");
      canvas.width = this.data.width * 8;
      canvas.height = this.data.height * 8;
      const c = canvas.getContext("2d");
      if (!c) return;
      if (source) c.drawImage(source, 0, 0);
      this.bgCanvas = canvas;
      this.bg.texture = nearestTexture(canvas);
    }
    const ctx = this.bgCanvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const index = tileIndex + dx + dy * tileset.width;
        this.drawTile(
          ctx,
          image,
          tileset.width,
          index,
          (x + dx) * 8,
          (y + dy) * 8,
          0,
        );
      }
    }
    this.bg.texture.source.update();
  }

  addActor(actor: Actor) {
    this.actors.push(actor);
    this.actorLayer.addChild(actor.view);
  }

  removeActor(actor: Actor) {
    const i = this.actors.indexOf(actor);
    if (i >= 0) this.actors.splice(i, 1);
    actor.destroy();
  }

  get pixelWidth() {
    return this.collisions.pixelWidth;
  }

  get pixelHeight() {
    return this.collisions.pixelHeight;
  }

  findActor(id: string): Actor | undefined {
    if (id === "player" || id === "$player$") return this.player;
    return this.actors.find((a) => a.id === id);
  }

  /** Box used to decide whether an actor stands in a trigger */
  triggerProbe(actor: Actor): Box {
    // GB Studio checks the actor's bottom-left tile (its position tile)
    return { x: actor.x + 1, y: actor.y + 1, w: 6, h: 6 };
  }

  /** Other solid actors overlapping a box */
  actorsInBox(box: Box, ignore?: Actor): Actor[] {
    return this.actors.filter(
      (a) =>
        a !== ignore &&
        a.active &&
        !a.pinned &&
        a.collisionsEnabled &&
        a.sprite &&
        boxesOverlap(a.bounds, box),
    );
  }

  /**
   * Can an actor move by (dx, dy)? Checks walls and, optionally, other
   * actors in the way.
   */
  canMove(actor: Actor, dx: number, dy: number, checkActors = true): boolean {
    const box = actor.bounds;
    if (!actor.collisionsEnabled) return true;
    if (this.collisions.blocksMove(box, dx, dy)) return false;
    if (checkActors) {
      const moved = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
      const blockers = this.actorsInBox(moved, actor).filter(
        (other) => !boxesOverlap(other.bounds, box),
      );
      if (blockers.length > 0) return false;
    }
    return true;
  }

  /** Actor directly in front of another (for talking to NPCs) */
  actorInFront(actor: Actor, distance = 8): Actor | undefined {
    const [vx, vy] = directionVector(actor.direction);
    const b = actor.bounds;
    const probe = {
      x: b.x + vx * distance,
      y: b.y + vy * distance,
      w: b.w,
      h: b.h,
    };
    return this.actorsInBox(probe, actor).find((a) => !a.isPlayer);
  }

  updateCamera(snap = false) {
    if (!this.cameraLocked) {
      const [cx, cy] = this.player.sprite
        ? [this.player.x + 8, this.player.y]
        : [this.screenWidth / 2, this.screenHeight / 2];
      const targetX = this.clampCamera(
        cx - this.screenWidth / 2,
        this.pixelWidth,
        this.screenWidth,
      );
      const targetY = this.clampCamera(
        cy - this.screenHeight / 2,
        this.pixelHeight,
        this.screenHeight,
      );
      if (snap || this.type !== "SHMUP") {
        this.cameraX = targetX;
        this.cameraY = targetY;
      }
    }
  }

  clampCamera(value: number, sceneSize: number, screenSize: number) {
    if (sceneSize <= screenSize) {
      // Smaller than the screen: centre it (Uncapped resolutions)
      return Math.round((sceneSize - screenSize) / 2);
    }
    return Math.max(0, Math.min(sceneSize - screenSize, Math.round(value)));
  }

  /** Draw everything at the current camera position */
  render(frameCount: number) {
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeFrames > 0) {
      this.shakeFrames--;
      const m = this.shakeMagnitude;
      if (this.shakeDirection !== "vertical") {
        shakeX = Math.round((Math.random() * 2 - 1) * m);
      }
      if (this.shakeDirection !== "horizontal") {
        shakeY = Math.round((Math.random() * 2 - 1) * m);
      }
    }
    const camX = this.cameraX + shakeX;
    const camY = this.cameraY + shakeY;
    this.bg.position.set(-camX, -camY);
    for (const actor of this.actors) {
      if (actor.active) actor.updateAnimation(frameCount);
      actor.render(camX, camY);
    }
    // Draw actors lower on screen in front
    this.actorLayer.children.sort((a, b) => a.y - b.y);
  }

  /** Debug helper: draw collision boxes */
  drawDebug(g: PixiGraphics) {
    g.clear();
    for (const actor of this.actors) {
      if (!actor.active) continue;
      const b = actor.bounds;
      g.rect(b.x - this.cameraX, b.y - this.cameraY, b.w, b.h).stroke({
        color: 0xff00ff,
        width: 1,
      });
    }
  }

  destroy() {
    this.token.cancel();
    for (const actor of this.actors) actor.destroy();
    this.world.destroy({ children: true });
  }
}
