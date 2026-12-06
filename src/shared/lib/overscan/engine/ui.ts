import { Container, Graphics as PixiGraphics, Sprite, Texture } from "pixi.js";
import type { FontResource } from "shared/lib/resources/types";
import type { Graphics } from "./graphics";
import type { Input } from "./input";
import type { CancelToken, Scheduler } from "./scheduler";

const FIRST_CHAR = 32;

export interface UIColors {
  /** Text colour */
  text: number;
  /** "black" overlay colour */
  dark: number;
  /** "white" overlay colour */
  light: number;
}

/**
 * Bitmap font cut from a GB Studio font sheet: 16 columns of 8×8 glyphs
 * starting at character 32. Variable width fonts measure each glyph.
 */
export class BitmapFont {
  private glyphs: Texture[] = [];
  private widths: number[] = [];
  private mapping: Record<string, number> = {};
  readonly lineHeight = 8;

  static async load(
    graphics: Graphics,
    font: FontResource | undefined,
  ): Promise<BitmapFont> {
    const result = new BitmapFont();
    if (!font) return result;
    const canvas = await graphics.image(
      "fonts",
      font.filename,
      "fontMask",
      font.plugin,
    );
    // Raw image: magenta (#ff00ff) columns mark the unused part of a glyph
    const raw = await graphics.image(
      "fonts",
      font.filename,
      "none",
      font.plugin,
    );
    const ctx = raw.getContext("2d");
    const cols = Math.floor(canvas.width / 8);
    const rows = Math.floor(canvas.height / 8);
    for (let i = 0; i < cols * rows; i++) {
      const gx = (i % cols) * 8;
      const gy = Math.floor(i / cols) * 8;
      result.glyphs.push(graphics.subTexture(canvas, gx, gy, 8, 8));
      let width = 8;
      if (ctx) {
        const data = ctx.getImageData(gx, gy, 8, 8).data;
        const isMagentaColumn = (x: number) => {
          for (let y = 0; y < 8; y++) {
            const o = (y * 8 + x) * 4;
            if (!(
              data[o] === 255 &&
              data[o + 1] === 0 &&
              data[o + 2] === 255
            )) {
              return false;
            }
          }
          return true;
        };
        while (width > 0 && isMagentaColumn(width - 1)) width--;
        if (width === 0) width = 3;
      }
      result.widths.push(width);
    }
    const mapping = (
      font as FontResource & { mapping?: Record<string, unknown> }
    ).mapping;
    if (mapping) {
      for (const [char, code] of Object.entries(mapping)) {
        const value = Array.isArray(code) ? code[0] : code;
        if (typeof value === "number") result.mapping[char] = value;
      }
    }
    return result;
  }

  private indexFor(char: string): number {
    const mapped = this.mapping[char];
    const code = mapped ?? char.charCodeAt(0);
    return code - FIRST_CHAR;
  }

  glyph(char: string): Texture | undefined {
    return this.glyphs[this.indexFor(char)];
  }

  charWidth(char: string): number {
    return this.widths[this.indexFor(char)] ?? 8;
  }

  measure(text: string): number {
    let w = 0;
    for (const c of text) w += this.charWidth(c);
    return w;
  }

  /** Word wrap text to a pixel width */
  wrap(text: string, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(" ")) {
        const candidate = line ? `${line} ${word}` : word;
        if (this.measure(candidate) <= maxWidth || !line) {
          line = candidate;
        } else {
          lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }
    return lines;
  }
}

/** Draws a 9-slice frame from the 24×24 UI frame image */
class FramePainter {
  private slices: Texture[] = [];

  static async load(graphics: Graphics, filename: string) {
    const painter = new FramePainter();
    try {
      const canvas = await graphics.image("ui", filename);
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) {
          painter.slices.push(graphics.subTexture(canvas, x * 8, y * 8, 8, 8));
        }
      }
    } catch {
      // Missing frame image: boxes fall back to flat colour
    }
    return painter;
  }

  paint(target: Container, wTiles: number, hTiles: number, fallback: number) {
    if (this.slices.length !== 9) {
      const g = new PixiGraphics();
      g.rect(0, 0, wTiles * 8, hTiles * 8).fill(fallback);
      target.addChild(g);
      return;
    }
    for (let y = 0; y < hTiles; y++) {
      for (let x = 0; x < wTiles; x++) {
        const sx = x === 0 ? 0 : x === wTiles - 1 ? 2 : 1;
        const sy = y === 0 ? 0 : y === hTiles - 1 ? 2 : 1;
        const s = new Sprite(this.slices[sy * 3 + sx]);
        s.position.set(x * 8, y * 8);
        target.addChild(s);
      }
    }
  }
}

export interface TextOptions {
  avatar?: Texture;
  minLines?: number;
  maxLines?: number;
  position?: "bottom" | "top";
}

/**
 * Dialogue boxes, choices, menus and the overlay layer.
 */
export class UI {
  readonly layer = new Container();
  private readonly overlay = new PixiGraphics();
  private readonly boxLayer = new Container();
  private font = new BitmapFont();
  private frame = new FramePainter();
  private readonly screenWidth: number;
  private readonly screenHeight: number;
  private readonly colors: UIColors;
  private overlayColor = 0;
  overlayX = 0;
  overlayY = 0;
  overlayVisible = false;

  constructor(screenWidth: number, screenHeight: number, colors: UIColors) {
    this.screenWidth = screenWidth;
    this.screenHeight = screenHeight;
    this.colors = colors;
    this.layer.addChild(this.overlay);
    this.layer.addChild(this.boxLayer);
  }

  async load(
    graphics: Graphics,
    font: FontResource | undefined,
    frameFile: string,
  ) {
    [this.font, this.frame] = await Promise.all([
      BitmapFont.load(graphics, font),
      FramePainter.load(graphics, frameFile),
    ]);
  }

  // Overlay -------------------------------------------------------------

  showOverlay(color: "black" | "white", x: number, y: number) {
    this.overlayColor =
      color === "white" ? this.colors.light : this.colors.dark;
    this.overlayX = x;
    this.overlayY = y;
    this.overlayVisible = true;
    this.drawOverlay();
  }

  hideOverlay() {
    this.overlayVisible = false;
    this.drawOverlay();
  }

  setOverlayPosition(x: number, y: number) {
    this.overlayX = x;
    this.overlayY = y;
    this.drawOverlay();
  }

  private drawOverlay() {
    this.overlay.clear();
    if (!this.overlayVisible) return;
    this.overlay
      .rect(
        this.overlayX,
        this.overlayY,
        Math.max(0, this.screenWidth - this.overlayX),
        Math.max(0, this.screenHeight - this.overlayY),
      )
      .fill(this.overlayColor);
  }

  // Text ----------------------------------------------------------------

  private drawText(
    target: Container,
    lines: string[],
    x: number,
    y: number,
    maxChars = Infinity,
  ): number {
    let drawn = 0;
    lines.forEach((line, row) => {
      let cx = x;
      for (const char of line) {
        if (drawn >= maxChars) return;
        const glyph = this.font.glyph(char);
        if (glyph && char !== " ") {
          const s = new Sprite(glyph);
          s.tint = this.colors.text;
          s.position.set(cx, y + row * this.font.lineHeight);
          target.addChild(s);
        }
        cx += this.font.charWidth(char);
        drawn++;
      }
    });
    return drawn;
  }

  private boxWidthTiles() {
    return Math.floor(this.screenWidth / 8);
  }

  private makeBox(heightTiles: number, position: "bottom" | "top") {
    const box = new Container();
    this.frame.paint(box, this.boxWidthTiles(), heightTiles, this.colors.light);
    box.position.set(
      Math.floor((this.screenWidth - this.boxWidthTiles() * 8) / 2),
      position === "top" ? 0 : this.screenHeight - heightTiles * 8,
    );
    this.boxLayer.addChild(box);
    return box;
  }

  private clearBoxes() {
    for (const child of this.boxLayer.removeChildren()) {
      child.destroy({ children: true });
    }
  }

  /**
   * Show one or more pages of text, typing each out and waiting for the
   * player to press A between pages.
   */
  async showText(
    pages: string[],
    options: TextOptions,
    input: Input,
    scheduler: Scheduler,
    token: CancelToken,
  ) {
    try {
      for (const page of pages) {
        const avatarSpace = options.avatar ? 24 : 0;
        const innerWidth = this.boxWidthTiles() * 8 - 16 - avatarSpace;
        const allLines = this.font.wrap(page, innerWidth);
        const maxLines = options.maxLines ?? 3;
        for (let start = 0; start < allLines.length; start += maxLines) {
          const lines = allLines.slice(start, start + maxLines);
          const minLines = options.minLines ?? 2;
          const heightTiles = Math.max(minLines, lines.length) + 2;
          const total = lines.reduce((sum, l) => sum + [...l].length, 0);
          let shown = 0;
          while (true) {
            this.clearBoxes();
            const box = this.makeBox(heightTiles, options.position ?? "bottom");
            if (options.avatar) {
              const a = new Sprite(options.avatar);
              a.position.set(8, 8);
              box.addChild(a);
            }
            this.drawText(box, lines, 8 + avatarSpace, 8, shown);
            if (shown >= total) break;
            await scheduler.frame(token);
            // A finishes the page instantly, holding B fast forwards
            shown = input.isPressed("a")
              ? total
              : shown + (input.isHeld("b") ? 4 : 1);
          }
          await scheduler.frame(token);
          await scheduler.until(token, () => input.isPressed("a"));
        }
      }
    } finally {
      this.clearBoxes();
    }
  }

  /**
   * Show a vertical list of options. Resolves with the chosen index
   * (0 based) or -1 if cancelled with B.
   */
  async showMenu(
    items: string[],
    options: { cancelOnB?: boolean; prompt?: string },
    input: Input,
    scheduler: Scheduler,
    token: CancelToken,
  ): Promise<number> {
    let selected = 0;
    const promptLines = options.prompt
      ? this.font.wrap(options.prompt, this.boxWidthTiles() * 8 - 16)
      : [];
    try {
      while (true) {
        this.clearBoxes();
        const heightTiles = promptLines.length + items.length + 2;
        const box = this.makeBox(heightTiles, "bottom");
        this.drawText(box, promptLines, 8, 8);
        const listY = 8 + promptLines.length * 8;
        this.drawText(
          box,
          items.map((item, i) => `${i === selected ? ">" : " "}${item}`),
          8,
          listY,
        );
        await scheduler.frame(token);
        if (input.isPressed("up")) {
          selected = (selected - 1 + items.length) % items.length;
        } else if (input.isPressed("down")) {
          selected = (selected + 1) % items.length;
        } else if (input.isPressed("a")) {
          return selected;
        } else if (options.cancelOnB && input.isPressed("b")) {
          return -1;
        }
      }
    } finally {
      this.clearBoxes();
    }
  }
}
