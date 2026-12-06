import {
  evaluateValue,
  ScriptRunner,
  type ScriptContext,
  type ValueHost,
} from "shared/lib/overscan/engine/vm";
import {
  CancelToken,
  CancelledError,
  Scheduler,
} from "shared/lib/overscan/engine/scheduler";
import type { ScriptEvent } from "shared/lib/resources/types";

const makeHost = (vars: Record<string, number> = {}): ValueHost => ({
  getVariable: (_ctx, id) => vars[id] ?? 0,
  getActorProperty: () => 0,
  getEngineField: (key) => (key === "plat_grav" ? 1792 : 0),
  getConstant: (id) => (id === "c1" ? 42 : 0),
  random: () => 0,
});

const ctx = (): ScriptContext => ({
  token: new CancelToken(),
  locals: new Map(),
  depth: 0,
});

describe("evaluateValue", () => {
  const host = makeHost({ "0": 5, L0: 2 });

  test("atoms", () => {
    expect(evaluateValue(host, ctx(), { type: "number", value: 3 })).toBe(3);
    expect(evaluateValue(host, ctx(), { type: "true" })).toBe(1);
    expect(evaluateValue(host, ctx(), { type: "variable", value: "0" })).toBe(
      5,
    );
    expect(evaluateValue(host, ctx(), { type: "constant", value: "c1" })).toBe(
      42,
    );
    expect(
      evaluateValue(host, ctx(), { type: "engineField", value: "plat_grav" }),
    ).toBe(1792);
    expect(
      evaluateValue(host, ctx(), { type: "direction", value: "left" }),
    ).toBe(3);
  });

  test("operators", () => {
    const v = (value: number) => ({ type: "number" as const, value });
    expect(
      evaluateValue(host, ctx(), { type: "add", valueA: v(2), valueB: v(3) }),
    ).toBe(5);
    expect(
      evaluateValue(host, ctx(), { type: "div", valueA: v(7), valueB: v(2) }),
    ).toBe(3);
    expect(
      evaluateValue(host, ctx(), { type: "div", valueA: v(7), valueB: v(0) }),
    ).toBe(0);
    expect(
      evaluateValue(host, ctx(), { type: "gte", valueA: v(3), valueB: v(3) }),
    ).toBe(1);
    expect(evaluateValue(host, ctx(), { type: "not", value: v(0) })).toBe(1);
  });

  test("expressions", () => {
    expect(
      evaluateValue(host, ctx(), { type: "expression", value: "$00$ * 2 + 1" }),
    ).toBe(11);
    expect(
      evaluateValue(host, ctx(), { type: "expression", value: "$L0$ == 2" }),
    ).toBe(1);
  });

  test("bad input evaluates to zero", () => {
    expect(evaluateValue(host, ctx(), undefined)).toBe(0);
    expect(evaluateValue(host, ctx(), { type: "nonsense" })).toBe(0);
  });
});

describe("ScriptRunner", () => {
  const event = (command: string, args = {}): ScriptEvent => ({
    id: command,
    command,
    args,
  });

  test("runs registered handlers in order and skips unknown events", async () => {
    const log: string[] = [];
    const runner = new ScriptRunner<null>(null, async () => undefined);
    runner.register("A", () => {
      log.push("a");
    });
    runner.register("B", async () => {
      log.push("b");
    });
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    await runner.run([event("A"), event("UNKNOWN"), event("B")], ctx());
    expect(log).toEqual(["a", "b"]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test("commented out events are skipped", async () => {
    const log: string[] = [];
    const runner = new ScriptRunner<null>(null, async () => undefined);
    runner.register("A", () => {
      log.push("a");
    });
    await runner.run([event("A", { __comment: true })], ctx());
    expect(log).toEqual([]);
  });

  test("cancelled scripts stop", async () => {
    const runner = new ScriptRunner<null>(null, async () => undefined);
    const c = ctx();
    runner.register("CANCEL", () => c.token.cancel());
    runner.register("NEVER", () => {
      throw new Error("should not run");
    });
    await expect(
      runner.run([event("CANCEL"), event("NEVER")], c),
    ).rejects.toBeInstanceOf(CancelledError);
  });
});

describe("Scheduler", () => {
  test("wakes waiting scripts once per tick", async () => {
    const scheduler = new Scheduler();
    const token = new CancelToken();
    let woke = 0;
    const waiting = scheduler.frames(token, 2).then(() => {
      woke++;
    });
    scheduler.tick();
    await Promise.resolve();
    expect(woke).toBe(0);
    scheduler.tick();
    await waiting;
    expect(woke).toBe(1);
  });

  test("cancelling a parent token rejects child waits", async () => {
    const scheduler = new Scheduler();
    const parent = new CancelToken();
    const child = parent.child();
    const waiting = scheduler.frame(child);
    parent.cancel();
    scheduler.tick();
    await expect(waiting).rejects.toBeInstanceOf(CancelledError);
  });
});
