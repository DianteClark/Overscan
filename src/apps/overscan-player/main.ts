/**
 * Standalone web player: loads game.json next to index.html and runs it.
 * Built to a single script by `yarn build:overscan-player`.
 */
import {
  OverscanGame,
  type AssetFolder,
  type Button,
  type OverscanGameData,
} from "shared/lib/overscan/engine";

declare global {
  interface Window {
    /** Set by game.js: game data plus embedded images */
    OVERSCAN_GAME?: { data: OverscanGameData; assets: Record<string, string> };
    /** Alternative: load game data from a URL */
    OVERSCAN_GAME_URL?: string;
    overscanGame?: OverscanGame;
  }
}

const encodePath = (path: string) =>
  path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

const assetUrl =
  (base: string, embedded: Record<string, string>) =>
  (folder: AssetFolder, filename: string, plugin?: string) => {
    const key = plugin
      ? `plugins/${plugin}/${folder}/${filename}`
      : `assets/${folder}/${filename}`;
    if (embedded[key]) return embedded[key];
    return plugin
      ? `${base}plugins/${encodePath(plugin)}/${folder}/${encodePath(filename)}`
      : `${base}assets/${folder}/${encodePath(filename)}`;
  };

const showError = (message: string) => {
  const el = document.getElementById("overscan-status");
  if (el) {
    el.textContent = message;
    el.style.display = "block";
  }
};

/** On-screen buttons for touch devices */
const addTouchControls = (game: OverscanGame) => {
  const root = document.getElementById("overscan-touch");
  if (!root || !("ontouchstart" in window)) return;
  root.style.display = "flex";
  root.querySelectorAll<HTMLElement>("[data-button]").forEach((el) => {
    const button = el.dataset.button as Button;
    const press = (down: boolean) => (e: Event) => {
      e.preventDefault();
      game.input.setVirtual(button, down);
      el.classList.toggle("down", down);
    };
    el.addEventListener("touchstart", press(true), { passive: false });
    el.addEventListener("touchend", press(false), { passive: false });
    el.addEventListener("touchcancel", press(false), { passive: false });
  });
};

const boot = async () => {
  const gameUrl = window.OVERSCAN_GAME_URL ?? "game.json";
  const base = gameUrl.includes("/")
    ? gameUrl.slice(0, gameUrl.lastIndexOf("/") + 1)
    : "";
  let data: OverscanGameData;
  const embedded = window.OVERSCAN_GAME?.assets ?? {};
  if (window.OVERSCAN_GAME) {
    data = window.OVERSCAN_GAME.data;
  } else {
    try {
      const res = await fetch(gameUrl);
      data = (await res.json()) as OverscanGameData;
    } catch (err) {
      showError("Could not load game data.");
      throw err;
    }
  }
  document.title = data.name;
  // Dev helper: ?scene=<name or id>&x=..&y=.. starts in a specific scene
  const params = new URLSearchParams(window.location.search);
  const sceneParam = params.get("scene");
  if (sceneParam) {
    const scene = data.scenes.find(
      (s) => s.id === sceneParam || s.name === sceneParam,
    );
    if (scene) {
      data.settings.startSceneId = scene.id;
      data.settings.startX = Number(params.get("x") ?? data.settings.startX);
      data.settings.startY = Number(params.get("y") ?? data.settings.startY);
    }
  }
  const parent = document.getElementById("overscan-screen") ?? document.body;
  const game = await OverscanGame.create({
    data,
    parent,
    resolveUrl: assetUrl(base, embedded),
    saveKey: `overscan:${data.name}`,
  });
  window.overscanGame = game;
  window.addEventListener("resize", () => game.layout());
  addTouchControls(game);
  await game.start();
  const status = document.getElementById("overscan-status");
  if (status) status.style.display = "none";
};

boot().catch((err) => {
  console.error(err);
  showError(`Overscan failed to start: ${String(err?.message ?? err)}`);
});
