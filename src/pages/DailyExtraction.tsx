"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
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
import TouchControls from "@/components/TouchControls";
import {
  DailyAttemptRow,
  DailyScoreRow,
  fetchDailyAttempt,
  fetchDailyLeaderboard,
  formatDailyTime,
  formatDayKey,
  isAlreadyPlayedError,
  isDailySetupError,
  submitDailyMission,
  utcDayKey,
} from "@/lib/dailyExtraction";
import { appUrl, shareResultScreenshot } from "@/lib/share";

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
  const [myAttempt, setMyAttempt] = useState<DailyAttemptRow | null>(null);
  const [checkingAttempt, setCheckingAttempt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<"setup" | "offline" | null>(null);
  const submitKeyRef = useRef<string | null>(null);
  const resultShotRef = useRef<HTMLDivElement>(null);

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
    submitKeyRef.current = null;
    setSubmitError(null);
  }, [dayKey, loadLeaderboard]);

  // Load today's attempt so a player can never play twice the same day.
  useEffect(() => {
    let cancelled = false;
    setMyAttempt(null);
    setSubmitError(null);
    submitKeyRef.current = null;
    if (!user) {
      setCheckingAttempt(false);
      return;
    }
    setCheckingAttempt(true);
    fetchDailyAttempt(user.id, dayKey)
      .then((row) => {
        if (!cancelled) setMyAttempt(row);
      })
      .catch((err) => {
        console.debug("Daily attempt load failed:", err);
        if (!cancelled) setMyAttempt(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingAttempt(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dayKey, user]);

  const persistAttempt = async (
    cleared: boolean,
    timeMs: number,
    arrows: number,
    points: number,
    errors: number,
    roundsCleared: number
  ) => {
    if (!user) return;
    const key = `${dayKey}:${cleared}:${timeMs}:${arrows}:${points}:${errors}:${roundsCleared}`;
    if (submitKeyRef.current === key) return;
    submitKeyRef.current = key;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const row = await submitDailyMission(
        dayKey,
        cleared,
        timeMs,
        arrows,
        points,
        errors,
        roundsCleared
      );
      if (row) setMyAttempt(row);
      else setMyAttempt(await fetchDailyAttempt(user.id, dayKey));
    } catch (err) {
      if (isAlreadyPlayedError(err)) {
        try {
          setMyAttempt(await fetchDailyAttempt(user.id, dayKey));
        } catch {
          /* ignore */
        }
      } else {
        console.debug("Daily submit failed:", err);
        setSubmitError(isDailySetupError(err) ? "setup" : "offline");
        // Allow the "Retry saving" button to try again.
        submitKeyRef.current = null;
      }
    } finally {
      setSubmitting(false);
      await loadLeaderboard(dayKey);
    }
  };

  // One attempt: record the result as soon as the run ends (all rounds cleared
  // OR the timer running out — both are ranked on the leaderboard).
  useEffect(() => {
    if (!user) return;
    if (game.phase === "finished" && game.resultMs > 0) {
      void persistAttempt(
        true,
        game.resultMs,
        game.totalArrows,
        game.points,
        game.errors,
        game.roundCount
      );
    } else if (game.phase === "failed") {
      void persistAttempt(
        false,
        game.resultMs,
        game.arrowsEntered,
        game.points,
        game.errors,
        game.roundsCleared
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    game.phase,
    game.resultMs,
    game.arrowsEntered,
    game.points,
    game.errors,
    game.roundsCleared,
    game.totalArrows,
    game.roundCount,
    dayKey,
    user,
  ]);

  // Keyboard input while the mission is running.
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

  // Result shown after finishing, running out of time, or when opening the
  // page again after today's single attempt has already been used.
  const activeResult = game.phase === "finished" || game.phase === "failed";
  const showResult = activeResult || (game.phase === "idle" && myAttempt !== null);
  const resultCleared = activeResult
    ? game.phase === "finished"
    : Boolean(myAttempt?.cleared);
  const resultPoints = activeResult ? game.points : myAttempt?.points ?? 0;
  const resultErrors = activeResult ? game.errors : myAttempt?.errors ?? 0;
  const resultRounds = activeResult ? game.roundsCleared : myAttempt?.rounds_cleared ?? 0;
  const resultTimeMs = activeResult ? game.resultMs : myAttempt?.time_ms ?? 0;
  const resultArrows = activeResult
    ? game.phase === "finished"
      ? game.totalArrows
      : game.arrowsEntered
    : myAttempt?.arrows_entered ?? 0;

  const handleShare = async () => {
    if (resultTimeMs <= 0) return;
    const text = `I scored ${resultPoints} pts with ${resultErrors} errors in ${formatDailyTime(
      resultTimeMs
    )} on today's Stratagem Hero 2 Daily Mission — beat me:`;
    const res = await shareResultScreenshot({
      node: resultShotRef.current,
      fileName: "stratagem-hero-daily-mission.png",
      title: "Stratagem Hero 2 — Daily Mission",
      text,
      url: `${appUrl()}#/daily`,
    });
    if (res === "shared") toast.success("RESULT SHARED");
    else if (res === "downloaded") toast.success("SCREENSHOT SAVED — SHARE IT ANYWHERE");
    else if (res === "copied") toast.success("RESULT COPIED — SHARE IT ANYWHERE");
    else if (res === "failed") toast.error("COULD NOT SHARE");
  };

  const lowTime = game.timeLeft <= 6;
  const codeLength = game.code.length;
  const totalArrows = game.totalArrows;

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
      <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/25 mb-2">
        Ranked by points → speed → fewest errors
      </p>

      {boardLoading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-cyan-300">
          <Loader2 size={16} className="animate-spin" />
          <span className="text-[10px] font-black uppercase tracking-widest">Loading...</span>
        </div>
      ) : boardError === "setup" ? (
        <div className="border border-yellow-400/20 bg-yellow-400/[0.04] p-5 text-center text-[10px] md:text-xs font-black tracking-widest uppercase text-yellow-400/80">
          Daily leaderboard not set up yet — run DAILY_MISSION_SETUP.md
        </div>
      ) : boardError ? (
        <div className="border border-red-500/20 bg-red-500/5 p-5 text-center text-[10px] md:text-xs font-black tracking-widest uppercase text-red-400">
          Could not load today's leaderboard
        </div>
      ) : rows.length === 0 ? (
        <div className="border border-white/10 bg-white/[0.02] p-5 text-center text-[10px] md:text-xs font-bold tracking-widest uppercase text-white/40">
          No runs yet today — be the first
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {rows.map((row, idx) => {
            const isMe = Boolean(user && row.user_id === user.id);
            return (
              <div
                key={row.user_id}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 border-l-2 ${
                  isMe
                    ? "bg-cyan-400/10 border-cyan-400"
                    : idx === 0
                      ? "bg-yellow-400/10 border-yellow-400"
                      : "bg-white/[0.04] border-white/10"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-black italic text-xs md:text-sm text-white/40 w-7 shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Link
                        to={`/u/${encodeURIComponent(row.username)}`}
                        className={`font-black tracking-widest uppercase truncate hover:text-yellow-400 transition-colors ${
                          idx === 0
                            ? "text-yellow-400 text-sm md:text-base"
                            : "text-white text-xs md:text-sm"
                        }`}
                      >
                        {row.username}
                      </Link>
                      {isMe && (
                        <span className="text-[7px] md:text-[9px] bg-cyan-400/15 text-cyan-300 border border-cyan-400/30 px-1.5 py-0.5 font-black uppercase shrink-0">
                          You
                        </span>
                      )}
                    </div>
                    <span className="text-[8px] md:text-[10px] font-bold uppercase tracking-wider text-white/35">
                      {formatDailyTime(row.time_ms)} · {row.errors} err · {row.rounds_cleared}/
                      {game.roundCount} rounds
                    </span>
                  </div>
                </div>
                <div className="text-right flex flex-col items-end shrink-0">
                  <span className="font-black italic text-sm md:text-xl text-yellow-400 tabular-nums whitespace-nowrap leading-none">
                    {row.points.toLocaleString()}
                  </span>
                  <span className="text-[7px] md:text-[8px] font-bold tracking-widest uppercase text-white/25">
                    points
                  </span>
                </div>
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
                  <span className="text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-orange-300/80">
                    Daily Mission
                  </span>
                  <div className="flex items-center gap-3 md:gap-5 text-[9px] md:text-xs font-black uppercase tracking-widest">
                    <span className="text-white/40">
                      Pts{" "}
                      <span className="text-yellow-400 tabular-nums">{game.points}</span>
                    </span>
                    <span className="text-white/40">
                      Err <span className="text-red-400 tabular-nums">{game.errors}</span>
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

              {/* The random code — arrows only, no icon, no name */}
              <div className="flex-1 flex flex-col items-center justify-center w-full relative overflow-hidden min-h-0 px-4">
                <div className="flex flex-col items-center gap-5 md:gap-8 w-full max-w-5xl">
                  <span className="text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-orange-300/70 text-center">
                    Round {game.roundIndex + 1} of {game.roundCount} · Arrows{" "}
                    {game.arrowsDone}/{totalArrows}
                  </span>
                  {/* Always one single line: the arrows share the width evenly and shrink to fit. */}
                  <motion.div
                    key={game.roundIndex}
                    initial={{ opacity: 0.5, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.12 }}
                    className={`grid items-center w-full gap-0.5 sm:gap-1.5 md:gap-2.5 ${
                      game.lastInputCorrect === false ? "animate-shake" : ""
                    }`}
                    style={{
                      gridTemplateColumns: `repeat(${codeLength}, minmax(0, 1fr))`,
                      maxWidth: `${codeLength * 56 + (codeLength - 1) * 10}px`,
                    }}
                  >
                    {game.code.map((dir, idx) => {
                      const done = idx < game.inputIndex;
                      return (
                        <svg
                          key={idx}
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                          className={`block w-full h-auto aspect-square transition-all duration-75 ${ROTATION[dir]} ${
                            done
                              ? "text-yellow-400 drop-shadow-[0_0_15px_rgba(250,204,21,1)]"
                              : "text-white/55"
                          }`}
                        >
                          <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
                        </svg>
                      );
                    })}
                  </motion.div>
                  <p className="text-[8px] md:text-[11px] font-bold tracking-[0.2em] uppercase text-white/35 leading-relaxed text-center">
                    Wrong arrow restarts this round's code · one timer for all {game.roundCount}{" "}
                    rounds — it never resets
                  </p>
                </div>

                {game.phase === "countdown" && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 bg-black/85 z-40 flex flex-col items-center justify-center gap-3 md:gap-5 p-4 text-center"
                  >
                    <span className="text-[10px] md:text-sm font-black tracking-[0.3em] uppercase text-orange-300/80">
                      One attempt · no do-overs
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
                    <p className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/50 max-w-sm leading-relaxed">
                      {game.roundCount} rounds · {totalArrows} random arrows · one timer, it
                      never resets
                    </p>
                    <button
                      type="button"
                      onClick={() => game.cancel()}
                      className="mt-2 border border-white/20 text-white/50 hover:text-yellow-400 hover:border-yellow-400/40 px-4 py-2 text-[9px] md:text-[10px] font-black tracking-[0.2em] uppercase transition-colors"
                    >
                      Cancel (does not use your attempt)
                    </button>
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
              </div>

              {/* RESULT (or intro when not played yet today) */}
              {showResult ? (
                <motion.div
                  ref={resultShotRef}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="w-full max-w-2xl flex flex-col items-center text-center"
                >
                  {resultCleared ? (
                    <CheckCircle2 className="w-10 h-10 md:w-14 md:h-14 text-emerald-400 mb-2" />
                  ) : (
                    <Clock className="w-10 h-10 md:w-14 md:h-14 text-orange-300 mb-2" />
                  )}
                  <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-orange-300/80">
                    Daily Mission · {formatDayKey(dayKey)} UTC
                  </span>
                  <h1
                    className={`text-4xl md:text-6xl font-black italic tracking-tighter uppercase leading-none ${
                      resultCleared
                        ? "text-yellow-400 text-glow-yellow"
                        : "text-orange-300"
                    }`}
                  >
                    {resultCleared ? "Mission Complete" : "Time's Up"}
                  </h1>
                  <p className="mt-2 text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/45">
                    {resultRounds}/{game.roundCount} rounds cleared · ranked by points → speed
                    → errors
                  </p>

                  <div className="grid grid-cols-2 gap-2 md:gap-4 w-full max-w-md mt-4">
                    <div className="bg-white/5 border border-yellow-400/30 p-3 md:p-4 flex flex-col items-center">
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                        Points
                      </span>
                      <span className="text-2xl md:text-4xl font-black italic text-yellow-400 tabular-nums leading-tight">
                        {resultPoints.toLocaleString()}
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

                  <div className="grid grid-cols-3 gap-2 md:gap-3 w-full max-w-md mt-2">
                    <div className="bg-white/5 border border-white/10 px-2 py-2 flex flex-col items-center">
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                        Time
                      </span>
                      <span className="text-sm md:text-lg font-black italic text-yellow-400 tabular-nums">
                        {resultTimeMs > 0 ? formatDailyTime(resultTimeMs) : "—"}
                      </span>
                    </div>
                    <div className="bg-white/5 border border-white/10 px-2 py-2 flex flex-col items-center">
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                        Errors
                      </span>
                      <span className="text-sm md:text-lg font-black italic text-red-300 tabular-nums">
                        {resultErrors}
                      </span>
                    </div>
                    <div className="bg-white/5 border border-white/10 px-2 py-2 flex flex-col items-center">
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
                        Rounds
                      </span>
                      <span className="text-sm md:text-lg font-black italic text-white tabular-nums">
                        {resultRounds}/{game.roundCount}
                      </span>
                    </div>
                  </div>

                  <div className="min-h-[20px] mt-3 text-[9px] md:text-xs font-black tracking-[0.2em] uppercase">
                    {submitting ? (
                      <span className="text-cyan-300 animate-pulse">Saving your run...</span>
                    ) : submitError === "setup" ? (
                      <span className="text-yellow-400/70">
                        Leaderboard not set up yet — run DAILY_MISSION_SETUP.md
                      </span>
                    ) : submitError === "offline" ? (
                      <span className="text-red-400">
                        Could not save your attempt —{" "}
                        <button
                          type="button"
                          onClick={() =>
                            void persistAttempt(
                              resultCleared,
                              resultTimeMs,
                              resultArrows,
                              resultPoints,
                              resultErrors,
                              resultRounds
                            )
                          }
                          className="underline underline-offset-2 hover:text-yellow-400"
                        >
                          retry saving
                        </button>
                      </span>
                    ) : myAttempt ? (
                      <span className="text-emerald-400">
                        Attempt recorded · one try per day
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-4">
                    <button
                      type="button"
                      onClick={() => void handleShare()}
                      className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
                    >
                      <Share2 size={16} /> Share Result
                    </button>
                    <Link
                      to="/game"
                      className="flex-1 border border-white/20 text-white/60 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
                    >
                      <ArrowLeft size={16} /> Main Menu
                    </Link>
                  </div>
                  <p className="mt-3 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30">
                    Come back tomorrow for a new mission
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="w-full max-w-2xl flex flex-col items-center text-center"
                >
                  <div className="w-14 h-14 md:w-16 md:h-16 bg-orange-500/15 border border-orange-500/40 rounded-lg flex items-center justify-center mb-3">
                    <Clock className="w-7 h-7 md:w-8 md:h-8 text-orange-300" />
                  </div>
                  <h1 className="text-3xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-orange-300 drop-shadow-[0_0_25px_rgba(251,146,60,0.45)]">
                    Daily Mission
                  </h1>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3 w-full mt-5">
                    <RuleBox
                      value="2 rounds"
                      label="Same code length both rounds · 12–16 arrows, varies day to day"
                    />
                    <RuleBox
                      value="18s · one timer"
                      label="Never resets between rounds and drains faster as you go"
                    />
                    <RuleBox
                      value="Points · speed · errors"
                      label="Cleared rounds score arrows + speed bonus − 25 per error"
                    />
                  </div>

                  {!user && !authLoading ? (
                    <>
                      <Link
                        to="/login"
                        className="mt-5 md:mt-6 w-full max-w-xs bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
                      >
                        <LogIn size={18} /> Sign In To Play
                      </Link>
                      <p className="mt-2 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30 max-w-sm leading-relaxed">
                        Sign in to take today's mission — one attempt per day per account.
                      </p>
                    </>
                  ) : checkingAttempt ? (
                    <div className="mt-5 md:mt-6 flex items-center gap-2 text-cyan-300">
                      <Loader2 size={16} className="animate-spin" />
                      <span className="text-[10px] md:text-xs font-black tracking-widest uppercase">
                        Checking today's attempt...
                      </span>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => game.start()}
                        className="mt-5 md:mt-6 w-full max-w-xs bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
                      >
                        <Clock size={18} /> Start Mission
                      </button>
                      <p className="mt-2 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30 max-w-sm leading-relaxed">
                        Warning: starting begins your only attempt today. Cancelling during the
                        3-2-1 countdown does not use it.
                      </p>
                    </>
                  )}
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
