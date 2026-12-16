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
  Shuffle,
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
  buildTrainingQueue,
  DIRECTION_ARROW,
  getMemoryStats,
  isCodePrefix,
  isCompleteCode,
  loadMemoryProgress,
  MemoryProgress,
  resetMemoryProgress,
  TRAINING_CARD_BY_ID,
  TrainingCard,
} from "@/lib/memoryTraining";

type Phase = "start" | "question" | "reveal" | "summary";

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

const ArrowGlyph: React.FC<{ dir: Direction; lit?: boolean; small?: boolean }> = ({
  dir,
  lit = true,
  small = false,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={`shrink-0 transition-colors duration-100 ${ROTATION[dir]} ${
      small ? "w-6 h-6 md:w-8 md:h-8" : "w-9 h-9 md:w-12 md:h-12"
    } ${
      lit
        ? "text-yellow-400 drop-shadow-[0_0_10px_rgba(250,204,21,0.9)]"
        : "text-[#222222]"
    }`}
  >
    <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
  </svg>
);

const StrategyTip: React.FC<{
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}> = ({ icon, title, children }) => (
  <div className="flex items-start gap-3 bg-white/5 border border-white/10 p-3 md:p-4 text-left">
    <div className="w-8 h-8 md:w-9 md:h-9 shrink-0 border border-purple-400/40 bg-purple-500/10 text-purple-300 flex items-center justify-center">
      {icon}
    </div>
    <div className="min-w-0">
      <p className="text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-purple-200/90">
        {title}
      </p>
      <p className="mt-0.5 text-[9px] md:text-[11px] font-bold tracking-wider uppercase text-white/40 leading-relaxed">
        {children}
      </p>
    </div>
  </div>
);

const MemoryTraining = () => {
  const { user } = useAuth();
  const [inputMethod, setInputMethod] = useState<InputMethod>("wasd");
  useMenuMusic(true);

  const [progress, setProgress] = useState<MemoryProgress>(() => loadMemoryProgress());
  const stats = getMemoryStats(progress);

  const [phase, setPhase] = useState<Phase>("start");
  const [queue, setQueue] = useState<TrainingCard[]>([]);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);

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
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAuto = () => {
    if (autoRef.current) {
      clearTimeout(autoRef.current);
      autoRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (autoRef.current) clearTimeout(autoRef.current);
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
  const typedDirs = typed.split("") as Direction[];
  const accuracy = answers > 0 ? Math.round((correctAnswers / answers) * 100) : 0;
  const missedCards = missed
    .map((id) => TRAINING_CARD_BY_ID[id])
    .filter((card): card is TrainingCard => Boolean(card));

  const startSession = () => {
    clearAuto();
    const nextQueue = buildTrainingQueue(progress);
    if (nextQueue.length === 0) return;
    setQueue(nextQueue);
    setSessionTotal(nextQueue.length);
    setIndex(0);
    setTyped("");
    setFeedback(null);
    setDone(0);
    setAnswers(0);
    setCorrectAnswers(0);
    setStreak(0);
    setBestStreak(0);
    setMissed([]);
    setMasteredAtStart(stats.mastered);
    setConfirmReset(false);
    setPhase("question");
  };

  const goMenu = () => {
    clearAuto();
    setPhase("start");
    setFeedback(null);
    setTyped("");
    setQueue([]);
  };

  const advance = (fromQueue: TrainingCard[] = queue, fromIndex: number = index) => {
    clearAuto();
    const next = fromIndex + 1;
    if (next >= fromQueue.length) {
      setIndex(next);
      setFeedback(null);
      setTyped("");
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
    setProgress((prev) => applyTrainingAnswer(prev, card.id, correct));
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

  // Keep the freshest handlers for the window key listener.
  const handlersRef = useRef({ handleDirection, handleReveal, advance, phase, feedback });
  handlersRef.current = { handleDirection, handleReveal, advance, phase, feedback };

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
    resetMemoryProgress();
    setProgress({});
  };

  const inputHint =
    inputMethod === "arrows"
      ? "ARROWS"
      : `${inputMethod.toUpperCase()} OR ARROWS`;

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
                  Learn every stratagem from its icon alone · 10 cards per drill
                </p>

                {/* Mastery stats */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 w-full mt-5 md:mt-8">
                  <div className="bg-white/5 border border-purple-400/30 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-purple-300/70">
                      Mastered
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-purple-300 tabular-nums">
                      {stats.mastered}
                      <span className="text-xs md:text-base text-white/30"> / {stats.total}</span>
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      Learning
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-yellow-400 tabular-nums">
                      {stats.learning}
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      Due now
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-cyan-300 tabular-nums">
                      {stats.dueNow}
                    </span>
                  </div>
                  <div className="bg-white/5 border border-white/10 p-3 md:p-4 flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                      New
                    </span>
                    <span className="text-xl md:text-3xl font-black italic text-white tabular-nums">
                      {stats.unseen}
                    </span>
                  </div>
                </div>

                {/* Mastery bar */}
                <div className="w-full mt-3 h-1.5 md:h-2 bg-black/60 border border-white/10 overflow-hidden">
                  <div
                    className="h-full bg-purple-400 shadow-[0_0_12px_rgba(192,132,252,0.7)] transition-all duration-500"
                    style={{ width: `${Math.round((stats.mastered / Math.max(1, stats.total)) * 100)}%` }}
                  />
                </div>

                {/* Learning-science strategies */}
                <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3 mt-5 md:mt-6">
                  <StrategyTip icon={<Repeat size={16} />} title="Active recall">
                    The arrows are hidden. Seeing the icon and producing its code is what makes it stick.
                  </StrategyTip>
                  <StrategyTip icon={<Layers size={16} />} title="Spaced repetition">
                    Missed cards come back sooner; mastered cards rest for days so review time goes where it matters.
                  </StrategyTip>
                  <StrategyTip icon={<Shuffle size={16} />} title="Interleaving">
                    Categories are mixed in every drill, so the icon itself becomes the cue.
                  </StrategyTip>
                </div>

                <button
                  type="button"
                  onClick={startSession}
                  disabled={stats.total === 0}
                  className="mt-5 md:mt-7 w-full max-w-xs bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
                >
                  <Brain size={18} /> Start Training
                </button>

                {stats.mastered + stats.learning > 0 && (
                  <button
                    type="button"
                    onClick={handleResetProgress}
                    className={`mt-4 text-[9px] md:text-[10px] font-black tracking-widest uppercase underline underline-offset-4 transition-colors ${
                      confirmReset
                        ? "text-red-400"
                        : "text-white/25 hover:text-red-400"
                    }`}
                  >
                    {confirmReset ? "Click again to erase all progress" : "Reset progress"}
                  </button>
                )}
              </motion.div>
            </div>
          )}

          {/* ============ QUESTION / REVEAL ============ */}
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
                    style={{ width: `${sessionTotal ? Math.round((done / sessionTotal) * 100) : 0}%` }}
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

          {/* ============ SESSION SUMMARY ============ */}
          {phase === "summary" && (
            <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-6 md:py-10">
              <div className="w-full max-w-2xl flex flex-col items-center gap-4 md:gap-6 text-center my-auto">
                <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-purple-300/80">
                  Memory Training
                </span>
                <h1 className="text-4xl md:text-6xl font-black italic tracking-tighter uppercase text-yellow-400 text-glow-yellow leading-none">
                  Drill Complete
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
                        <div
                          key={card.id}
                          className="flex items-center gap-3 bg-white/[0.04] border border-white/10 px-3 py-2 text-left"
                        >
                          <div className="w-9 h-9 md:w-10 md:h-10 border border-white/10 bg-black/40 p-0.5 shrink-0 overflow-hidden">
                            <StratagemIcon
                              url={card.iconUrl}
                              category={card.category}
                              className="w-full h-full"
                            />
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
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-emerald-400 text-[10px] md:text-sm font-black uppercase tracking-[0.2em]">
                    Flawless — every card cleared first try
                  </p>
                )}

                <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-1">
                  <button
                    type="button"
                    onClick={startSession}
                    className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
                  >
                    <RotateCcw size={16} /> New Drill
                  </button>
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
