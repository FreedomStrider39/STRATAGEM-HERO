"use client";

import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Brain,
  Check,
  Eye,
  Layers,
  Repeat,
  RotateCcw,
} from "lucide-react";
import { Direction } from "@/data/stratagems";
import { directionFromKeyboardEvent, InputMethod, isInputMethod } from "@/lib/keybinds";
import { audioManager } from "@/utils/audio";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import StratagemIcon from "@/components/StratagemIcon";
import TouchControls from "@/components/TouchControls";
import {
  applyTrainingAnswer,
  buildLessonQueue,
  buildReviewQueue,
  CATEGORY_ORDER,
  CATEGORY_PATTERNS,
  DIRECTION_ARROW,
  getMemoryStats,
  isCodePrefix,
  isCompleteCode,
  loadTrainingState,
  MemoryProgress,
  resetTrainingState,
  saveTrainingState,
  TRAINING_CARD_BY_ID,
  TRAINING_LESSONS,
  TrainingCard,
  TrainingState,
} from "@/lib/memoryTraining";

type Phase = "start" | "learn" | "question" | "reveal" | "summary";

interface Feedback {
  result: "correct" | "wrong";
  card: TrainingCard;
}

const ROTATION: Record<Direction, string> = {
  U: "rotate-0",
  D: "rotate-180",
  L: "-rotate-90",
  R: "rotate-90",
};

const ArrowGlyph: React.FC<{
  dir: Direction;
  lit?: boolean;
  small?: boolean;
  tone?: "yellow" | "green";
}> = ({ dir, lit = true, small = false, tone }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={`shrink-0 transition-colors duration-100 ${ROTATION[dir]} ${
      small ? "w-6 h-6 md:w-8 md:h-8" : "w-9 h-9 md:w-12 md:h-12"
    } ${
      tone === "green"
        ? "text-emerald-400 drop-shadow-[0_0_10px_rgba(52,211,153,0.85)]"
        : lit
          ? "text-yellow-400 drop-shadow-[0_0_10px_rgba(250,204,21,0.9)]"
          : "text-[#222222]"
    }`}
  >
    <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
  </svg>
);

const StrategyTip: React.FC<{
  step: string;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}> = ({ step, icon, title, children }) => (
  <div className="flex items-start gap-3 bg-white/5 border border-white/10 p-3 md:p-4 text-left">
    <div className="w-8 h-8 md:w-9 md:h-9 shrink-0 border border-purple-400/40 bg-purple-500/10 text-purple-300 flex items-center justify-center">
      {icon}
    </div>
    <div className="min-w-0">
      <p className="text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-purple-200/90">
        {step} · {title}
      </p>
      <p className="mt-0.5 text-[9px] md:text-[11px] font-bold tracking-wider uppercase text-white/40 leading-relaxed">
        {children}
      </p>
    </div>
  </div>
);

/** Small icon + variant answer row used on the summary screen. */
const CardAnswerRows: React.FC<{ card: TrainingCard; tone?: "learned" | "missed" }> = ({
  card,
  tone = "missed",
}) => (
  <div
    className={`flex items-center gap-3 border px-3 py-2 text-left ${
      tone === "learned"
        ? "bg-purple-500/[0.07] border-purple-400/20"
        : "bg-white/[0.04] border-white/10"
    }`}
  >
    <div className="w-9 h-9 md:w-10 md:h-10 border border-white/10 bg-black/40 p-0.5 shrink-0 overflow-hidden">
      <StratagemIcon url={card.iconUrl} category={card.category} className="w-full h-full" />
    </div>
    <div className="flex flex-col items-start min-w-0 flex-1 gap-1">
      {card.variants.map((variant) => (
        <div
          key={variant.name}
          className="flex items-center justify-between gap-2 w-full min-w-0"
        >
          <span className="text-[9px] md:text-[11px] font-black uppercase tracking-wider text-white/80 truncate">
            {variant.name}
          </span>
          <span className="text-[10px] md:text-sm font-black tracking-[0.15em] text-yellow-400 whitespace-nowrap">
            {variant.sequence.map((d) => DIRECTION_ARROW[d]).join(" ")}
          </span>
        </div>
      ))}
    </div>
  </div>
);

const MemoryTraining = () => {
  const { user } = useAuth();
  const [inputMethod, setInputMethod] = useState<InputMethod>("wasd");
  useMenuMusic(true);

  const [training, setTraining] = useState<TrainingState>(() => loadTrainingState());
  const stats = getMemoryStats(training.cards);

  const [phase, setPhase] = useState<Phase>("start");
  const [queue, setQueue] = useState<TrainingCard[]>([]);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  // Lesson being taught (learn step), and which lesson the drill belongs to.
  const [learnCards, setLearnCards] = useState<TrainingCard[]>([]);
  const [learnIndex, setLearnIndex] = useState(0);
  // Cued copy practice while studying: type the visible code once to lock it in.
  const [learnTyped, setLearnTyped] = useState("");
  const [learnLocked, setLearnLocked] = useState(false);
  const [learnError, setLearnError] = useState(false);
  const [sessionLesson, setSessionLesson] = useState<number | null>(null);

  const [sessionTotal, setSessionTotal] = useState(0);
  const [done, setDone] = useState(0);
  const [answers, setAnswers] = useState(0);
  const [correctAnswers, setCorrectAnswers] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [missed, setMissed] = useState<string[]>([]);
  const [masteredAtStart, setMasteredAtStart] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);

  const autoRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const learnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAuto = () => {
    if (autoRef.current) {
      clearTimeout(autoRef.current);
      autoRef.current = null;
    }
  };

  const clearLearnTimer = () => {
    if (learnTimerRef.current) {
      clearTimeout(learnTimerRef.current);
      learnTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (autoRef.current) clearTimeout(autoRef.current);
      if (learnTimerRef.current) clearTimeout(learnTimerRef.current);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  // Use the player's chosen movement keys (arrows always work too).
  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setInputMethod("wasd");
      return;
    }
    supabase
      .from("profiles")
      .select("input_method")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && isInputMethod(data?.input_method)) {
          setInputMethod(data.input_method);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const currentCard = phase === "question" || phase === "reveal" ? queue[index] ?? null : null;
  const currentLearnCard = phase === "learn" ? learnCards[learnIndex] ?? null : null;
  const typedDirs = typed.split("") as Direction[];
  const learnTypedDirs = learnTyped.split("") as Direction[];
  const accuracy = answers > 0 ? Math.round((correctAnswers / answers) * 100) : 0;
  const missedCards = missed
    .map((id) => TRAINING_CARD_BY_ID[id])
    .filter((card): card is TrainingCard => Boolean(card));

  const allLessonsDone = training.lesson >= TRAINING_LESSONS.length;
  const currentLesson = allLessonsDone ? null : TRAINING_LESSONS[training.lesson];
  const drillLabel =
    sessionLesson !== null
      ? `Lesson ${sessionLesson + 1} · Practice`
      : "Review Drill";

  const saveTraining = (updater: (prev: TrainingState) => TrainingState) => {
    setTraining((prev) => {
      const next = updater(prev);
      saveTrainingState(next);
      return next;
    });
  };

  const updateCards = (updater: (cards: MemoryProgress) => MemoryProgress) => {
    saveTraining((prev) => ({ ...prev, cards: updater(prev.cards) }));
  };

  const resetCounters = (total: number) => {
    setIndex(0);
    setTyped("");
    setFeedback(null);
    setDone(0);
    setAnswers(0);
    setCorrectAnswers(0);
    setStreak(0);
    setBestStreak(0);
    setMissed([]);
    setSessionTotal(total);
    setMasteredAtStart(getMemoryStats(training.cards).mastered);
  };

  const resetLearnInput = () => {
    clearLearnTimer();
    setLearnTyped("");
    setLearnLocked(false);
    setLearnError(false);
  };

  /** Start a lesson: study the new icons first, then run the recall drill. */
  const startLesson = (lessonIndex: number) => {
    clearAuto();
    resetLearnInput();
    const lesson = TRAINING_LESSONS[lessonIndex];
    if (!lesson) return;
    const { learnCards: toLearn, drillQueue } = buildLessonQueue(training, lessonIndex);
    setLearnCards(toLearn);
    setLearnIndex(0);
    setQueue(drillQueue);
    setSessionLesson(lessonIndex);
    setConfirmReset(false);
    resetCounters(drillQueue.length);
    setPhase("learn");
  };

  /** Review-only drill (learned icons, due / weakest first). */
  const startReview = () => {
    clearAuto();
    resetLearnInput();
    const drill = buildReviewQueue(training.cards);
    if (drill.length === 0) return;
    setLearnCards([]);
    setLearnIndex(0);
    setQueue(drill);
    setSessionLesson(null);
    setConfirmReset(false);
    resetCounters(drill.length);
    setPhase("question");
  };

  const goMenu = () => {
    clearAuto();
    clearLearnTimer();
    setPhase("start");
    setFeedback(null);
    setTyped("");
    setQueue([]);
    setLearnCards([]);
    setLearnTyped("");
    setLearnLocked(false);
    setLearnError(false);
  };

  /** Moves to the next study card, or into the practice drill after the last. */
  const advanceLearn = () => {
    if (phase !== "learn") return;
    clearLearnTimer();
    setLearnTyped("");
    setLearnLocked(false);
    setLearnError(false);
    if (learnIndex + 1 < learnCards.length) {
      setLearnIndex((i) => i + 1);
      return;
    }
    // Studied every new icon: begin the recall practice.
    setIndex(0);
    setTyped("");
    setFeedback(null);
    setPhase("question");
  };

  /** Cued copy practice during the Learn step: type the visible code once. */
  const handleLearnDirection = (dir: Direction) => {
    if (phase !== "learn" || !currentLearnCard || learnLocked) return;
    const candidate = learnTyped + dir;
    if (isCompleteCode(currentLearnCard, candidate)) {
      setLearnTyped(candidate);
      setLearnLocked(true);
      setLearnError(false);
      audioManager.playCorrect();
      clearLearnTimer();
      learnTimerRef.current = setTimeout(() => advanceLearnRef.current(), 750);
      return;
    }
    if (isCodePrefix(currentLearnCard, candidate)) {
      setLearnTyped(candidate);
      setLearnError(false);
      audioManager.playHit();
      return;
    }
    // Wrong arrow: reset the copy attempt (no penalty in the Learn step).
    setLearnTyped("");
    setLearnError(true);
    audioManager.playError();
    setTimeout(() => setLearnError(false), 300);
  };

  const advance = (fromQueue: TrainingCard[] = queue, fromIndex: number = index) => {
    clearAuto();
    const next = fromIndex + 1;
    if (next >= fromQueue.length) {
      setIndex(next);
      setFeedback(null);
      setTyped("");
      // Finishing a lesson's drill unlocks the next lesson.
      if (sessionLesson !== null) {
        saveTraining((prev) =>
          prev.lesson > sessionLesson
            ? prev
            : {
                ...prev,
                lesson: Math.min(TRAINING_LESSONS.length, sessionLesson + 1),
              }
        );
      }
      setPhase("summary");
      audioManager.playSuccess();
      return;
    }
    setIndex(next);
    setTyped("");
    setFeedback(null);
    setPhase("question");
  };

  const finishAnswer = (card: TrainingCard, correct: boolean) => {
    updateCards((cards) => applyTrainingAnswer(cards, card.id, correct));
    setAnswers((a) => a + 1);

    if (correct) {
      setCorrectAnswers((c) => c + 1);
      setStreak((s) => {
        const next = s + 1;
        setBestStreak((b) => Math.max(b, next));
        return next;
      });
      setDone((d) => d + 1);
      setFeedback({ result: "correct", card });
      setPhase("reveal");
      audioManager.playCorrect();
      clearAuto();
      const snapshotQueue = queue;
      const snapshotIndex = index;
      autoRef.current = setTimeout(() => advance(snapshotQueue, snapshotIndex), 1100);
      return;
    }

    setStreak(0);
    setMissed((m) => (m.includes(card.id) ? m : [...m, card.id]));
    setFeedback({ result: "wrong", card });
    setPhase("reveal");
    audioManager.playError();
    // Spaced retry: bring the missed card back a few questions later.
    setQueue((q) => {
      const at = Math.min(index + 1 + 3, q.length);
      const copy = [...q];
      copy.splice(at, 0, card);
      return copy;
    });
  };

  const handleDirection = (dir: Direction) => {
    if (phase !== "question" || !currentCard) return;
    const candidate = typed + dir;
    if (isCompleteCode(currentCard, candidate)) {
      setTyped(candidate);
      audioManager.playHit();
      finishAnswer(currentCard, true);
      return;
    }
    if (isCodePrefix(currentCard, candidate)) {
      setTyped(candidate);
      audioManager.playHit();
      return;
    }
    finishAnswer(currentCard, false);
  };

  const handleReveal = () => {
    if (phase !== "question" || !currentCard) return;
    finishAnswer(currentCard, false);
  };

  // Keep the freshest handlers for the window key listener and timers.
  const advanceLearnRef = useRef<() => void>(() => {});
  const handlersRef = useRef({
    handleDirection,
    handleLearnDirection,
    handleReveal,
    advance,
    advanceLearn,
    phase,
    feedback,
    learnLocked,
  });
  advanceLearnRef.current = advanceLearn;
  handlersRef.current = {
    handleDirection,
    handleLearnDirection,
    handleReveal,
    advance,
    advanceLearn,
    phase,
    feedback,
    learnLocked,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const isSpace = e.code === "Space" || e.key === " " || e.key === "Spacebar";
      const isEnter = e.code === "Enter" || e.code === "NumpadEnter" || e.key === "Enter";
      const h = handlersRef.current;

      if (h.phase === "learn") {
        if (isSpace || isEnter) {
          if (h.learnLocked) {
            e.preventDefault();
            h.advanceLearn();
          }
          return;
        }
        const dir = directionFromKeyboardEvent(e, inputMethod);
        if (dir) {
          e.preventDefault();
          h.handleLearnDirection(dir);
        }
        return;
      }

      if (h.phase === "question") {
        if (isSpace) {
          e.preventDefault();
          h.handleReveal();
          return;
        }
        const dir = directionFromKeyboardEvent(e, inputMethod);
        if (dir) {
          e.preventDefault();
          h.handleDirection(dir);
        }
      } else if (h.phase === "reveal" && h.feedback?.result === "wrong") {
        if (isSpace || isEnter) {
          e.preventDefault();
          h.advance();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inputMethod]);

  const handleResetProgress = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setConfirmReset(false);
    resetTrainingState();
    setTraining({ lesson: 0, cards: {} });
  };

  const inputHint =
    inputMethod === "arrows" ? "ARROWS" : `${inputMethod.toUpperCase()} OR ARROWS`;
  const learnedPct = Math.round((stats.learned / Math.max(1, stats.total)) * 100);
  const lessonPct = Math.round((training.lesson / Math.max(1, TRAINING_LESSONS.length)) * 100);

  return (
    <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
      <div className="w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden">
        <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />

        <div className="w-full h-full z-10 relative flex flex-col overflow-hidden">
          {/* ============ START / MENU ============ */}
          {phase === "start" && (
            <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-5 md:py-8">
              <Link
                to="/game"
                className="self-start flex items-center gap-1 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors mb-4"
              >
                <ArrowLeft size={14} /> Main Menu
              </Link>

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-2xl flex flex-col items-center text-center pb-4"
              >
                <div className="w-14 h-14 md:w-16 md:h-16 bg-purple-500/20 border border-purple-500/50 rounded-lg flex items-center justify-center mb-3">
                  <Brain className="w-7 h-7 md:w-8 md:h-8 text-purple-300" />
                </div>
                <h1 className="text-3xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-purple-300 drop-shadow-[0_0_25px_rgba(168,85,247,0.45)]">
                  Memory Training
                </h1>
                <p className="mt-2 text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/40 max-w-md leading-relaxed">
                  Learn every stratagem step by step · 5 new icons per lesson
                </p>

                {/* Progress summary */}
                <div className="w-full mt-5 md:mt-7 bg-white/[0.04] border border-purple-400/25 p-3.5 md:p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-purple-300">
                      {allLessonsDone
                        ? `All ${TRAINING_LESSONS.length} lessons complete`
                        : `Lesson ${training.lesson + 1} of ${TRAINING_LESSONS.length}`}
                    </span>
                    <span className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/40 tabular-nums">
                      {stats.learned} / {stats.total} icons learned
                    </span>
                  </div>
                  <div className="w-full h-1.5 md:h-2 bg-black/60 border border-white/10 overflow-hidden">
                    <div
                      className="h-full bg-purple-400 shadow-[0_0_12px_rgba(192,132,252,0.7)] transition-all duration-500"
                      style={{ width: `${learnedPct}%` }}
                    />
                  </div>
                  <div className="w-full h-1 bg-black/60 overflow-hidden">
                    <div
                      className="h-full bg-yellow-400/70 transition-all duration-500"
                      style={{ width: `${lessonPct}%` }}
                    />
                  </div>

                  {currentLesson ? (
                    <div className="flex flex-col items-center gap-2 pt-1">
                      <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-white/35">
                        Up next · {currentLesson.title}
                      </span>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {currentLesson.cards.map((card) => (
                          <div
                            key={card.id}
                            title={card.label}
                            className="flex items-center gap-2 bg-black/40 border border-white/10 pl-1.5 pr-2.5 py-1.5"
                          >
                            <div className="w-7 h-7 md:w-8 md:h-8 border border-white/10 bg-black/40 overflow-hidden shrink-0">
                              <StratagemIcon
                                url={card.iconUrl}
                                category={card.category}
                                className="w-full h-full"
                              />
                            </div>
                            <span className="text-[7px] md:text-[9px] font-black uppercase tracking-wider text-white/70 max-w-[110px] md:max-w-[140px] truncate">
                              {card.variants.length > 1
                                ? card.variants.map((v) => v.name).join(" / ")
                                : card.variants[0].name}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 max-w-lg">
                        <span className="bg-purple-500/15 border border-purple-400/40 text-purple-200 px-2 py-0.5 text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase">
                          {currentLesson.category} pattern
                        </span>
                        <span className="text-[7px] md:text-[9px] font-bold tracking-wider uppercase text-white/45">
                          {CATEGORY_PATTERNS[currentLesson.category].rule}{" "}
                          <span className="text-white/25">
                            {CATEGORY_PATTERNS[currentLesson.category].note}
                          </span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[9px] md:text-[11px] font-bold tracking-widest uppercase text-emerald-400/80 pt-1">
                      Every icon learned — keep them fresh with review drills.
                    </p>
                  )}
                </div>

                {/* Learned / mastery stats */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 w-full mt-3">
                  <div className="bg-white/5 border border-purple-400/30 p-2.5 md:p-3 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-purple-300/70">
                      Mastered
                    </span>
                    <span className="text-lg md:text-2xl font-black italic text-purple-300 tabular-nums">
                      {stats.mastered}
                      <span className="text-[10px] md:text-sm text-white/30"> / {stats.total}</span>
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-2.5 md:p-3 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      Learning
                    </span>
                    <span className="text-lg md:text-2xl font-black italic text-yellow-400 tabular-nums">
                      {stats.learning}
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-2.5 md:p-3 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      Due now
                    </span>
                    <span className="text-lg md:text-2xl font-black italic text-cyan-300 tabular-nums">
                      {stats.dueNow}
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-2.5 md:p-3 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      New
                    </span>
                    <span className="text-lg md:text-2xl font-black italic text-white tabular-nums">
                      {stats.unseen}
                    </span>
                  </div>
                </div>

                {/* Learning-science strategies */}
                <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3 mt-5 md:mt-6">
                  <StrategyTip step="1" icon={<Repeat size={16} />} title="Learn">
                    Five new icons per lesson: see the code, then type it once while it's visible.
                  </StrategyTip>
                  <StrategyTip step="2" icon={<Eye size={16} />} title="Recall">
                    The drill hides the arrows. Missed cards return a few questions later.
                  </StrategyTip>
                  <StrategyTip step="3" icon={<Layers size={16} />} title="Review">
                    Earlier icons mix into every drill, spaced out so they stay fresh.
                  </StrategyTip>
                </div>

                {/* Category pattern guide */}
                <details
                  open
                  className="w-full mt-5 md:mt-6 text-left bg-white/[0.03] border border-white/10"
                >
                  <summary className="cursor-pointer select-none px-3.5 py-2.5 text-[9px] md:text-[11px] font-black tracking-[0.25em] uppercase text-white/50 hover:text-yellow-400 transition-colors">
                    Category patterns — the family clues
                  </summary>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 md:gap-2 px-3.5 pb-3.5">
                    {CATEGORY_ORDER.map((category) => (
                      <div
                        key={category}
                        className="flex items-start gap-2 bg-black/30 border border-white/5 px-2.5 py-2"
                      >
                        <span className="text-[8px] md:text-[10px] font-black tracking-[0.15em] uppercase text-yellow-400 w-[72px] md:w-[88px] shrink-0">
                          {category}
                        </span>
                        <span className="text-[8px] md:text-[10px] font-bold tracking-wider uppercase text-white/55 leading-relaxed">
                          {CATEGORY_PATTERNS[category].rule}{" "}
                          <span className="text-white/30">
                            {CATEGORY_PATTERNS[category].note}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </details>

                <button
                  type="button"
                  onClick={() => (currentLesson ? startLesson(training.lesson) : startReview())}
                  disabled={!currentLesson && stats.learned === 0}
                  className="mt-5 md:mt-6 w-full max-w-sm bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
                >
                  <Brain size={18} />{" "}
                  {currentLesson ? `Start Lesson ${training.lesson + 1}` : "Review Drill"}
                </button>
                {currentLesson && (
                  <p className="mt-2 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30">
                    Study first, then practice
                    {training.lesson > 0 ? " · earlier icons are mixed in as review" : ""}
                  </p>
                )}

                {currentLesson && stats.learned > 0 && (
                  <button
                    type="button"
                    onClick={startReview}
                    className="mt-3 w-full max-w-sm border border-white/20 text-white/60 py-3 font-black text-[10px] md:text-xs tracking-[0.2em] uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
                  >
                    <RotateCcw size={14} /> Review Drills · {stats.learned} learned
                  </button>
                )}

                {(stats.learned > 0 || training.lesson > 0) && (
                  <button
                    type="button"
                    onClick={handleResetProgress}
                    className={`mt-4 text-[9px] md:text-[10px] font-black tracking-widest uppercase underline underline-offset-4 transition-colors ${
                      confirmReset ? "text-red-400" : "text-white/25 hover:text-red-400"
                    }`}
                  >
                    {confirmReset ? "Click again to erase all progress" : "Reset progress"}
                  </button>
                )}
              </motion.div>
            </div>
          )}

          {/* ============ LEARN (study new icons) ============ */}
          {phase === "learn" && currentLearnCard && (
            <div className="w-full h-full flex flex-col overflow-hidden">
              <div className="shrink-0 w-full px-3 md:px-6 pt-3 md:pt-5 flex flex-col items-center gap-2">
                <div className="w-full max-w-3xl flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={goMenu}
                    className="flex items-center gap-1 text-[9px] md:text-[11px] font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
                  >
                    <ArrowLeft size={14} /> Training Menu
                  </button>
                  <div className="flex items-center gap-3 md:gap-5 text-[8px] md:text-[11px] font-black uppercase tracking-widest">
                    <span className="text-white/40">
                      Lesson {sessionLesson !== null ? sessionLesson + 1 : 1}
                    </span>
                    <span className="text-purple-300 tabular-nums">
                      Learn {learnIndex + 1}/{learnCards.length}
                    </span>
                  </div>
                </div>
                <div className="w-full max-w-md h-1.5 bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-purple-400 shadow-[0_0_10px_rgba(192,132,252,0.7)] transition-all duration-300"
                    style={{
                      width: `${Math.round(((learnIndex + 1) / Math.max(1, learnCards.length)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center w-full relative overflow-hidden min-h-0">
                <motion.div
                  key={`learn-${currentLearnCard.id}-${learnIndex}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="flex flex-col items-center gap-4 md:gap-5 w-full max-w-2xl px-4 text-center"
                >
                  <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-purple-300/70">
                    New stratagem · Memorize this
                  </span>

                  <div className="w-32 h-32 md:w-44 md:h-44 border-2 md:border-[4px] p-1.5 md:p-2 bg-black/40 border-yellow-400 shadow-[0_0_30px_rgba(250,204,21,0.3)] relative overflow-hidden shrink-0">
                    <StratagemIcon
                      url={currentLearnCard.iconUrl}
                      category={currentLearnCard.category}
                      className="w-full h-full"
                    />
                  </div>

                  {currentLearnCard.variants.length > 1 ? (
                    <div className="flex flex-col items-center gap-2 w-full">
                      <span className="text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-white/35">
                        These share one icon
                      </span>
                      {currentLearnCard.variants.map((variant) => (
                        <div
                          key={variant.name}
                          className="flex items-center justify-center gap-2 md:gap-3 flex-wrap"
                        >
                          <span className="text-sm md:text-xl font-black uppercase tracking-wider text-yellow-400">
                            {variant.name}
                          </span>
                          <div className="flex items-center gap-0.5 md:gap-1">
                            {variant.sequence.map((dir, i) => (
                              <ArrowGlyph key={i} dir={dir} small />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2.5">
                      <h2 className="text-lg md:text-3xl font-black italic uppercase tracking-wide text-yellow-400 leading-none">
                        {currentLearnCard.variants[0].name}
                      </h2>
                      <div className="flex items-center gap-1.5 md:gap-3">
                        {currentLearnCard.variants[0].sequence.map((dir, i) => (
                          <ArrowGlyph key={i} dir={dir} />
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col items-center gap-1 max-w-lg">
                    <div className="flex items-center gap-2">
                      <span className="bg-white/5 border border-white/15 px-2 py-0.5 text-[8px] md:text-[10px] font-black tracking-[0.2em] uppercase text-white/60">
                        {currentLearnCard.category}
                      </span>
                      <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-white/30">
                        Category clue
                      </span>
                    </div>
                    <p className="text-[9px] md:text-xs font-bold tracking-widest uppercase text-purple-200/80 leading-relaxed">
                      {CATEGORY_PATTERNS[currentLearnCard.category].rule}{" "}
                      <span className="text-white/35">
                        {CATEGORY_PATTERNS[currentLearnCard.category].note}
                      </span>
                    </p>
                  </div>

                  <p className="text-[8px] md:text-[11px] font-bold tracking-[0.2em] uppercase text-white/35 leading-relaxed">
                    Picture the icon → say the name → type the arrows once
                  </p>

                  {/* Cued copy practice: type the visible code once to lock it in */}
                  <div className="flex flex-col items-center gap-2 w-full">
                    <span
                      className={`text-[9px] md:text-xs font-black tracking-[0.25em] uppercase ${
                        learnLocked ? "text-emerald-400" : "text-purple-300/80"
                      }`}
                    >
                      {learnLocked ? "Code locked in" : "Type the code once to lock it in"}
                    </span>
                    <div
                      className={`min-h-[38px] md:min-h-[48px] flex flex-wrap items-center justify-center gap-1.5 md:gap-2.5 px-3 ${
                        learnError ? "animate-shake" : ""
                      }`}
                    >
                      {learnTypedDirs.length === 0 ? (
                        <span className="text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-white/25">
                          {inputHint} · Type it
                        </span>
                      ) : (
                        learnTypedDirs.map((dir, i) => (
                          <ArrowGlyph
                            key={i}
                            dir={dir}
                            small
                            tone={learnLocked ? "green" : "yellow"}
                          />
                        ))
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={advanceLearn}
                    disabled={!learnLocked}
                    className="mt-1 bg-yellow-400 text-black px-8 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
                  >
                    {learnLocked
                      ? learnIndex + 1 < learnCards.length
                        ? "Next Icon"
                        : "Start Practice"
                      : "Type the code"}{" "}
                    <span className="opacity-50">· Space</span>
                  </button>
                </motion.div>
              </div>

              {/* Mobile touch controls */}
              <div className="md:hidden shrink-0 w-full">
                <TouchControls onInput={handleLearnDirection} />
              </div>
            </div>
          )}

          {/* ============ PRACTICE: QUESTION / REVEAL ============ */}
          {(phase === "question" || phase === "reveal") && (
            <div className="w-full h-full flex flex-col overflow-hidden">
              {/* Header */}
              <div className="shrink-0 w-full px-3 md:px-6 pt-3 md:pt-5 flex flex-col items-center gap-2">
                <div className="w-full max-w-3xl flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={goMenu}
                    className="flex items-center gap-1 text-[9px] md:text-[11px] font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
                  >
                    <ArrowLeft size={14} /> Training Menu
                  </button>
                  <div className="flex items-center gap-3 md:gap-5 text-[8px] md:text-[11px] font-black uppercase tracking-widest">
                    <span className="text-purple-300/80 hidden sm:inline">{drillLabel}</span>
                    <span className="text-white/40">
                      Cleared{" "}
                      <span className="text-yellow-400 tabular-nums">
                        {done}/{sessionTotal}
                      </span>
                    </span>
                    <span className="text-white/40">
                      Streak <span className="text-cyan-300 tabular-nums">{streak}</span>
                    </span>
                    <span className="text-white/40">
                      Accuracy <span className="text-emerald-400 tabular-nums">{accuracy}%</span>
                    </span>
                  </div>
                </div>
                <div className="w-full max-w-md h-1.5 bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-purple-400 shadow-[0_0_10px_rgba(192,132,252,0.7)] transition-all duration-300"
                    style={{
                      width: `${sessionTotal ? Math.round((done / sessionTotal) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>

              {/* Card / input */}
              <div className="flex-1 flex flex-col items-center justify-center w-full relative overflow-hidden min-h-0">
                <div className="flex flex-col items-center gap-4 md:gap-6 w-full max-w-2xl px-4">
                  {currentCard && (
                    <motion.div
                      key={`${currentCard.id}-${index}`}
                      initial={{ opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className={`w-32 h-32 md:w-44 md:h-44 border-2 md:border-[4px] p-1.5 md:p-2 bg-black/40 relative overflow-hidden flex-shrink-0 flex items-center justify-center transition-colors duration-200 ${
                        feedback?.result === "wrong"
                          ? "border-red-500 shadow-[0_0_40px_rgba(239,68,68,0.35)]"
                          : feedback?.result === "correct"
                            ? "border-emerald-400 shadow-[0_0_40px_rgba(52,211,153,0.35)]"
                            : "border-yellow-400 shadow-[0_0_30px_rgba(250,204,21,0.3)]"
                      }`}
                    >
                      <StratagemIcon
                        url={currentCard.iconUrl}
                        category={currentCard.category}
                        className="w-full h-full"
                      />
                    </motion.div>
                  )}

                  {phase === "question" && currentCard && (
                    <>
                      <p className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-white/40 text-center">
                        Enter its code from the icon
                      </p>
                      <div className="min-h-[44px] md:min-h-[56px] flex flex-wrap items-center justify-center gap-1.5 md:gap-3">
                        {typedDirs.length === 0 ? (
                          <span className="text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-white/25">
                            {inputHint} · Type the arrows
                          </span>
                        ) : (
                          typedDirs.map((dir, i) => <ArrowGlyph key={i} dir={dir} />)
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleReveal}
                        className="flex items-center gap-2 border border-white/15 text-white/40 hover:text-yellow-400 hover:border-yellow-400/40 px-4 py-2 text-[9px] md:text-[10px] font-black tracking-[0.2em] uppercase transition-colors"
                      >
                        <Eye size={13} /> Reveal answer <span className="opacity-60">· Space</span>
                      </button>
                    </>
                  )}

                  {phase === "reveal" && feedback && (
                    <motion.div
                      key={`${feedback.result}-${index}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex flex-col items-center gap-3 md:gap-4 text-center w-full max-h-[46vh] md:max-h-none overflow-y-auto no-scrollbar"
                    >
                      <span
                        className={`text-xl md:text-3xl font-black italic uppercase tracking-wider leading-none ${
                          feedback.result === "correct"
                            ? "text-emerald-400 drop-shadow-[0_0_15px_rgba(52,211,153,0.5)]"
                            : "text-red-400 drop-shadow-[0_0_15px_rgba(239,68,68,0.4)]"
                        }`}
                      >
                        {feedback.result === "correct" ? "Correct" : "Not quite"}
                      </span>

                      <div className="flex flex-col items-center gap-2.5 md:gap-3 w-full">
                        {feedback.card.variants.map((variant) => (
                          <div key={variant.name} className="flex flex-col items-center gap-1">
                            <span className="text-[11px] md:text-base font-black uppercase tracking-widest text-yellow-400">
                              {variant.name}
                            </span>
                            <div className="flex items-center gap-1 md:gap-2">
                              {variant.sequence.map((dir, i) => (
                                <ArrowGlyph key={i} dir={dir} small />
                              ))}
                            </div>
                          </div>
                        ))}
                        {feedback.card.variants.length > 1 && (
                          <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30">
                            These share one icon in the roster
                          </p>
                        )}
                      </div>

                      {feedback.result === "wrong" ? (
                        <>
                          <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30">
                            This card will come back later in the drill
                          </p>
                          <button
                            type="button"
                            onClick={() => advance()}
                            className="bg-yellow-400 text-black px-8 py-2.5 md:py-3 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center gap-2"
                          >
                            <Check size={16} /> Next <span className="opacity-50">· Space</span>
                          </button>
                        </>
                      ) : (
                        <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-emerald-400/50">
                          Next card...
                        </p>
                      )}
                    </motion.div>
                  )}
                </div>
              </div>

              {/* Mobile touch controls */}
              <div className="md:hidden shrink-0 w-full">
                <TouchControls onInput={handleDirection} />
              </div>
            </div>
          )}

          {/* ============ SUMMARY ============ */}
          {phase === "summary" && (
            <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-6 md:py-10">
              <div className="w-full max-w-2xl flex flex-col items-center gap-4 md:gap-5 text-center my-auto">
                <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-purple-300/80">
                  {sessionLesson !== null
                    ? `Lesson ${sessionLesson + 1} of ${TRAINING_LESSONS.length} · ${
                        TRAINING_LESSONS[sessionLesson]?.title ?? ""
                      }`
                    : "Memory Training"}
                </span>
                <h1 className="text-4xl md:text-6xl font-black italic tracking-tighter uppercase text-yellow-400 text-glow-yellow leading-none">
                  {sessionLesson !== null ? "Lesson Complete" : "Review Complete"}
                </h1>

                <div className="grid grid-cols-3 gap-2 md:gap-4 w-full max-w-lg">
                  <div className="bg-white/5 border border-white/10 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      Accuracy
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-emerald-400 tabular-nums">
                      {accuracy}%
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      Best streak
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-cyan-300 tabular-nums">
                      {bestStreak}
                    </span>
                  </div>
                  <div className="bg-white/5 border border-purple-400/30 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-purple-300/70">
                      Mastered
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-purple-300 tabular-nums">
                      {stats.mastered}
                      <span className="text-xs md:text-base text-white/30"> / {stats.total}</span>
                    </span>
                  </div>
                </div>

                {stats.mastered > masteredAtStart && (
                  <p className="text-[10px] md:text-xs font-black tracking-[0.2em] uppercase text-purple-300">
                    +{stats.mastered - masteredAtStart} newly mastered this drill
                  </p>
                )}

                {sessionLesson !== null && learnCards.length > 0 && (
                  <div className="w-full">
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-purple-300/60">
                        You learned
                      </span>
                      <div className="flex-1 h-px bg-white/10" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {learnCards.map((card) => (
                        <CardAnswerRows key={card.id} card={card} tone="learned" />
                      ))}
                    </div>
                  </div>
                )}

                {missedCards.length > 0 ? (
                  <div className="w-full">
                    <div className="flex items-center gap-2 mb-2.5">
                      <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-white/35">
                        Review these next
                      </span>
                      <div className="flex-1 h-px bg-white/10" />
                    </div>
                    <div className="flex flex-col gap-2">
                      {missedCards.map((card) => (
                        <CardAnswerRows key={card.id} card={card} />
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-emerald-400 text-[10px] md:text-sm font-black uppercase tracking-[0.2em]">
                    Flawless — every card cleared first try
                  </p>
                )}

                <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-1">
                  {allLessonsDone ? (
                    <button
                      type="button"
                      onClick={startReview}
                      className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
                    >
                      <RotateCcw size={16} /> Review Drill
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startLesson(training.lesson)}
                      className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
                    >
                      Next Lesson <span className="opacity-50">· {training.lesson + 1}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={goMenu}
                    className="flex-1 border border-white/20 text-white/60 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
                  >
                    <ArrowLeft size={16} /> Training Menu
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MemoryTraining;
