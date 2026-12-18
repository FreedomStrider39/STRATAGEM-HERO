"use client";

import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { motion } from "framer-motion";
import { Trophy, ArrowLeft, BarChart3, AlertCircle, RefreshCw, Users, Globe, Zap } from "lucide-react";
import { getRank } from "@/data/stratagems";
import { useAuth } from "@/components/AuthProvider";
import { fetchFriendIds } from "@/lib/social";
import {
  fetchMpLeaderboard,
  MpLeaderboardNotSetupError,
  mpWinRate,
  MpLeaderboardRow,
} from "@/lib/mpLeaderboard";

interface Entry {
  score: number;
  level: number;
  username: string;
  updated_at: string;
  /** Lifetime career points (drives the rank badge). */
  lifetime: number;
}

type Scope = "global" | "friends";
type Board = "solo" | "mp";

const Stats = () => {
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();

  const [entries, setEntries] = useState<Entry[]>([]);
  const [mpEntries, setMpEntries] = useState<MpLeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Multiplayer results are private: that board only exists for you + friends,
  // so opening it directly lands on the Friends scope.
  const [scope, setScope] = useState<Scope>(
    searchParams.get("board") === "mp" ? "friends" : "global"
  );
  const [board, setBoard] = useState<Board>(
    searchParams.get("board") === "mp" ? "mp" : "solo"
  );

  const loadSolo = async (nextScope: Scope) => {
    let query = supabase
      .from("leaderboard")
      .select("score, level, user_id, updated_at")
      .order("score", { ascending: false })
      .limit(50);

    if (nextScope === "friends") {
      if (!user) {
        setEntries([]);
        return;
      }
      const friendIds = await fetchFriendIds(user.id);
      query = query.in("user_id", [user.id, ...friendIds]);
    }

    const { data: scores, error: scoreError } = await query;
    if (scoreError) throw scoreError;

    if (!scores || scores.length === 0) {
      setEntries([]);
      return;
    }

    const userIds = scores.map((s) => s.user_id);
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, username")
      .in("id", userIds);

    if (profileError) throw profileError;

    // Lifetime totals for rank badges. Kept as a separate query so the board
    // still loads (badges fall back to the run score) before the
    // lifetime-rank SQL patch is applied.
    const lifetimeById = new Map<string, number>();
    const { data: lifetimeRows } = await supabase
      .from("profiles")
      .select("id, total_score")
      .in("id", userIds);
    for (const row of (lifetimeRows ?? []) as { id: string; total_score?: number | null }[]) {
      const value = Number(row.total_score ?? 0);
      if (Number.isFinite(value)) lifetimeById.set(row.id, Math.max(0, Math.floor(value)));
    }

    setEntries(
      scores.map((score) => ({
        score: score.score,
        level: score.level,
        updated_at: score.updated_at || "",
        username: profiles?.find((p) => p.id === score.user_id)?.username || "HELLDIVER",
        lifetime: lifetimeById.get(score.user_id) ?? score.score,
      }))
    );
  };

  const loadMp = async (_nextScope: Scope) => {
    // Multiplayer stats are private — never load the global MP board, only
    // the signed-in player's friends board.
    if (!user) {
      setMpEntries([]);
      return;
    }
    const friendIds = await fetchFriendIds(user.id);
    const rows = await fetchMpLeaderboard([user.id, ...friendIds], 50);
    setMpEntries(rows);
  };

  const fetchLeaderboard = async (
    nextBoard: Board | undefined = undefined,
    nextScope: Scope | undefined = undefined
  ) => {
    const boardToLoad = nextBoard ?? board;
    const scopeToLoad = nextScope ?? scope;
    setIsRefreshing(true);
    setLoading(true);
    setError(null);

    try {
      if (boardToLoad === "solo") await loadSolo(scopeToLoad);
      else await loadMp(scopeToLoad);
    } catch (err: any) {
      if (err instanceof MpLeaderboardNotSetupError) {
        setError("MP LEADERBOARD NOT SET UP YET — RUN MP_LEADERBOARD_SETUP.MD");
      } else {
        console.error("Stats Fetch Error:", err);
        setError("INTEL OFFLINE");
      }
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    // Multiplayer board is friends-only.
    if (board === "mp" && scope === "global") {
      setScope("friends");
      return;
    }
    void fetchLeaderboard();
  }, [scope, board, authLoading]);

  // Global is just "GLOBAL" (no category tabs); Friends has Solo | Multiplayer.
  const heading =
    scope === "global" ? "GLOBAL" : `FRIENDS · ${board === "mp" ? "MULTIPLAYER" : "SOLO"}`;

  return (
    <div className="page-scroll bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 border-b-2 border-yellow-400/30 pb-6 gap-4">
          <div className="flex items-center gap-3">
            {board === "mp" ? (
              <Zap className="w-8 h-8 text-yellow-400" />
            ) : scope === "friends" ? (
              <Users className="w-8 h-8 text-yellow-400" />
            ) : (
              <BarChart3 className="w-8 h-8 text-yellow-400" />
            )}
            <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase text-glow-yellow">
              {heading}
            </h1>
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={() => void fetchLeaderboard()}
              disabled={isRefreshing}
              aria-label="Refresh leaderboard"
              className="p-2 text-white/40 hover:text-yellow-400 transition-colors"
            >
              <RefreshCw size={20} className={isRefreshing ? "animate-spin" : ""} />
            </button>

            <Link
              to="/social"
              className="flex items-center gap-2 border border-white/10 text-white/50 px-4 py-2 font-black tracking-widest text-xs uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-colors"
            >
              <Users size={16} /> Social
            </Link>

            <Link
              to="/"
              className="flex items-center gap-2 bg-yellow-400 text-black px-4 py-2 font-black tracking-widest text-xs uppercase hover:bg-yellow-500 transition-colors"
            >
              <ArrowLeft size={16} /> BACK
            </Link>
          </div>
        </div>

        {/* Scope toggle: Global board or your Friends board */}
        <div className="flex gap-2 mb-3">
          <button
            onClick={() => {
              setScope("global");
              if (board === "mp") setBoard("solo");
            }}
            aria-pressed={scope === "global"}
            className={`flex items-center gap-2 px-5 py-2.5 text-[10px] md:text-xs font-black tracking-widest uppercase border transition-colors ${
              scope === "global"
                ? "bg-yellow-400 text-black border-yellow-400"
                : "text-white/40 border-white/10 hover:text-yellow-400 hover:border-yellow-400/40"
            }`}
          >
            <Globe size={14} /> Global
          </button>
          <button
            onClick={() => setScope("friends")}
            aria-pressed={scope === "friends"}
            className={`flex items-center gap-2 px-5 py-2.5 text-[10px] md:text-xs font-black tracking-widest uppercase border transition-colors ${
              scope === "friends"
                ? "bg-yellow-400 text-black border-yellow-400"
                : "text-white/40 border-white/10 hover:text-yellow-400 hover:border-yellow-400/40"
            }`}
          >
            <Users size={14} /> Friends
          </button>
        </div>

        {/* Category tabs only exist on the private Friends board: Solo or Multiplayer.
            Global is just the public Solo leaderboard. */}
        {scope === "friends" && (
          <div className="flex flex-wrap gap-2 mb-4">
            <button
              onClick={() => setBoard("solo")}
              aria-pressed={board === "solo"}
              className={`flex items-center gap-2 px-4 py-2 text-[9px] md:text-[11px] font-black tracking-widest uppercase border transition-colors ${
                board === "solo"
                  ? "bg-white/15 text-yellow-400 border-yellow-400/60"
                  : "text-white/35 border-white/10 hover:text-yellow-400 hover:border-yellow-400/40"
              }`}
            >
              <Trophy size={13} /> Solo
            </button>
            {/* Multiplayer stats are private: this tab only exists on the Friends board. */}
            <button
              onClick={() => setBoard("mp")}
              aria-pressed={board === "mp"}
              title="Private — visible to you and your friends only"
              className={`flex items-center gap-2 px-4 py-2 text-[9px] md:text-[11px] font-black tracking-widest uppercase border transition-colors ${
                board === "mp"
                  ? "bg-white/15 text-yellow-400 border-yellow-400/60"
                  : "text-white/35 border-white/10 hover:text-yellow-400 hover:border-yellow-400/40"
              }`}
            >
              <Zap size={13} /> Multiplayer
            </button>
          </div>
        )}

        <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30 mb-4 -mt-2">
          {board === "solo"
            ? "Ranked by high score · rank badges use career points"
            : "Private · only you and your friends can see this board · ranked by victories → accuracy → duel points"}
        </p>

        {scope === "friends" && !user ? (
          <div className="border border-yellow-400/20 bg-yellow-400/[0.04] p-8 text-center">
            <p className="text-xs font-black tracking-widest uppercase text-yellow-400 mb-2">
              Sign in required
            </p>
            <Link to="/login" className="text-yellow-400 underline text-xs font-bold uppercase tracking-widest">
              Proceed to login
            </Link>
          </div>
        ) : loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <div className="w-10 h-10 border-2 border-yellow-400 border-t-transparent animate-spin" />
            <p className="text-yellow-400 font-black tracking-widest animate-pulse text-xs">DECRYPTING...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-12 gap-4 border border-red-500/20 bg-red-500/5 p-8 text-center">
            <AlertCircle className="w-12 h-12 text-red-500" />
            <p className="text-red-500 font-black text-sm tracking-widest uppercase">{error}</p>
          </div>
        ) : board === "solo" ? (
          entries.length === 0 ? (
            <div className="border border-white/10 bg-white/[0.02] p-8 text-center text-white/40 text-xs font-bold tracking-widest uppercase">
              {scope === "friends"
                ? "No friends on the board yet — add some in Social"
                : "No runs logged yet — be the first"}
            </div>
          ) : (
            <div className="space-y-2">
              {entries.map((entry, idx) => (
                <motion.div
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.02 }}
                  key={`${entry.username}-${idx}`}
                  className={`flex items-center justify-between px-4 py-4 border-l-4 ${
                    idx === 0 ? "bg-yellow-400/10 border-yellow-400" : "bg-white/5 border-white/10"
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="font-black text-sm md:text-lg italic text-white/40 w-8">#{idx + 1}</span>

                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/u/${encodeURIComponent(entry.username)}`}
                          className={`font-black tracking-widest truncate uppercase hover:text-yellow-400 transition-colors ${
                            idx === 0 ? "text-yellow-400 text-lg md:text-xl" : "text-white text-sm md:text-lg"
                          }`}
                        >
                          {entry.username}
                        </Link>
                        <span className="text-[8px] md:text-[10px] bg-yellow-400/20 text-yellow-400 px-1.5 py-0.5 font-black italic uppercase border border-yellow-400/30">
                          {getRank(entry.lifetime)}
                        </span>
                      </div>
                      <span className="text-[10px] text-white/40 font-bold">
                        MAX ROUND: {entry.level} · CAREER {entry.lifetime.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <span className="text-yellow-400 font-black text-lg md:text-2xl italic tracking-tighter text-glow-yellow">
                      {entry.score.toLocaleString()}
                    </span>
                    <span className="text-[8px] text-white/20 font-bold">HIGH SCORE</span>
                  </div>
                </motion.div>
              ))}
            </div>
          )
        ) : mpEntries.length === 0 ? (
          <div className="border border-white/10 bg-white/[0.02] p-8 text-center text-white/40 text-xs font-bold tracking-widest uppercase">
            {scope === "friends"
              ? "No duels with friends yet — challenge them in Multiplayer"
              : "No duels recorded yet — be the first"}
          </div>
        ) : (
          <div className="space-y-2">
            {mpEntries.map((entry, idx) => {
              const winRate = mpWinRate(entry);
              return (
                <motion.div
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.02 }}
                  key={entry.user_id}
                  className={`flex items-center justify-between px-4 py-4 border-l-4 ${
                    idx === 0 ? "bg-yellow-400/10 border-yellow-400" : "bg-white/5 border-white/10"
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="font-black text-sm md:text-lg italic text-white/40 w-8">#{idx + 1}</span>

                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/u/${encodeURIComponent(entry.username)}`}
                          className={`font-black tracking-widest truncate uppercase hover:text-yellow-400 transition-colors ${
                            idx === 0 ? "text-yellow-400 text-lg md:text-xl" : "text-white text-sm md:text-lg"
                          }`}
                        >
                          {entry.username}
                        </Link>
                        {user && entry.user_id === user.id && (
                          <span className="text-[8px] md:text-[10px] bg-cyan-400/15 text-cyan-300 px-1.5 py-0.5 font-black italic uppercase border border-cyan-400/30">
                            You
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-white/40 font-bold uppercase">
                        Victories {entry.wins} · Losses {entry.losses}
                        {entry.draws > 0 ? ` · Draws ${entry.draws}` : ""}
                      </span>
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <span className="text-yellow-400 font-black text-lg md:text-2xl italic tracking-tighter text-glow-yellow">
                      {winRate}%
                    </span>
                    <span className="text-[8px] text-white/20 font-bold uppercase">Accuracy</span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default Stats;
