import type { ScriptEvent } from "shared/lib/resources/types";
import type { ScriptValue } from "shared/lib/scriptValue/types";
import { expressionToScriptValue } from "shared/lib/scriptValue/helpers";
import type { Actor } from "./actor";
import { CancelledError, type CancelToken } from "./scheduler";

/**
 * Per-script execution state. Every running script (scene init, an
 * actor's update loop, an interaction...) has its own context.
 */
export interface ScriptContext {
  token: CancelToken;
  /** The actor that owns this script ("$self$") */
  self?: Actor;
  /** Local (L0..) and temporary (T0..) variables */
  locals: Map<string, number>;
  /** Custom script actor parameters: "0" -> real actor id */
  actorArgs?: Record<string, string>;
  /** Custom script variable parameters: "V0" -> variable reference */
  variableArgs?: Record<string, VariableArg>;
  /** Depth of nested custom script calls (guards infinite recursion) */
  depth: number;
}

export type VariableArg =
  | { kind: "ref"; variableId: string; ctx: ScriptContext }
  | { kind: "value"; value: number };

/** Signals `EVENT_STOP` / loop breaks unwinding a script */
export class ScriptStop extends Error {
  constructor() {
    super("Script stopped");
    this.name = "ScriptStop";
  }
}

export class LoopBreak extends Error {
  constructor() {
    super("Loop break");
    this.name = "LoopBreak";
  }
}

export type EventHandler<H> = (
  host: H,
  ctx: ScriptContext,
  args: Record<string, unknown>,
  event: ScriptEvent,
) => void | Promise<void>;

/** Values scripts can read that depend on the running game */
export interface ValueHost {
  getVariable(ctx: ScriptContext, id: string): number;
  getActorProperty(
    ctx: ScriptContext,
    actorId: string,
    property: string,
  ): number;
  getEngineField(key: string): number;
  getConstant(id: string): number;
  random(max: number): number;
}

const DIRECTION_VALUES: Record<string, number> = {
  down: 0,
  right: 1,
  up: 2,
  left: 3,
};

const toBool = (v: boolean) => (v ? 1 : 0);

const expressionCache = new Map<string, ScriptValue>();

const isScriptValue = (value: unknown): value is ScriptValue =>
  typeof value === "object" && value !== null && "type" in value;

/**
 * Evaluate a GB Studio ScriptValue (numbers, variables, maths, comparisons
 * and expressions) to a number.
 */
export const evaluateValue = (
  host: ValueHost,
  ctx: ScriptContext,
  input: unknown,
): number => {
  if (typeof input === "number") return input;
  if (typeof input === "boolean") return toBool(input);
  if (typeof input === "string") {
    const n = Number(input);
    return isNaN(n) ? 0 : n;
  }
  if (!isScriptValue(input)) return 0;
  const value = input as ScriptValue & Record<string, unknown>;
  const ev = (v: unknown) => evaluateValue(host, ctx, v);

  switch (value.type) {
    case "number":
      return Number(value.value) || 0;
    case "true":
      return 1;
    case "false":
      return 0;
    case "variable":
      return host.getVariable(ctx, String(value.value));
    case "constant":
      return host.getConstant(String(value.value));
    case "direction":
      return DIRECTION_VALUES[String(value.value)] ?? 0;
    case "engineField":
      return host.getEngineField(String(value.value));
    case "property": {
      const [actorId, prop] = String(value.value).split(":");
      return host.getActorProperty(ctx, actorId, prop);
    }
    case "expression": {
      const text = String(value.value ?? "");
      let parsed = expressionCache.get(text);
      if (!parsed) {
        try {
          parsed = expressionToScriptValue(text);
        } catch {
          parsed = { type: "number", value: 0 };
        }
        expressionCache.set(text, parsed);
      }
      return ev(parsed);
    }
    case "add":
      return ev(value.valueA) + ev(value.valueB);
    case "sub":
      return ev(value.valueA) - ev(value.valueB);
    case "mul":
      return ev(value.valueA) * ev(value.valueB);
    case "div": {
      const b = ev(value.valueB);
      return b === 0 ? 0 : Math.trunc(ev(value.valueA) / b);
    }
    case "mod": {
      const b = ev(value.valueB);
      return b === 0 ? 0 : ev(value.valueA) % b;
    }
    case "min":
      return Math.min(ev(value.valueA), ev(value.valueB));
    case "max":
      return Math.max(ev(value.valueA), ev(value.valueB));
    case "eq":
      return toBool(ev(value.valueA) === ev(value.valueB));
    case "ne":
      return toBool(ev(value.valueA) !== ev(value.valueB));
    case "gt":
      return toBool(ev(value.valueA) > ev(value.valueB));
    case "gte":
      return toBool(ev(value.valueA) >= ev(value.valueB));
    case "lt":
      return toBool(ev(value.valueA) < ev(value.valueB));
    case "lte":
      return toBool(ev(value.valueA) <= ev(value.valueB));
    case "and":
      return toBool(!!ev(value.valueA) && !!ev(value.valueB));
    case "or":
      return toBool(!!ev(value.valueA) || !!ev(value.valueB));
    case "atan2":
      return (
        Math.round(
          (Math.atan2(ev(value.valueA), ev(value.valueB)) * 128) / Math.PI,
        ) & 0xff
      );
    case "shl":
      return ev(value.valueA) << ev(value.valueB);
    case "shr":
      return ev(value.valueA) >> ev(value.valueB);
    case "bAND":
      return ev(value.valueA) & ev(value.valueB);
    case "bOR":
      return ev(value.valueA) | ev(value.valueB);
    case "bXOR":
      return ev(value.valueA) ^ ev(value.valueB);
    case "rnd":
      return host.random(ev(value.value));
    case "not":
      return toBool(!ev(value.value));
    case "abs":
      return Math.abs(ev(value.value));
    case "neg":
      return -ev(value.value);
    case "isqrt":
      return Math.floor(Math.sqrt(Math.max(0, ev(value.value))));
    case "bNOT":
      return ~ev(value.value);
    default:
      return 0;
  }
};

/**
 * Runs lists of script events using a registry of handlers.
 */
export class ScriptRunner<H> {
  private readonly handlers = new Map<string, EventHandler<H>>();
  private readonly warned = new Set<string>();
  private readonly host: H;
  /** Called after every event so long scripts yield to the game loop */
  private readonly yieldEvery: number;
  private readonly onYield: (ctx: ScriptContext) => Promise<void>;

  constructor(
    host: H,
    onYield: (ctx: ScriptContext) => Promise<void>,
    yieldEvery = 256,
  ) {
    this.host = host;
    this.onYield = onYield;
    this.yieldEvery = yieldEvery;
  }

  register(command: string, handler: EventHandler<H>) {
    this.handlers.set(command, handler);
  }

  has(command: string) {
    return this.handlers.has(command);
  }

  get registeredCommands(): string[] {
    return [...this.handlers.keys()].sort();
  }

  async run(events: ScriptEvent[] | undefined, ctx: ScriptContext) {
    if (!events) return;
    let count = 0;
    for (const event of events) {
      ctx.token.throwIfCancelled();
      if (!event || (event.args as Record<string, unknown>)?.__comment)
        continue;
      const handler = this.handlers.get(event.command);
      if (!handler) {
        if (event.command && !this.warned.has(event.command)) {
          this.warned.add(event.command);
          console.warn(`[Overscan] Event not supported yet: ${event.command}`);
        }
        continue;
      }
      await handler(
        this.host,
        ctx,
        (event.args ?? {}) as Record<string, unknown>,
        event,
      );
      if (++count % this.yieldEvery === 0) {
        await this.onYield(ctx);
      }
    }
  }
}

/** True for errors that simply mean "this script was stopped" */
export const isControlFlowError = (err: unknown) =>
  err instanceof CancelledError ||
  err instanceof ScriptStop ||
  err instanceof LoopBreak;
