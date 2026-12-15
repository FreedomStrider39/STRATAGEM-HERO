import { supabase } from "@/integrations/supabase/client";

/**
 * Daily play streaks.
 *
 * One bump per UTC day, stored on `profiles`:
 *   - played today            -> unchanged (already counted)
 *   - played yesterday        -> current + 1
 *   - skipped a day or more   -> current resets to 1
 *
 * `best_streak` keeps the all-time record. The streak is "lost" the moment a
 * day is skipped, without needing a cron job: `describeStreak` reports 0 until
 * the player comes back. Apply DAILY_STREAK_SETUP.md once in Supabase.
 */

export interface StreakRecord {
  current_streak: number;
  best_streak: number;
  last_streak_date: string | null;
}

export interface StreakInfo {
  /** Current streak, already accounting for missed days (0 when broken). */
  current: number;
  /** Raw stored value (last streak before it may have been broken). */
  stored: number;
  /** All-time best streak. */
  best: number;
  /** UTC date of the last game, or null if never played. */
  lastPlayed: string | null;
  playedToday: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const utcDateKey = (date = new Date()) => date.toISOString().slice(0, 10);

const isStreakRow = (value: unknown): value is StreakRecord =>
  typeof value === "object" && value !== null && "current_streak" in value;

/** Turns a stored row into display-safe state, collapsing a broken streak. */
export function describeStreak(row: StreakRecord | null | undefined): StreakInfo | null {
  if (!row) return null;

  const today = utcDateKey();
  const yesterday = utcDateKey(new Date(Date.now() - DAY_MS));
  const playedToday = row.last_streak_date === today;
  const alive = row.last_streak_date === today || row.last_streak_date === yesterday;

  return {
    current: alive ? Math.max(0, row.current_streak ?? 0) : 0,
    stored: Math.max(0, row.current_streak ?? 0),
    best: Math.max(0, row.best_streak ?? 0),
    lastPlayed: row.last_streak_date ?? null,
    playedToday,
  };
}

/** Reads the streak for any profile. Returns null if the SQL patch is missing. */
export async function fetchStreak(userId: string): Promise<StreakInfo | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("current_streak, best_streak, last_streak_date")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) return null;
  return describeStreak(isStreakRow(data) ? data : null);
}

/** Bumps the streak at most once per UTC day and returns the new state. */
export async function recordDailyStreak(): Promise<StreakInfo | null> {
  const { data, error } = await supabase.rpc("record_daily_streak");

  if (error) {
    console.debug("record_daily_streak skipped:", error.message);
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  return describeStreak(isStreakRow(row) ? row : null);
}

/** "3 days" / "1 day" / "No streak". */
export function formatStreak(days: number | null | undefined): string {
  if (days === null || days === undefined) return "N/A";
  return `${days} ${days === 1 ? "day" : "days"}`;
}
