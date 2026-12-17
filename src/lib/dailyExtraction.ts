import { STRATAGEMS, Stratagem } from "@/data/stratagems";
import { createDuelRng } from "@/lib/multiplayer";
import { supabase } from "@/integrations/supabase/client";

/**
 * Daily Extraction — one shared 5-stratagem challenge per UTC day.
 *
 * Every player gets the same 5 random stratagems (deterministic from the UTC
 * date), with the arrows visible like Normal mode. The timer starts at 18s,
 * each cleared stratagem adds +1.5s back, and the drain speeds up with every
 * stratagem you clear ("timer attack": 1.0/s → 1.6/s on the last one).
 * Fastest full clear of the day tops the separate Daily Extraction leaderboard.
 */

export const DAILY_STEPS = 5;
export const DAILY_START_TIME = 18;
export const DAILY_MAX_TIME = 18;
export const DAILY_CLEAR_BONUS = 1.5;
export const DAILY_DRAIN_BASE = 1.0;
export const DAILY_DRAIN_STEP = 0.15;
/** Sanity bounds accepted by the submit RPC. */
export const DAILY_MIN_MS = 1500;
export const DAILY_MAX_MS = 120000;
export const DAILY_TABLE = "daily_extraction_scores";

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

/** The 5 stratagems for a given UTC day (same for every player). */
export const getDailyQueue = (dayKey: string): Stratagem[] => {
  const rng = createDuelRng(hashString(`daily-extraction:${dayKey}`));
  const pool = [...STRATAGEMS];
  // Fisher-Yates with the seeded RNG, then take the first 5.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, DAILY_STEPS);
};

export const dailyDrainRate = (stepIndex: number): number =>
  DAILY_DRAIN_BASE + DAILY_DRAIN_STEP * Math.max(0, stepIndex);

export interface DailyScoreRow {
  user_id: string;
  username: string;
  time_ms: number;
  updated_at?: string | null;
}

/** Today's leaderboard, fastest first. Throws if the setup SQL is missing. */
export async function fetchDailyLeaderboard(dayKey: string, limit = 50): Promise<DailyScoreRow[]> {
  const { data, error } = await supabase
    .from(DAILY_TABLE)
    .select("user_id, username, time_ms, updated_at")
    .eq("day", dayKey)
    .order("time_ms", { ascending: true })
    .limit(limit);

  if (error) throw error;

  return ((data ?? []) as DailyScoreRow[]).map((row) => ({
    user_id: row.user_id,
    username: row.username || "HELLDIVER",
    time_ms: Number(row.time_ms) || 0,
    updated_at: row.updated_at ?? null,
  }));
}

/** Submits a finished run; the server keeps only the fastest time per player per day. */
export async function submitDailyTime(dayKey: string, timeMs: number): Promise<void> {
  const { error } = await supabase.rpc("submit_daily_extraction", {
    p_day: dayKey,
    p_time_ms: Math.round(timeMs),
  });
  if (error) throw error;
}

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
