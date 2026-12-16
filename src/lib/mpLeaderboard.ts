import { supabase } from "@/integrations/supabase/client";

/** One row of the aggregated multiplayer duel leaderboard (see MP_LEADERBOARD_SETUP.md). */
export interface MpLeaderboardRow {
  user_id: string;
  username: string;
  duels: number;
  wins: number;
  losses: number;
  draws: number;
  points_for: number;
  points_against: number;
  best_score: number;
  last_duel: string | null;
}

export class MpLeaderboardNotSetupError extends Error {
  constructor() {
    super("MP_LEADERBOARD_NOT_SETUP");
    this.name = "MpLeaderboardNotSetupError";
  }
}

/**
 * Multiplayer duel leaderboard. Pass `userIds` for the Friends board (your id +
 * accepted friends); omit / null for the Global board.
 */
export async function fetchMpLeaderboard(
  userIds?: string[] | null,
  limit = 50
): Promise<MpLeaderboardRow[]> {
  const { data, error } = await supabase.rpc("mp_leaderboard", {
    p_user_ids: userIds && userIds.length > 0 ? userIds : null,
    p_limit: limit,
  });

  if (error) {
    const message = (error.message || "").toLowerCase();
    if (
      error.code === "PGRST202" ||
      message.includes("could not find the function") ||
      message.includes("schema cache")
    ) {
      throw new MpLeaderboardNotSetupError();
    }
    throw error;
  }

  return ((data ?? []) as MpLeaderboardRow[]).map((row) => ({
    user_id: row.user_id,
    username: row.username || "HELLDIVER",
    duels: Number(row.duels) || 0,
    wins: Number(row.wins) || 0,
    losses: Number(row.losses) || 0,
    draws: Number(row.draws) || 0,
    points_for: Number(row.points_for) || 0,
    points_against: Number(row.points_against) || 0,
    best_score: Number(row.best_score) || 0,
    last_duel: row.last_duel ?? null,
  }));
}

export const mpWinRate = (row: Pick<MpLeaderboardRow, "wins" | "duels">): number =>
  row.duels > 0 ? Math.round((row.wins / row.duels) * 100) : 0;
