import type { GameModeOptions } from "@/hooks/useStratagemGame";

export interface DailyVariant {
  id: string;
  name: string;
  tagline: string;
  rules: string[];
  options: Omit<GameModeOptions, "seed">;
}

/**
 * One variant is drawn per day. Every set is harsher than the endless mode
 * (45s clock, 1x drain) so the daily board stays a real test.
 */
export const DAILY_VARIANTS: DailyVariant[] = [
  {
    id: "time-attack",
    name: "Time Attack",
    tagline: "Pure random arrows — how far can you go?",
    rules: ["Completely random arrow strings", "Strings grow longer every round", "Drain ramps up as you last longer", "No stratagem codes — arrows only"],
    options: { timer: 45, drainMultiplier: 1.1, timeRewardMultiplier: 0.85, timeAttack: true },
  },
];

const hashString = (value: string) => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
};

/** UTC day key, e.g. "2026-12-13". Everyone rolls over at the same moment. */
export const getDailyKey = (date: Date = new Date()) => date.toISOString().slice(0, 10);

export interface DailyChallenge {
  key: string;
  variant: DailyVariant;
  seed: number;
  options: GameModeOptions;
}

export const getDailyChallenge = (key: string = getDailyKey()): DailyChallenge => {
  const variant = DAILY_VARIANTS[hashString(`variant:v1:${key}`) % DAILY_VARIANTS.length];
  // Seed includes the variant id, so switching variants never reuses a layout.
  const seed = hashString(`seed:v1:${key}:${variant.id}`);

  return {
    key,
    variant,
    seed,
    options: { ...variant.options, seed },
  };
};

export const formatDailyKey = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** True when the key is a plausible YYYY-MM-DD date. */
export const isValidDailyKey = (key: string | null): key is string =>
  Boolean(key && /^\d{4}-\d{2}-\d{2}$/.test(key));
