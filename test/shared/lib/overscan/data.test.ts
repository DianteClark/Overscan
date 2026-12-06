import { resolveActorPrefab } from "shared/lib/overscan/engine/data";
import type {
  ActorPrefabResource,
  ActorResource,
} from "shared/lib/resources/types";

const baseActor: ActorResource = {
  _resourceType: "actor",
  _index: 0,
  id: "a1",
  symbol: "actor_1",
  prefabId: "p1",
  name: "",
  coordinateType: "tiles",
  x: 3,
  y: 4,
  frame: 0,
  animate: false,
  spriteSheetId: "",
  paletteId: "",
  direction: "down",
  moveSpeed: 1,
  animSpeed: 15,
  isPinned: false,
  persistent: false,
  collisionGroup: "",
  collisionExtraFlags: [],
  prefabScriptOverrides: {
    e1: { id: "e1", args: { text: "Overridden" } },
  },
  script: [],
  startScript: [],
  updateScript: [],
  hit1Script: [],
  hit2Script: [],
  hit3Script: [],
};

const prefab = {
  _resourceType: "actorPrefab",
  id: "p1",
  name: "Prefab NPC",
  frame: 0,
  animate: true,
  spriteSheetId: "sprite-1",
  paletteId: "",
  moveSpeed: 2,
  animSpeed: 7,
  persistent: false,
  collisionGroup: "",
  collisionExtraFlags: [],
  script: [{ id: "e1", command: "EVENT_TEXT", args: { text: "Hello" } }],
  startScript: [],
  updateScript: [],
  hit1Script: [],
  hit2Script: [],
  hit3Script: [],
} as unknown as ActorPrefabResource;

describe("resolveActorPrefab", () => {
  test("prefab supplies sprite and scripts, instance keeps position", () => {
    const resolved = resolveActorPrefab(baseActor, [prefab]);
    expect(resolved.spriteSheetId).toBe("sprite-1");
    expect(resolved.name).toBe("Prefab NPC");
    expect(resolved.x).toBe(3);
    expect(resolved.moveSpeed).toBe(2);
  });

  test("instance script overrides are applied", () => {
    const resolved = resolveActorPrefab(baseActor, [prefab]);
    expect(resolved.script[0].args?.text).toBe("Overridden");
  });

  test("actors without a prefab are unchanged", () => {
    const actor = { ...baseActor, prefabId: "" };
    expect(resolveActorPrefab(actor, [prefab])).toBe(actor);
  });
});
