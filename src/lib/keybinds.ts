import type { Direction } from "@/data/stratagems";

/**
 * Physical key positions (KeyboardEvent.code).
 *
 * These are layout-independent: on AZERTY the key labelled Z sits at the
 * physical KeyW position, so ZQSD users get the same behaviour as WASD users
 * without us hard-coding per-layout letters.
 */
const CODE_TO_DIRECTION: Record<string, Direction> = {
  ArrowUp: "U",
  ArrowDown: "D",
  ArrowLeft: "L",
  ArrowRight: "R",
  KeyW: "U",
  KeyS: "D",
  KeyA: "L",
  KeyD: "R",
  Numpad8: "U",
  Numpad2: "D",
  Numpad4: "L",
  Numpad6: "R",
};

/** Letter fallbacks (key value, lower-cased) for browsers without `code`. */
const KEY_TO_DIRECTION: Record<string, Direction> = {
  arrowup: "U",
  arrowdown: "D",
  arrowleft: "L",
  arrowright: "R",
  w: "U",
  z: "U",
  s: "D",
  a: "L",
  q: "L",
  d: "R",
};

/** Maps a key press to a stratagem direction, or null when it is not one. */
export const directionFromKeyboardEvent = (event: KeyboardEvent): Direction | null => {
  // Never swallow browser/OS shortcuts.
  if (event.altKey || event.ctrlKey || event.metaKey) return null;

  const byCode = CODE_TO_DIRECTION[event.code];
  if (byCode) return byCode;

  const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
  return KEY_TO_DIRECTION[key] ?? null;
};
