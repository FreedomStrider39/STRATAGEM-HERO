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
    id: "sudden-storm",
    name: "Sudden Storm",
    tagline: "The clock is the enemy.",
    rules: ["35 second clock", "+35% timer drain", "Weaker time rewards"],
    options: { timer: 35, drainMultiplier: 1.35, timeRewardMultiplier: 0.8 },
  },
  {
    id: "fog-of-war",
    name: "Fog of War",
    tagline: "Look once. Then trust your memory.",
    rules: ["38 second clock", "Terminal recall on 45% of rounds", "+15% timer drain"],
    options: { timer: 38, drainMultiplier: 1.15, memoryChance: 0.45 },
  },
  {
    id: "long-haul",
    name: "Long Haul",
    tagline: "Only the long codes. No warm-ups.",
    rules: ["38 second clock", "Only stratagems with 6+ arrows", "+20% timer drain"],
    options: { timer: 38, drainMultiplier: 1.2, longCodesOnly: true },
  },
  {
    id: "no-mercy",
    name: "No Mercy",
    tagline: "There is no 500kg rescue today.",
    rules: ["36 second clock", "No trump-card mercy", "+30% timer drain"],
    options: { timer: 36, drainMultiplier: 1.3, timeRewardMultiplier: 0.85, allowTrumpCard: false },
  },
  {
    id: "cold-start",
    name: "Cold Start",
    tagline: "Straight into the fire.",
    rules: ["32 second clock", "Terminal recall on 30% of rounds", "+25% timer drain"],
    options: { timer: 32, drainMultiplier: 1.25, memoryChance: 0.3, timeRewardMultiplier: 0.9 },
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
