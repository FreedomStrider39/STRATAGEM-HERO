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
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import { getRank } from "@/data/stratagems";
import { formatDailyKey, getDailyChallenge, getDailyKey, isValidDailyKey } from "@/lib/daily";

interface DailyRow {
  user_id: string;
  score: number;
  level: number;
  username?: string;
}

const Daily = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const today = getDailyKey();
  const challenge = getDailyChallenge(today);

  const [rows, setRows] = useState<DailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [boardAvailable, setBoardAvailable] = useState(true);
  const [personalBest, setPersonalBest] = useState(0);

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

        // A missing table (PGRST205) just means the SQL setup has not been run.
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
          const profileResult = await supabase
            .from("profiles")
            .select("id, username")
            .in("id", ids);
          profiles = profileResult.data ?? [];
        }

        if (cancelled) return;

        setRows(
          (data ?? []).map((row) => ({
            ...row,
            username: profiles.find((p) => p.id === row.user_id)?.username || "HELLDIVER",
          }))
        );
      } catch (err) {
        console.error("Daily board failed:", err);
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

  const start = () => {
    navigate(`/game?daily=${today}`);
  };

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
            {challenge.variant.name.split(" ")[0].toUpperCase()}
          </div>

          <div className="relative">
            <div className="flex items-center gap-2 text-yellow-400 mb-2">
              <Flame className="w-4 h-4" />
              <span className="text-[10px] font-black tracking-[0.3em] uppercase">Today's Modifier</span>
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
                onClick={start}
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
                Your run still counts locally. To enable the shared board, run the{" "}
                <code className="text-yellow-400/80">daily_scores</code> setup SQL in Supabase — see{" "}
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
};

export default Daily;
