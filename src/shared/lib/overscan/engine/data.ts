import type {
  ActorPrefabResource,
  ActorResource,
  AvatarResource,
  BackgroundResource,
  EmoteResource,
  FontResource,
  SceneResource,
  ScriptEvent,
  ScriptResource,
  SettingsResource,
  SpriteResource,
  TilesetResource,
  TriggerPrefabResource,
  TriggerResource,
  VariablesResource,
} from "shared/lib/resources/types";
import type { PlatformProfile } from "shared/lib/profiles";

export const OVERSCAN_DATA_FORMAT = 1;

/** Kinds of files the runtime loads from the exported game folder */
export type AssetFolder =
  | "backgrounds"
  | "sprites"
  | "emotes"
  | "avatars"
  | "fonts"
  | "ui"
  | "tilesets"
  | "music"
  | "sounds";

/**
 * Everything the runtime needs to play a game. Produced by the exporter
 * (or straight from the editor's store for live play-testing).
 */
export interface OverscanGameData {
  format: number;
  name: string;
  /** Fully resolved platform profile (screen size overrides applied) */
  profile: PlatformProfile;
  settings: Pick<
    SettingsResource,
    | "startSceneId"
    | "startX"
    | "startY"
    | "startDirection"
    | "startMoveSpeed"
    | "startAnimSpeed"
    | "defaultPlayerSprites"
    | "defaultFontId"
    | "customControlsUp"
    | "customControlsDown"
    | "customControlsLeft"
    | "customControlsRight"
    | "customControlsA"
    | "customControlsB"
    | "customControlsStart"
    | "customControlsSelect"
  >;
  scenes: SceneResource[];
  backgrounds: BackgroundResource[];
  /** Tile sets used by tile painted scenes */
  tilesets: TilesetResource[];
  sprites: SpriteResource[];
  emotes: EmoteResource[];
  avatars: AvatarResource[];
  fonts: FontResource[];
  scripts: ScriptResource[];
  actorPrefabs: ActorPrefabResource[];
  triggerPrefabs: TriggerPrefabResource[];
  variables: VariablesResource;
  /** Engine field values with project overrides already applied */
  engineFields: Record<string, number | string>;
  /** UI images (text box frame, menu cursor) relative to the assets folder */
  ui: {
    frame: string;
    cursor: string;
  };
}

/** Resolves a project asset to a URL the browser can load */
export type AssetUrlResolver = (
  folder: AssetFolder,
  filename: string,
  plugin?: string,
) => string;

export type ResolvedActor = Omit<ActorResource, "_resourceType"> & {
  _resourceType?: string;
};

/**
 * Apply an actor prefab to an actor instance: the prefab supplies sprite,
 * scripts and settings, the instance supplies position and overrides.
 */
export const resolveActorPrefab = (
  actor: ActorResource,
  prefabs: ActorPrefabResource[],
): ResolvedActor => {
  if (!actor.prefabId) return actor;
  const prefab = prefabs.find((p) => p.id === actor.prefabId);
  if (!prefab) return actor;
  const overrides = actor.prefabScriptOverrides ?? {};
  const applyOverrides = (events: ScriptEvent[]): ScriptEvent[] =>
    events.map((event) => {
      const override = overrides[event.id];
      const children = event.children
        ? Object.fromEntries(
            Object.entries(event.children).map(([k, v]) => [
              k,
              v ? applyOverrides(v) : v,
            ]),
          )
        : undefined;
      return {
        ...event,
        args: override ? { ...event.args, ...override.args } : event.args,
        children,
      };
    });
  return {
    ...actor,
    name: actor.name || prefab.name,
    spriteSheetId: prefab.spriteSheetId,
    frame: prefab.frame,
    animate: prefab.animate,
    moveSpeed: prefab.moveSpeed,
    animSpeed: prefab.animSpeed,
    persistent: prefab.persistent,
    collisionGroup: prefab.collisionGroup,
    collisionExtraFlags: prefab.collisionExtraFlags,
    script: applyOverrides(prefab.script),
    startScript: applyOverrides(prefab.startScript),
    updateScript: applyOverrides(prefab.updateScript),
    hit1Script: applyOverrides(prefab.hit1Script),
    hit2Script: applyOverrides(prefab.hit2Script),
    hit3Script: applyOverrides(prefab.hit3Script),
  };
};

export const resolveTriggerPrefab = (
  trigger: TriggerResource,
  prefabs: TriggerPrefabResource[],
): TriggerResource => {
  if (!trigger.prefabId) return trigger;
  const prefab = prefabs.find((p) => p.id === trigger.prefabId);
  if (!prefab) return trigger;
  return {
    ...trigger,
    script: prefab.script,
    leaveScript: prefab.leaveScript,
  };
};
