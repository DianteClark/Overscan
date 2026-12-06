import Path from "path";
import fs from "fs-extra";
import { projectTemplatesRoot, overscanPlayerRoot } from "consts";
import type { ProjectResources } from "shared/lib/resources/types";
import {
  buildOverscanGameData,
  type EngineFieldDefault,
} from "shared/lib/overscan/buildGameData";
import type {
  AssetFolder,
  OverscanGameData,
} from "shared/lib/overscan/engine/data";

export interface ExportOverscanWebOptions {
  project: ProjectResources;
  projectRoot: string;
  destination: string;
  engineFields: EngineFieldDefault[];
  /** Override where the prebuilt player (index.html + player.js) lives */
  playerRoot?: string;
  warnings?: (message: string) => void;
}

interface FileAsset {
  filename: string;
  plugin?: string;
}

/** Key used for an asset in the bundle, matches the player's resolver */
export const overscanAssetKey = (
  folder: AssetFolder,
  filename: string,
  plugin?: string,
) =>
  plugin
    ? `plugins/${plugin}/${folder}/${filename}`
    : `assets/${folder}/${filename}`;

const mimeType = (filename: string) => {
  const ext = Path.extname(filename).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".ogg") return "audio/ogg";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".wav") return "audio/wav";
  return "application/octet-stream";
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Collect every image the game uses as a data URL, so the exported game
 * is self contained: it runs from a web server, from itch.io, inside the
 * editor's play window and straight from disk with no server at all.
 */
const collectAssets = async (
  data: OverscanGameData,
  projectRoot: string,
  warnings: (message: string) => void,
): Promise<Record<string, string>> => {
  const assets: Record<string, string> = {};
  const jobs: Promise<void>[] = [];
  const add = (folder: AssetFolder, asset: FileAsset, fallback?: string) => {
    const key = overscanAssetKey(folder, asset.filename, asset.plugin);
    if (key in assets) return;
    assets[key] = "";
    jobs.push(
      (async () => {
        let file = Path.join(projectRoot, key);
        if (!(await fs.pathExists(file))) {
          if (fallback && (await fs.pathExists(fallback))) {
            file = fallback;
          } else {
            warnings(`Missing asset ${key}`);
            delete assets[key];
            return;
          }
        }
        const contents = await fs.readFile(file);
        assets[key] = `data:${mimeType(file)};base64,${contents.toString(
          "base64",
        )}`;
      })(),
    );
  };

  const usedBackgrounds = new Set(data.scenes.map((s) => s.backgroundId));
  data.backgrounds
    .filter((b) => usedBackgrounds.has(b.id))
    .forEach((b) => add("backgrounds", b));
  data.tilesets.forEach((t) => add("tilesets", t));
  data.sprites.forEach((s) => add("sprites", s));
  data.emotes.forEach((e) => add("emotes", e));
  data.avatars.forEach((a) => add("avatars", a));
  data.fonts.forEach((f) => add("fonts", f));
  for (const file of [data.ui.frame, data.ui.cursor]) {
    add(
      "ui",
      { filename: file },
      Path.join(projectTemplatesRoot, "gbhtml", "assets", "ui", file),
    );
  }
  await Promise.all(jobs);
  return assets;
};

/**
 * Export a project as a standalone web game that runs on the Overscan
 * runtime (no Game Boy emulator involved).
 *
 *   destination/
 *     index.html   page + touch controls
 *     player.js    the Overscan runtime
 *     game.js      scenes, scripts and embedded images
 */
export const exportOverscanWeb = async ({
  project,
  projectRoot,
  destination,
  engineFields,
  playerRoot = overscanPlayerRoot,
  warnings = () => undefined,
}: ExportOverscanWebOptions) => {
  const data = buildOverscanGameData(project, engineFields);

  const playerScript = Path.join(playerRoot, "player.js");
  if (!(await fs.pathExists(playerScript))) {
    throw new Error(
      `Overscan player not built (${playerScript} missing). Run "yarn build:overscan-player" first.`,
    );
  }

  const assets = await collectAssets(data, projectRoot, warnings);

  await fs.ensureDir(destination);
  const html = (
    await fs.readFile(Path.join(playerRoot, "index.html"), "utf8")
  ).replace(
    "<title>Overscan Game</title>",
    `<title>${escapeHtml(data.name)}</title>`,
  );
  await fs.writeFile(Path.join(destination, "index.html"), html);
  await fs.copy(playerScript, Path.join(destination, "player.js"));
  await fs.writeFile(
    Path.join(destination, "game.js"),
    `window.OVERSCAN_GAME=${JSON.stringify({ data, assets })};\n`,
  );
  return data;
};
