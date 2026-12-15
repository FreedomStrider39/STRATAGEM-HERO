import { RANKS } from "@/data/stratagems";
import { supabase } from "@/integrations/supabase/client";

export interface RankTier {
  name: string;
  minScore: number;
}

const TIERS: RankTier[] = [...RANKS].sort((a, b) => a.minScore - b.minScore);

/**
 * Lifetime (career) scoring.
 *
 * Ranks are earned from the sum of every finished Normal-mode run, not from a
 * single high score. The total lives on `profiles.total_score` and is bumped
 * atomically by the `record_run_score` RPC (see LIFETIME_RANK_SETUP.md).
 * Guests (or a missing SQL patch) fall back to a local cumulative total.
 */
const LOCAL_LIFETIME_KEY = "stratagemHeroLifetimeScore";

export const readLocalLifetimeScore = (): number => {
  try {
    const raw = Number(localStorage.getItem(LOCAL_LIFETIME_KEY));
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  } catch {
    return 0;
  }
};

/**
 * Makes sure the local total is at least `atLeast` (used once to seed guests
 * with their existing local best, mirroring the server backfill).
 */
export const ensureLocalLifetimeScore = (atLeast: number): number => {
  const current = readLocalLifetimeScore();
  const floor = Number.isFinite(atLeast) && atLeast > 0 ? Math.floor(atLeast) : 0;
  const next = Math.max(current, floor);
  if (next > current) {
    try {
      localStorage.setItem(LOCAL_LIFETIME_KEY, String(next));
    } catch {
      /* storage unavailable (private mode) */
    }
  }
  return next;
};

/** Adds a finished run's score to the local guest total and returns the new total. */
export const addLocalLifetimeScore = (points: number): number => {
  const safe = Number.isFinite(points) && points > 0 ? Math.floor(points) : 0;
  const next = readLocalLifetimeScore() + safe;
  try {
    localStorage.setItem(LOCAL_LIFETIME_KEY, String(next));
  } catch {
    /* storage unavailable (private mode) */
  }
  return next;
};

/** Reads a player's lifetime total. Returns null when the SQL patch is missing. */
export async function fetchLifetimeScore(userId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("total_score")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) return null;
  const value = Number((data as { total_score?: unknown }).total_score ?? 0);
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Adds a finished Normal-mode run to the signed-in player's lifetime total. */
export async function recordRunScore(points: number): Promise<number | null> {
  const safe = Number.isFinite(points) && points > 0 ? Math.floor(points) : 0;
  if (safe <= 0) return null;

  const { data, error } = await supabase.rpc("record_run_score", { p_score: safe });
  if (error) {
    console.debug("record_run_score skipped:", error.message);
    return null;
  }

  const raw = Array.isArray(data) ? data[0] : data;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : null;
}

export interface RankProgressInfo {
  current: RankTier;
  next: RankTier | null;
  /** 0..1 progress inside the current tier. */
  progress: number;
  /** Points still needed for the next tier (0 at max rank). */
  remaining: number;
}

export const getRankProgress = (score: number): RankProgressInfo => {
  const safeScore = Number.isFinite(score) ? Math.max(0, score) : 0;

  let current = TIERS[0];
  let next: RankTier | null = null;

  for (const tier of TIERS) {
    if (safeScore >= tier.minScore) current = tier;
    else {
      next = tier;
      break;
    }
  }

  if (!next) {
    return { current, next: null, progress: 1, remaining: 0 };
  }

  const span = next.minScore - current.minScore;
  const into = safeScore - current.minScore;
  const progress = span > 0 ? Math.min(1, Math.max(0, into / span)) : 0;

  return {
    current,
    next,
    progress,
    remaining: Math.max(0, next.minScore - safeScore),
  };
};
