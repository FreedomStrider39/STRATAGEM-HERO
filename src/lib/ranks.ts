import { RANKS } from "@/data/stratagems";

export interface RankTier {
  name: string;
  minScore: number;
}

const TIERS: RankTier[] = [...RANKS].sort((a, b) => a.minScore - b.minScore);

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
