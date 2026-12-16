import { STRATAGEMS, Stratagem, StratagemCategory } from "@/data/stratagems";

/**
 * Memory Training — learn every stratagem from its icon, progressively.
 *
 * The curriculum is split into small lessons (5 new icons each, grouped by
 * category). Every lesson runs:
 *   1. LEARN  — study card: icon + name + code side by side.
 *   2. PRACTICE — active recall: the icon is shown with no arrows, you type
 *      the code. Missed cards are revealed and requeued later in the drill.
 *   3. REVIEW — a few cards from earlier lessons are mixed into each drill
 *      (spaced repetition + interleaving) so old icons never fade.
 *
 * Finishing a lesson's drill (every card answered correctly) unlocks the next
 * lesson. Progress persists in localStorage.
 *
 * Stratagems that share one icon (mission variants like the drills) are
 * grouped into one card: any of that icon's codes is accepted, and the reveal
 * lists every variant so they are learned together.
 */

export const MEMORY_STORAGE_KEY = "stratagemHeroMemoryTraining";
export const MAX_BOX = 5;
/** Boxes at or above this are considered mastered. */
export const MASTERED_BOX = 4;
/** New icons taught per lesson. */
export const LESSON_SIZE = 5;
/** Review cards mixed into each lesson drill. */
export const REVIEW_PER_LESSON = 4;
/** Cards per review drill after every lesson is complete. */
export const REVIEW_DRILL_SIZE = 10;

/** Review intervals per box: now, 5 min, 1 day, 3 days, 7 days, 21 days. */
export const BOX_INTERVALS_MS = [
  0,
  5 * 60 * 1000,
  24 * 60 * 60 * 1000,
  3 * 24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
  21 * 24 * 60 * 60 * 1000,
];

export const CATEGORY_ORDER: StratagemCategory[] = [
  "Orbital",
  "Eagle",
  "Support",
  "Backpack",
  "Vehicle",
  "Sentry",
  "Emplacement",
  "Mission",
];

export interface CategoryPattern {
  /** Letters every code in this category starts with ("" = no common start). */
  prefix: string;
  /** Main family rule. */
  rule: string;
  /** Extra clue about what usually follows. */
  note: string;
}

/**
 * The family clues taught in the Learn step: every category has a code pattern
 * that narrows down the answer before you even read the whole sequence.
 */
export const CATEGORY_PATTERNS: Record<StratagemCategory, CategoryPattern> = {
  Orbital: {
    prefix: "R",
    rule: "Every Orbital code starts with → (right).",
    note: "Most follow with → or ↓.",
  },
  Eagle: {
    prefix: "U",
    rule: "Every Eagle code starts with ↑ (up).",
    note: "Most start ↑ →.",
  },
  Support: {
    prefix: "D",
    rule: "Every Support code starts with ↓ (down).",
    note: "Most start ↓ ←.",
  },
  Backpack: {
    prefix: "D",
    rule: "Every Backpack code starts with ↓ (down).",
    note: "Most start ↓ ↑.",
  },
  Vehicle: {
    prefix: "LD",
    rule: "Every Vehicle code starts with ← ↓.",
    note: "Most continue with →.",
  },
  Sentry: {
    prefix: "DUR",
    rule: "Every Sentry code starts with ↓ ↑ →.",
    note: "Only the ending changes.",
  },
  Emplacement: {
    prefix: "D",
    rule: "Every Emplacement code starts with ↓ (down).",
    note: "Half start ↓ ←.",
  },
  Mission: {
    prefix: "",
    rule: "Mission codes share no common start.",
    note: "Each has its own pattern — e.g. Call In Super Destroyer is ↑ ↑ ↓ ↓ ← → ← →.",
  },
};

export const getCategoryPattern = (category: StratagemCategory): CategoryPattern =>
  CATEGORY_PATTERNS[category];

export interface TrainingCard {
  /** Stable storage key (first stratagem name in roster order). */
  id: string;
  iconUrl: string;
  category: StratagemCategory;
  /** One stratagem, or several that share this icon art. */
  variants: Stratagem[];
  /** Unique accepted codes, as letter strings like "DLULD". */
  codes: string[];
  /** Longest code length. */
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

export interface TrainingLesson {
  id: string;
  title: string;
  category: StratagemCategory;
  /** New icons taught in this lesson. */
  cards: TrainingCard[];
}

const buildLessons = (): TrainingLesson[] => {
  const byCategory = new Map<StratagemCategory, TrainingCard[]>();
  for (const card of TRAINING_CARDS) {
    const list = byCategory.get(card.category);
    if (list) list.push(card);
    else byCategory.set(card.category, [card]);
  }

  const lessons: TrainingLesson[] = [];
  for (const category of CATEGORY_ORDER) {
    const cards = byCategory.get(category) ?? [];
    const parts = Math.ceil(cards.length / LESSON_SIZE);
    for (let part = 0; part < parts; part++) {
      const chunk = cards.slice(part * LESSON_SIZE, (part + 1) * LESSON_SIZE);
      lessons.push({
        id: `${category.toLowerCase()}-${part + 1}`,
        title:
          parts > 1
            ? `${category} · Part ${part + 1} of ${parts}`
            : category,
        category,
        cards: chunk,
      });
    }
  }
  return lessons;
};

/** Progressive curriculum: 5 new icons per lesson, grouped by category. */
export const TRAINING_LESSONS: TrainingLesson[] = buildLessons();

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

export interface TrainingState {
  /** Index of the next lesson to take; TRAINING_LESSONS.length = all done. */
  lesson: number;
  cards: MemoryProgress;
}

const sanitizeCards = (parsed: unknown): MemoryProgress => {
  if (!parsed || typeof parsed !== "object") return {};
  const out: MemoryProgress = {};
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    const num = (n: unknown) =>
      Number.isFinite(Number(n)) ? Math.max(0, Number(n)) : 0;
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
};

export const loadTrainingState = (): TrainingState => {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return { lesson: 0, cards: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { lesson: 0, cards: {} };

    // Current shape: { version, lesson, cards }
    if (parsed.cards && typeof parsed.cards === "object") {
      const lesson = Math.max(
        0,
        Math.min(TRAINING_LESSONS.length, Math.floor(Number(parsed.lesson) || 0))
      );
      return { lesson, cards: sanitizeCards(parsed.cards) };
    }

    // Legacy shape (first release): flat card map.
    return { lesson: 0, cards: sanitizeCards(parsed) };
  } catch {
    return { lesson: 0, cards: {} };
  }
};

export const saveTrainingState = (state: TrainingState) => {
  try {
    localStorage.setItem(
      MEMORY_STORAGE_KEY,
      JSON.stringify({ version: 2, lesson: state.lesson, cards: state.cards })
    );
  } catch {
    /* storage can be unavailable (private mode) */
  }
};

export const resetTrainingState = () => {
  try {
    localStorage.removeItem(MEMORY_STORAGE_KEY);
  } catch {
    /* ignore */
  }
};

export const getCardState = (cards: MemoryProgress, id: string): MemoryCardState =>
  cards[id] ?? EMPTY_CARD;

/**
 * Applies one answer for a card, updating its box/due time.
 * Correct: move up one box (longer interval). Wrong: back to box 0 (due now).
 * Pure — the caller persists the returned card map with the lesson index.
 */
export const applyTrainingAnswer = (
  cards: MemoryProgress,
  id: string,
  correct: boolean,
  now = Date.now()
): MemoryProgress => {
  const previous = getCardState(cards, id);
  const nextBox = correct ? Math.min(MAX_BOX, previous.box + 1) : 0;
  const next: MemoryCardState = {
    box: nextBox,
    due: now + BOX_INTERVALS_MS[nextBox],
    seen: previous.seen + 1,
    correct: previous.correct + (correct ? 1 : 0),
    wrong: previous.wrong + (correct ? 0 : 1),
    lastSeen: now,
  };
  return { ...cards, [id]: next };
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
const avoidAdjacentCategories = (cards: TrainingCard[]): TrainingCard[] => {
  const pool = [...cards];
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
 * Merges newly taught cards with earlier review cards so new cards are tested
 * straight away and reviews are interleaved between them.
 */
const mergeNewWithReviews = (
  newCards: TrainingCard[],
  reviewCards: TrainingCard[]
): TrainingCard[] => {
  const fresh = shuffle(newCards);
  const review = shuffle(reviewCards);
  const out: TrainingCard[] = [];
  let i = 0;
  let j = 0;
  let turn: 0 | 1 = 0;
  while (i < fresh.length || j < review.length) {
    if (turn === 0 && i < fresh.length) out.push(fresh[i++]);
    else if (j < review.length) out.push(review[j++]);
    else if (i < fresh.length) out.push(fresh[i++]);
    turn = turn === 0 ? 1 : 0;
  }
  return avoidAdjacentCategories(out);
};

/** Earlier-lesson cards due (or weakest) for review, least-mastered first. */
export const pickReviewCards = (
  cards: MemoryProgress,
  beforeLessonIndex: number,
  count = REVIEW_PER_LESSON,
  now = Date.now()
): TrainingCard[] => {
  const earlierIds = new Set<string>();
  for (let i = 0; i < beforeLessonIndex && i < TRAINING_LESSONS.length; i++) {
    for (const card of TRAINING_LESSONS[i].cards) earlierIds.add(card.id);
  }

  const candidates = [...earlierIds]
    .map((id) => TRAINING_CARD_BY_ID[id])
    .filter((card): card is TrainingCard => Boolean(card))
    .map((card) => ({ card, state: cards[card.id] }))
    .filter((entry) => entry.state && entry.state.seen > 0);

  candidates.sort((a, b) => {
    const aDue = a.state.due <= now ? 0 : 1;
    const bDue = b.state.due <= now ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    if (a.state.box !== b.state.box) return a.state.box - b.state.box;
    return a.state.due - b.state.due;
  });

  return candidates.slice(0, count).map((entry) => entry.card);
};

export interface LessonQueue {
  learnCards: TrainingCard[];
  reviewCards: TrainingCard[];
  drillQueue: TrainingCard[];
}

/** Builds the study cards + practice queue for one lesson. */
export const buildLessonQueue = (
  state: TrainingState,
  lessonIndex: number,
  now = Date.now()
): LessonQueue => {
  const lesson = TRAINING_LESSONS[lessonIndex];
  const learnCards = lesson ? [...lesson.cards] : [];
  const reviewCards = pickReviewCards(state.cards, lessonIndex, REVIEW_PER_LESSON, now);
  return {
    learnCards,
    reviewCards,
    drillQueue: mergeNewWithReviews(learnCards, reviewCards),
  };
};

/**
 * Review-only drill used once every lesson is complete: due cards first, then
 * the weakest boxes, then whatever is due soonest.
 */
export const buildReviewQueue = (
  cards: MemoryProgress,
  size = REVIEW_DRILL_SIZE,
  now = Date.now()
): TrainingCard[] => {
  const seen = TRAINING_CARDS.map((card) => ({ card, state: cards[card.id] })).filter(
    (entry) => entry.state && entry.state.seen > 0
  );
  seen.sort((a, b) => {
    const aDue = a.state.due <= now ? 0 : 1;
    const bDue = b.state.due <= now ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    if (a.state.box !== b.state.box) return a.state.box - b.state.box;
    return a.state.due - b.state.due;
  });
  return avoidAdjacentCategories(shuffle(seen.slice(0, size).map((e) => e.card)));
};

export interface MemoryStats {
  total: number;
  mastered: number;
  learning: number;
  unseen: number;
  dueNow: number;
  learned: number;
}

export const getMemoryStats = (cards: MemoryProgress, now = Date.now()): MemoryStats => {
  let mastered = 0;
  let learning = 0;
  let unseen = 0;
  let dueNow = 0;

  for (const card of TRAINING_CARDS) {
    const state = cards[card.id];
    if (!state || state.seen === 0) {
      unseen++;
      continue;
    }
    if (state.box >= MASTERED_BOX) mastered++;
    else learning++;
    if (state.due <= now) dueNow++;
  }

  return {
    total: TRAINING_CARDS.length,
    mastered,
    learning,
    unseen,
    dueNow,
    learned: mastered + learning,
  };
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
