"use client";

import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CalendarDays,
  Trophy,
  Target,
  Loader2,
  AlertCircle,
  Flame,
  ChevronRight,
  Skull,
  Zap,
  X as XIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/utils";
import { getRank } from "@/data/stratagems";
import { formatDailyKey, getDailyChallenge, getDailyKey, isValidDailyKey } from "@/lib/daily";

interface DailyRow {
  user_id: string;
  score: number;
  level: number;
  username?: string;
}

const DAILY_TIME_LIMIT = 45;
const DAILY_DRAIN_BASE = 0.1;
const DAILY_DRAIN_PER_LEVEL = 0.02;
const DAILY_ARROWS_START = 40;
const DAILY_ARROWS_CAP = 90;
const DAILY_TIME_TOPUP = 1.5;
const DAILY_SPEED_WINDOW = 3000;
const DAILY_SPEED_DIVISOR = 18;
const DAILY_POINTS_PER_ARROW = 20;
const DAILY_COMBO_MULT = 0.1;
const DAILY_MAX_COMBO = 2.5;

const DirectionIcons: Record<string, string> = {
  ArrowUp: "rotate-0",
  ArrowDown: "rotate-180",
  ArrowLeft: "-rotate-90",
  ArrowRight: "rotate-90",
};

const Daily = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const today = getDailyKey();
  const challenge = getDailyChallenge(today);

  // Page state
  const [phase, setPhase] = useState<"intro" | "playing" | "gameover">("intro");
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [boardAvailable, setBoardAvailable] = useState(true);
  const [personalBest, setPersonalBest] = useState(0);

  // Game state
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(DAILY_TIME_LIMIT);
  const [arrows, setArrows] = useState<"U" | "D" | "L" | "R"[]>([]);
  const [inputIndex, setInputIndex] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [round, setRound] = useState(1);
  const [lastInputCorrect, setLastInputCorrect] = useState<boolean | null>(null);
  const [mistakes, setMistakes] = useState(0);

  // Refs
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const seedRef = useRef<number>(challenge.seed);
  const arrowsRef = useRef<"U" | "D" | "L" | "R"[]>([]);

  const rand = () => {
    const x = Math.sin(seedRef.current++) * 10000;
    return x - Math.floor(x);
  };

  const generateArrows = (length: number) =>
    Array.from({ length }, () => {
      const r = rand();
      return r < 0.25 ? "U" : r < 0.5 ? "D" : r < 0.75 ? "L" : "R";
    });

  // Load leaderboard
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("daily_scores")
          .select("user_id, score, level")
          .eq("challenge_date", today)
          .order("score", { ascending: false })
          .limit(20);

        if (cancelled) return;
        if (error) {
          if (error.code === "PGRST205" || error.code === "42P01" || error.message?.includes("does not exist")) {
            setBoardAvailable(false);
          } else {
            console.error("Daily board error:", error);
            setBoardAvailable(false);
          }
          setRows([]);
          return;
        }
        setBoardAvailable(true);

        const ids = (data ?? []).map((row) => row.user_id);
        let profiles: { id: string; username: string | null }[] = [];
        if (ids.length > 0) {
          const profileResult = await supabase.from("profiles").select("id, username").in("id", ids);
          profiles = profileResult.data ?? [];
        }
        if (cancelled) return;
        setRows(
          (data ?? []).map((row) => ({
            ...row,
            username: profiles.find((p) => p.id === row.user_id)?.username || "HELLDIVER",
          }))
        );
      } catch {
        if (!cancelled) setBoardAvailable(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [today]);

  useEffect(() => {
    const saved = localStorage.getItem(`dailyBest:${today}`);
    if (saved) setPersonalBest(Number(saved) || 0);
  }, [today]);

  // Game timer
  useEffect(() => {
    if (phase !== "playing") return;
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 0) {
          endGame();
          return 0;
        }
        const drain = DAILY_DRAIN_BASE + round * DAILY_DRAIN_PER_LEVEL;
        return prev - drain;
      });
    }, 100);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [phase, round]);

  const startGame = () => {
    seedRef.current = challenge.seed;
    const firstArrows = generateArrows(DAILY_ARROWS_START);
    setArrows(firstArrows);
    arrowsRef.current = firstArrows;
    setScore(0);
    setTimeLeft(DAILY_TIME_LIMIT);
    setInputIndex(0);
    setCombo(0);
    setMaxCombo(0);
    setRound(1);
    setMistakes(0);
    setLastInputCorrect(null);
    setPhase("playing");
  };

  const endGame = () => {
    setPhase("gameover");
    if (timerRef.current) clearInterval(timerRef.current);
    if (score > Number(localStorage.getItem(`dailyBest:${today}`) || 0)) {
      localStorage.setItem(`dailyBest:${today}`, String(score));
      setPersonalBest(score);
    }
    if (user) {
      submitDailyScore();
    }
  };

  const submitDailyScore = async () => {
    try {
      const { data: existing } = await supabase
        .from("daily_scores")
        .select("score")
        .eq("user_id", user.id)
        .eq("challenge_date", today)
        .maybeSingle();

      if (!existing || score > existing.score) {
        await supabase
          .from("daily_scores")
          .upsert(
            { user_id: user.id, challenge_date: today, score, level: round },
            { onConflict: "user_id,challenge_date" }
          );
      }
    } catch {
      /* board may be offline */
    }
  };

  const handleArrow = (dir: "U" | "D" | "L" | "R") => {
    if (phase !== "playing") return;

    setMistakes((m) => m + 1);

    if (arrows[inputIndex] === dir) {
      setLastInputCorrect(true);
      setInputIndex((i) => i + 1);
      setMistakes(0);
    } else {
      setLastInputCorrect(false);
      setInputIndex(0);
      setCombo(0);
    }

    if (inputIndex + 1 >= arrows.length) {
      // String complete
      const timeTaken = 0; // simplified
      const speedBonus = Math.max(0, Math.floor((DAILY_SPEED_WINDOW - 1500) / DAILY_SPEED_DIVISOR));
      const newCombo = combo + 1;
      setCombo(newCombo);
      if (newCombo > maxCombo) setMaxCombo(newCombo);
      const multiplier = Math.min(DAILY_MAX_COMBO, 1 + newCombo * DAILY_COMBO_MULT);
      const points = Math.max(20, Math.floor((arrows.length * DAILY_POINTS_PER_ARROW + speedBonus) * multiplier));
      setScore((s) => s + points);

      const nextLength = Math.min(DAILY_ARROWS_CAP, arrows.length + 1);
      const nextArrows = generateArrows(nextLength);
      setArrows(nextArrows);
      arrowsRef.current = nextArrows;
      setInputIndex(0);
      setRound((r) => r + 1);
      setTimeLeft((t) => Math.min(t + DAILY_TIME_TOPUP, DAILY_TIME_LIMIT));
    }
  };

  const dirLabel = (d: "U" | "D" | "L" | "R") => {
    switch (d) {
      case "U": return "↑";
      case "D": return "↓";
      case "L": return "←";
      case "R": return "→";
    }
  };

  const dirClass = (d: "U" | "D" | "L" | "R") => {
    switch (d) {
      case "U": return "rotate-0";
      case "D": return "rotate-180";
      case "L": return "-rotate-90";
      case "R": return "rotate-90";
    }
  };

  // Keyboard
  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (e: KeyboardEvent) => {
      const map: Record<string, "U" | "D" | "L" | "R"> = {
        ArrowUp: "U", w: "U", ArrowDown: "D", s: "D",
        ArrowLeft: "L", a: "L", ArrowRight: "R", d: "R",
      };
      const dir = map[e.key];
      if (dir) handleArrow(dir);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  if (phase === "intro") {
    return (
      <div className="min-h-screen bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen overflow-y-auto">
        <div className="max-w-4xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 border-b-2 border-yellow-400/30 pb-6 gap-4">
            <div className="flex items-center gap-3">
              <CalendarDays className="w-8 h-8 text-yellow-400" />
              <div>
                <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase text-glow-yellow leading-none">
                  Daily Challenge
                </h1>
                <p className="text-[10px] md:text-xs font-bold tracking-[0.25em] text-white/40 uppercase mt-1">
                  {formatDailyKey(today)} · resets at 00:00 UTC
                </p>
              </div>
            </div>
            <Link
              to="/"
              className="flex items-center gap-2 bg-yellow-400 text-black px-4 py-2 font-black tracking-widest text-xs uppercase hover:bg-yellow-500 transition-colors self-start md:self-auto"
            >
              <ArrowLeft size={16} /> BACK
            </Link>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white/[0.03] border border-white/10 p-6 md:p-8 mb-8 relative overflow-hidden"
          >
            <div className="absolute -right-6 -top-8 text-[8rem] font-black italic text-yellow-400/[0.06] select-none pointer-events-none leading-none">
              TIME ATTACK
            </div>
            <div className="relative">
              <div className="flex items-center gap-2 text-yellow-400 mb-2">
                <Flame className="w-4 h-4" />
                <span className="text-[10px] font-black tracking-[0.3em] uppercase">Today's Challenge</span>
              </div>
              <h2 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase mb-1">
                {challenge.variant.name}
              </h2>
              <p className="text-white/50 text-sm font-bold uppercase tracking-wide mb-5">
                {challenge.variant.tagline}
              </p>
              <ul className="flex flex-col gap-1.5 mb-6">
                {challenge.variant.rules.map((rule) => (
                  <li key={rule} className="flex items-center gap-2 text-xs md:text-sm font-bold text-white/70">
                    <Skull className="w-3 h-3 text-red-500 shrink-0" />
                    {rule}
                  </li>
                ))}
              </ul>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  onClick={startGame}
                  className="flex items-center justify-center gap-2 bg-yellow-400 text-black px-6 py-4 font-black text-sm md:text-base tracking-widest uppercase hover:bg-yellow-500 transition-all shadow-[0_0_20px_rgba(250,204,21,0.35)]"
                >
                  <Target size={18} /> Deploy
                  <ChevronRight size={16} />
                </button>
                <div className="flex items-center justify-between sm:justify-start gap-4 px-1">
                  <div>
                    <span className="block text-[9px] font-black tracking-[0.2em] text-white/40 uppercase">Your best today</span>
                    <span className="text-yellow-400 font-black italic text-lg">
                      {personalBest > 0 ? personalBest.toLocaleString() : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] font-black tracking-[0.2em] text-white/40 uppercase">Seed</span>
                    <span className="text-white/60 font-mono text-sm">{challenge.seed.toString(16).toUpperCase()}</span>
                  </div>
                </div>
              </div>
              {!user && (
                <p className="text-[10px] font-bold tracking-widest uppercase text-yellow-400/70 mt-4">
                  Play unlocked · sign in to post a score on the daily board
                </p>
              )}
            </div>
          </motion.div>

          <div className="flex items-center gap-2 mb-4">
            <Trophy className="w-5 h-5 text-yellow-400" />
            <h2 className="text-lg md:text-xl font-black italic uppercase tracking-tight">Today's Board</h2>
            <span className="text-[10px] font-bold text-white/30 uppercase tracking-widest">top 20</span>
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
            </div>
          ) : !boardAvailable ? (
            <div className="border border-yellow-400/20 bg-yellow-400/[0.04] p-6 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-yellow-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-black tracking-widest uppercase text-yellow-400 mb-1">
                  Global daily board offline
                </p>
                <p className="text-xs text-white/50 leading-relaxed">
                  Your run still counts locally. Run the DAILY_SCORES setup SQL in Supabase — see
                  <code className="text-yellow-400/80">DAILY_CHALLENGE_SETUP.md</code>.
                </p>
              </div>
            </div>
          ) : rows.length === 0 ? (
            <div className="border border-white/10 bg-white/[0.02] p-8 text-center text-white/40 text-xs font-bold tracking-widest uppercase">
              No runs logged today — be the first.
            </div>
          ) : (
            <div className="space-y-2">
              {rows.map((row, idx) => {
                const isYou = user && row.user_id === user.id;
                return (
                  <div
                    key={row.user_id}
                    className={`flex items-center justify-between px-4 py-3 border-l-4 ${
                      isYou
                        ? "bg-yellow-400/10 border-yellow-400"
                        : idx === 0
                          ? "bg-white/[0.07] border-yellow-400/60"
                          : "bg-white/5 border-white/10"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-black text-sm italic text-white/40 w-7">#{idx + 1}</span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-black tracking-widest truncate uppercase text-sm">
                          {row.username}
                          {isYou && <span className="text-yellow-400 text-[9px] ml-2">(you)</span>}
                        </span>
                        <span className="text-[9px] text-white/35 font-bold uppercase tracking-widest">
                          Round {row.level} · {getRank(row.score)}
                        </span>
                      </div>
                    </div>
                    <span className="text-yellow-400 font-black italic text-lg">
                      {row.score.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (phase === "gameover") {
    return (
      <div className="min-h-screen bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen overflow-y-auto">
        <div className="max-w-xl mx-auto flex flex-col items-center justify-center py-20">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white/5 border border-white/10 p-8 md:p-12 backdrop-blur-md text-center"
          >
            <h1 className="text-4xl md:text-6xl font-black italic tracking-tighter text-glow-yellow mb-4 uppercase">
              Training Concluded
            </h1>
            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="bg-black/40 border border-white/10 p-4">
                <span className="text-[9px] text-white/40 font-bold uppercase tracking-widest">Total Score</span>
                <span className="text-3xl md:text-5xl font-black text-yellow-400 italic">{score.toLocaleString()}</span>
              </div>
              <div className="bg-black/40 border border-white/10 p-4">
                <span className="text-[9px] text-white/40 font-bold uppercase tracking-widest">Round Reached</span>
                <span className="text-3xl md:text-5xl font-black text-yellow-400 italic">{round}</span>
              </div>
              <div className="bg-black/40 border border-white/10 p-4">
                <span className="text-[9px] text-white/40 font-bold uppercase tracking-widest">Max Combo</span>
                <span className="text-3xl md:text-5xl font-black text-yellow-400 italic">{maxCombo}</span>
              </div>
              <div className="bg-black/40 border border-white/10 p-4">
                <span className="text-[9px] text-white/40 font-bold uppercase tracking-widest">Mistakes</span>
                <span className="text-3xl md:text-5xl font-black text-red-500 italic">{mistakes}</span>
              </div>
            </div>
            <div className="mb-8">
              <span className="text-[9px] font-black tracking-widest uppercase text-white/40">Helldiver Rank</span>
              <span className="text-xl md:text-2xl font-black text-yellow-400">{getRank(score)}</span>
            </div>
            <div className="flex flex-col gap-3">
              <button
                onClick={startGame}
                className="w-full bg-yellow-400 text-black px-6 py-4 font-black text-sm md:text-base tracking-widest uppercase hover:bg-yellow-500 transition-all shadow-[0_0_20px_rgba(250,204,21,0.35)]"
              >
                <XIcon size={18} className="md:w-5 md:h-5" /> Deploy Again
              </button>
              <Link
                to="/daily"
                className="w-full border border-white/10 text-white/40 py-3 font-black text-center text-xs md:text-sm tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
              >
                <ArrowLeft size={16} /> Back to Board
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  // Playing phase
  return (
    <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
      <div className={`w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden`}>
        <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />

        <div className="w-full h-full flex flex-col overflow-hidden">
          <div className="h-6 md:h-10 flex flex-col gap-1 shrink-0 mt-4 md:mt-8">
            <div className="flex items-center justify-between bg-purple-600/30 border border-purple-500/50 py-1 px-4 backdrop-blur-md w-fit mx-auto">
              <Zap className="w-3 h-3 md:w-5 md:h-5 text-purple-400 animate-pulse" />
              <span className="text-purple-400 text-[8px] md:text-sm font-bold tracking-[0.1em] animate-pulse text-center uppercase">
                Daily Time Attack
              </span>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center w-full relative overflow-hidden">
            <div className="absolute top-6 left-6 text-white/40 text-[9px] font-bold tracking-widest uppercase">
              Round {round}
            </div>
            <div className="absolute top-6 right-6 text-white/40 text-[9px] font-bold tracking-widest uppercase">
              Score {score.toLocaleString()}
            </div>

            <div className="w-full px-6 md:px-16">
              <div className="relative h-2 md:h-6 bg-black/60 border md:border-[3px] border-white/20 overflow-hidden">
                <div
                  className="h-full bg-yellow-400 transition-all duration-100"
                  style={{ width: `${Math.max(0, (timeLeft / DAILY_TIME_LIMIT) * 100)}%` }}
                ></div>
              </div>
              <div className="flex justify-between mt-2 text-[9px] text-white/40 font-bold uppercase tracking-widest">
                <span>Time</span>
                <span>{Math.ceil(timeLeft)}s</span>
              </div>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center w-full gap-4 md:gap-8 min-h-0">
              <div className="flex items-center justify-center gap-4 md:gap-10 relative">
                <div className="w-32 h-32 md:w-44 md:h-44 border-2 md:border-[4px] p-1.5 md:p-2 bg-black/40 relative overflow-hidden transition-colors duration-500 flex-shrink-0 border-cyan-500 shadow-[0_0_40px_rgba(34,211,238,0.4)]">
                  <div className="absolute inset-0 bg-cyan-500/20 animate-pulse z-0" />
                  <div className="relative z-10 w-full h-full flex items-center justify-center">
                    <span className="text-[10px] md:text-xs font-black tracking-widest uppercase opacity-60">
                      Target Code
                    </span>
                  </div>
                </div>
              </div>

              <div className="border-2 border-cyan-400/60 bg-cyan-400/[0.04] px-3 py-2 md:px-5 md:py-3 shadow-[0_0_25px_rgba(34,211,238,0.25)] w-full max-w-3xl overflow-x-auto no-scrollbar flex flex-nowrap items-center justify-center gap-1.5 md:gap-4">
                {arrows.map((dir, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      "flex items-center justify-center flex-shrink-0 border border-cyan-400/30 bg-cyan-400/[0.06]",
                      arrows.length > 7 ? "w-7 h-7 md:w-10 md:h-10" : "w-10 h-10 md:w-14 md:h-14"
                    )}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      className={`w-full h-full text-cyan-300 ${dirClass(dir)} ${idx < inputIndex ? "text-yellow-400 drop-shadow-[0_0_15px_rgba(250,204,21,1)]" : ""}`}
                    >
                      <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
                    </svg>
                    {idx < inputIndex && (
                      <div className="absolute -top-2 -right-2 bg-yellow-400 text-[8px] font-black text-black rounded-full w-4 h-4 flex items-center justify-center">✓</div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="absolute bottom-8 left-0 right-0 flex justify-center">
              <span className="text-[9px] text-white/30 font-bold tracking-widest uppercase">
                Use arrow keys or WASD · String grows each round
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
    );
};

export default Daily;
