import type { Direction } from "@/data/stratagems";

export type InputMethod =
  | "wasd"
  | "azerty"
  | "qwertz"
  | "dvorak"
  | "colemak"
  | "workman"
  | "esdf"
  | "ijkl"
  | "numpad"
  | "arrows";

export const INPUT_METHODS: { id: InputMethod; label: string; hint: string }[] = [
  { id: "wasd", label: "QWERTY · WASD", hint: "Left-hand cluster · the default" },
  { id: "azerty", label: "AZERTY · ZQSD", hint: "French / Belgian keyboards" },
  { id: "qwertz", label: "QWERTZ · WASD", hint: "German / Central European" },
  { id: "dvorak", label: "Dvorak · , A O E", hint: "Left-hand cluster" },
  { id: "colemak", label: "Colemak · W A R S", hint: "Left-hand cluster" },
  { id: "workman", label: "Workman · D A S H", hint: "Left-hand cluster" },
  { id: "esdf", label: "ESDF", hint: "Classic shooter cluster" },
  { id: "ijkl", label: "IJKL", hint: "Right-hand cluster" },
  { id: "numpad", label: "Numpad", hint: "8 / 2 / 4 / 6" },
  { id: "arrows", label: "Arrow keys only", hint: "No letter or number keys" },
];

const METHODS: InputMethod[] = [
  "wasd",
  "azerty",
  "qwertz",
  "dvorak",
  "colemak",
  "workman",
  "esdf",
  "ijkl",
  "numpad",
  "arrows",
];

export const isInputMethod = (value: unknown): value is InputMethod =>
  typeof value === "string" && (METHODS as string[]).includes(value);

/** Arrow keys always work, whatever the chosen method. */
const ARROW_CODES: Record<string, Direction> = {
  ArrowUp: "U",
  ArrowDown: "D",
  ArrowLeft: "L",
  ArrowRight: "R",
};

const ARROW_KEYS: Record<string, Direction> = {
  arrowup: "U",
  arrowdown: "D",
  arrowleft: "L",
  arrowright: "R",
};

/**
 * Physical key positions per method. `code` is layout-independent, and every
 * Latin layout keeps its movement cluster on the same four physical keys:
 * QWERTY/AZERTY/QWERTZ/Dvorak/Colemak/Workman all sit on KeyW/KeyA/KeyS/KeyD.
 */
const CLUSTER_CODES: Record<InputMethod, Record<string, Direction>> = {
  wasd: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  azerty: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  qwertz: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  dvorak: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  colemak: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  workman: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  esdf: { KeyE: "U", KeyS: "L", KeyD: "D", KeyF: "R" },
  ijkl: { KeyI: "U", KeyJ: "L", KeyK: "D", KeyL: "R" },
  numpad: { Numpad8: "U", Numpad2: "D", Numpad4: "L", Numpad6: "R" },
  arrows: {},
};

/**
 * Letter fallbacks for browsers that report no `code` at all. Each entry is
 * what the four cluster keys actually type on that layout.
 */
const CLUSTER_KEYS: Record<InputMethod, Record<string, Direction>> = {
  wasd: { w: "U", a: "L", s: "D", d: "R" },
  azerty: { z: "U", q: "L", s: "D", d: "R" },
  qwertz: { w: "U", a: "L", s: "D", d: "R" },
  dvorak: { ",": "U", a: "L", o: "D", e: "R" },
  colemak: { w: "U", a: "L", r: "D", s: "R" },
  workman: { d: "U", a: "L", s: "D", h: "R" },
  esdf: { e: "U", s: "L", d: "D", f: "R" },
  ijkl: { i: "U", j: "L", k: "D", l: "R" },
  numpad: { "8": "U", "2": "D", "4": "L", "6": "R" },
  arrows: {},
};

/**
 * Resolves a key press to a direction.
 *
 * Order: ignore shortcuts/IME/repeat -> arrows -> chosen cluster by physical
 * code -> cluster letters only when the browser gave no code at all.
 *
 * Because the physical code decides, picking a layout can never make another
 * key fire: on a QWERTY keyboard `Q` and `Z` stay dead even if AZERTY was
 * chosen by mistake.
 */
export const directionFromKeyboardEvent = (
  event: KeyboardEvent,
  method: InputMethod = "wasd"
): Direction | null => {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (event.isComposing || event.repeat) return null;

  const code = typeof event.code === "string" ? event.code : "";

  if (code && code !== "Unidentified") {
    return ARROW_CODES[code] ?? CLUSTER_CODES[method]?.[code] ?? null;
  }

  const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
  return ARROW_KEYS[key] ?? CLUSTER_KEYS[method]?.[key] ?? null;
};

export const DIRECTION_LABELS: Record<Direction, string> = {
  U: "UP",
  L: "LEFT",
  D: "DOWN",
  R: "RIGHT",
};

/**
 * The four keys a method actually uses, read from the same tables as the
 * mapper so the preview can never drift from the real bindings.
 */
export const inputMethodPreview = (
  method: InputMethod
): { key: Direction; label: string }[] => {
  const order: Direction[] = ["U", "L", "D", "R"];

  if (method === "arrows") {
    return [
      { key: "U", label: "↑" },
      { key: "L", label: "←" },
      { key: "D", label: "↓" },
      { key: "R", label: "→" },
    ];
  }

  const letters = CLUSTER_KEYS[method];
  return order.map((key) => {
    const letter = Object.keys(letters).find((candidate) => letters[candidate] === key);
    return { key, label: (letter ?? "?").toUpperCase() };
  });
};
