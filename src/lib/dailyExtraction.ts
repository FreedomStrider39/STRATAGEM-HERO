import { Direction } from "@/data/stratagems";
import { createDuelRng } from "@/lib/multiplayer";
import { supabase } from "@/integrations/supabase/client";

/**
 * Daily Mission — two shared random arrow codes per UTC day, one timer.
 *
 * Every day a seeded RNG produces two long arrow codes (12–16 arrows each,
 * same length for both rounds; the length varies day to day) that are
 * identical for every player. The timer starts at 18s, never resets between
 * rounds, and drains faster the further you get ("timer attack").
 *
 * You get exactly ONE attempt per day. Every run is recorded — clearing both
 * rounds or running out of time — and the leaderboard ranks runs by:
 *   1. points (arrows × 20 + speed bonus − 25 per error, awarded per cleared round)
 *   2. speed (total elapsed time, faster first)
 *   3. fewest errors
 */

export const DAILY_CODE_MIN = 12;
export const DAILY_CODE_MAX = 16;
export const DAILY_ROUNDS = 2;
export const DAILY_START_TIME = 18;
export const DAILY_MAX_TIME = 18;
export const DAILY_DRAIN_BASE = 1.0;
export const DAILY_DRAIN_ATTACK = 0.9;
/** Scoring for each cleared round. */
export const DAILY_POINTS_PER_ARROW = 20;
export const DAILY_SPEED_WINDOW_MS = 6000;
export const DAILY_SPEED_DIVISOR = 25;
export const DAILY_ERROR_PENALTY = 25;
export const DAILY_ROUND_MIN_POINTS = 20;
/** Sanity bounds accepted by the submit RPC. */
export const DAILY_MIN_MS = 500;
export const DAILY_MAX_MS = 120000;
export const DAILY_TABLE = "daily_mission_attempts";

/** Points awarded for clearing one round. */
export const dailyRoundPoints = (
  arrows: number,
  timeTakenMs: number,
  errors: number
): number => {
  const complexity = Math.max(0, arrows) * DAILY_POINTS_PER_ARROW;
  const speedBonus = Math.max(
    0,
    Math.floor((DAILY_SPEED_WINDOW_MS - Math.max(0, timeTakenMs)) / DAILY_SPEED_DIVISOR)
  );
  const penalty = Math.max(0, errors) * DAILY_ERROR_PENALTY;
  return Math.max(DAILY_ROUND_MIN_POINTS, complexity + speedBonus - penalty);
};

/** Current UTC date as YYYY-MM-DD. */
export const utcDayKey = (date = new Date()): string => date.toISOString().slice(0, 10);

export const formatDayKey = (dayKey: string): string => {
  const date = new Date(`${dayKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dayKey;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

export const formatDailyTime = (ms: number): string => `${(Math.max(0, ms) / 1000).toFixed(2)}s`;

const hashString = (input: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const DIRECTIONS: Direction[] = ["U", "D", "L", "R"];

const generateCode = (rng: () => number, length: number): Direction[] => {
  const code: Direction[] = [];
  for (let i = 0; i < length; i++) {
    let dir = DIRECTIONS[Math.floor(rng() * DIRECTIONS.length)];
    if (i >= 2 && code[i - 1] === dir && code[i - 2] === dir) {
      dir = DIRECTIONS[Math.floor(rng() * DIRECTIONS.length)];
    }
    code.push(dir);
  }
  return code;
};

/**
 * Today's rounds: DAILY_ROUNDS random codes, both the same length, deterministic
 * from the UTC date and identical for every player. The length (12–16) varies
 * day to day so difficulty changes from one day to the next.
 */
export const getDailyCodes = (dayKey: string): Direction[][] => {
  const seed = hashString(`daily-mission:${dayKey}`);
  const rng = createDuelRng(seed);
  const length =
    DAILY_CODE_MIN + (seed % (DAILY_CODE_MAX - DAILY_CODE_MIN + 1));
  const rounds: Direction[][] = [];
  for (let r = 0; r < DAILY_ROUNDS; r++) rounds.push(generateCode(rng, length));
  return rounds;
};

/** Drains per second: 1.0/s at the start, up to 1.9/s as the progress fills. */
export const dailyDrainRate = (progressFraction: number): number =>
  DAILY_DRAIN_BASE + DAILY_DRAIN_ATTACK * Math.max(0, Math.min(1, progressFraction));

export interface DailyAttemptRow {
  user_id: string;
  username: string;
  cleared: boolean;
  time_ms: number | null;
  arrows_entered: number;
  points: number;
  errors: number;
  rounds_cleared: number;
  created_at?: string | null;
}

export interface DailyScoreRow {
  user_id: string;
  username: string;
  points: number;
  time_ms: number;
  errors: number;
  rounds_cleared: number;
  cleared: boolean;
}

const mapAttemptRow = (data: Record<string, unknown>): DailyAttemptRow => ({
  user_id: String(data.user_id),
  username: String(data.username ?? "HELLDIVER"),
  cleared: Boolean(data.cleared),
  time_ms:
    data.time_ms === null || data.time_ms === undefined ? null : Number(data.time_ms),
  arrows_entered: Number(data.arrows_entered) || 0,
  points: Number(data.points) || 0,
  errors: Number(data.errors) || 0,
  rounds_cleared: Number(data.rounds_cleared) || 0,
  created_at: (data.created_at as string | null) ?? null,
});

/** The signed-in player's attempt for a day, or null if they have not played yet. */
export async function fetchDailyAttempt(
  userId: string,
  dayKey: string
): Promise<DailyAttemptRow | null> {
  const { data, error } = await supabase
    .from(DAILY_TABLE)
    .select(
      "user_id, username, cleared, time_ms, arrows_entered, points, errors, rounds_cleared, created_at"
    )
    .eq("day", dayKey)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return mapAttemptRow(data as Record<string, unknown>);
}

/**
 * Today's leaderboard — every attempt counts. Ranked by points, then fastest
 * time, then fewest errors.
 */
export async function fetchDailyLeaderboard(dayKey: string, limit = 50): Promise<DailyScoreRow[]> {
  const { data, error } = await supabase
    .from(DAILY_TABLE)
    .select("user_id, username, points, time_ms, errors, rounds_cleared, cleared")
    .eq("day", dayKey)
    .order("points", { ascending: false })
    .order("time_ms", { ascending: true, nullsFirst: false })
    .order("errors", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw error;

  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    user_id: String(row.user_id),
    username: String(row.username || "HELLDIVER"),
    points: Number(row.points) || 0,
    time_ms: Number(row.time_ms) || 0,
    errors: Number(row.errors) || 0,
    rounds_cleared: Number(row.rounds_cleared) || 0,
    cleared: Boolean(row.cleared),
  }));
}

/** Submits the single attempt for today. Fails with ALREADY_PLAYED on a second try. */
export async function submitDailyMission(
  dayKey: string,
  cleared: boolean,
  timeMs: number | null,
  arrowsEntered: number,
  points: number,
  errors: number,
  roundsCleared: number
): Promise<DailyAttemptRow | null> {
  const { data, error } = await supabase.rpc("submit_daily_mission", {
    p_day: dayKey,
    p_cleared: cleared,
    p_time_ms: Math.round(timeMs ?? 0),
    p_arrows: Math.max(0, Math.round(arrowsEntered)),
    p_points: Math.max(0, Math.round(points)),
    p_errors: Math.max(0, Math.round(errors)),
    p_rounds: Math.max(0, Math.round(roundsCleared)),
  });
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  return mapAttemptRow(row as Record<string, unknown>);
}

export const isAlreadyPlayedError = (err: unknown): boolean => {
  const message = String((err as { message?: string } | null)?.message ?? "").toLowerCase();
  return message.includes("already_played");
};

/** True when an error means the daily SQL (table / RPC) has not been applied yet. */
export const isDailySetupError = (err: unknown): boolean => {
  const e = err as { code?: string; message?: string } | null;
  const message = (e?.message || "").toLowerCase();
  return (
    e?.code === "42P01" ||
    e?.code === "PGRST202" ||
    e?.code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find the") ||
    message.includes("schema cache")
  );
};
