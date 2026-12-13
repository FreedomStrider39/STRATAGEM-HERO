"use client";

import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { motion } from "framer-motion";
import { Trophy, ArrowLeft, BarChart3, AlertCircle, RefreshCw, Users, Globe } from "lucide-react";
import { getRank } from "@/data/stratagems";
import { useAuth } from "@/components/AuthProvider";
import { fetchFriendIds } from "@/lib/social";

interface Entry {
  score: number;
  level: number;
  username: string;
  updated_at: string;
}

type Scope = "global" | "friends";

const Stats = () => {
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();

  // Local preview of the friends board: /stats?demo=1&scope=friends
  const isDemo = searchParams.get("demo") === "1";

  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [scope, setScope] = useState<Scope>(
    isDemo && searchParams.get("scope") === "friends" ? "friends" : "global"
  );

  const demoFriendsBoard: Entry[] = [
    { score: 18420, level: 9, username: "EAGLE_1", updated_at: "" },
    { score: 16250, level: 8, username: "LIBERTY_4E", updated_at: "" },
    { score: 14880, level: 8, username: "BUGSTOMPER", updated_at: "" },
    { score: 12100, level: 7, username: "YOU", updated_at: "" },
    { score: 9340, level: 6, username: "MASTER_CHIEF", updated_at: "" },
  ];

  const fetchLeaderboard = async (nextScope: Scope = scope) => {
    setIsRefreshing(true);
    setLoading(true);

    if (isDemo && nextScope === "friends") {
      setEntries(demoFriendsBoard);
      setError(null);
      setLoading(false);
      setIsRefreshing(false);
      return;
    }

    try {
      let query = supabase
        .from("leaderboard")
        .select("score, level, user_id, updated_at")
        .order("score", { ascending: false })
        .limit(50);

      if (nextScope === "friends") {
        if (!user) {
          setEntries([]);
          setError(null);
          return;
        }
        const friendIds = await fetchFriendIds(user.id);
        query = query.in("user_id", [user.id, ...friendIds]);
      }

      const { data: scores, error: scoreError } = await query;
      if (scoreError) throw scoreError;

      if (!scores || scores.length === 0) {
        setEntries([]);
        setError(null);
        return;
      }

      const userIds = scores.map((s) => s.user_id);
      const { data: profiles, error: profileError } = await supabase
        .from("profiles")
        .select("id, username")
        .in("id", userIds);

      if (profileError) throw profileError;

      setEntries(
        scores.map((score) => ({
          score: score.score,
          level: score.level,
          updated_at: score.updated_at || "",
          username: profiles?.find((p) => p.id === score.user_id)?.username || "HELLDIVER",
        }))
      );
      setError(null);
    } catch (err: any) {
      console.error("Stats Fetch Error:", err);
      setError("INTEL OFFLINE");
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!authLoading) fetchLeaderboard(scope);
  }, [scope, authLoading]);

  const demoColors: Record<string, string> = {
    EAGLE_1: "#38bdf8",
    "LIBERTY_4E": "#34d399",
    BUGSTOMPER: "#f472b6",
    YOU: "#facc15",
    MASTER_CHIEF: "#fb923c",
  };

  const profileLink = (name: string) =>
    isDemo
      ? `/u/demo?name=${encodeURIComponent(name)}&color=${encodeURIComponent(
          demoColors[name] ?? "#38bdf8"
        )}`
      : `/u/${encodeURIComponent(name)}`;

  return (
    <div className="min-h-screen bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen overflow-y-auto">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 border-b-2 border-yellow-400/30 pb-6 gap-4">
          <div className="flex items-center gap-3">
            {scope === "friends" ? (
              <Users className="w-8 h-8 text-yellow-400" />
            ) : (
              <BarChart3 className="w-8 h-8 text-yellow-400" />
            )}
            <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase text-glow-yellow">
              {scope === "friends" ? "FRIENDS STATS" : "GLOBAL STATS"}
              {isDemo && (
                <span className="ml-3 align-middle text-[9px] font-black not-italic tracking-widest bg-cyan-400 text-black px-2 py-0.5">
                  DEMO
                </span>
              )}
            </h1>
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={() => fetchLeaderboard(scope)}
              disabled={isRefreshing}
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

        {/* Scope toggle */}
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => setScope("global")}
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
            className={`flex items-center gap-2 px-5 py-2.5 text-[10px] md:text-xs font-black tracking-widest uppercase border transition-colors ${
              scope === "friends"
                ? "bg-yellow-400 text-black border-yellow-400"
                : "text-white/40 border-white/10 hover:text-yellow-400 hover:border-yellow-400/40"
            }`}
          >
            <Users size={14} /> Friends
          </button>
        </div>

        {scope === "friends" && !user && !isDemo ? (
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
        ) : entries.length === 0 ? (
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
                        to={profileLink(entry.username)}
                        className={`font-black tracking-widest truncate uppercase hover:text-yellow-400 transition-colors ${
                          idx === 0 ? "text-yellow-400 text-lg md:text-xl" : "text-white text-sm md:text-lg"
                        }`}
                      >
                        {entry.username}
                      </Link>
                      <span className="text-[8px] md:text-[10px] bg-yellow-400/20 text-yellow-400 px-1.5 py-0.5 font-black italic uppercase border border-yellow-400/30">
                        {getRank(entry.score)}
                      </span>
                    </div>
                    <span className="text-[10px] text-white/40 font-bold">MAX ROUND: {entry.level}</span>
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
        )}
      </div>
    </div>
  );
};

export default Stats;
