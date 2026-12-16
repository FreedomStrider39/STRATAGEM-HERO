import { STRATAGEMS, Stratagem, StratagemCategory } from "@/data/stratagems";

/**
 * Memory Training — learn every stratagem from its icon alone.
 *
 * Learning-science strategies baked in:
 *  - Active recall: the icon is shown with no arrows; you must produce the code.
 *  - Spaced repetition (Leitner boxes): a correct answer moves the card up a
 *    box (longer review interval); a miss sends it back to box 0 and requeues
 *    it later in the same drill.
 *  - Interleaving: categories are mixed inside each drill so the icon itself
 *    is the cue, not the surrounding list/order.
 *  - Immediate feedback with the correct answer after every attempt.
 *
 * Stratagems that share one icon (mission variants like the drills) are
 * grouped into one card: any of that icon's codes is accepted, and the reveal
 * lists every variant so they get learned together.
 */

export const MEMORY_STORAGE_KEY = "stratagemHeroMemoryTraining";
export const SESSION_SIZE = 10;
export const MAX_BOX = 5;
/** Boxes at or above this are considered mastered. */
export const MASTERED_BOX = 4;
/** New cards per drill (when unseen cards are available). */
const NEW_PER_SESSION = 4;

/** Review intervals per box: now, 5 min, 1 day, 3 days, 7 days, 21 days. */
export const BOX_INTERVALS_MS = [
  0,
  5 * 60 * 1000,
  24 * 60 * 60 * 1000,
  3 * 24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
  21 * 24 * 60 * 60 * 1000,
];

export interface TrainingCard {
  /** Stable storage key (first stratagem name in roster order). */
  id: string;
  iconUrl: string;
  category: StratagemCategory;
  /** One stratagem, or several that share this icon art. */
  variants: Stratagem[];
  /** Unique accepted codes, as letter strings like "DLULD". */
  codes: string[];
  /** Longest code length (for the answer reveal layout). */
  maxLength: number;
  label: string;
}

const buildCards = (): TrainingCard[] => {
  const byIcon = new Map<string, Stratagem[]>();
  for (const strat of STRATAGEMS) {
    const list = byIcon.get(strat.iconUrl);
    if (list) list.push(strat);
    else byIcon.set(strat.iconUrl, [strat]);
  }

  return [...byIcon.values()].map((variants) => {
    const codes = [...new Set(variants.map((v) => v.sequence.join("")))];
    return {
      id: variants[0].name,
      iconUrl: variants[0].iconUrl,
      category: variants[0].category,
      variants,
      codes,
      maxLength: Math.max(...variants.map((v) => v.sequence.length)),
      label: variants.map((v) => v.name).join(" / "),
    };
  });
};

/** All distinct-icon training cards (rebuilt from the roster at module load). */
export const TRAINING_CARDS: TrainingCard[] = buildCards();

export const TRAINING_CARD_BY_ID: Record<string, TrainingCard> = Object.fromEntries(
  TRAINING_CARDS.map((card) => [card.id, card])
);

export interface MemoryCardState {
  box: number;
  due: number;
  seen: number;
  correct: number;
  wrong: number;
  lastSeen: number | null;
}

export type MemoryProgress = Record<string, MemoryCardState>;

export const EMPTY_CARD: MemoryCardState = {
  box: 0,
  due: 0,
  seen: 0,
  correct: 0,
  wrong: 0,
  lastSeen: null,
};

export const loadMemoryProgress = (): MemoryProgress => {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: MemoryProgress = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const v = value as Record<string, unknown>;
      const num = (n: unknown) => (Number.isFinite(Number(n)) ? Math.max(0, Number(n)) : 0);
      out[id] = {
        box: Math.max(0, Math.min(MAX_BOX, Math.floor(num(v.box)))),
        due: num(v.due),
        seen: Math.floor(num(v.seen)),
        correct: Math.floor(num(v.correct)),
        wrong: Math.floor(num(v.wrong)),
        lastSeen: v.lastSeen === null || v.lastSeen === undefined ? null : num(v.lastSeen),
      };
    }
    return out;
  } catch {
    return {};
  }
};

export const saveMemoryProgress = (progress: MemoryProgress) => {
  try {
    localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    /* storage can be unavailable (private mode) */
  }
};

export const resetMemoryProgress = () => {
  try {
    localStorage.removeItem(MEMORY_STORAGE_KEY);
  } catch {
    /* ignore */
  }
};

export const getCardState = (progress: MemoryProgress, id: string): MemoryCardState =>
  progress[id] ?? EMPTY_CARD;

/**
 * Applies one answer for a card, updating its box/due time and persisting.
 * Correct: move up one box (longer interval). Wrong: back to box 0 (due now),
 * so it is requeued later in the drill and comes back first next time.
 */
export const applyTrainingAnswer = (
  progress: MemoryProgress,
  id: string,
  correct: boolean,
  now = Date.now()
): MemoryProgress => {
  const previous = getCardState(progress, id);
  const nextBox = correct ? Math.min(MAX_BOX, previous.box + 1) : 0;
  const next: MemoryCardState = {
    box: nextBox,
    due: now + BOX_INTERVALS_MS[nextBox],
    seen: previous.seen + 1,
    correct: previous.correct + (correct ? 1 : 0),
    wrong: previous.wrong + (correct ? 0 : 1),
    lastSeen: now,
  };
  const updated = { ...progress, [id]: next };
  saveMemoryProgress(updated);
  return updated;
};

const shuffle = <T,>(items: T[]): T[] => {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/** Spreads categories apart so the same category is rarely back-to-back. */
const interleave = (cards: TrainingCard[]): TrainingCard[] => {
  const pool = shuffle(cards);
  const out: TrainingCard[] = [];
  while (pool.length > 0) {
    let Index = pool.findIndex(
      (card) => out.length === 0 || card.category !== out[out.length - 1].category
    );
    if (Index === -1) Index = 0;
    out.push(pool.splice(Index, 1)[0]);
  }
  return out;
};

/**
 * Builds one drill: due reviews first (weakest boxes first), a few new cards,
 * then fills with more new cards or the soonest-due reviews if needed. The
 * result is shuffled and interleaved across categories.
 */
export const buildTrainingQueue = (
  progress: MemoryProgress,
  size = SESSION_SIZE,
  now = Date.now()
): TrainingCard[] => {
  const unseen: TrainingCard[] = [];
  const dueReviews: { card: TrainingCard; state: MemoryCardState }[] = [];
  const upcoming: { card: TrainingCard; state: MemoryCardState }[] = [];

  for (const card of TRAINING_CARDS) {
    const state = progress[card.id];
    if (!state || state.seen === 0) {
      unseen.push(card);
      continue;
    }
    if (state.due <= now) dueReviews.push({ card, state });
    else upcoming.push({ card, state });
  }

  dueReviews.sort((a, b) => a.state.box - b.state.box || a.state.due - b.state.due);
  upcoming.sort((a, b) => a.state.due - b.state.due);

  const chosen: TrainingCard[] = [];
  const picked = new Set<string>();
  const add = (card: TrainingCard) => {
    if (chosen.length >= size || picked.has(card.id)) return;
    picked.add(card.id);
    chosen.push(card);
  };

  // A small dose of new material so review stays the priority.
  for (const card of shuffle(unseen).slice(0, Math.min(NEW_PER_SESSION, size))) add(card);
  // Weakest due reviews fill most of the drill.
  for (const entry of dueReviews) add(entry.card);
  // Top up: more unseen cards when available, then the soonest upcoming.
  for (const card of shuffle(unseen)) add(card);
  for (const entry of upcoming) add(entry.card);

  return interleave(chosen);
};

export interface MemoryStats {
  total: number;
  mastered: number;
  learning: number;
  unseen: number;
  dueNow: number;
}

export const getMemoryStats = (progress: MemoryProgress, now = Date.now()): MemoryStats => {
  let mastered = 0;
  let learning = 0;
  let unseen = 0;
  let dueNow = 0;

  for (const card of TRAINING_CARDS) {
    const state = progress[card.id];
    if (!state || state.seen === 0) {
      unseen++;
      continue;
    }
    if (state.box >= MASTERED_BOX) mastered++;
    else learning++;
    if (state.due <= now) dueNow++;
  }

  return { total: TRAINING_CARDS.length, mastered, learning, unseen, dueNow };
};

/** True when `typed` is a valid prefix of at least one accepted code. */
export const isCodePrefix = (card: TrainingCard, typed: string): boolean =>
  typed.length > 0 && card.codes.some((code) => code.startsWith(typed));

/** True when `typed` completes one of the accepted codes. */
export const isCompleteCode = (card: TrainingCard, typed: string): boolean =>
  card.codes.includes(typed);

export const DIRECTION_ARROW: Record<string, string> = {
  U: "↑",
  D: "↓",
  L: "←",
  R: "→",
};
