import type { PlatformProfile, PlatformProfileId } from "./types";

/** Events that only make sense on real Game Boy hardware */
const GAMEBOY_HARDWARE_EVENTS = [
  "EVENT_GBVM_SCRIPT",
  "EVENT_IF_DEVICE_SGB",
  "EVENT_PALETTE_SET_SGB",
  "EVENT_SET_SGB_COLOR_AREA",
  "EVENT_LINK_HOST",
  "EVENT_LINK_JOIN",
  "EVENT_LINK_TRANSFER",
  "EVENT_LINK_CLOSE",
];

/**
 * The classic GB Studio rules. Projects built with this profile can still
 * be exported as real Game Boy ROMs.
 */
export const gameboyProfile: PlatformProfile = {
  id: "gameboy",
  name: "Game Boy",
  description:
    "160×144, 4-colour palettes, Game Boy sound. Exports real ROMs as well as Overscan builds.",
  screen: { width: 160, height: 144, resizable: false },
  tileSize: 8,
  colors: {
    model: "gameboy",
    colorsPerPalette: 4,
    maxBackgroundPalettes: 8,
    maxSpritePalettes: 8,
    spriteTransparentColor: "65ff00",
  },
  backgrounds: {
    maxUniqueTiles: 192,
    maxWidthTiles: 255,
    maxHeightTiles: 255,
  },
  sprites: {
    maxPerLine: 10,
    maxTilesPerScene: 96,
    maxActorsPerScene: 20,
    maxActorsOnScreen: 10,
  },
  audio: { model: "gameboy", channels: 4, sampledAudio: false },
  scripting: {
    numberMin: -32768,
    numberMax: 32767,
    maxVariables: 512,
    fractionalMath: false,
  },
  fps: 60,
  unsupportedEvents: [],
  exportTargets: ["rom", "pocket", "web", "desktop"],
  supportsRomBuild: true,
};

/**
 * Classic fantasy console 16 colour palette. Widely used and published
 * (see lospec.com); it is a set of colours, not anyone's code or artwork.
 */
export const FANTASY_16_PALETTE = [
  "000000",
  "1d2b53",
  "7e2553",
  "008751",
  "ab5236",
  "5f574f",
  "c2c3c7",
  "fff1e8",
  "ff004d",
  "ffa300",
  "ffec27",
  "00e436",
  "29adff",
  "83769c",
  "ff77a8",
  "ffccaa",
];

/**
 * A fantasy console style profile: tiny square screen, one fixed
 * 16 colour palette, 4 chip sound channels.
 */
export const fantasy128Profile: PlatformProfile = {
  id: "fantasy128",
  name: "Fantasy 128",
  description:
    "128×128, one fixed 16-colour palette, 4 chip channels. A cosy fantasy-console style.",
  screen: { width: 128, height: 128, resizable: false },
  tileSize: 8,
  colors: {
    model: "fixedPalette",
    colorsPerPalette: 16,
    maxBackgroundPalettes: 1,
    maxSpritePalettes: 1,
    fixedPalette: FANTASY_16_PALETTE,
    spriteTransparentColor: null,
  },
  backgrounds: {
    maxUniqueTiles: 256,
    maxWidthTiles: 128,
    maxHeightTiles: 64,
  },
  sprites: {
    maxPerLine: null,
    maxTilesPerScene: 256,
    maxActorsPerScene: 64,
    maxActorsOnScreen: null,
  },
  audio: { model: "fantasyChip", channels: 4, sampledAudio: false },
  scripting: {
    numberMin: -32768,
    numberMax: 32767,
    maxVariables: 1024,
    fractionalMath: true,
  },
  fps: 60,
  unsupportedEvents: [...GAMEBOY_HARDWARE_EVENTS],
  exportTargets: ["web", "desktop"],
  supportsRomBuild: false,
};

/**
 * No hardware ceiling. Any resolution, true colour art, unlimited actors,
 * sampled audio and fractional maths.
 */
export const uncappedProfile: PlatformProfile = {
  id: "uncapped",
  name: "Uncapped",
  description:
    "Any resolution, full colour, no tile or sprite limits, real audio files. Start retro, go anywhere.",
  screen: { width: 320, height: 180, resizable: true },
  tileSize: 8,
  colors: {
    model: "trueColor",
    colorsPerPalette: null,
    maxBackgroundPalettes: null,
    maxSpritePalettes: null,
    spriteTransparentColor: null,
  },
  backgrounds: {
    maxUniqueTiles: null,
    maxWidthTiles: null,
    maxHeightTiles: null,
  },
  sprites: {
    maxPerLine: null,
    maxTilesPerScene: null,
    maxActorsPerScene: null,
    maxActorsOnScreen: null,
  },
  audio: { model: "mixed", channels: null, sampledAudio: true },
  scripting: {
    numberMin: Number.MIN_SAFE_INTEGER,
    numberMax: Number.MAX_SAFE_INTEGER,
    maxVariables: null,
    fractionalMath: true,
  },
  fps: 60,
  unsupportedEvents: [...GAMEBOY_HARDWARE_EVENTS],
  exportTargets: ["web", "desktop"],
  supportsRomBuild: false,
};

export const platformProfiles: Record<PlatformProfileId, PlatformProfile> = {
  gameboy: gameboyProfile,
  fantasy128: fantasy128Profile,
  uncapped: uncappedProfile,
};

/** Order profiles are shown in pickers */
export const platformProfileIds: PlatformProfileId[] = [
  "gameboy",
  "fantasy128",
  "uncapped",
];

export const DEFAULT_PLATFORM_PROFILE_ID: PlatformProfileId = "gameboy";
