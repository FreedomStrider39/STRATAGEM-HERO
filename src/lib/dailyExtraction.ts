import { Direction } from "@/data/stratagems";
import { createDuelRng } from "@/lib/multiplayer";
import { supabase } from "@/integrations/supabase/client";

/**
 * Daily Mission — three shared random long codes per UTC day, one timer.
 *
 * Not normal stratagems: every day a seeded RNG produces three long arrow
 * codes (12–16 arrows each, no icon, no name) that are identical for every
 * player. The timer starts at 18s, never resets between rounds, and drains
 * faster the further you get ("timer attack"). You get exactly ONE attempt per
 * day: a cleared run ranks by fastest time on the separate daily leaderboard,
 * a failed run counts as your attempt too.
 */

export const DAILY_CODE_MIN = 12;
export const DAILY_CODE_MAX = 16;
export const DAILY_ROUNDS = 3;
export const DAILY_START_TIME = 18;
export const DAILY_MAX_TIME = 18;
export const DAILY_DRAIN_BASE = 1.0;
export const DAILY_DRAIN_ATTACK = 0.9;
/** Sanity bounds accepted by the submit RPC. */
export const DAILY_MIN_MS = 500;
export const DAILY_MAX_MS = 120000;
export const DAILY_TABLE = "daily_mission_attempts";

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

const generateCode = (rng: () => number): Direction[] => {
  const length =
    DAILY_CODE_MIN + Math.floor(rng() * (DAILY_CODE_MAX - DAILY_CODE_MIN + 1));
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
 * Today's rounds: DAILY_ROUNDS random codes of 12–16 arrows each, deterministic
 * from the UTC date, same for every player. Never more than two identical
 * arrows in a row.
 */
export const getDailyCodes = (dayKey: string): Direction[][] => {
  const rng = createDuelRng(hashString(`daily-mission:${dayKey}`));
  const rounds: Direction[][] = [];
  for (let r = 0; r < DAILY_ROUNDS; r++) rounds.push(generateCode(rng));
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
  created_at?: string | null;
}

export interface DailyScoreRow {
  user_id: string;
  username: string;
  time_ms: number;
}

/** The signed-in player's attempt for a day, or null if they have not played yet. */
export async function fetchDailyAttempt(
  userId: string,
  dayKey: string
): Promise<DailyAttemptRow | null> {
  const { data, error } = await supabase
    .from(DAILY_TABLE)
    .select("user_id, username, cleared, time_ms, arrows_entered, created_at")
    .eq("day", dayKey)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const row = data as Record<string, unknown>;
  return {
    user_id: String(row.user_id),
    username: String(row.username ?? "HELLDIVER"),
    cleared: Boolean(row.cleared),
    time_ms: row.time_ms === null || row.time_ms === undefined ? null : Number(row.time_ms),
    arrows_entered: Number(row.arrows_entered) || 0,
    created_at: (row.created_at as string | null) ?? null,
  };
}

/** Today's leaderboard (cleared runs only), fastest first. */
export async function fetchDailyLeaderboard(dayKey: string, limit = 50): Promise<DailyScoreRow[]> {
  const { data, error } = await supabase
    .from(DAILY_TABLE)
    .select("user_id, username, time_ms")
    .eq("day", dayKey)
    .eq("cleared", true)
    .not("time_ms", "is", null)
    .order("time_ms", { ascending: true })
    .limit(limit);

  if (error) throw error;

  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    user_id: String(row.user_id),
    username: String(row.username || "HELLDIVER"),
    time_ms: Number(row.time_ms) || 0,
  }));
}

/** Submits the single attempt for today. Fails with ALREADY_PLAYED on a second try. */
export async function submitDailyMission(
  dayKey: string,
  cleared: boolean,
  timeMs: number | null,
  arrowsEntered: number
): Promise<DailyAttemptRow | null> {
  const { data, error } = await supabase.rpc("submit_daily_mission", {
    p_day: dayKey,
    p_cleared: cleared,
    p_time_ms: cleared && timeMs !== null ? Math.round(timeMs) : null,
    p_arrows: Math.max(0, Math.round(arrowsEntered)),
  });
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  return {
    user_id: String(r.user_id),
    username: String(r.username ?? "HELLDIVER"),
    cleared: Boolean(r.cleared),
    time_ms: r.time_ms === null || r.time_ms === undefined ? null : Number(r.time_ms),
    arrows_entered: Number(r.arrows_entered) || 0,
    created_at: (r.created_at as string | null) ?? null,
  };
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
