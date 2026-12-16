"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ShieldCheck,
  Trophy,
  Target,
  Zap,
  Activity,
  UserPlus,
  Check,
  X,
  Settings,
  CalendarDays,
  Backpack,
  Bird,
  Car,
  Cpu,
  Crosshair,
  Flag,
  Flame,
  Package,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import PlayerAvatar from "@/components/PlayerAvatar";
import RankProgress from "@/components/RankProgress";
import LoadingScreen from "@/components/LoadingScreen";
import { getRank, RANKS } from "@/data/stratagems";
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
import { StreakInfo, fetchStreak } from "@/lib/streak";
import { fetchLifetimeScore, getRankProgress } from "@/lib/ranks";

const formatDuration = (seconds: number) => {
  if (!seconds) return "N/A";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
};

/** Category order matches the roster grouping in the Encyclopedia. */
const CATEGORY_ORDER = [
  "Orbital",
  "Eagle",
  "Support",
  "Backpack",
  "Vehicle",
  "Sentry",
  "Emplacement",
  "Mission",
] as const;

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  Orbital: <Crosshair size={11} />,
  Eagle: <Bird size={11} />,
  Support: <Package size={11} />,
  Backpack: <Backpack size={11} />,
  Vehicle: <Car size={11} />,
  Sentry: <Cpu size={11} />,
  Emplacement: <Target size={11} />,
  Mission: <Flag size={11} />,
};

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
  const { user } = useAuth();

  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [best, setBest] = useState<{ score: number; level: number } | null>(null);
  const [streak, setStreak] = useState<StreakInfo | null>(null);
  // Career score across all finished runs; drives the rank badge and bar.
  const [lifetimeScore, setLifetimeScore] = useState<number | null>(null);
  const [friendship, setFriendship] = useState<FriendEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const row = await fetchProfileByUsername(decodeURIComponent(username));
      setProfile(row);

      if (!row) {
        setLoading(false);
        return;
      }

      const [statsRow, bestRow, streakRow, lifetimeRow] = await Promise.all([
        fetchPlayerStats(row.id),
        supabase
          .from("leaderboard")
          .select("score, level")
          .eq("user_id", row.id)
          .maybeSingle(),
        fetchStreak(row.id),
        fetchLifetimeScore(row.id),
      ]);

      setStats(statsRow);
      setBest(bestRow.data ?? null);
      setStreak(streakRow);
      setLifetimeScore(lifetimeRow);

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
  }, [username, user]);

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
    return <LoadingScreen />;
  }

  if (!profile) {
    return (
      <div className="page-scroll bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen">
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
  // Rank comes from career points; fall back to best-run score only if the
  // lifetime-rank SQL patch has not been applied yet.
  const rankScore = lifetimeScore ?? best?.score ?? 0;
  const rankInfo = getRankProgress(rankScore);

  return (
    <div className="page-scroll bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <Link
            to={user ? "/social" : "/"}
            className="flex items-center gap-2 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
          >
            <ArrowLeft size={16} /> Back
          </Link>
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

            {isMe && (
              <Link
                to="/auth"
                title="Edit profile"
                aria-label="Edit profile"
                className="absolute top-3 right-3 z-10 p-2 bg-black/60 border border-white/20 text-white/60 hover:text-yellow-400 hover:border-yellow-400/60 transition-colors"
              >
                <Settings size={16} />
              </Link>
            )}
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
                    {getRank(rankScore)}
                  </span>
                  <span className="flex items-center gap-1 text-[9px] md:text-[10px] font-bold tracking-widest uppercase text-white/35">
                    <CalendarDays size={10} /> Enlisted{" "}
                    {profile.created_at
                      ? new Date(profile.created_at).toLocaleDateString(undefined, {
                          month: "short",
                          year: "numeric",
                        })
                      : "N/A"}
                  </span>
                  <span
                    className="flex items-center gap-1 text-[9px] md:text-[10px] font-black tracking-widest uppercase text-orange-400 border border-orange-500/40 bg-orange-500/10 px-1.5 py-0.5"
                  >
                    <Flame size={10} className="fill-orange-400" /> {streak?.current ?? 0}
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

            <div className="mt-4 w-full max-w-sm">
              <RankProgress score={rankScore} />
            </div>

            {/* Friend actions */}
            {!isMe && user && (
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
            {!isMe && !user && (
              <p className="mt-5 text-[10px] font-bold tracking-widest uppercase text-white/30">
                <Link to="/login" className="text-yellow-400 hover:underline">
                  Sign in
                </Link>{" "}
                to add this helldiver
              </p>
            )}
          </div>
        </motion.div>

        {/* Lifetime stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 mt-4">
          <StatCard
            label="Career score"
            value={lifetimeScore !== null ? lifetimeScore.toLocaleString() : "N/A"}
            icon={<Trophy size={11} />}
            accent="text-yellow-400"
          />
          <StatCard
            label="Best score"
            value={best?.score ? best.score.toLocaleString() : "N/A"}
            icon={<Trophy size={11} />}
            accent="text-yellow-400"
          />
          <StatCard
            label="Best round"
            value={Math.max(best?.level ?? 0, stats?.best_round ?? 0) || "N/A"}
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
            label="Perfect runs"
            value={stats?.perfect_runs ?? 0}
            icon={<ShieldCheck size={11} />}
            accent="text-emerald-400"
          />
          <StatCard
            label="Jammers destroyed"
            value={stats?.disruptors_destroyed ?? 0}
            icon={<Zap size={11} />}
            accent="text-purple-400"
          />
          <StatCard
            label="Fastest code"
            value={
              stats?.fastest_code_ms
                ? `${(stats.fastest_code_ms / 1000).toFixed(2)}s`
                : "N/A"
            }
            icon={<Zap size={11} />}
            accent="text-yellow-400"
          />
          <StatCard
            label="Time played"
            value={formatDuration(stats?.playtime_seconds ?? 0)}
            icon={<Activity size={11} />}
            accent="text-white"
          />
        </div>

        {/* Rank ladder — every tier with the career points needed */}
        <div className="mt-6">
          <div className="flex items-center gap-2 mb-2.5">
            <Trophy size={12} className="text-yellow-400/60" />
            <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-white/35">
              Rank ladder
            </span>
            <div className="flex-1 h-px bg-white/10" />
            <span className="text-[8px] md:text-[10px] font-black tracking-[0.2em] uppercase text-white/35 tabular-nums">
              {lifetimeScore !== null
                ? `${rankScore.toLocaleString()} career pts`
                : "Career score unavailable"}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {[...RANKS]
              .sort((a, b) => a.minScore - b.minScore)
              .map((rank) => {
                const isCurrent = rank.name === rankInfo.current.name;
                const reached = rankScore >= rank.minScore;
                return (
                  <div
                    key={rank.name}
                    className={`flex flex-col px-2.5 py-2 border min-w-0 ${
                      isCurrent
                        ? "border-yellow-400/70 bg-yellow-400/10 shadow-[0_0_14px_rgba(250,204,21,0.2)]"
                        : reached
                        ? "border-yellow-400/20 bg-white/[0.03]"
                        : "border-white/5 bg-black/20"
                    }`}
                  >
                    <span
                      className={`text-[9px] md:text-[11px] font-black uppercase tracking-wider truncate ${
                        isCurrent
                          ? "text-yellow-400"
                          : reached
                          ? "text-white/70"
                          : "text-white/25"
                      }`}
                    >
                      {rank.name}
                    </span>
                    <span
                      className={`text-[8px] md:text-[10px] font-bold tabular-nums ${
                        reached ? "text-white/45" : "text-white/20"
                      }`}
                    >
                      {rank.minScore.toLocaleString()} pts{isCurrent ? " · YOU" : ""}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Deployments by category */}
        <div className="mt-6">
          <div className="flex items-center gap-2 mb-2.5">
            <Crosshair size={12} className="text-yellow-400/60" />
            <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-white/35">
              Deployments by category
            </span>
            <div className="flex-1 h-px bg-white/10" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3">
            {CATEGORY_ORDER.map((category) => {
              const deployments = stats?.category_deployments;
              // An empty object means "never tracked" (old profiles) -> N/A.
              // Once any category exists, missing keys are genuine zeros.
              const tracked = !!deployments && Object.keys(deployments).length > 0;
              const count = tracked ? deployments![category] ?? 0 : null;
              return (
                <StatCard
                  key={category}
                  label={category}
                  value={count === null ? "N/A" : count.toLocaleString()}
                  icon={CATEGORY_ICONS[category]}
                  accent={count ? "text-yellow-400" : "text-white/35"}
                  valueClass="text-base md:text-xl"
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Profile;
