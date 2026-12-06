import {
  DEFAULT_PLATFORM_PROFILE_ID,
  platformProfileIds,
  platformProfiles,
} from "./profiles";
import type { PlatformProfile, PlatformProfileId } from "./types";

export const isPlatformProfileId = (
  value: unknown,
): value is PlatformProfileId =>
  typeof value === "string" &&
  platformProfileIds.includes(value as PlatformProfileId);

export const getPlatformProfile = (id: unknown): PlatformProfile =>
  platformProfiles[isPlatformProfileId(id) ? id : DEFAULT_PLATFORM_PROFILE_ID];

/** The subset of project settings that affect the active profile */
export interface ProfileSettings {
  platformProfile?: string;
  overscanScreenWidth?: number;
  overscanScreenHeight?: number;
}

export const MIN_SCREEN_SIZE = 64;
export const MAX_SCREEN_SIZE = 3840;

const clampScreen = (value: unknown, fallback: number) => {
  const n = typeof value === "number" && isFinite(value) ? value : fallback;
  return Math.max(MIN_SCREEN_SIZE, Math.min(MAX_SCREEN_SIZE, Math.round(n)));
};

/**
 * Resolve the profile for a project, applying any per project overrides
 * (currently the screen size of resizable profiles).
 */
export const resolvePlatformProfile = (
  settings: ProfileSettings,
): PlatformProfile => {
  const base = getPlatformProfile(settings.platformProfile);
  if (!base.screen.resizable) {
    return base;
  }
  return {
    ...base,
    screen: {
      ...base.screen,
      width: clampScreen(settings.overscanScreenWidth, base.screen.width),
      height: clampScreen(settings.overscanScreenHeight, base.screen.height),
    },
  };
};

/** Screen size in whole tiles, rounded up */
export const getScreenSizeInTiles = (profile: PlatformProfile) => ({
  width: Math.ceil(profile.screen.width / profile.tileSize),
  height: Math.ceil(profile.screen.height / profile.tileSize),
});

export const isWithinLimit = (value: number, limit: number | null): boolean =>
  limit === null || value <= limit;

/** Clamp a script number into the profile's number range */
export const clampScriptNumber = (
  profile: PlatformProfile,
  value: number,
): number => {
  if (!isFinite(value)) {
    return 0;
  }
  const v = profile.scripting.fractionalMath ? value : Math.trunc(value);
  if (profile.id === "gameboy") {
    // Game Boy variables wrap like signed 16 bit ints
    return ((((Math.trunc(v) + 32768) % 65536) + 65536) % 65536) - 32768;
  }
  return Math.max(
    profile.scripting.numberMin,
    Math.min(profile.scripting.numberMax, v),
  );
};

export const isEventSupportedByProfile = (
  profile: PlatformProfile,
  eventId: string,
): boolean => !profile.unsupportedEvents.includes(eventId);

export type ProfileLimitWarning = {
  key: string;
  value: number;
  limit: number;
};

/** Check a scene against the profile limits. Empty array = all good */
export const checkSceneAgainstProfile = (
  profile: PlatformProfile,
  scene: { width: number; height: number; actorCount: number },
): ProfileLimitWarning[] => {
  const warnings: ProfileLimitWarning[] = [];
  const check = (key: string, value: number, limit: number | null) => {
    if (limit !== null && value > limit) {
      warnings.push({ key, value, limit });
    }
  };
  check("sceneWidth", scene.width, profile.backgrounds.maxWidthTiles);
  check("sceneHeight", scene.height, profile.backgrounds.maxHeightTiles);
  check("actorCount", scene.actorCount, profile.sprites.maxActorsPerScene);
  return warnings;
};
