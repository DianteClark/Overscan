import { Texture } from "pixi.js";
import type { SpriteResource } from "shared/lib/resources/types";
import type { AssetFolder, AssetUrlResolver } from "./data";

/** Bright green used by GB Studio sprite sheets for transparency */
const GB_TRANSPARENT = [0x65, 0xff, 0x00];

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image ${url}`));
    img.src = url;
  });

const createCanvas = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  return canvas;
};

const ctx2d = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas not supported");
  ctx.imageSmoothingEnabled = false;
  return ctx;
};

export type KeyMode =
  /** Leave pixels untouched */
  | "none"
  /** Make GB Studio's bright green transparent */
  | "gbGreen"
  /** Keep only dark pixels, recoloured white (for tintable fonts) */
  | "fontMask";

const applyKey = (canvas: HTMLCanvasElement, mode: KeyMode) => {
  if (mode === "none") return;
  const ctx = ctx2d(canvas);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (mode === "gbGreen") {
      if (
        d[i] === GB_TRANSPARENT[0] &&
        d[i + 1] === GB_TRANSPARENT[1] &&
        d[i + 2] === GB_TRANSPARENT[2]
      ) {
        d[i + 3] = 0;
      }
    } else if (mode === "fontMask") {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // Magenta marks unused columns in variable width fonts
      const magenta = d[i] === 255 && d[i + 1] === 0 && d[i + 2] === 255;
      const on = d[i + 3] > 128 && lum < 128 && !magenta;
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = on ? 255 : 0;
    }
  }
  ctx.putImageData(image, 0, 0);
};

export const nearestTexture = (canvas: HTMLCanvasElement): Texture => {
  const texture = Texture.from(canvas);
  texture.source.scaleMode = "nearest";
  return texture;
};

export interface SpriteFrameTextures {
  normal: Texture;
  flipped: Texture;
}

/**
 * Loads and caches images, and builds textures for sprite frames.
 */
export class Graphics {
  private images = new Map<string, Promise<HTMLCanvasElement>>();
  private textures = new Map<string, Texture>();
  private frames = new Map<string, SpriteFrameTextures>();
  private readonly resolveUrl: AssetUrlResolver;
  readonly spriteTileHeight: number;

  constructor(resolveUrl: AssetUrlResolver, spriteMode: "8x8" | "8x16") {
    this.resolveUrl = resolveUrl;
    this.spriteTileHeight = spriteMode === "8x8" ? 8 : 16;
  }

  /** Load an image into a canvas, applying a transparency key */
  image(
    folder: AssetFolder,
    filename: string,
    key: KeyMode = "none",
    plugin?: string,
  ): Promise<HTMLCanvasElement> {
    const cacheKey = `${folder}/${plugin ?? ""}/${filename}#${key}`;
    let cached = this.images.get(cacheKey);
    if (!cached) {
      cached = loadImage(this.resolveUrl(folder, filename, plugin)).then(
        (img) => {
          const canvas = createCanvas(img.width, img.height);
          ctx2d(canvas).drawImage(img, 0, 0);
          applyKey(canvas, key);
          return canvas;
        },
      );
      this.images.set(cacheKey, cached);
    }
    return cached;
  }

  async texture(
    folder: AssetFolder,
    filename: string,
    key: KeyMode = "none",
    plugin?: string,
  ): Promise<Texture> {
    const cacheKey = `${folder}/${plugin ?? ""}/${filename}#${key}`;
    const existing = this.textures.get(cacheKey);
    if (existing) return existing;
    const canvas = await this.image(folder, filename, key, plugin);
    const texture = nearestTexture(canvas);
    this.textures.set(cacheKey, texture);
    return texture;
  }

  /** Make sure a sprite sheet image is loaded before frames are built */
  async preloadSprite(sprite: SpriteResource): Promise<void> {
    await this.image("sprites", sprite.filename, "gbGreen", sprite.plugin);
  }

  /**
   * Build (or fetch from cache) the texture for one metasprite frame,
   * composing its 8px wide tiles exactly like the editor does.
   */
  async spriteFrame(
    sprite: SpriteResource,
    stateIndex: number,
    animationIndex: number,
    frameIndex: number,
  ): Promise<SpriteFrameTextures | undefined> {
    const state = sprite.states[stateIndex] ?? sprite.states[0];
    const animation = state?.animations[animationIndex];
    if (!animation || animation.frames.length === 0) return undefined;
    const frame = animation.frames[frameIndex % animation.frames.length];
    const cacheKey = `${sprite.id}:${frame.id}`;
    const cached = this.frames.get(cacheKey);
    if (cached) return cached;

    const sheet = await this.image(
      "sprites",
      sprite.filename,
      "gbGreen",
      sprite.plugin,
    );
    const width = sprite.canvasWidth || 16;
    const height = sprite.canvasHeight || 16;
    const tileHeight = this.spriteTileHeight;
    const canvas = createCanvas(width, height);
    const ctx = ctx2d(canvas);
    for (const tile of frame.tiles) {
      ctx.save();
      const drawX = Math.max(0, width / 2 - 8) + tile.x;
      const drawY = height - tileHeight - tile.y;
      if (tile.flipX) {
        ctx.translate(drawX + 4, 0);
        ctx.scale(-1, 1);
        ctx.translate(-(drawX + 4), 0);
      }
      if (tile.flipY) {
        ctx.translate(0, drawY + tileHeight / 2);
        ctx.scale(1, -1);
        ctx.translate(0, -(drawY + tileHeight / 2));
      }
      ctx.drawImage(
        sheet,
        tile.sliceX,
        tile.sliceY,
        8,
        tileHeight,
        drawX,
        drawY,
        8,
        tileHeight,
      );
      ctx.restore();
    }
    const flippedCanvas = createCanvas(width, height);
    const fctx = ctx2d(flippedCanvas);
    fctx.translate(width, 0);
    fctx.scale(-1, 1);
    fctx.drawImage(canvas, 0, 0);

    const result = {
      normal: nearestTexture(canvas),
      flipped: nearestTexture(flippedCanvas),
    };
    this.frames.set(cacheKey, result);
    return result;
  }

  /** Synchronous lookup of a frame built earlier */
  cachedSpriteFrame(
    sprite: SpriteResource,
    stateIndex: number,
    animationIndex: number,
    frameIndex: number,
  ): SpriteFrameTextures | undefined {
    const state = sprite.states[stateIndex] ?? sprite.states[0];
    const animation = state?.animations[animationIndex];
    if (!animation || animation.frames.length === 0) return undefined;
    const frame = animation.frames[frameIndex % animation.frames.length];
    return this.frames.get(`${sprite.id}:${frame.id}`);
  }

  /** Build every frame of every state of a sprite so playback never stalls */
  async preloadSpriteFrames(sprite: SpriteResource): Promise<void> {
    await this.preloadSprite(sprite);
    const jobs: Promise<unknown>[] = [];
    sprite.states.forEach((state, s) => {
      state.animations.forEach((animation, a) => {
        animation.frames.forEach((_f, f) => {
          jobs.push(this.spriteFrame(sprite, s, a, f));
        });
      });
    });
    await Promise.all(jobs);
  }

  /** Cut a sub-texture out of an image (used for fonts and UI frames) */
  subTexture(
    canvas: HTMLCanvasElement,
    x: number,
    y: number,
    w: number,
    h: number,
  ): Texture {
    const out = createCanvas(w, h);
    ctx2d(out).drawImage(canvas, x, y, w, h, 0, 0, w, h);
    return nearestTexture(out);
  }
}
