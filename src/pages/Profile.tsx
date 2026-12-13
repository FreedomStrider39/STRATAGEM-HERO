"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Loader2,
  ShieldCheck,
  Trophy,
  Target,
  Zap,
  Activity,
  UserPlus,
  Check,
  X,
  Pencil,
  CalendarDays,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import PlayerAvatar from "@/components/PlayerAvatar";
import { getRank, STRATAGEMS } from "@/data/stratagems";
import {
  FriendEntry,
  PlayerStats,
  Profile as ProfileRow,
  fetchFriends,
  fetchPlayerStats,
  fetchProfileByUsername,
  removeFriendship,
  respondToRequest,
  sendFriendRequest,
} from "@/lib/social";
import { toast } from "sonner";

const StatCard = ({
  label,
  value,
  icon,
  accent = "text-yellow-400",
  valueClass = "text-lg md:text-2xl",
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  accent?: string;
  valueClass?: string;
}) => (
  <div className="bg-black/40 border border-white/10 p-3 md:p-4 flex flex-col gap-1">
    <div className="flex items-center gap-1.5 text-white/35">
      {icon}
      <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase">{label}</span>
    </div>
    <span className={`${valueClass} font-black italic leading-tight ${accent}`}>{value}</span>
  </div>
);

const Profile = () => {
  const { username = "" } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const isDemo = username.toLowerCase() === "demo";

  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [best, setBest] = useState<{ score: number; level: number } | null>(null);
  const [friendship, setFriendship] = useState<FriendEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    // Local preview: /u/demo renders the page with sample data and never
    // touches the database.
    if (isDemo) {
      const demoName = (searchParams.get("name") || "DEMO_HELLDIVER").toUpperCase().slice(0, 16);
      const demoColor = searchParams.get("color") || "#38bdf8";

      // Deterministic sample stats so every sample player looks distinct.
      const seed = [...demoName].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
      const runs = 12 + (seed % 60);
      const codes = runs * (3 + (seed % 9));
      const arrows = codes * (4 + (seed % 5));
      const bestCombo = 3 + (seed % 12);
      const perfect = Math.floor(codes * 0.2) + (seed % 30);
      const bestScore = 2500 + (seed % 47) * 400;
      const bestLevel = 3 + (seed % 10);

      setProfile({
        id: "demo",
        username: demoName,
        bio: `FOR SUPER EARTH. SAMPLE ENTHUSIAST.\nCurrently deployed against ${seed % 2 === 0 ? "Automatons" : "Terminids"}.\nMotto: ${seed % 3 === 0 ? "a 500kg a day keeps the Bile Titan away." : seed % 3 === 1 ? "democracy is best served orbital." : "every bug is a footnote."}`,
        avatar_url: null,
        avatar_color: demoColor,
        avatar_icon: "eagle",
        banner_color: "#7c3aed",
        banner_url: null,
        favorite_stratagem: STRATAGEMS[seed % STRATAGEMS.length]?.name ?? "Eagle 500kg Bomb",
        created_at: "2026-01-15T12:00:00Z",
      });
      setStats({
        user_id: "demo",
        runs,
        codes,
        arrows,
        best_combo: bestCombo,
        perfect_codes: perfect,
      });
      setBest({ score: bestScore, level: bestLevel });
      setFriendship(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const row = await fetchProfileByUsername(decodeURIComponent(username));
      setProfile(row);

      if (!row) {
        setLoading(false);
        return;
      }

      const [statsRow, bestRow] = await Promise.all([
        fetchPlayerStats(row.id),
        supabase
          .from("leaderboard")
          .select("score, level")
          .eq("user_id", row.id)
          .maybeSingle(),
      ]);

      setStats(statsRow);
      setBest(bestRow.data ?? null);

      if (user && user.id !== row.id) {
        const mine = await fetchFriends(user.id);
        setFriendship(mine.find((f) => f.user.id === row.id) ?? null);
      } else {
        setFriendship(null);
      }
    } catch (err) {
      console.error("Profile load failed:", err);
    } finally {
      setLoading(false);
    }
  }, [username, user, isDemo, searchParams]);

  useEffect(() => {
    load();
  }, [load]);

  const addFriend = async () => {
    if (!user || !profile) return;
    setBusy(true);
    try {
      await sendFriendRequest(user.id, profile.id);
      toast.success("REQUEST SENT");
      await load();
    } catch (err: any) {
      toast.error(String(err?.message ?? "REQUEST FAILED").toUpperCase());
    } finally {
      setBusy(false);
    }
  };

  const acceptFriend = async () => {
    if (!friendship) return;
    setBusy(true);
    try {
      await respondToRequest(friendship.friendshipId, "accepted");
      await load();
    } catch {
      toast.error("COULD NOT ACCEPT");
    } finally {
      setBusy(false);
    }
  };

  const removeFriend = async () => {
    if (!friendship) return;
    setBusy(true);
    try {
      await removeFriendship(friendship.friendshipId);
      toast.success("REMOVED");
      await load();
    } catch {
      toast.error("COULD NOT REMOVE");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen">
        <div className="text-center space-y-6">
          <ShieldCheck className="w-16 h-16 text-yellow-400 mx-auto" />
          <h1 className="text-2xl font-black italic tracking-widest uppercase">Helldiver not found</h1>
          <Link
            to="/"
            className="inline-block bg-yellow-400 text-black px-8 py-4 font-black hover:bg-yellow-500 transition-all uppercase"
          >
            Return
          </Link>
        </div>
      </div>
    );
  }

  const isMe = user?.id === profile.id;
  const bannerColor = profile.banner_color || "#121616";
  const favorite = profile.favorite_stratagem;

  return (
    <div className="min-h-screen bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen overflow-y-auto">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <Link
            to={user ? "/social" : "/"}
            className="flex items-center gap-2 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
          >
            <ArrowLeft size={16} /> Back
          </Link>
          {isMe && (
            <Link
              to="/auth"
              className="flex items-center gap-2 border border-white/10 text-white/50 px-3 py-2 text-[10px] font-black tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-colors"
            >
              <Pencil size={12} /> Edit profile
            </Link>
          )}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-white/10 overflow-hidden"
        >
          {/* Banner */}
          <div
            className="h-28 md:h-40 relative"
            style={
              profile.banner_url
                ? undefined
                : {
                    background: `linear-gradient(120deg, ${bannerColor} 0%, #0a0c0c 100%)`,
                  }
            }
          >
            {profile.banner_url && (
              <img src={profile.banner_url} alt="" className="w-full h-full object-cover" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0a0c0c] via-transparent to-transparent" />
          </div>

          {/* Identity */}
          <div className="px-5 md:px-8 pb-8 pt-4 -mt-12 relative">
            <div className="flex items-end gap-4 md:gap-5">
              <PlayerAvatar profile={profile} size={84} className="border-2 shadow-[0_0_30px_rgba(0,0,0,0.6)]" />
              <div className="pb-2 min-w-0 flex-1">
                <h1 className="text-xl md:text-4xl font-black italic uppercase leading-[1.1] tracking-tight break-words">
                  {profile.username ?? "HELLDIVER"}
                </h1>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <span className="text-[9px] md:text-[10px] font-black tracking-widest uppercase bg-yellow-400 text-black px-1.5 py-0.5">
                    {getRank(best?.score ?? 0)}
                  </span>
                  <span className="flex items-center gap-1 text-[9px] md:text-[10px] font-bold tracking-widest uppercase text-white/35">
                    <CalendarDays size={10} /> Enlisted{" "}
                    {profile.created_at
                      ? new Date(profile.created_at).toLocaleDateString(undefined, {
                          month: "short",
                          year: "numeric",
                        })
                      : "—"}
                  </span>
                </div>
              </div>
            </div>

            {profile.bio && (
              <p className="mt-4 text-xs md:text-sm text-white/60 leading-relaxed whitespace-pre-wrap">
                {profile.bio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-4">
              {favorite && (
                <span className="flex items-center gap-1.5 text-[9px] font-black tracking-widest uppercase text-yellow-400/80 border border-yellow-400/30 bg-yellow-400/5 px-2 py-1">
                  <Target size={10} /> {favorite}
                </span>
              )}
            </div>

            {/* Friend actions */}
            {!isMe && user && !isDemo && (
              <div className="mt-5">
                {!friendship && (
                  <button
                    onClick={addFriend}
                    disabled={busy}
                    className="flex items-center gap-2 bg-yellow-400 text-black px-5 py-3 font-black text-xs tracking-widest uppercase hover:bg-yellow-500 transition-all disabled:opacity-40"
                  >
                    <UserPlus size={14} /> Add friend
                  </button>
                )}
                {friendship?.status === "pending" && !friendship.outgoing && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={acceptFriend}
                      disabled={busy}
                      className="flex items-center gap-2 bg-yellow-400 text-black px-5 py-3 font-black text-xs tracking-widest uppercase hover:bg-yellow-500 transition-all disabled:opacity-40"
                    >
                      <Check size={14} /> Accept request
                    </button>
                    <button
                      onClick={removeFriend}
                      disabled={busy}
                      className="flex items-center gap-2 border border-white/20 text-white/50 px-4 py-3 font-black text-xs tracking-widest uppercase hover:text-red-400 transition-all disabled:opacity-40"
                    >
                      <X size={14} /> Decline
                    </button>
                  </div>
                )}
                {friendship?.status === "pending" && friendship.outgoing && (
                  <button
                    onClick={removeFriend}
                    disabled={busy}
                    className="border border-white/20 text-white/50 px-5 py-3 font-black text-xs tracking-widest uppercase hover:text-red-400 transition-all disabled:opacity-40"
                  >
                    Request pending — cancel
                  </button>
                )}
                {friendship?.status === "accepted" && (
                  <button
                    onClick={removeFriend}
                    disabled={busy}
                    className="border border-white/20 text-white/50 px-5 py-3 font-black text-xs tracking-widest uppercase hover:text-red-400 transition-all disabled:opacity-40"
                  >
                    Friends — remove
                  </button>
                )}
              </div>
            )}
            {!isMe && !user && !isDemo && (
              <p className="mt-5 text-[10px] font-bold tracking-widest uppercase text-white/30">
                <Link to="/login" className="text-yellow-400 hover:underline">
                  Sign in
                </Link>{" "}
                to add this helldiver
              </p>
            )}
          </div>
        </motion.div>

        {/* Best run */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 mt-4">
          <StatCard
            label="Best score"
            value={best?.score ? best.score.toLocaleString() : "—"}
            icon={<Trophy size={11} />}
            accent="text-yellow-400"
          />
          <StatCard
            label="Best round"
            value={best?.level ?? "—"}
            icon={<Target size={11} />}
            accent="text-yellow-400"
          />
          <StatCard
            label="Games played"
            value={stats?.runs ?? 0}
            icon={<Activity size={11} />}
            accent="text-white"
          />
          <StatCard
            label="Stratagems called"
            value={stats?.codes ?? 0}
            icon={<Zap size={11} />}
            accent="text-white"
          />
          <StatCard
            label="Arrows entered"
            value={stats?.arrows ?? 0}
            icon={<Zap size={11} />}
            accent="text-white"
          />
          <StatCard
            label="Best combo"
            value={stats?.best_combo ?? 0}
            icon={<Zap size={11} />}
            accent="text-cyan-400"
          />
          <StatCard
            label="Perfect codes"
            value={stats?.perfect_codes ?? 0}
            icon={<ShieldCheck size={11} />}
            accent="text-emerald-400"
          />
          <StatCard
            label="Rank"
            value={getRank(best?.score ?? 0)}
            icon={<Trophy size={11} />}
            accent="text-yellow-400"
            valueClass="text-sm md:text-lg"
          />
        </div>
      </div>
    </div>
  );
};

export default Profile;
