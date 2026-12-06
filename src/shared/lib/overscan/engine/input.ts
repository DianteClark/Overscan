/**
 * Maps keyboard and gamepad input onto the eight classic buttons.
 * Profiles with more buttons can extend `Button` later.
 */

export type Button =
  "up" | "down" | "left" | "right" | "a" | "b" | "start" | "select";

export const ALL_BUTTONS: Button[] = [
  "up",
  "down",
  "left",
  "right",
  "a",
  "b",
  "start",
  "select",
];

export type KeyBindings = Record<Button, string[]>;

export const defaultKeyBindings: KeyBindings = {
  up: ["ArrowUp", "w"],
  down: ["ArrowDown", "s"],
  left: ["ArrowLeft", "a"],
  right: ["ArrowRight", "d"],
  a: ["z", "j", "Alt", " "],
  b: ["x", "k", "Control"],
  start: ["Enter"],
  select: ["Shift"],
};

/** Standard gamepad mapping button indexes */
const GAMEPAD_BUTTONS: Record<Button, number[]> = {
  up: [12],
  down: [13],
  left: [14],
  right: [15],
  a: [0],
  b: [1, 2],
  start: [9],
  select: [8],
};

const normaliseKey = (key: string) =>
  key.length === 1 ? key.toLowerCase() : key;

export class Input {
  private held = new Set<Button>();
  private prev = new Set<Button>();
  private keysDown = new Set<string>();
  private virtual = new Set<Button>();
  private bindings: KeyBindings;
  private keyToButtons = new Map<string, Button[]>();
  private target: Window | null = null;

  constructor(bindings: Partial<KeyBindings> = {}) {
    this.bindings = { ...defaultKeyBindings };
    for (const button of ALL_BUTTONS) {
      const custom = bindings[button];
      if (custom && custom.length > 0) {
        this.bindings[button] = custom;
      }
    }
    for (const button of ALL_BUTTONS) {
      for (const key of this.bindings[button]) {
        const k = normaliseKey(key);
        const list = this.keyToButtons.get(k) ?? [];
        list.push(button);
        this.keyToButtons.set(k, list);
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const key = normaliseKey(e.key);
    if (this.keyToButtons.has(key)) {
      e.preventDefault();
    }
    this.keysDown.add(key);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(normaliseKey(e.key));
  };

  private onBlur = () => {
    this.keysDown.clear();
  };

  attach(target: Window) {
    this.target = target;
    target.addEventListener("keydown", this.onKeyDown);
    target.addEventListener("keyup", this.onKeyUp);
    target.addEventListener("blur", this.onBlur);
  }

  detach() {
    if (!this.target) return;
    this.target.removeEventListener("keydown", this.onKeyDown);
    this.target.removeEventListener("keyup", this.onKeyUp);
    this.target.removeEventListener("blur", this.onBlur);
    this.target = null;
  }

  /** For on-screen touch controls */
  setVirtual(button: Button, down: boolean) {
    if (down) this.virtual.add(button);
    else this.virtual.delete(button);
  }

  /** Sample all devices. Call once at the start of every tick */
  update() {
    this.prev = this.held;
    const next = new Set<Button>(this.virtual);
    for (const key of this.keysDown) {
      const buttons = this.keyToButtons.get(key);
      if (buttons) buttons.forEach((b) => next.add(b));
    }
    const pads =
      typeof navigator !== "undefined" && navigator.getGamepads
        ? navigator.getGamepads()
        : [];
    for (const pad of pads) {
      if (!pad) continue;
      for (const button of ALL_BUTTONS) {
        if (GAMEPAD_BUTTONS[button].some((i) => pad.buttons[i]?.pressed)) {
          next.add(button);
        }
      }
      const [ax = 0, ay = 0] = pad.axes;
      if (ax < -0.5) next.add("left");
      if (ax > 0.5) next.add("right");
      if (ay < -0.5) next.add("up");
      if (ay > 0.5) next.add("down");
    }
    this.held = next;
  }

  isHeld(button: Button): boolean {
    return this.held.has(button);
  }

  isPressed(button: Button): boolean {
    return this.held.has(button) && !this.prev.has(button);
  }

  isReleased(button: Button): boolean {
    return !this.held.has(button) && this.prev.has(button);
  }

  anyPressed(buttons: Button[]): boolean {
    return buttons.some((b) => this.isPressed(b));
  }

  anyHeld(buttons: Button[]): boolean {
    return buttons.some((b) => this.isHeld(b));
  }

  /** Forget everything held, used when a scene changes */
  reset() {
    this.prev = new Set(this.held);
  }
}

export const isButton = (value: unknown): value is Button =>
  typeof value === "string" && ALL_BUTTONS.includes(value as Button);

export const toButtons = (value: unknown): Button[] => {
  if (Array.isArray(value)) return value.filter(isButton);
  if (isButton(value)) return [value];
  return [];
};
