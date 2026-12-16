import { STRATAGEMS, Stratagem } from "@/data/stratagems";

/** One duel can run for dozens of rounds; this is the pre-generated shared run. */
export const DUEL_SEQUENCE_LENGTH = 1000;

export type MatchStatus = "waiting" | "lobby" | "playing" | "completed";

/** One row of `public.matches` (see MULTIPLAYER_SETUP.md). */
export interface MatchRow {
  id: string;
  code: string;
  host_id: string;
  opponent_id: string | null;
  host_name: string;
  opponent_name: string | null;
  seed: number;
  status: MatchStatus;
  host_ready: boolean;
  opponent_ready: boolean;
  host_score: number;
  opponent_score: number;
  host_queue_index: number;
  opponent_queue_index: number;
  host_input_index: number;
  opponent_input_index: number;
  host_mistakes: number;
  opponent_mistakes: number;
  /** Remaining round timer (seconds) last reported by each player. Optional until the SQL patch is applied. */
  host_time_left?: number | null;
  opponent_time_left?: number | null;
  host_finished_at: string | null;
  opponent_finished_at: string | null;
  winner_id: string | null;
  host_rematch: boolean;
  opponent_rematch: boolean;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

/** Same rules as the single-player screen, normalised to fit the profile column. */
export const normalizeCallSign = (name?: string | null): string => {
  const cleaned = (name ?? "").trim().toUpperCase().slice(0, 16);
  return cleaned.length > 0 ? cleaned : "HELLDIVER";
};

/** Small fast seeded PRNG. Both clients run this on the shared match seed. */
export const createDuelRng = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const randomDuelSeed = (): number => {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] >>> 0;
  }
  return Math.floor(Math.random() * 4294967296) >>> 0;
};

/**
 * The heart of fair multiplayer: the queue depends only on the seed, so both
 * clients always receive the exact same stratagems in the exact same order.
 * `length` is the whole endless run (round boundaries are computed on top).
 */
export const generateDuelQueue = (seed: number, length = DUEL_SEQUENCE_LENGTH): Stratagem[] => {
  const rng = createDuelRng(Number(seed) >>> 0);
  const queue: Stratagem[] = [];
  let lastIndex = -1;

  for (let i = 0; i < length; i++) {
    let index = Math.floor(rng() * STRATAGEMS.length);
    if (STRATAGEMS.length > 1 && index === lastIndex) {
      // Avoid an immediate repeat while staying fully deterministic.
      index = (index + 1 + Math.floor(rng() * (STRATAGEMS.length - 1))) % STRATAGEMS.length;
    }
    lastIndex = index;
    queue.push(STRATAGEMS[index]);
  }

  return queue;
};

/**
 * Round curve used by endless duels. This mirrors the feel of Normal mode but
 * lives here so Normal's code stays completely untouched.
 */
export const duelRoundSize = (round: number): number =>
  3 + Math.floor(1.9 * Math.sqrt(Math.max(1, round)));

export interface DuelLocation {
  /** 1-based round number. */
  round: number;
  /** Global index of the first code of this round. */
  start: number;
  /** Global index just past the last code of this round. */
  end: number;
  /** Codes cleared inside this round (0..size). */
  index: number;
  /** Number of codes in this round. */
  size: number;
}

/**
 * Maps a player's global cleared-code count to their current round. Both
 * clients calculate this from the same numbers, so their views always agree.
 */
export const locateDuelIndex = (globalIndex: number): DuelLocation => {
  let round = 1;
  let start = 0;
  let size = duelRoundSize(round);
  const index = Math.max(0, Math.floor(globalIndex));

  while (index >= start + size) {
    start += size;
    round += 1;
    size = duelRoundSize(round);
  }

  return { round, start, end: start + size, index: index - start, size };
};

/** Client-side copy for the Postgres errors raised by the multiplayer RPCs. */
export const describeMatchError = (raw?: string | null): string => {
  const message = String(raw ?? "").toUpperCase();
  if (message.includes("MATCH_NOT_FOUND")) return "NO DUEL FOUND WITH THAT CODE";
  if (message.includes("MATCH_NOT_OPEN")) return "THAT DUEL IS ALREADY FULL OR STARTED";
  if (message.includes("CANNOT_JOIN_OWN_MATCH")) return "YOU CAN'T JOIN YOUR OWN DUEL";
  if (message.includes("SIGN_IN_REQUIRED")) return "SIGN IN TO PLAY MULTIPLAYER";
  if (message.includes("NOT_A_PARTICIPANT")) return "YOU ARE NOT IN THIS DUEL";
  if (
    message.includes("COULD NOT FIND THE FUNCTION") ||
    message.includes("SCHEMA CACHE") ||
    message.includes("DOES NOT EXIST")
  ) {
    return "MULTIPLAYER IS NOT SET UP YET — RUN THE SETUP SQL";
  }
  return "CONNECTION ERROR — TRY AGAIN";
};
