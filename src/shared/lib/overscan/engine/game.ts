import { Application, Container, Graphics as PixiGraphics } from "pixi.js";
import type { ActorDirection, ScriptEvent } from "shared/lib/resources/types";
import { clampScriptNumber } from "shared/lib/profiles";
import { Actor, directionVector } from "./actor";
import { Audio } from "./audio";
import {
  createController,
  PlatformController,
  type ControllerHost,
  type SceneController,
} from "./controllers";
import type { AssetUrlResolver, OverscanGameData } from "./data";
import { Graphics } from "./graphics";
import { Input, type KeyBindings } from "./input";
import { SceneRuntime } from "./scene";
import { CancelToken, CancelledError, Scheduler } from "./scheduler";
import { UI } from "./ui";
import {
  evaluateValue,
  isControlFlowError,
  ScriptRunner,
  type ScriptContext,
  type ValueHost,
} from "./vm";
import { registerEvents } from "./events";

export interface OverscanGameOptions {
  data: OverscanGameData;
  resolveUrl: AssetUrlResolver;
  /** Element the game canvas is added to */
  parent: HTMLElement;
  /** Integer pixel scale, or "fit" to fill the parent (default) */
  scale?: number | "fit";
  /** Window that receives keyboard input (default: window) */
  inputTarget?: Window;
  /** Storage key prefix for save slots */
  saveKey?: string;
  onSceneChange?: (sceneId: string, name: string) => void;
}

interface SceneState {
  sceneId: string;
  x: number;
  y: number;
  direction: ActorDirection;
}

interface SaveData {
  sceneId: string;
  x: number;
  y: number;
  direction: ActorDirection;
  variables: Record<string, number>;
}

const STEP_MS = 1000 / 60;

/** Macrotask yield: lets every woken script run before the frame continues */
const nextMacrotask = (() => {
  if (typeof MessageChannel === "undefined") {
    return () => new Promise<void>((r) => setTimeout(r, 0));
  }
  const channel = new MessageChannel();
  const queue: Array<() => void> = [];
  channel.port1.onmessage = () => queue.shift()?.();
  return () =>
    new Promise<void>((resolve) => {
      queue.push(resolve);
      channel.port2.postMessage(0);
    });
})();

/**
 * The Overscan runtime: plays a GB Studio / Overscan project in a browser
 * (or inside the editor for live play-testing).
 */
export class OverscanGame implements ValueHost, ControllerHost {
  readonly data: OverscanGameData;
  readonly app: Application;
  readonly graphics: Graphics;
  readonly input: Input;
  readonly scheduler = new Scheduler();
  readonly audio = new Audio();
  readonly ui: UI;
  readonly runner: ScriptRunner<OverscanGame>;
  readonly root = new Container();
  readonly rootToken = new CancelToken();

  scene?: SceneRuntime;
  controller?: SceneController;
  vars = new Map<string, number>();
  engineFields: Record<string, number | string>;
  sceneStack: SceneState[] = [];

  /** Blocking scripts (cutscenes, dialogue) currently running */
  private readonly locks = new Set<object>();
  private sceneLayer = new Container();
  private fade = new PixiGraphics();
  fadeLevel = 1;
  private fadeColor = 0x000000;
  private accumulator = 0;
  private stepping = false;
  private running = false;
  private switching = false;
  private readonly options: OverscanGameOptions;
  private readonly hitRunning = new Set<Actor>();
  private seed = 1;

  private constructor(options: OverscanGameOptions, app: Application) {
    this.options = options;
    this.data = options.data;
    this.app = app;
    const settings = this.data.settings as OverscanGameData["settings"] & {
      spriteMode?: "8x8" | "8x16";
    };
    this.graphics = new Graphics(
      options.resolveUrl,
      settings.spriteMode ?? "8x16",
    );
    const bindings: Partial<KeyBindings> = {
      up: settings.customControlsUp,
      down: settings.customControlsDown,
      left: settings.customControlsLeft,
      right: settings.customControlsRight,
      a: settings.customControlsA,
      b: settings.customControlsB,
      start: settings.customControlsStart,
      select: settings.customControlsSelect,
    };
    this.input = new Input(bindings);
    const isGB = this.data.profile.colors.model === "gameboy";
    this.ui = new UI(this.width, this.height, {
      text: isGB ? 0x071821 : 0x101018,
      dark: isGB ? 0x071821 : 0x000000,
      light: isGB ? 0xe0f8cf : 0xffffff,
    });
    this.engineFields = { ...this.data.engineFields };
    this.runner = new ScriptRunner<OverscanGame>(this, (ctx) =>
      this.scheduler.frame(ctx.token),
    );
    registerEvents(this.runner);
    for (const v of this.data.variables?.variables ?? []) {
      this.vars.set(v.id, 0);
    }
    this.seed = Date.now() & 0xffff;
  }

  static async create(options: OverscanGameOptions): Promise<OverscanGame> {
    const { profile } = options.data;
    const app = new Application();
    await app.init({
      width: profile.screen.width,
      height: profile.screen.height,
      background: 0x000000,
      antialias: false,
      resolution: 1,
      autoStart: false,
      preference: "webgl",
    });
    const canvas = app.canvas;
    canvas.style.imageRendering = "pixelated";
    canvas.style.display = "block";
    options.parent.appendChild(canvas);
    const game = new OverscanGame(options, app);
    game.layout();
    return game;
  }

  get width() {
    return this.data.profile.screen.width;
  }

  get height() {
    return this.data.profile.screen.height;
  }

  get frameCount() {
    return this.scheduler.frameCount;
  }

  get isLocked() {
    return this.locks.size > 0 || this.switching;
  }

  /** Scale the canvas to fit its parent at a whole-number zoom */
  layout() {
    const canvas = this.app.canvas;
    const parent = this.options.parent;
    let scale = typeof this.options.scale === "number" ? this.options.scale : 1;
    if (this.options.scale === undefined || this.options.scale === "fit") {
      const w = parent.clientWidth || window.innerWidth;
      const h = parent.clientHeight || window.innerHeight;
      const fit = Math.min(w / this.width, h / this.height);
      // Whole-number zoom keeps pixels crisp, but don't waste lots of space
      scale =
        Math.floor(fit) >= 2 || fit < 1 ? Math.max(1, Math.floor(fit)) : fit;
      if (fit < 1) scale = fit;
    }
    canvas.style.width = `${Math.round(this.width * scale)}px`;
    canvas.style.height = `${Math.round(this.height * scale)}px`;
  }

  async start() {
    const font =
      this.data.fonts.find((f) => f.id === this.data.settings.defaultFontId) ??
      this.data.fonts[0];
    await this.ui.load(this.graphics, font, this.data.ui.frame);
    this.root.addChild(this.sceneLayer);
    this.root.addChild(this.ui.layer);
    this.root.addChild(this.fade);
    this.app.stage.addChild(this.root);
    this.drawFade();
    this.input.attach(this.options.inputTarget ?? window);
    const resume = () => this.audio.unlock();
    window.addEventListener("keydown", resume, { once: true });
    window.addEventListener("pointerdown", resume, { once: true });

    this.running = true;
    this.app.ticker.add((ticker) => this.onTick(ticker.deltaMS));
    this.app.start();
    const s = this.data.settings;
    void this.switchScene(s.startSceneId || this.data.scenes[0]?.id, {
      x: s.startX,
      y: s.startY,
      direction: s.startDirection,
      fadeFrames: 0,
    });
  }

  stop() {
    this.running = false;
    this.rootToken.cancel();
    this.scene?.destroy();
    this.input.detach();
    this.app.destroy(true, { children: true });
  }

  // Game loop -----------------------------------------------------------

  private onTick(deltaMS: number) {
    if (!this.running) return;
    this.accumulator = Math.min(this.accumulator + deltaMS, STEP_MS * 4);
    if (this.stepping) return;
    const steps = Math.floor(this.accumulator / STEP_MS);
    if (steps <= 0) return;
    this.accumulator -= steps * STEP_MS;
    this.stepping = true;
    void (async () => {
      try {
        for (let i = 0; i < Math.min(steps, 2); i++) {
          await this.step();
        }
      } finally {
        this.stepping = false;
      }
    })();
  }

  private async step() {
    this.input.update();
    this.scheduler.tick();
    // Let every script that just woke up run until it next waits
    await nextMacrotask();
    const scene = this.scene;
    if (!scene || this.switching) return;
    if (!this.isLocked && this.controller && scene.player.active) {
      this.controller.update(scene, this);
    } else if (this.isLocked) {
      scene.player.moving = scene.player.scriptMoving;
    }
    this.updateProjectiles(scene);
    this.updateInputScripts(scene);
    this.updateTimers(scene);
    scene.render(this.frameCount);
  }

  // Scenes ---------------------------------------------------------------

  async switchScene(
    sceneId: string,
    options: {
      x?: number;
      y?: number;
      direction?: ActorDirection | "";
      fadeFrames?: number;
    } = {},
  ) {
    const sceneData = this.data.scenes.find((s) => s.id === sceneId);
    if (!sceneData) {
      console.warn(`[Overscan] Scene ${sceneId} not found`);
      return;
    }
    this.switching = true;
    const fadeFrames = options.fadeFrames ?? 8;
    const prevDirection = this.scene?.player.direction;
    try {
      if (this.scene) {
        await this.fadeTo(1, fadeFrames, this.rootToken);
        this.scene.destroy();
        this.scene = undefined;
        this.hitRunning.clear();
      }
      this.ui.hideOverlay();
      this.locks.clear();
      const token = this.rootToken.child();
      const scene = new SceneRuntime(
        sceneData,
        this.data,
        this.graphics,
        token,
        {
          x: options.x ?? this.data.settings.startX,
          y: options.y ?? this.data.settings.startY,
          direction: (options.direction ||
            prevDirection ||
            this.data.settings.startDirection) as ActorDirection,
        },
      );
      await scene.load(this.data);
      this.scene = scene;
      this.controller = createController(scene.type);
      this.sceneLayer.addChild(scene.world);
      scene.render(this.frameCount);
      this.input.reset();
      this.options.onSceneChange?.(sceneData.id, sceneData.name);
    } finally {
      this.switching = false;
    }
    const scene = this.scene;
    if (!scene) return;
    // Actor start scripts, then the scene's init script (blocking)
    for (const actor of scene.actors) {
      if (actor.scripts.start.length > 0) {
        void this.runScript(actor.scripts.start, scene.token, actor);
      }
    }
    void this.fadeTo(0, fadeFrames, scene.token).catch(() => undefined);
    await this.runBlockingAsync(sceneData.script, undefined, scene.token);
    // Update scripts loop in the background
    for (const actor of scene.actors) {
      if (actor.scripts.update.length > 0) this.startUpdateScript(actor);
    }
  }

  startUpdateScript(actor: Actor) {
    const scene = this.scene;
    if (!scene) return;
    actor.updateToken?.cancel();
    const token = scene.token.child();
    actor.updateToken = token;
    void (async () => {
      try {
        while (!token.isCancelled) {
          await this.runScript(actor.scripts.update, token, actor, true);
          await this.scheduler.frame(token);
        }
      } catch (err) {
        if (!isControlFlowError(err)) console.error(err);
      }
    })();
  }

  async fadeTo(level: number, frames: number, token: CancelToken) {
    const start = this.fadeLevel;
    if (frames <= 0) {
      this.fadeLevel = level;
      this.drawFade();
      return;
    }
    for (let i = 1; i <= frames; i++) {
      await this.scheduler.frame(token);
      // Step in 4 bands like hardware palette fades
      const t = Math.ceil((i / frames) * 4) / 4;
      this.fadeLevel = start + (level - start) * t;
      this.drawFade();
    }
  }

  setFadeColor(color: "black" | "white") {
    this.fadeColor = color === "white" ? 0xffffff : 0x000000;
    this.drawFade();
  }

  private drawFade() {
    this.fade.clear();
    if (this.fadeLevel <= 0) return;
    this.fade
      .rect(0, 0, this.width, this.height)
      .fill({ color: this.fadeColor, alpha: Math.min(1, this.fadeLevel) });
  }

  pushSceneState() {
    const scene = this.scene;
    if (!scene) return;
    this.sceneStack.push({
      sceneId: scene.data.id,
      x: Math.round(scene.player.x / 8),
      y: Math.round(scene.player.y / 8),
      direction: scene.player.direction,
    });
  }

  async popSceneState(fadeFrames: number) {
    const state = this.sceneStack.pop();
    if (!state) return;
    await this.switchScene(state.sceneId, { ...state, fadeFrames });
  }

  // Scripts ---------------------------------------------------------------

  newContext(token: CancelToken, self?: Actor): ScriptContext {
    return { token, self, locals: new Map(), depth: 0 };
  }

  /** Run a script to completion, swallowing cancellation */
  async runScript(
    events: ScriptEvent[],
    token: CancelToken,
    self?: Actor,
    rethrow = false,
  ) {
    const ctx = this.newContext(token, self);
    try {
      await this.runner.run(events, ctx);
    } catch (err) {
      if (rethrow && err instanceof CancelledError) throw err;
      if (!isControlFlowError(err))
        console.error("[Overscan] Script error", err);
    }
  }

  async runBlockingAsync(
    events: ScriptEvent[],
    self?: Actor,
    token?: CancelToken,
  ) {
    const scene = this.scene;
    if (!scene || events.length === 0) return;
    const lock = {};
    this.locks.add(lock);
    scene.player.moving = false;
    try {
      await this.runScript(events, token ?? scene.token, self);
    } finally {
      this.locks.delete(lock);
    }
  }

  runBlocking(events: ScriptEvent[], self?: Actor) {
    if (this.isLocked) return;
    void this.runBlockingAsync(events, self);
  }

  onPlayerHit(actor: Actor) {
    const scene = this.scene;
    if (!scene || this.hitRunning.has(actor) || this.isLocked) return;
    const group = actor.collisionGroup;
    const sceneScript =
      group === "1"
        ? scene.data.playerHit1Script
        : group === "2"
          ? scene.data.playerHit2Script
          : group === "3"
            ? scene.data.playerHit3Script
            : [];
    this.hitRunning.add(actor);
    void (async () => {
      try {
        await Promise.all([
          this.runScript(actor.scripts.interact, scene.token, actor),
          this.runScript(sceneScript ?? [], scene.token, actor),
        ]);
        // Don't re-trigger until they stop touching
        await this.scheduler.until(scene.token, () => {
          const a = actor.bounds;
          const p = scene.player.bounds;
          return (
            !(
              a.x < p.x + p.w &&
              a.x + a.w > p.x &&
              a.y < p.y + p.h &&
              a.y + a.h > p.y
            ) || !actor.active
          );
        });
      } catch {
        // scene ended
      } finally {
        this.hitRunning.delete(actor);
      }
    })();
  }

  // Background systems ----------------------------------------------------

  private updateInputScripts(scene: SceneRuntime) {
    if (this.isLocked) return;
    for (const script of scene.inputScripts) {
      if (script.running) continue;
      if (this.input.anyPressed(script.buttons)) {
        script.running = true;
        void this.runScript(script.events, scene.token, undefined).finally(
          () => {
            script.running = false;
          },
        );
      }
    }
  }

  private updateTimers(scene: SceneRuntime) {
    for (const timer of scene.timers) {
      if (++timer.counter < timer.interval || timer.running) continue;
      timer.counter = 0;
      timer.running = true;
      void this.runScript(timer.events, scene.token).finally(() => {
        timer.running = false;
      });
    }
  }

  private updateProjectiles(scene: SceneRuntime) {
    for (const p of [...scene.projectiles]) {
      p.actor.x += p.vx;
      p.actor.y += p.vy;
      p.actor.moving = true;
      p.life--;
      let remove = p.life <= 0;
      if (!remove) {
        for (const target of scene.actors) {
          if (
            target === p.actor ||
            !target.active ||
            !target.collisionsEnabled ||
            !p.mask.includes(target.isPlayer ? "player" : target.collisionGroup)
          ) {
            continue;
          }
          const a = p.actor.bounds;
          const b = target.bounds;
          if (
            a.x < b.x + b.w &&
            a.x + a.w > b.x &&
            a.y < b.y + b.h &&
            a.y + a.h > b.y
          ) {
            const hit =
              p.group === "1"
                ? target.scripts.hit1
                : p.group === "2"
                  ? target.scripts.hit2
                  : target.scripts.hit3;
            if (hit.length > 0) void this.runScript(hit, scene.token, target);
            if (p.destroyOnHit) remove = true;
            break;
          }
        }
      }
      if (remove) {
        scene.projectiles.splice(scene.projectiles.indexOf(p), 1);
        scene.removeActor(p.actor);
      }
    }
  }

  launchProjectile(
    origin: Actor,
    options: {
      spriteSheetId: string;
      direction: ActorDirection;
      angle?: number;
      speed: number;
      lifeTime: number;
      group: string;
      mask: string[];
      destroyOnHit: boolean;
      animSpeed: number;
      loopAnim: boolean;
    },
  ) {
    const scene = this.scene;
    if (!scene) return;
    const sprite = this.data.sprites.find(
      (s) => s.id === options.spriteSheetId,
    );
    if (!sprite) return;
    let vx: number;
    let vy: number;
    if (options.angle !== undefined) {
      // GB Studio angles: 0-255, 0 = up, clockwise
      const rad = (options.angle / 256) * Math.PI * 2;
      vx = Math.sin(rad);
      vy = -Math.cos(rad);
    } else {
      [vx, vy] = directionVector(options.direction);
    }
    const speed = Math.max(0.25, options.speed);
    const actor = new Actor(this.graphics, {
      id: `projectile_${this.frameCount}_${Math.random()}`,
      name: "Projectile",
      isPlayer: false,
      sprite,
      x: origin.x + vx * 8,
      y: origin.y + vy * 8,
      direction: options.direction,
      moveSpeed: speed,
      animSpeed: options.animSpeed,
      animate: true,
      frame: 0,
      pinned: false,
      persistent: false,
      collisionGroup: options.group,
      scripts: {
        interact: [],
        start: [],
        update: [],
        hit1: [],
        hit2: [],
        hit3: [],
      },
    });
    actor.loopAnim = options.loopAnim;
    void this.graphics.preloadSpriteFrames(sprite);
    scene.addActor(actor);
    scene.projectiles.push({
      actor,
      vx: vx * speed,
      vy: vy * speed,
      life: Math.round(options.lifeTime * 60),
      mask: options.mask,
      group: options.group,
      destroyOnHit: options.destroyOnHit,
    });
  }

  playerBounce(height: "low" | "medium" | "high") {
    if (this.controller instanceof PlatformController) {
      this.controller.bounce(height);
    }
  }

  // Variables -------------------------------------------------------------

  private resolveVariable(
    ctx: ScriptContext,
    id: string,
  ): { store: Map<string, number>; key: string } | { value: number } {
    const arg = ctx.variableArgs?.[id];
    if (arg) {
      if (arg.kind === "ref")
        return this.resolveVariable(arg.ctx, arg.variableId);
      return { store: ctx.locals, key: `__arg_${id}` };
    }
    if (/^[LT]\d+$/.test(id)) return { store: ctx.locals, key: id };
    // Strip leading zeros from numeric ids ("05" -> "5")
    const key = /^\d+$/.test(id) ? String(parseInt(id, 10)) : id;
    return { store: this.vars, key };
  }

  getVariable(ctx: ScriptContext, id: string): number {
    const arg = ctx.variableArgs?.[id];
    if (arg && arg.kind === "value" && !ctx.locals.has(`__arg_${id}`)) {
      return arg.value;
    }
    const r = this.resolveVariable(ctx, id);
    if ("value" in r) return r.value;
    return r.store.get(r.key) ?? 0;
  }

  setVariable(ctx: ScriptContext, id: string, value: number) {
    const r = this.resolveVariable(ctx, id);
    if ("value" in r) return;
    r.store.set(r.key, clampScriptNumber(this.data.profile, value));
  }

  evaluate(ctx: ScriptContext, value: unknown): number {
    return evaluateValue(this, ctx, value);
  }

  getActorProperty(
    ctx: ScriptContext,
    actorId: string,
    property: string,
  ): number {
    const actor = this.getActor(ctx, actorId);
    if (!actor) return 0;
    switch (property) {
      case "xpos":
        return Math.floor(actor.x / 8);
      case "ypos":
        return Math.floor(actor.y / 8);
      case "pxpos":
        return Math.floor(actor.x);
      case "pypos":
        return Math.floor(actor.y);
      case "direction":
        return { down: 0, right: 1, up: 2, left: 3 }[actor.direction] ?? 0;
      case "frame":
        return actor.frame;
      default:
        return 0;
    }
  }

  getEngineField(key: string): number {
    const v = this.engineFields[key];
    return typeof v === "number" ? v : Number(v) || 0;
  }

  field(key: string, fallback: number): number {
    const v = this.engineFields[key];
    if (v === undefined || v === "") return fallback;
    const n = typeof v === "number" ? v : Number(v);
    return isNaN(n) ? fallback : n;
  }

  getConstant(id: string): number {
    const c = this.data.variables?.constants?.find((k) => k.id === id);
    return c?.value ?? 0;
  }

  random(max: number): number {
    // Small LCG so results are reproducible after EVENT_RNG_SEED
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return max <= 0 ? 0 : this.seed % Math.floor(max);
  }

  seedRandom(seed?: number) {
    this.seed = (seed ?? Date.now()) & 0x7fffffff;
  }

  getActor(ctx: ScriptContext, id: unknown): Actor | undefined {
    const scene = this.scene;
    if (!scene || typeof id !== "string") return undefined;
    if (id === "$self$") return ctx.self ?? scene.player;
    const mapped = ctx.actorArgs?.[id];
    if (mapped !== undefined)
      return this.getActor({ ...ctx, actorArgs: undefined }, mapped);
    return scene.findActor(id);
  }

  // Save data -------------------------------------------------------------

  private saveKey(slot: number) {
    return `${this.options.saveKey ?? `overscan:${this.data.name}`}:slot${slot}`;
  }

  save(slot: number) {
    const scene = this.scene;
    if (!scene) return;
    const data: SaveData = {
      sceneId: scene.data.id,
      x: Math.round(scene.player.x / 8),
      y: Math.round(scene.player.y / 8),
      direction: scene.player.direction,
      variables: Object.fromEntries(this.vars),
    };
    try {
      localStorage.setItem(this.saveKey(slot), JSON.stringify(data));
    } catch {
      // Storage unavailable (private mode / sandboxed preview)
    }
  }

  hasSave(slot: number): boolean {
    try {
      return !!localStorage.getItem(this.saveKey(slot));
    } catch {
      return false;
    }
  }

  async load(slot: number) {
    let data: SaveData | undefined;
    try {
      const raw = localStorage.getItem(this.saveKey(slot));
      data = raw ? (JSON.parse(raw) as SaveData) : undefined;
    } catch {
      data = undefined;
    }
    if (!data) return;
    this.vars = new Map(
      Object.entries(data.variables).map(([k, v]) => [k, Number(v)]),
    );
    await this.switchScene(data.sceneId, { ...data, fadeFrames: 8 });
  }

  clearSave(slot: number) {
    try {
      localStorage.removeItem(this.saveKey(slot));
    } catch {
      // ignore
    }
  }
}
