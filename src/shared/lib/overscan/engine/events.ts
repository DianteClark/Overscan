/**
 * Event handlers: what each GB Studio script event does at runtime.
 *
 * Each handler gets the game, the script context, the event's args and the
 * raw event (for child branches). Adding a new event to Overscan means
 * registering one more handler here (and an editor definition).
 */
import { Sprite } from "pixi.js";
import type { ActorDirection, ScriptEvent } from "shared/lib/resources/types";
import { Actor, directionVector, vectorToDirection } from "./actor";
import type { OverscanGame } from "./game";
import { toButtons } from "./input";
import {
  LoopBreak,
  ScriptStop,
  type ScriptContext,
  type ScriptRunner,
  type VariableArg,
} from "./vm";

type Args = Record<string, unknown>;
type G = OverscanGame;

const FADE_MASKS = [0x0, 0x1, 0x3, 0x7, 0xf, 0x1f, 0x3f];
const fadeFrames = (speed: unknown) => {
  const i = Math.max(0, Math.min(6, Number(speed ?? 2) || 0));
  return (FADE_MASKS[i] + 1) * 4;
};

const children = (event: ScriptEvent, key: string): ScriptEvent[] =>
  (event.children?.[key] as ScriptEvent[] | undefined) ?? [];

const branch = async (
  game: G,
  ctx: ScriptContext,
  event: ScriptEvent,
  condition: boolean,
  args: Args,
) => {
  if (condition) {
    await game.runner.run(children(event, "true"), ctx);
  } else if (!args.__disableElse) {
    await game.runner.run(children(event, "false"), ctx);
  }
};

const num = (game: G, ctx: ScriptContext, value: unknown, fallback = 0) => {
  if (value === undefined || value === null || value === "") return fallback;
  return game.evaluate(ctx, value);
};

const compare = (a: number, op: unknown, b: number): boolean => {
  switch (op) {
    case "==":
    case ".EQ":
      return a === b;
    case "!=":
    case ".NE":
      return a !== b;
    case "<":
    case ".LT":
      return a < b;
    case ">":
    case ".GT":
      return a > b;
    case "<=":
    case ".LTE":
      return a <= b;
    case ">=":
    case ".GTE":
      return a >= b;
    default:
      return a === b;
  }
};

const varId = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object" && "value" in value) {
    return String((value as { value: unknown }).value);
  }
  return "";
};

const toDirection = (
  game: G,
  ctx: ScriptContext,
  value: unknown,
): ActorDirection => {
  if (
    typeof value === "string" &&
    ["up", "down", "left", "right"].includes(value)
  ) {
    return value as ActorDirection;
  }
  if (
    value &&
    typeof value === "object" &&
    (value as { type?: string }).type === "direction"
  ) {
    return String((value as { value: unknown }).value) as ActorDirection;
  }
  const n = num(game, ctx, value);
  return (["down", "right", "up", "left"] as ActorDirection[])[
    ((n % 4) + 4) % 4
  ];
};

/** Pixels per unit for actor coordinate args */
const unitScale = (args: Args) => (args.units === "pixels" ? 1 : 8);

/** Replace $variable$ codes and strip GB Studio text commands */
const formatText = (game: G, ctx: ScriptContext, text: string): string =>
  text
    .replace(/\$([LTV]?\d+)\$/g, (_m, id: string) =>
      String(game.getVariable(ctx, id)),
    )
    .replace(/#([LTV]?\d+)#/g, (_m, id: string) =>
      String.fromCharCode(game.getVariable(ctx, id)),
    )
    .replace(/!(?:S\d|F:[^!]*|[A-Z][^!]{0,12})!/g, "")
    .replace(/\\00[0-7]\\\d{3}/g, "")
    .replace(/\\0\d\d/g, "");

/**
 * Move an actor to a pixel position the way GB Studio does: one axis at a
 * time (or diagonally), at the actor's move speed, optionally stopping at
 * walls.
 */
export const moveActor = async (
  game: G,
  ctx: ScriptContext,
  actor: Actor,
  targetX: number,
  targetY: number,
  options: {
    moveType?: unknown;
    useCollisions?: boolean;
    lockDirection?: unknown;
  },
) => {
  const scene = game.scene;
  if (!scene) return;
  const lockDir = Array.isArray(options.lockDirection)
    ? options.lockDirection.length > 0
    : !!options.lockDirection;
  const moveType = String(options.moveType ?? "horizontal");
  actor.scriptMoving = true;
  try {
    const stepAxis = async (axis: "x" | "y" | "both") => {
      while (true) {
        const dx = axis === "y" ? 0 : targetX - actor.x;
        const dy = axis === "x" ? 0 : targetY - actor.y;
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) break;
        const speed = Math.max(0.125, actor.moveSpeed);
        const len = Math.hypot(dx, dy);
        const stepX = len <= speed ? dx : (dx / len) * speed;
        const stepY = len <= speed ? dy : (dy / len) * speed;
        if (!lockDir)
          actor.direction = vectorToDirection(dx, dy, actor.direction);
        if (options.useCollisions && !scene.canMove(actor, stepX, stepY)) break;
        actor.x += stepX;
        actor.y += stepY;
        actor.moving = true;
        await game.scheduler.frame(ctx.token);
      }
    };
    if (moveType === "diagonal") {
      await stepAxis("both");
    } else if (moveType === "vertical") {
      await stepAxis("y");
      await stepAxis("x");
    } else {
      await stepAxis("x");
      await stepAxis("y");
    }
  } finally {
    actor.scriptMoving = false;
    actor.moving = false;
  }
};

const actorFor = (game: G, ctx: ScriptContext, args: Args, key = "actorId") =>
  game.getActor(ctx, args[key] ?? "$self$");

export const registerEvents = (runner: ScriptRunner<G>) => {
  const on = (
    command: string,
    handler: Parameters<ScriptRunner<G>["register"]>[1],
  ) => runner.register(command, handler);

  // Flow --------------------------------------------------------------------

  on("EVENT_COMMENT", () => undefined);
  on("EVENT_GROUP", (game, ctx, _args, event) =>
    game.runner.run(children(event, "true"), ctx),
  );
  on("EVENT_STOP", () => {
    throw new ScriptStop();
  });
  on("EVENT_THREAD_STOP", () => {
    throw new ScriptStop();
  });
  on("EVENT_WAIT", async (game, ctx, args) => {
    const frames =
      args.units === "frames"
        ? num(game, ctx, args.frames, 30)
        : num(game, ctx, args.time, 0.5) * 60;
    await game.scheduler.frames(ctx.token, Math.max(1, frames));
  });
  on("EVENT_IF", (game, ctx, args, event) =>
    branch(game, ctx, event, !!num(game, ctx, args.condition), args),
  );
  on("EVENT_IF_TRUE", (game, ctx, args, event) =>
    branch(
      game,
      ctx,
      event,
      game.getVariable(ctx, varId(args.variable)) !== 0,
      args,
    ),
  );
  on("EVENT_IF_FALSE", (game, ctx, args, event) =>
    branch(
      game,
      ctx,
      event,
      game.getVariable(ctx, varId(args.variable)) === 0,
      args,
    ),
  );
  on("EVENT_IF_VALUE", (game, ctx, args, event) =>
    branch(
      game,
      ctx,
      event,
      compare(
        game.getVariable(ctx, varId(args.variable)),
        args.operator,
        num(game, ctx, args.comparator),
      ),
      args,
    ),
  );
  on("EVENT_IF_VALUE_COMPARE", (game, ctx, args, event) =>
    branch(
      game,
      ctx,
      event,
      compare(
        game.getVariable(ctx, varId(args.vectorX)),
        args.operator,
        game.getVariable(ctx, varId(args.vectorY)),
      ),
      args,
    ),
  );
  on("EVENT_IF_EXPRESSION", (game, ctx, args, event) =>
    branch(
      game,
      ctx,
      event,
      !!game.evaluate(ctx, {
        type: "expression",
        value: String(args.expression ?? "0"),
      }),
      args,
    ),
  );
  on("EVENT_IF_COLOR_SUPPORTED", (game, ctx, args, event) =>
    branch(game, ctx, event, true, args),
  );
  on("EVENT_IF_DEVICE_GBA", (game, ctx, args, event) =>
    branch(game, ctx, event, false, args),
  );
  on("EVENT_IF_DEVICE_SGB", (game, ctx, args, event) =>
    branch(game, ctx, event, false, args),
  );
  on("EVENT_IF_CURRENT_SCENE_IS", (game, ctx, args, event) =>
    branch(game, ctx, event, game.scene?.data.id === args.sceneId, args),
  );
  on("EVENT_IF_INPUT", (game, ctx, args, event) =>
    branch(game, ctx, event, game.input.anyHeld(toButtons(args.input)), args),
  );
  on("EVENT_IF_SAVED_DATA", (game, ctx, args, event) =>
    branch(game, ctx, event, game.hasSave(Number(args.saveSlot ?? 0)), args),
  );
  on("EVENT_IF_ACTOR_AT_POSITION", (game, ctx, args, event) => {
    const actor = actorFor(game, ctx, args);
    const s = unitScale(args);
    const x = num(game, ctx, args.x) * s;
    const y = num(game, ctx, args.y) * s;
    const at =
      !!actor &&
      (s === 8
        ? actor.tileX === Math.floor(x / 8) && actor.tileY === Math.floor(y / 8)
        : Math.round(actor.x) === x && Math.round(actor.y) === y);
    return branch(game, ctx, event, at, args);
  });
  on("EVENT_IF_ACTOR_DIRECTION", (game, ctx, args, event) => {
    const actor = actorFor(game, ctx, args);
    return branch(
      game,
      ctx,
      event,
      !!actor && actor.direction === toDirection(game, ctx, args.direction),
      args,
    );
  });
  on("EVENT_IF_ACTOR_RELATIVE_TO_ACTOR", (game, ctx, args, event) => {
    const a = actorFor(game, ctx, args);
    const b = actorFor(game, ctx, args, "otherActorId");
    let result = false;
    if (a && b) {
      switch (args.operation) {
        case "up":
          result = a.y < b.y;
          break;
        case "down":
          result = a.y > b.y;
          break;
        case "left":
          result = a.x < b.x;
          break;
        case "right":
          result = a.x > b.x;
          break;
      }
    }
    return branch(game, ctx, event, result, args);
  });
  on("EVENT_IF_ACTOR_DISTANCE_FROM_ACTOR", (game, ctx, args, event) => {
    const a = actorFor(game, ctx, args);
    const b = actorFor(game, ctx, args, "otherActorId");
    const distance =
      a && b
        ? Math.max(Math.abs(a.tileX - b.tileX), Math.abs(a.tileY - b.tileY))
        : 0;
    return branch(
      game,
      ctx,
      event,
      compare(distance, args.operator, num(game, ctx, args.distance)),
      args,
    );
  });
  on("EVENT_SWITCH", async (game, ctx, args, event) => {
    const value = game.getVariable(ctx, varId(args.variable));
    const count = Number(args.choices ?? 0);
    for (let i = 0; i < count; i++) {
      if (num(game, ctx, args[`value${i}`]) === value) {
        await game.runner.run(children(event, `true${i}`), ctx);
        return;
      }
    }
    if (!args.__disableElse)
      await game.runner.run(children(event, "false"), ctx);
  });
  on("EVENT_LOOP", async (game, ctx, _args, event) => {
    try {
      while (true) {
        await game.runner.run(children(event, "true"), ctx);
        await game.scheduler.frame(ctx.token);
      }
    } catch (err) {
      if (!(err instanceof LoopBreak)) throw err;
    }
  });
  on("EVENT_LOOP_WHILE", async (game, ctx, args, event) => {
    try {
      while (num(game, ctx, args.condition)) {
        await game.runner.run(children(event, "true"), ctx);
        await game.scheduler.frame(ctx.token);
      }
    } catch (err) {
      if (!(err instanceof LoopBreak)) throw err;
    }
  });
  on("EVENT_LOOP_FOR", async (game, ctx, args, event) => {
    const id = varId(args.variable);
    game.setVariable(ctx, id, num(game, ctx, args.from));
    const ops: Record<string, (a: number, b: number) => number> = {
      "+=": (a, b) => a + b,
      "-=": (a, b) => a - b,
      "*=": (a, b) => a * b,
      "/=": (a, b) => (b ? Math.trunc(a / b) : a),
      "%=": (a, b) => (b ? a % b : a),
    };
    const op = ops[String(args.operation ?? "+=")] ?? ops["+="];
    let guard = 0;
    while (
      compare(
        game.getVariable(ctx, id),
        args.comparison,
        num(game, ctx, args.to),
      )
    ) {
      await game.runner.run(children(event, "true"), ctx);
      game.setVariable(
        ctx,
        id,
        op(game.getVariable(ctx, id), num(game, ctx, args.value, 1)),
      );
      if (++guard % 64 === 0) await game.scheduler.frame(ctx.token);
    }
  });
  on("EVENT_RATE_LIMIT", async (game, ctx, args, event) => {
    // Runs children at most once per period, tracked in a variable
    const id = varId(args.variable);
    const period =
      args.units === "frames"
        ? num(game, ctx, args.frames, 30)
        : num(game, ctx, args.time, 0.5) * 60;
    const last = game.getVariable(ctx, id);
    const now = game.frameCount & 0x7fff;
    if (last === 0 || now - last >= period || now < last) {
      game.setVariable(ctx, id, now || 1);
      await game.runner.run(children(event, "true"), ctx);
    }
  });
  on("EVENT_CALL_CUSTOM_EVENT", async (game, ctx, args) => {
    const script = game.data.scripts.find((s) => s.id === args.customEventId);
    if (!script || ctx.depth > 32) return;
    const actorArgs: Record<string, string> = {};
    const variableArgs: Record<string, VariableArg> = {};
    for (const [key, value] of Object.entries(args)) {
      const actorMatch = key.match(/^\$actor\[(\w+)\]\$$/);
      if (actorMatch) {
        const resolved = game.getActor(ctx, value);
        actorArgs[actorMatch[1]] = resolved?.id ?? String(value);
        continue;
      }
      const varMatch = key.match(/^\$variable\[(\w+)\]\$$/);
      if (varMatch) {
        const param = varMatch[1];
        const byRef = (
          script.variables as Record<string, { passByReference?: boolean }>
        )?.[param]?.passByReference;
        const v = value as { type?: string; value?: unknown } | string;
        if (byRef && typeof v === "object" && v?.type === "variable") {
          variableArgs[param] = {
            kind: "ref",
            variableId: String(v.value),
            ctx,
          };
        } else if (typeof v === "string") {
          variableArgs[param] = { kind: "ref", variableId: v, ctx };
        } else {
          variableArgs[param] = { kind: "value", value: game.evaluate(ctx, v) };
        }
      }
    }
    const callCtx: ScriptContext = {
      token: ctx.token,
      self: ctx.self,
      locals: new Map(),
      actorArgs,
      variableArgs,
      depth: ctx.depth + 1,
    };
    // "$self$" inside the script still means the caller's actor
    await game.runner.run(script.script, callCtx);
  });

  // Variables ----------------------------------------------------------------

  on("EVENT_SET_VALUE", (game, ctx, args) =>
    game.setVariable(ctx, varId(args.variable), num(game, ctx, args.value)),
  );
  on("EVENT_SET_TRUE", (game, ctx, args) =>
    game.setVariable(ctx, varId(args.variable), 1),
  );
  on("EVENT_SET_FALSE", (game, ctx, args) =>
    game.setVariable(ctx, varId(args.variable), 0),
  );
  on("EVENT_INC_VALUE", (game, ctx, args) => {
    const id = varId(args.variable);
    game.setVariable(ctx, id, game.getVariable(ctx, id) + 1);
  });
  on("EVENT_DEC_VALUE", (game, ctx, args) => {
    const id = varId(args.variable);
    game.setVariable(ctx, id, game.getVariable(ctx, id) - 1);
  });
  on("EVENT_RESET_VARIABLES", (game) => {
    for (const key of game.vars.keys()) game.vars.set(key, 0);
  });
  on("EVENT_VARIABLE_MATH_EVALUATE", (game, ctx, args) =>
    game.setVariable(
      ctx,
      varId(args.variable),
      game.evaluate(ctx, {
        type: "expression",
        value: String(args.expression ?? "0"),
      }),
    ),
  );
  on("EVENT_VARIABLE_MATH", (game, ctx, args) => {
    const target = varId(args.vectorX);
    let other: number;
    switch (args.other) {
      case "true":
        other = 1;
        break;
      case "false":
        other = 0;
        break;
      case "var":
        other = game.getVariable(ctx, varId(args.vectorY));
        break;
      case "rnd": {
        const min = num(game, ctx, args.minValue, 0);
        const max = num(game, ctx, args.maxValue, 255);
        other = min + game.random(Math.max(1, max - min + 1));
        break;
      }
      default:
        other = num(game, ctx, args.value);
    }
    const current = game.getVariable(ctx, target);
    let result: number;
    switch (args.operation) {
      case "add":
        result = current + other;
        break;
      case "sub":
        result = current - other;
        break;
      case "mul":
        result = current * other;
        break;
      case "div":
        result = other ? Math.trunc(current / other) : current;
        break;
      case "mod":
        result = other ? current % other : current;
        break;
      default:
        result = other;
    }
    if (args.clamp) result = Math.max(0, Math.min(255, result));
    game.setVariable(ctx, target, result);
  });
  on("EVENT_RNG_SEED", (game) => game.seedRandom());
  on("EVENT_ENGINE_FIELD_SET", (game, ctx, args) => {
    const key = String(args.engineFieldKey ?? "");
    if (key) game.engineFields[key] = num(game, ctx, args.value);
  });
  on("EVENT_ENGINE_FIELD_STORE", (game, ctx, args) => {
    const key = String(args.engineFieldKey ?? "");
    game.setVariable(ctx, varId(args.value), game.getEngineField(key));
  });

  // Text & UI -------------------------------------------------------------------

  on("EVENT_TEXT", async (game, ctx, args) => {
    const raw = Array.isArray(args.text) ? args.text : [args.text ?? ""];
    const pages = raw.map((t) => formatText(game, ctx, String(t)));
    const avatar = game.data.avatars.find((a) => a.id === args.avatarId);
    const avatarTexture = avatar
      ? await game.graphics.texture(
          "avatars",
          avatar.filename,
          "gbGreen",
          avatar.plugin,
        )
      : undefined;
    const minHeight = Number(args.minHeight ?? 4);
    const maxHeight = Number(args.maxHeight ?? 7);
    await game.ui.showText(
      pages,
      {
        avatar: avatarTexture,
        minLines: Math.max(1, minHeight - 2),
        maxLines: Math.max(1, Math.min(maxHeight - 2, 5)),
        position: args.position === "top" ? "top" : "bottom",
      },
      game.input,
      game.scheduler,
      ctx.token,
    );
  });
  on("EVENT_CHOICE", async (game, ctx, args) => {
    const choice = await game.ui.showMenu(
      [String(args.trueText ?? "Yes"), String(args.falseText ?? "No")],
      { cancelOnB: false },
      game.input,
      game.scheduler,
      ctx.token,
    );
    game.setVariable(ctx, varId(args.variable), choice === 0 ? 1 : 0);
  });
  on("EVENT_MENU", async (game, ctx, args) => {
    const count = Math.max(1, Number(args.items ?? 2));
    const items: string[] = [];
    for (let i = 1; i <= count; i++)
      items.push(formatText(game, ctx, String(args[`option${i}`] ?? "")));
    const choice = await game.ui.showMenu(
      items,
      { cancelOnB: args.cancelOnB !== false },
      game.input,
      game.scheduler,
      ctx.token,
    );
    let value = choice + 1;
    if (choice < 0 || (args.cancelOnLastOption && choice === count - 1))
      value = 0;
    game.setVariable(ctx, varId(args.variable), value);
  });
  on("EVENT_OVERLAY_SHOW", (game, ctx, args) =>
    game.ui.showOverlay(
      args.color === "white" ? "white" : "black",
      num(game, ctx, args.x) * 8,
      num(game, ctx, args.y) * 8,
    ),
  );
  on("EVENT_OVERLAY_HIDE", (game) => game.ui.hideOverlay());
  on("EVENT_OVERLAY_MOVE_TO", async (game, ctx, args) => {
    const tx = num(game, ctx, args.x) * 8;
    const ty = num(game, ctx, args.y) * 8;
    const speedArg = Number(args.speed ?? 1);
    const speed = speedArg <= 0 ? Infinity : Math.max(1, speedArg);
    while (game.ui.overlayX !== tx || game.ui.overlayY !== ty) {
      const step = (from: number, to: number) =>
        Math.abs(to - from) <= speed ? to : from + Math.sign(to - from) * speed;
      game.ui.setOverlayPosition(
        step(game.ui.overlayX, tx),
        step(game.ui.overlayY, ty),
      );
      await game.scheduler.frame(ctx.token);
    }
  });
  on("EVENT_TEXT_SET_ANIMATION_SPEED", () => undefined);
  on("EVENT_ACTOR_EMOTE", async (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    const emote = game.data.emotes.find((e) => e.id === args.emoteId);
    if (!actor || !emote) return;
    const texture = await game.graphics.texture(
      "emotes",
      emote.filename,
      "gbGreen",
      emote.plugin,
    );
    const view = new Sprite(texture);
    actor.emoteView = view;
    actor.view.addChild(view);
    try {
      // Pop in, hold, then remove (about one second)
      for (let i = 0; i < 60; i++) {
        view.pivot.y = i < 4 ? 4 - i : 0;
        await game.scheduler.frame(ctx.token);
      }
    } finally {
      actor.emoteView = undefined;
      view.destroy();
    }
  });

  // Actors ----------------------------------------------------------------------

  on("EVENT_ACTOR_MOVE_TO", async (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    await moveActor(
      game,
      ctx,
      actor,
      num(game, ctx, args.x) * s,
      num(game, ctx, args.y) * s,
      {
        moveType: args.moveType,
        useCollisions:
          !!args.useCollisions ||
          (Array.isArray(args.collideWith) && args.collideWith.length > 0),
        lockDirection: args.lockDirection,
      },
    );
  });
  on("EVENT_ACTOR_MOVE_TO_VALUE", async (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    await moveActor(
      game,
      ctx,
      actor,
      game.getVariable(ctx, varId(args.vectorX)) * s,
      game.getVariable(ctx, varId(args.vectorY)) * s,
      { moveType: args.moveType, useCollisions: !!args.useCollisions },
    );
  });
  on("EVENT_ACTOR_MOVE_RELATIVE", async (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    await moveActor(
      game,
      ctx,
      actor,
      actor.x + num(game, ctx, args.x) * s,
      actor.y + num(game, ctx, args.y) * s,
      {
        moveType: args.moveType,
        useCollisions:
          !!args.useCollisions ||
          (Array.isArray(args.collideWith) && args.collideWith.length > 0),
        lockDirection: args.lockDirection,
      },
    );
  });
  on("EVENT_ACTOR_MOVE_CANCEL", () => undefined);
  on("EVENT_ACTOR_SET_POSITION", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    actor.x = num(game, ctx, args.x) * s;
    actor.y = num(game, ctx, args.y) * s;
  });
  on("EVENT_ACTOR_SET_POSITION_TO_VALUE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    actor.x = game.getVariable(ctx, varId(args.vectorX)) * s;
    actor.y = game.getVariable(ctx, varId(args.vectorY)) * s;
  });
  on("EVENT_ACTOR_SET_POSITION_RELATIVE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    actor.x += num(game, ctx, args.x) * s;
    actor.y += num(game, ctx, args.y) * s;
  });
  on("EVENT_ACTOR_GET_POSITION", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    const s = unitScale(args);
    game.setVariable(ctx, varId(args.vectorX), Math.floor(actor.x / s));
    game.setVariable(ctx, varId(args.vectorY), Math.floor(actor.y / s));
  });
  on("EVENT_ACTOR_GET_DIRECTION", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    game.setVariable(
      ctx,
      varId(args.direction ?? args.variable),
      { down: 0, right: 1, up: 2, left: 3 }[actor.direction] ?? 0,
    );
  });
  on("EVENT_ACTOR_SET_DIRECTION", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.direction = toDirection(game, ctx, args.direction);
  });
  on("EVENT_ACTOR_SET_FRAME", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.frame = Math.max(0, num(game, ctx, args.frame));
  });
  on("EVENT_ACTOR_SET_FRAME_TO_VALUE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor)
      actor.frame = Math.max(0, game.getVariable(ctx, varId(args.variable)));
  });
  on("EVENT_ACTOR_SET_ANIMATE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.animate = !!args.animate;
  });
  on("EVENT_ACTOR_SET_ANIMATION_SPEED", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.animSpeed = Number(args.speed ?? 15);
  });
  on("EVENT_ACTOR_SET_MOVEMENT_SPEED", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.moveSpeed = Number(args.speed ?? 1);
  });
  on("EVENT_ACTOR_SET_SPRITE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor)
      actor.setSprite(
        game.data.sprites.find((s) => s.id === args.spriteSheetId),
      );
  });
  on("EVENT_PLAYER_SET_SPRITE", (game, _ctx, args) => {
    const player = game.scene?.player;
    if (player)
      player.setSprite(
        game.data.sprites.find((s) => s.id === args.spriteSheetId),
      );
  });
  on("EVENT_ACTOR_SET_STATE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    actor.setState(String(args.spriteStateId ?? ""));
    actor.loopAnim = args.loopAnim !== false;
  });
  on("EVENT_ACTOR_SHOW", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.hidden = false;
  });
  on("EVENT_ACTOR_HIDE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.hidden = true;
  });
  on("EVENT_ACTOR_ACTIVATE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    actor.active = true;
    actor.hidden = false;
    if (actor.scripts.update.length > 0 && !actor.isPlayer)
      game.startUpdateScript(actor);
  });
  on("EVENT_ACTOR_DEACTIVATE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (!actor) return;
    actor.active = false;
    actor.updateToken?.cancel();
  });
  on("EVENT_ACTOR_COLLISIONS_ENABLE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.collisionsEnabled = true;
  });
  on("EVENT_ACTOR_COLLISIONS_DISABLE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor) actor.collisionsEnabled = false;
  });
  on("EVENT_ACTOR_STOP_UPDATE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    actor?.updateToken?.cancel();
  });
  on("EVENT_ACTOR_START_UPDATE", (game, ctx, args) => {
    const actor = actorFor(game, ctx, args);
    if (actor && actor.scripts.update.length > 0) game.startUpdateScript(actor);
  });
  on("EVENT_ACTOR_PUSH", async (game, ctx, args) => {
    // Push the actor away from the player
    const actor = ctx.self;
    const player = game.scene?.player;
    if (!actor || !player || !game.scene) return;
    const [vx, vy] = directionVector(player.direction);
    const distance = args.continue ? 32 * 8 : 16;
    await moveActor(
      game,
      ctx,
      actor,
      actor.x + vx * distance,
      actor.y + vy * distance,
      {
        moveType: "diagonal",
        useCollisions: true,
        lockDirection: true,
      },
    );
  });
  on("EVENT_PLAYER_BOUNCE", (game, _ctx, args) =>
    game.playerBounce((args.height as "low" | "medium" | "high") ?? "medium"),
  );
  on("EVENT_LAUNCH_PROJECTILE", (game, ctx, args) => {
    const origin = actorFor(game, ctx, args);
    if (!origin) return;
    let direction: ActorDirection = origin.direction;
    let angle: number | undefined;
    if (
      args.directionType === "direction" &&
      typeof args.direction === "string"
    ) {
      direction = args.direction as ActorDirection;
    } else if (args.directionType === "angle") {
      angle = Number(args.angle ?? 0);
    } else if (args.directionType === "anglevar") {
      angle = game.getVariable(ctx, varId(args.angleVariable));
    } else if (args.directionType === "actor") {
      direction = origin.direction;
    }
    game.launchProjectile(origin, {
      spriteSheetId: String(args.spriteSheetId ?? ""),
      direction,
      angle,
      speed: Number(args.speed ?? 2),
      lifeTime: Number(args.lifeTime ?? 1),
      group: String(args.collisionGroup ?? "1"),
      mask: Array.isArray(args.collisionMask)
        ? args.collisionMask.map(String)
        : ["1"],
      destroyOnHit: args.destroyOnHit !== false,
      animSpeed: Number(args.animSpeed ?? 7),
      loopAnim: args.loopAnim !== false,
    });
  });
  on("EVENT_SHOW_SPRITES", (game) => {
    game.scene?.actors.forEach((a) => (a.view.alpha = 1));
  });
  on("EVENT_HIDE_SPRITES", (game) => {
    game.scene?.actors.forEach((a) => (a.view.alpha = 0));
  });

  // Scene, camera & input ----------------------------------------------------------------

  on("EVENT_SWITCH_SCENE", async (game, ctx, args) => {
    const s = unitScale(args);
    void game.switchScene(String(args.sceneId ?? ""), {
      x: (num(game, ctx, args.x) * s) / 8,
      y: (num(game, ctx, args.y) * s) / 8,
      direction: (args.direction as ActorDirection) || "",
      fadeFrames: fadeFrames(args.fadeSpeed),
    });
    // This script belongs to the old scene: wait to be cancelled
    await game.scheduler.until(ctx.token, () => false);
  });
  on("EVENT_SCENE_PUSH_STATE", (game) => game.pushSceneState());
  on("EVENT_SCENE_POP_STATE", async (game, ctx, args) => {
    void game.popSceneState(fadeFrames(args.fadeSpeed));
    await game.scheduler.until(ctx.token, () => false);
  });
  on("EVENT_SCENE_POP_ALL_STATE", async (game, ctx, args) => {
    const first = game.sceneStack[0];
    game.sceneStack = first ? [first] : [];
    void game.popSceneState(fadeFrames(args.fadeSpeed));
    await game.scheduler.until(ctx.token, () => false);
  });
  on("EVENT_SCENE_RESET_STATE", (game) => {
    game.sceneStack = [];
  });
  on("EVENT_FADE_IN", (game, ctx, args) =>
    game.fadeTo(0, fadeFrames(args.speed), ctx.token),
  );
  on("EVENT_FADE_OUT", (game, ctx, args) =>
    game.fadeTo(1, fadeFrames(args.speed), ctx.token),
  );
  on("EVENT_CAMERA_SHAKE", async (game, ctx, args) => {
    const scene = game.scene;
    if (!scene) return;
    const frames =
      args.units === "frames"
        ? num(game, ctx, args.frames, 30)
        : num(game, ctx, args.time, 0.5) * 60;
    scene.shakeFrames = Math.round(frames);
    scene.shakeMagnitude = Math.max(1, num(game, ctx, args.magnitude, 5));
    scene.shakeDirection = String(args.shakeDirection ?? "diagonal");
    await game.scheduler.frames(ctx.token, frames);
  });
  on("EVENT_CAMERA_MOVE_TO", async (game, ctx, args) => {
    const scene = game.scene;
    if (!scene) return;
    scene.cameraLocked = true;
    const s = unitScale(args);
    const tx = scene.clampCamera(
      num(game, ctx, args.x) * s,
      scene.pixelWidth,
      scene.screenWidth,
    );
    const ty = scene.clampCamera(
      num(game, ctx, args.y) * s,
      scene.pixelHeight,
      scene.screenHeight,
    );
    const speed = Math.max(0.5, Number(args.speed ?? 1));
    while (scene.cameraX !== tx || scene.cameraY !== ty) {
      const step = (from: number, to: number) =>
        Math.abs(to - from) <= speed ? to : from + Math.sign(to - from) * speed;
      scene.cameraX = step(scene.cameraX, tx);
      scene.cameraY = step(scene.cameraY, ty);
      await game.scheduler.frame(ctx.token);
    }
  });
  on("EVENT_CAMERA_LOCK", (game) => {
    if (game.scene) game.scene.cameraLocked = false;
  });
  on("EVENT_SET_INPUT_SCRIPT", (game, _ctx, args, event) => {
    const scene = game.scene;
    if (!scene) return;
    const buttons = toButtons(args.input);
    for (let i = scene.inputScripts.length - 1; i >= 0; i--) {
      const existing = scene.inputScripts[i];
      existing.buttons = existing.buttons.filter((b) => !buttons.includes(b));
      if (existing.buttons.length === 0) scene.inputScripts.splice(i, 1);
    }
    scene.inputScripts.push({
      buttons,
      events: children(event, "true"),
      running: false,
      override: !!args.override,
    });
  });
  on("EVENT_REMOVE_INPUT_SCRIPT", (game, _ctx, args) => {
    const scene = game.scene;
    if (!scene) return;
    const buttons = toButtons(args.input);
    for (let i = scene.inputScripts.length - 1; i >= 0; i--) {
      const existing = scene.inputScripts[i];
      existing.buttons = existing.buttons.filter((b) => !buttons.includes(b));
      if (existing.buttons.length === 0) scene.inputScripts.splice(i, 1);
    }
  });
  on("EVENT_AWAIT_INPUT", async (game, ctx, args) => {
    const buttons = toButtons(args.input);
    await game.scheduler.frame(ctx.token);
    await game.scheduler.until(ctx.token, () => game.input.anyPressed(buttons));
  });
  on("EVENT_SET_TIMER_SCRIPT", (game, ctx, args, event) => {
    const scene = game.scene;
    if (!scene) return;
    const id = Number(args.timer ?? 1);
    const interval =
      args.units === "frames"
        ? num(game, ctx, args.frames, 30)
        : num(game, ctx, args.duration, 1) * 60;
    const existing = scene.timers.findIndex((t) => t.id === id);
    if (existing >= 0) scene.timers.splice(existing, 1);
    scene.timers.push({
      id,
      interval: Math.max(1, Math.round(interval)),
      counter: 0,
      events:
        children(event, "script").length > 0
          ? children(event, "script")
          : children(event, "true"),
      running: false,
    });
  });
  on("EVENT_TIMER_RESTART", (game, _ctx, args) => {
    const timer = game.scene?.timers.find(
      (t) => t.id === Number(args.timer ?? 1),
    );
    if (timer) timer.counter = 0;
  });
  on("EVENT_TIMER_DISABLE", (game, _ctx, args) => {
    const scene = game.scene;
    if (!scene) return;
    const i = scene.timers.findIndex((t) => t.id === Number(args.timer ?? 1));
    if (i >= 0) scene.timers.splice(i, 1);
  });

  // Background tiles --------------------------------------------------------------

  on("EVENT_REPLACE_TILE_XY", async (game, ctx, args) => {
    await game.scene?.replaceTile(
      num(game, ctx, args.x),
      num(game, ctx, args.y),
      String(args.tilesetId ?? ""),
      num(game, ctx, args.tileIndex),
      args.tileSize === "16px" ? 2 : 1,
    );
  });
  on("EVENT_REPLACE_TILE_XY_SEQUENCE", async (game, ctx, args) => {
    const id = varId(args.variable);
    const start = num(game, ctx, args.tileIndex);
    const step = args.tileSize === "16px" ? 2 : 1;
    const last = start + (num(game, ctx, args.frames, 1) - 1) * step;
    let current = game.getVariable(ctx, id);
    if (current < start || current > last) current = start;
    await game.scene?.replaceTile(
      num(game, ctx, args.x),
      num(game, ctx, args.y),
      String(args.tilesetId ?? ""),
      current,
      step === 2 ? 2 : 1,
    );
    current += step;
    game.setVariable(ctx, id, current > last ? start : current);
  });

  // Save data -------------------------------------------------------------------

  on("EVENT_SAVE_DATA", (game, _ctx, args) =>
    game.save(Number(args.saveSlot ?? 0)),
  );
  on("EVENT_LOAD_DATA", async (game, ctx, args) => {
    void game.load(Number(args.saveSlot ?? 0));
    await game.scheduler.until(ctx.token, () => false);
  });
  on("EVENT_CLEAR_DATA", (game, _ctx, args) =>
    game.clearSave(Number(args.saveSlot ?? 0)),
  );

  // Sound -----------------------------------------------------------------------

  on("EVENT_SOUND_PLAY_EFFECT", async (game, ctx, args) => {
    game.audio.playEffect(String(args.type ?? "beep"), {
      pitch: Number(args.pitch ?? 4),
      frequency: Number(args.frequency ?? 440),
      duration: Number(args.duration ?? 0.25),
    });
    if (args.wait) {
      await game.scheduler.frames(
        ctx.token,
        Number(args.duration ?? 0.25) * 60,
      );
    }
  });
  on("EVENT_MUSIC_PLAY", (game, _ctx, args) =>
    game.audio.playMusic(String(args.musicId ?? ""), args.loop !== false),
  );
  on("EVENT_MUSIC_STOP", (game) => game.audio.stopMusic());

  // Accepted but not needed by the Overscan runtime --------------------------------

  for (const command of [
    "EVENT_PLATFORMER_STATE_SET",
    "EVENT_SET_PLATFORMER_CALLBACK_SCRIPT",
    "EVENT_SET_ADVENTURE_CALLBACK_SCRIPT",
    "EVENT_PALETTE_SET_BACKGROUND",
    "EVENT_PALETTE_SET_SPRITE",
    "EVENT_PALETTE_SET_UI",
    "EVENT_PALETTE_SET_EMOTE",
    "EVENT_TEXT_SET_SOUND_EFFECT",
    "EVENT_SCENE_UPDATE_PAUSE",
    "EVENT_SCENE_UPDATE_RESUME",
    "EVENT_SET_MUSIC_ROUTINE",
  ]) {
    on(command, () => undefined);
  }
};
