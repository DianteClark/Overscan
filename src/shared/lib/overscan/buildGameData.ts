import type { ProjectResources } from "shared/lib/resources/types";
import { resolvePlatformProfile } from "shared/lib/profiles";
import { OVERSCAN_DATA_FORMAT, type OverscanGameData } from "./engine/data";

export interface EngineFieldDefault {
  key?: string;
  defaultValue?: number | string | boolean;
}

/**
 * Convert editor project data into the runtime's game data. Used by the
 * web exporter and by the editor's live play-test window.
 */
export const buildOverscanGameData = (
  project: ProjectResources,
  engineFieldDefaults: EngineFieldDefault[],
): OverscanGameData => {
  const engineFields: Record<string, number | string> = {};
  for (const field of engineFieldDefaults) {
    if (!field.key || field.defaultValue === undefined) continue;
    engineFields[field.key] =
      typeof field.defaultValue === "boolean"
        ? Number(field.defaultValue)
        : field.defaultValue;
  }
  for (const value of project.engineFieldValues?.engineFieldValues ?? []) {
    if (value.value !== undefined) engineFields[value.id] = value.value;
  }

  const s = project.settings;
  return {
    format: OVERSCAN_DATA_FORMAT,
    name: project.metadata?.name || "Overscan Game",
    profile: resolvePlatformProfile(s),
    settings: {
      startSceneId: s.startSceneId,
      startX: s.startX,
      startY: s.startY,
      startDirection: s.startDirection,
      startMoveSpeed: s.startMoveSpeed,
      startAnimSpeed: s.startAnimSpeed,
      defaultPlayerSprites: s.defaultPlayerSprites,
      defaultFontId: s.defaultFontId,
      customControlsUp: s.customControlsUp,
      customControlsDown: s.customControlsDown,
      customControlsLeft: s.customControlsLeft,
      customControlsRight: s.customControlsRight,
      customControlsA: s.customControlsA,
      customControlsB: s.customControlsB,
      customControlsStart: s.customControlsStart,
      customControlsSelect: s.customControlsSelect,
      ...{ spriteMode: s.spriteMode },
    },
    scenes: project.scenes,
    backgrounds: project.backgrounds,
    tilesets: project.tilesets ?? [],
    sprites: project.sprites,
    emotes: project.emotes,
    avatars: project.avatars,
    fonts: project.fonts,
    scripts: project.scripts,
    actorPrefabs: project.actorPrefabs,
    triggerPrefabs: project.triggerPrefabs,
    variables: project.variables,
    engineFields,
    ui: {
      frame: "frame.png",
      cursor: "cursor.png",
    },
  };
};
