/**
 * Platform profiles describe the rules a project is built under.
 *
 * Editors, validators and the Overscan runtime read limits from a profile
 * instead of hard coding Game Boy values, so adding a new profile (an
 * "NES-style" or "16-bit" preset for example) is just a new data entry.
 *
 * A limit of `null` means "no limit".
 */

export type PlatformProfileId = "gameboy" | "fantasy128" | "uncapped";

export type ColorModel =
  /** Four shades per palette, Game Boy (Color) palettes */
  | "gameboy"
  /** A single fixed palette, every colour must come from it */
  | "fixedPalette"
  /** Any 32-bit RGBA colour */
  | "trueColor";

export type AudioModel =
  /** Game Boy APU: 2 pulse, 1 wave, 1 noise */
  | "gameboy"
  /** Fantasy console chip: N synth channels with simple waveforms */
  | "fantasyChip"
  /** Unlimited synth channels plus sampled audio (wav/ogg/mp3) */
  | "mixed";

export type ExportTarget = "rom" | "pocket" | "web" | "desktop";

export interface PlatformProfile {
  id: PlatformProfileId;
  /** Display name shown in the editor */
  name: string;
  /** One line description shown when choosing a profile */
  description: string;
  screen: {
    /** Default screen width in pixels */
    width: number;
    /** Default screen height in pixels */
    height: number;
    /** When true the user may pick any resolution in project settings */
    resizable: boolean;
  };
  /** Size of one grid unit (collision, actor tile coordinates) in pixels */
  tileSize: number;
  colors: {
    model: ColorModel;
    /** Max colours per palette (null = unlimited) */
    colorsPerPalette: number | null;
    /** Max background palettes in a scene (null = unlimited) */
    maxBackgroundPalettes: number | null;
    /** Max sprite palettes in a scene (null = unlimited) */
    maxSpritePalettes: number | null;
    /** The fixed palette for "fixedPalette" profiles (hex without #) */
    fixedPalette?: string[];
    /**
     * Pixel colour treated as transparent in sprite sheets.
     * Game Boy projects use bright green. null = use the PNG alpha channel.
     */
    spriteTransparentColor: string | null;
  };
  backgrounds: {
    /** Max unique 8x8 tiles per background (null = unlimited) */
    maxUniqueTiles: number | null;
    /** Max scene size in tiles (null = unlimited) */
    maxWidthTiles: number | null;
    maxHeightTiles: number | null;
  };
  sprites: {
    /** Max hardware sprites drawn per scanline (null = unlimited) */
    maxPerLine: number | null;
    /** Max sprite tiles loaded per scene (null = unlimited) */
    maxTilesPerScene: number | null;
    /** Max actors per scene (null = unlimited) */
    maxActorsPerScene: number | null;
    /** Max actors on screen at once (null = unlimited) */
    maxActorsOnScreen: number | null;
  };
  audio: {
    model: AudioModel;
    /** Number of music channels (null = unlimited) */
    channels: number | null;
    /** Can play wav/ogg/mp3 files */
    sampledAudio: boolean;
  };
  scripting: {
    /** Range of numbers stored in variables */
    numberMin: number;
    numberMax: number;
    /** Max global variables (null = unlimited) */
    maxVariables: number | null;
    /** True if script maths keeps fractions instead of integers */
    fractionalMath: boolean;
  };
  /** Frames per second of the game loop */
  fps: number;
  /** Event types that make no sense on this profile (hidden in the editor) */
  unsupportedEvents: string[];
  /** Ways a game in this profile can be exported */
  exportTargets: ExportTarget[];
  /** True if the GBVM/GBDK ROM pipeline can build this project */
  supportsRomBuild: boolean;
}
