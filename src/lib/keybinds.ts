import type { Direction } from "@/data/stratagems";

export type InputMethod = "wasd" | "arrows" | "ijkl" | "numpad";

export const INPUT_METHODS: { id: InputMethod; label: string; hint: string }[] = [
  { id: "wasd", label: "WASD / ZQSD", hint: "Left-hand cluster — works on QWERTY and AZERTY" },
  { id: "arrows", label: "Arrow keys", hint: "Arrow keys only" },
  { id: "ijkl", label: "IJKL", hint: "Right-hand cluster" },
  { id: "numpad", label: "Numpad", hint: "8 / 2 / 4 / 6" },
];

export const isInputMethod = (value: unknown): value is InputMethod =>
  value === "wasd" || value === "arrows" || value === "ijkl" || value === "numpad";

export const inputMethodHint = (method: InputMethod) => {
  switch (method) {
    case "arrows":
      return "Arrows only";
    case "ijkl":
      return "Arrows · IJKL";
    case "numpad":
      return "Arrows · Numpad";
    default:
      return "Arrows · WASD / ZQSD";
  }
};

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
 * Physical key positions per method. `code` is layout-independent, so the
 * WASD cluster is also the AZERTY ZQSD cluster.
 */
const CLUSTER_CODES: Record<InputMethod, Record<string, Direction>> = {
  wasd: { KeyW: "U", KeyA: "L", KeyS: "D", KeyD: "R" },
  arrows: {},
  ijkl: { KeyI: "U", KeyJ: "L", KeyK: "D", KeyL: "R" },
  numpad: { Numpad8: "U", Numpad2: "D", Numpad4: "L", Numpad6: "R" },
};

/** Letter fallbacks for browsers that don't report `code`. */
const CLUSTER_KEYS: Record<InputMethod, Record<string, Direction>> = {
  wasd: { w: "U", z: "U", a: "L", q: "L", s: "D", d: "R" },
  arrows: {},
  ijkl: { i: "U", j: "L", k: "D", l: "R" },
  numpad: { "8": "U", "2": "D", "4": "L", "6": "R" },
};

/**
 * Resolves a key press to a direction.
 *
 * Order: ignore shortcuts/IME/repeat -> arrows -> chosen cluster by physical
 * code -> cluster letters only when the browser gave no code at all.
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
