"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  RotateCcw,
  Share2,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { Direction } from "@/data/stratagems";
import { directionFromKeyboardEvent, InputMethod, isInputMethod } from "@/lib/keybinds";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import { useDailyExtraction } from "@/hooks/useDailyExtraction";
import StratagemIcon from "@/components/StratagemIcon";
import TouchControls from "@/components/TouchControls";
import {
  DailyScoreRow,
  fetchDailyLeaderboard,
  formatDailyTime,
  formatDayKey,
  isDailySetupError,
  submitDailyTime,
  utcDayKey,
} from "@/lib/dailyExtraction";
import { appUrl, shareOrCopy } from "@/lib/share";

const ROTATION: Record<Direction, string> = {
  U: "rotate-0",
  D: "rotate-180",
  L: "-rotate-90",
  R: "rotate-90",
};

const RuleBox: React.FC<{ value: string; label: string }> = ({ value, label }) => (
  <div className="flex flex-col items-center bg-white/5 border border-white/10 px-3 py-3">
    <span className="text-sm md:text-xl font-black italic text-orange-300 uppercase leading-none">
      {value}
    </span>
    <span className="mt-1.5 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/40 leading-relaxed text-center">
      {label}
    </span>
  </div>
);

const DailyExtraction = () => {
  const { user, loading: authLoading } = useAuth();
  const [inputMethod, setInputMethod] = useState<InputMethod>("wasd");

  const [dayKey, setDayKey] = useState<string>(() => utcDayKey());
  const game = useDailyExtraction(dayKey);
  const musicOn =
    game.phase === "idle" || game.phase === "finished" || game.phase === "failed";
  useMenuMusic(musicOn);

  const [rows, setRows] = useState<DailyScoreRow[]>([]);
  const [boardLoading, setBoardLoading] = useState(true);
  const [boardError, setBoardError] = useState<"setup" | "offline" | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<"new-best" | "kept-best" | "guest" | null>(null);
  const [saveError, setSaveError] = useState<"setup" | "offline" | null>(null);
  const rowsRef = useRef<DailyScoreRow[]>([]);
  rowsRef.current = rows;
  const submitKeyRef = useRef<string | null>(null);

  // Keep the date fresh if the page stays open across UTC midnight.
  useEffect(() => {
    const id = setInterval(() => setDayKey(utcDayKey()), 30000);
    return () => clearInterval(id);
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

  const loadLeaderboard = useCallback(async (day: string) => {
    setBoardLoading(true);
    try {
      const data = await fetchDailyLeaderboard(day, 50);
      setRows(data);
      setBoardError(null);
    } catch (err) {
      console.debug("Daily leaderboard load failed:", err);
      setBoardError(isDailySetupError(err) ? "setup" : "offline");
    } finally {
      setBoardLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaderboard(dayKey);
    setSaved(null);
    setSaveError(null);
    submitKeyRef.current = null;
  }, [dayKey, loadLeaderboard]);

  // When a run finishes, submit the time (signed in) and refresh the board.
  useEffect(() => {
    if (game.phase !== "finished" || game.resultMs <= 0) return;
    const key = `${dayKey}:${game.resultMs}`;
    if (submitKeyRef.current === key) return;
    submitKeyRef.current = key;

    let cancelled = false;
    const run = async () => {
      if (!user) {
        if (!cancelled) {
          setSaved("guest");
          setSaveError(null);
        }
        await loadLeaderboard(dayKey);
        return;
      }

      const previousBest =
        rowsRef.current.find((row) => row.user_id === user.id)?.time_ms ?? null;
      setSaving(true);
      setSaveError(null);
      try {
        await submitDailyTime(dayKey, game.resultMs);
        if (!cancelled) {
          setSaved(
            previousBest === null || game.resultMs < previousBest ? "new-best" : "kept-best"
          );
        }
      } catch (err) {
        console.debug("Daily submit failed:", err);
        if (!cancelled) {
          setSaved(null);
          setSaveError(isDailySetupError(err) ? "setup" : "offline");
        }
      } finally {
        if (!cancelled) setSaving(false);
      }
      if (!cancelled) await loadLeaderboard(dayKey);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [game.phase, game.resultMs, dayKey, user, loadLeaderboard]);

  // Keyboard input while the challenge is running.
  const inputMethodRef = useRef<InputMethod>(inputMethod);
  inputMethodRef.current = inputMethod;
  const phaseRef = useRef(game.phase);
  phaseRef.current = game.phase;
  const handleInputRef = useRef(game.handleInput);
  handleInputRef.current = game.handleInput;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== "playing") return;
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
      const dir = directionFromKeyboardEvent(e, inputMethodRef.current);
      if (!dir) return;
      e.preventDefault();
      handleInputRef.current(dir);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const myRowIndex = user ? rows.findIndex((row) => row.user_id === user.id) : -1;

  const handleShare = async () => {
    const text = `I cleared today's Stratagem Hero 2 Daily Extraction in ${formatDailyTime(
      game.resultMs
    )} — beat my time:`;
    const res = await shareOrCopy({
      title: "Stratagem Hero 2 — Daily Extraction",
      text,
      url: `${appUrl()}#/daily`,
    });
    if (res === "copied") toast.success("RESULT COPIED — SHARE IT ANYWHERE");
    else if (res === "failed") toast.error("COULD NOT SHARE");
  };

  const currentStrat = game.queue[game.stepIndex] ?? null;
  const lowTime = game.timeLeft <= 6;

  const leaderboard = (
    <div className="w-full max-w-2xl mt-6">
      <div className="flex items-center gap-2 mb-2.5">
        <Trophy size={13} className="text-yellow-400/80" />
        <span className="text-[9px] md:text-[11px] font-black tracking-[0.25em] uppercase text-white/50">
          Today's leaderboard
        </span>
        <div className="flex-1 h-px bg-white/10" />
        <span className="text-[8px] md:text-[10px] font-black uppercase tracking-[0.2em] text-white/25">
          {formatDayKey(dayKey)} UTC
        </span>
      </div>

      {boardLoading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-cyan-300">
          <Loader2 size={16} className="animate-spin" />
          <span className="text-[10px] font-black uppercase tracking-widest">Loading...</span>
        </div>
      ) : boardError === "setup" ? (
        <div className="border border-yellow-400/20 bg-yellow-400/[0.04] p-5 text-center text-[10px] md:text-xs font-black tracking-widest uppercase text-yellow-400/80">
          Daily leaderboard not set up yet — run DAILY_EXTRACTION_SETUP.md
        </div>
      ) : boardError ? (
        <div className="border border-red-500/20 bg-red-500/5 p-5 text-center text-[10px] md:text-xs font-black tracking-widest uppercase text-red-400">
          Could not load today's leaderboard
        </div>
      ) : rows.length === 0 ? (
        <div className="border border-white/10 bg-white/[0.02] p-5 text-center text-[10px] md:text-xs font-bold tracking-widest uppercase text-white/40">
          No extractions logged today — be the first
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {rows.map((row, idx) => {
            const isMe = Boolean(user && row.user_id === user.id);
            return (
              <div
                key={row.user_id}
                className={`flex items-center justify-between px-3 py-2.5 border-l-2 ${
                  isMe
                    ? "bg-cyan-400/10 border-cyan-400"
                    : idx === 0
                      ? "bg-yellow-400/10 border-yellow-400"
                      : "bg-white/[0.04] border-white/10"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-black italic text-xs md:text-sm text-white/40 w-7">
                    #{idx + 1}
                  </span>
                  <Link
                    to={`/u/${encodeURIComponent(row.username)}`}
                    className={`font-black tracking-widest uppercase truncate hover:text-yellow-400 transition-colors ${
                      idx === 0 ? "text-yellow-400 text-sm md:text-base" : "text-white text-xs md:text-sm"
                    }`}
                  >
                    {row.username}
                  </Link>
                  {isMe && (
                    <span className="text-[7px] md:text-[9px] bg-cyan-400/15 text-cyan-300 border border-cyan-400/30 px-1.5 py-0.5 font-black uppercase">
                      You
                    </span>
                  )}
                </div>
                <span className="font-black italic text-sm md:text-xl text-yellow-400 tabular-nums whitespace-nowrap">
                  {formatDailyTime(row.time_ms)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
      <div className="w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden">
        <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />

        <div className="w-full h-full z-10 relative flex flex-col overflow-hidden">
          {/* ============ PLAYING / COUNTDOWN ============ */}
          {(game.phase === "playing" || game.phase === "countdown") && (
            <div className="w-full h-full flex flex-col overflow-hidden relative">
              <div className="shrink-0 w-full px-3 md:px-6 pt-3 md:pt-4 flex flex-col items-center gap-2">
                <div className="w-full max-w-3xl flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => game.cancel()}
                    className="flex items-center gap-1 text-[9px] md:text-[11px] font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
                  >
                    <ArrowLeft size={14} /> Quit
                  </button>
                  <div className="flex items-center gap-3 md:gap-6 text-[9px] md:text-xs font-black uppercase tracking-widest">
                    <span className="text-orange-300">
                      Stratagem{" "}
                      <span className="text-yellow-400 tabular-nums">
                        {Math.min(game.stepIndex + 1, game.steps)}/{game.steps}
                      </span>
                    </span>
                    <span
                      className={`tabular-nums text-sm md:text-xl font-black italic ${
                        lowTime ? "text-red-400 animate-pulse" : "text-white"
                      }`}
                    >
                      {game.timeLeft.toFixed(1)}s
                    </span>
                  </div>
                </div>
              </div>

              {/* Timer bar — same look as Normal mode */}
              <div className="w-full flex flex-col items-center gap-2 shrink-0 mt-1">
                <div className="w-full px-6 md:px-16">
                  <div className="relative h-2 md:h-6 bg-black/60 border md:border-[3px] border-white/20 overflow-hidden">
                    <motion.div
                      className={`absolute inset-y-0 left-0 shadow-[0_0_15px_rgba(250,204,21,0.6)] ${
                        lowTime ? "bg-red-500" : "bg-yellow-400"
                      }`}
                      style={{
                        width: `${Math.max(0, Math.min(100, (game.timeLeft / game.maxTime) * 100))}%`,
                      }}
                      transition={{ duration: 0.1 }}
                    />
                  </div>
                </div>
              </div>

              {/* Stratagem */}
              <div className="flex-1 flex flex-col items-center justify-center w-full relative overflow-hidden min-h-0">
                {currentStrat && (
                  <div className="flex flex-col items-center w-full h-full max-h-full justify-between py-1 md:py-4">
                    <div className="flex-1 flex flex-col items-center justify-center w-full gap-4 md:gap-8 min-h-0 px-4">
                      <div className="w-32 h-32 md:w-44 md:h-44 border-2 md:border-[4px] p-1.5 md:p-2 bg-black/40 relative overflow-hidden shrink-0 border-yellow-400 shadow-[0_0_30px_rgba(250,204,21,0.3)]">
                        <StratagemIcon
                          url={currentStrat.iconUrl}
                          category={currentStrat.category}
                          className="w-full h-full"
                        />
                      </div>

                      <div className="w-full py-2 md:py-4 bg-yellow-400 shrink-0">
                        <h2 className="text-[10px] md:text-3xl font-black text-center tracking-[0.1em] md:tracking-[0.2em] min-h-[1rem] md:min-h-[2.5rem] flex items-center justify-center uppercase italic text-black">
                          {currentStrat.name}
                        </h2>
                      </div>

                      <div
                        className={`flex flex-nowrap justify-center gap-1.5 md:gap-4 w-full px-4 overflow-x-auto no-scrollbar shrink-0 ${
                          game.lastInputCorrect === false ? "animate-shake" : ""
                        }`}
                      >
                        {currentStrat.sequence.map((dir, idx) => (
                          <svg
                            key={idx}
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden="true"
                            className={`w-10 h-10 md:w-16 md:h-16 shrink-0 transition-all duration-75 ${ROTATION[dir]} ${
                              idx < game.inputIndex
                                ? "text-yellow-400 drop-shadow-[0_0_15px_rgba(250,204,21,1)]"
                                : "text-[#222222]"
                            }`}
                          >
                            <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
                          </svg>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {game.phase === "countdown" && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 bg-black/85 z-40 flex flex-col items-center justify-center gap-3 md:gap-5 p-4 text-center"
                  >
                    <span className="text-[10px] md:text-sm font-black tracking-[0.3em] uppercase text-orange-300/80">
                      Pelican Extraction Inbound
                    </span>
                    <motion.span
                      key={game.countdown}
                      initial={{ scale: 1.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.25 }}
                      className="text-7xl md:text-9xl font-black italic text-yellow-400 text-glow-yellow leading-none"
                    >
                      {game.countdown}
                    </motion.span>
                    <p className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/50 max-w-xs leading-relaxed">
                      Clear 5 stratagems before the timer dies
                    </p>
                  </motion.div>
                )}
              </div>

              <div className="md:hidden shrink-0 w-full">
                <TouchControls onInput={game.handleInput} />
              </div>
            </div>
          )}

          {/* ============ MENU / RESULT ============ */}
          {game.phase !== "playing" && game.phase !== "countdown" && (
            <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-5 md:py-8">
              <div className="self-start w-full max-w-2xl flex items-center justify-between gap-3 mb-4">
                <Link
                  to="/game"
                  className="flex items-center gap-1 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
                >
                  <ArrowLeft size={14} /> Main Menu
                </Link>
                <span className="text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-white/30">
                  Daily Extraction · {formatDayKey(dayKey)} UTC
                </span>
              </div>

              {/* IDLE / INTRO */}
              {game.phase === "idle" && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="w-full max-w-2xl flex flex-col items-center text-center"
                >
                  <div className="w-14 h-14 md:w-16 md:h-16 bg-orange-500/15 border border-orange-500/40 rounded-lg flex items-center justify-center mb-3">
                    <Clock className="w-7 h-7 md:w-8 md:h-8 text-orange-300" />
                  </div>
                  <h1 className="text-3xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-orange-300 drop-shadow-[0_0_25px_rgba(251,146,60,0.45)]">
                    Daily Extraction
                  </h1>
                  <p className="mt-2 text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/40 max-w-xl leading-relaxed">
                    Pelican extraction is inbound. Today's 5 random stratagems are the same for
                    every Helldiver — clear the whole code before the clock runs out.
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3 w-full mt-5">
                    <RuleBox value="5 stratagems" label="One long extraction code · arrows shown" />
                    <RuleBox value="18s + 1.5s" label="Start timer · back for every cleared code" />
                    <RuleBox value="Timer attack" label="Drain speeds up each code — fastest time tops the board" />
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                    {game.queue.map((strat, idx) => (
                      <div
                        key={`${strat.name}-${idx}`}
                        className="flex items-center gap-2 bg-black/40 border border-white/10 pl-1.5 pr-2.5 py-1.5"
                      >
                        <div className="w-7 h-7 md:w-8 md:h-8 border border-white/10 bg-black/40 overflow-hidden shrink-0">
                          <StratagemIcon
                            url={strat.iconUrl}
                            category={strat.category}
                            className="w-full h-full"
                          />
                        </div>
                        <span className="text-[7px] md:text-[9px] font-black uppercase tracking-wider text-white/70 max-w-[110px] md:max-w-[140px] truncate">
                          {strat.name}
                        </span>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => game.start()}
                    className="mt-5 md:mt-6 w-full max-w-xs bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
                  >
                    <Clock size={18} /> Start Extraction
                  </button>
                  <p className="mt-2 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30">
                    3-2-1 countdown · unlimited attempts · only your fastest time counts
                  </p>
                  {!user && !authLoading && (
                    <p className="mt-1 text-[8px] md:text-[10px] font-black tracking-widest uppercase text-white/35">
                      Playing as guest —{" "}
                      <Link to="/login" className="text-yellow-400 underline">
                        sign in
                      </Link>{" "}
                      to post your time on the leaderboard
                    </p>
                  )}
                </motion.div>
              )}

              {/* FINISHED */}
              {game.phase === "finished" && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="w-full max-w-2xl flex flex-col items-center text-center"
                >
                  <CheckCircle2 className="w-10 h-10 md:w-14 md:h-14 text-emerald-400 mb-2" />
                  <h1 className="text-4xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-yellow-400 text-glow-yellow">
                    Extraction Secured
                  </h1>

                  <div className="grid grid-cols-2 gap-2 md:gap-4 w-full max-w-md mt-4">
                    <div className="bg-white/5 border border-yellow-400/30 p-3 md:p-4 flex flex-col items-center">
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                        Your time
                      </span>
                      <span className="text-2xl md:text-4xl font-black italic text-yellow-400 tabular-nums leading-tight">
                        {formatDailyTime(game.resultMs)}
                      </span>
                    </div>
                    <div className="bg-white/5 border border-cyan-400/30 p-3 md:p-4 flex flex-col items-center">
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                        Today's rank
                      </span>
                      <span className="text-2xl md:text-4xl font-black italic text-cyan-300 tabular-nums leading-tight">
                        {myRowIndex >= 0 ? `#${myRowIndex + 1}` : "—"}
                      </span>
                    </div>
                  </div>

                  <div className="min-h-[20px] mt-3 text-[9px] md:text-xs font-black tracking-[0.2em] uppercase">
                    {saving ? (
                      <span className="text-cyan-300 animate-pulse">Saving your time...</span>
                    ) : saved === "new-best" ? (
                      <span className="text-emerald-400">New personal best today!</span>
                    ) : saved === "kept-best" ? (
                      <span className="text-white/40">
                        Your best today is still{" "}
                        {myRowIndex >= 0 ? formatDailyTime(rows[myRowIndex].time_ms) : "faster"}
                      </span>
                    ) : saved === "guest" ? (
                      <span className="text-white/40">
                        Guest run —{" "}
                        <Link to="/login" className="text-yellow-400 underline">
                          sign in
                        </Link>{" "}
                        to post a time
                      </span>
                    ) : saveError === "setup" ? (
                      <span className="text-yellow-400/70">Leaderboard not set up yet</span>
                    ) : saveError === "offline" ? (
                      <span className="text-red-400">Could not save your time</span>
                    ) : null}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-4">
                    <button
                      type="button"
                      onClick={() => game.start()}
                      className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
                    >
                      <RotateCcw size={16} /> Try Again
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShare()}
                      className="flex-1 border border-cyan-400/40 text-cyan-300 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-cyan-400/10 transition-all flex items-center justify-center gap-2"
                    >
                      <Share2 size={16} /> Share Result
                    </button>
                  </div>
                </motion.div>
              )}

              {/* FAILED */}
              {game.phase === "failed" && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="w-full max-w-2xl flex flex-col items-center text-center"
                >
                  <AlertTriangle className="w-10 h-10 md:w-14 md:h-14 text-red-400/80 mb-2" />
                  <h1 className="text-4xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-red-400">
                    Extraction Failed
                  </h1>
                  <p className="mt-3 text-[10px] md:text-sm font-black tracking-[0.2em] uppercase text-white/50">
                    You cleared{" "}
                    <span className="text-yellow-400">
                      {game.cleared}/{game.steps}
                    </span>{" "}
                    stratagems before the timer ran out.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-5">
                    <button
                      type="button"
                      onClick={() => game.start()}
                      className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
                    >
                      <RotateCcw size={16} /> Try Again
                    </button>
                  </div>
                </motion.div>
              )}

              {leaderboard}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DailyExtraction;
