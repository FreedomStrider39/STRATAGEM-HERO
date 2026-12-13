"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Users,
  UserPlus,
  Search,
  Check,
  X,
  Loader2,
  ShieldCheck,
  Clock,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { toast } from "sonner";
import PlayerAvatar from "@/components/PlayerAvatar";
import {
  FriendEntry,
  Profile,
  fetchFriends,
  removeFriendship,
  respondToRequest,
  searchProfiles,
  sendFriendRequest,
} from "@/lib/social";

const Social = () => {
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();

  // Local preview: /social?demo=1 renders sample contacts without the database.
  const isDemo = searchParams.get("demo") === "1";

  const demoProfile = (
    id: string,
    username: string,
    color: string
  ): Profile => ({
    id,
    username,
    bio: null,
    avatar_url: null,
    avatar_color: color,
    avatar_icon: null,
    banner_color: null,
    banner_url: null,
    favorite_stratagem: null,
  });

  const demoFriends: FriendEntry[] = [
    { friendshipId: "d1", user: demoProfile("d1", "EAGLE_1", "#38bdf8"), status: "accepted", outgoing: false },
    { friendshipId: "d2", user: demoProfile("d2", "BUGSTOMPER", "#f472b6"), status: "accepted", outgoing: false },
    { friendshipId: "d3", user: demoProfile("d3", "LIBERTY_4E", "#34d399"), status: "accepted", outgoing: false },
    { friendshipId: "d4", user: demoProfile("d4", "SAMPLE_KING", "#facc15"), status: "pending", outgoing: false },
    { friendshipId: "d5", user: demoProfile("d5", "HELLDIVER_X", "#a78bfa"), status: "pending", outgoing: true },
  ];

  const demoResults: Profile[] = [
    demoProfile("d6", "MASTER_CHIEF", "#fb923c"),
    demoProfile("d7", "DIVEDEEP", "#22d3ee"),
  ];

  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (isDemo) {
      setFriends(demoFriends);
      setResults(demoResults);
      setLoading(false);
      return;
    }
    if (!user) {
      setFriends([]);
      setLoading(false);
      return;
    }
    try {
      setFriends(await fetchFriends(user.id));
    } catch (err) {
      console.error("Friends load failed:", err);
      toast.error("COULD NOT LOAD FRIENDS");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isDemo]);

  useEffect(() => {
    if (!authLoading) load();
  }, [authLoading, load]);

  const accepted = friends.filter((f) => f.status === "accepted");
  const incoming = friends.filter((f) => f.status === "pending" && !f.outgoing);
  const outgoing = friends.filter((f) => f.status === "pending" && f.outgoing);

  const knownIds = friends.map((f) => f.user.id);

  // Demo mode links every sample player to a populated preview profile.
  const profileHref = (p: Profile) =>
    isDemo
      ? `/u/demo?name=${encodeURIComponent(p.username ?? "HELLDIVER")}&color=${encodeURIComponent(
          p.avatar_color ?? "#38bdf8"
        )}`
      : `/u/${encodeURIComponent(p.username ?? "")}`;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemo || !user) return;
    setSearching(true);
    try {
      const found = await searchProfiles(query, [...knownIds, user.id]);
      setResults(found);
    } catch (err) {
      console.error("Search failed:", err);
      toast.error("SEARCH FAILED");
    } finally {
      setSearching(false);
    }
  };

  const add = async (target: Profile) => {
    if (!user || isDemo) return;
    setBusyId(target.id);
    try {
      await sendFriendRequest(user.id, target.id);
      toast.success(`REQUEST SENT TO ${target.username ?? "HELLDIVER"}`);
      setResults((prev) => prev.filter((p) => p.id !== target.id));
      await load();
    } catch (err: any) {
      toast.error(String(err?.message ?? "REQUEST FAILED").toUpperCase());
    } finally {
      setBusyId(null);
    }
  };

  const accept = async (entry: FriendEntry) => {
    if (isDemo) return;
    setBusyId(entry.friendshipId);
    try {
      await respondToRequest(entry.friendshipId, "accepted");
      toast.success(`${entry.user.username ?? "HELLDIVER"} ADDED`);
      await load();
    } catch {
      toast.error("COULD NOT ACCEPT REQUEST");
    } finally {
      setBusyId(null);
    }
  };

  const decline = async (entry: FriendEntry) => {
    if (isDemo) return;
    setBusyId(entry.friendshipId);
    try {
      await respondToRequest(entry.friendshipId, "declined");
      await load();
    } catch {
      toast.error("COULD NOT DECLINE REQUEST");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (entry: FriendEntry) => {
    if (isDemo) return;
    setBusyId(entry.friendshipId);
    try {
      await removeFriendship(entry.friendshipId);
      toast.success("REMOVED");
      await load();
    } catch {
      toast.error("COULD NOT REMOVE");
    } finally {
      setBusyId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
      </div>
    );
  }

  if (!user && !isDemo) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen">
        <div className="text-center space-y-6">
          <ShieldCheck className="w-16 h-16 text-yellow-400 mx-auto" />
          <h1 className="text-2xl font-black italic tracking-widest uppercase">Enrollment required</h1>
          <Link
            to="/login"
            className="inline-block bg-yellow-400 text-black px-8 py-4 font-black hover:bg-yellow-500 transition-all uppercase"
          >
            Proceed to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0c0c] text-white p-4 md:p-12 crt-screen overflow-y-auto">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 border-b-2 border-yellow-400/30 pb-6 gap-4">
          <div className="flex items-center gap-3">
            <Users className="w-8 h-8 text-yellow-400" />
            <div>
              <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase text-glow-yellow leading-none">
                Social
                {isDemo && (
                  <span className="ml-3 align-middle text-[9px] font-black not-italic tracking-widest bg-cyan-400 text-black px-2 py-0.5">
                    DEMO
                  </span>
                )}
              </h1>
              <p className="text-[10px] md:text-xs font-bold tracking-[0.25em] text-white/40 uppercase mt-1">
                Squad roster Â· {accepted.length} contact{accepted.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 self-start md:self-auto">
            <Link
              to="/auth"
              className="border border-white/10 text-white/50 px-4 py-2 font-black tracking-widest text-xs uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-colors"
            >
              My profile
            </Link>
            <Link
              to="/"
              className="flex items-center gap-2 bg-yellow-400 text-black px-4 py-2 font-black tracking-widest text-xs uppercase hover:bg-yellow-500 transition-colors"
            >
              <ArrowLeft size={16} /> Back
            </Link>
          </div>
        </div>

        {/* Add a helldiver */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/[0.03] border border-white/10 p-5 md:p-6 mb-6"
        >
          <div className="flex items-center gap-2 mb-3">
            <UserPlus className="w-4 h-4 text-yellow-400" />
            <span className="text-[10px] font-black tracking-[0.25em] uppercase text-white/50">
              Add a helldiver
            </span>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value.toUpperCase())}
                placeholder="SEARCH BY USERNAME"
                maxLength={12}
                className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-white font-bold tracking-widest focus:outline-none focus:border-yellow-400 transition-all placeholder:text-white/20 placeholder:text-[10px]"
              />
            </div>
            <button
              type="submit"
              disabled={searching || query.trim().length < 2}
              className="bg-yellow-400 text-black px-5 py-3 font-black text-xs tracking-widest uppercase hover:bg-yellow-500 disabled:opacity-30 transition-all"
            >
              {searching ? <Loader2 size={16} className="animate-spin" /> : "Search"}
            </button>
          </form>

          {results.length > 0 && (
            <div className="mt-4 space-y-2">
              {results.map((profile) => (
                <div
                  key={profile.id}
                  className="flex items-center justify-between bg-black/40 border border-white/10 p-2.5"
                >
                  <Link to={profileHref(profile)} className="flex items-center gap-3 min-w-0">
                    <PlayerAvatar profile={profile} size={34} />
                    <span className="font-black tracking-widest uppercase text-sm truncate">
                      {profile.username ?? "HELLDIVER"}
                    </span>
                  </Link>
                  <button
                    onClick={() => add(profile)}
                    disabled={busyId === profile.id}
                    className="text-[10px] font-black tracking-widest uppercase border border-yellow-400/50 text-yellow-400 px-3 py-1.5 hover:bg-yellow-400 hover:text-black transition-colors disabled:opacity-40"
                  >
                    {busyId === profile.id ? "..." : "Add"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </motion.div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Incoming requests */}
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Clock className="w-4 h-4 text-yellow-400" />
                <h2 className="text-sm md:text-lg font-black italic uppercase tracking-tight">
                  Requests
                </h2>
                {incoming.length > 0 && (
                  <span className="text-[9px] font-black bg-yellow-400 text-black px-1.5 py-0.5">
                    {incoming.length}
                  </span>
                )}
              </div>

              {incoming.length === 0 && outgoing.length === 0 ? (
                <p className="text-[10px] font-bold tracking-widest uppercase text-white/25 border border-white/10 bg-white/[0.02] px-4 py-3">
                  No pending requests
                </p>
              ) : (
                <div className="space-y-2">
                  {incoming.map((entry) => (
                    <div
                      key={entry.friendshipId}
                      className="flex items-center justify-between bg-yellow-400/[0.06] border border-yellow-400/20 p-2.5"
                    >
                      <Link
                        to={profileHref(entry.user)}
                        className="flex items-center gap-3 min-w-0"
                      >
                        <PlayerAvatar profile={entry.user} size={34} />
                        <span className="font-black tracking-widest uppercase text-sm truncate">
                          {entry.user.username ?? "HELLDIVER"}
                        </span>
                      </Link>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => accept(entry)}
                          disabled={busyId === entry.friendshipId}
                          className="flex items-center gap-1 text-[10px] font-black tracking-widest uppercase bg-yellow-400 text-black px-3 py-1.5 hover:bg-yellow-500 transition-colors disabled:opacity-40"
                        >
                          <Check size={12} /> Accept
                        </button>
                        <button
                          onClick={() => decline(entry)}
                          disabled={busyId === entry.friendshipId}
                          className="text-[10px] font-black tracking-widest uppercase border border-white/20 text-white/50 px-3 py-1.5 hover:text-red-400 hover:border-red-400/50 transition-colors disabled:opacity-40"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  ))}

                  {outgoing.map((entry) => (
                    <div
                      key={entry.friendshipId}
                      className="flex items-center justify-between bg-white/[0.03] border border-white/10 p-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerAvatar profile={entry.user} size={34} />
                        <div className="flex flex-col min-w-0">
                          <span className="font-black tracking-widest uppercase text-sm truncate">
                            {entry.user.username ?? "HELLDIVER"}
                          </span>
                          <span className="text-[8px] font-bold tracking-widest uppercase text-white/30">
                            Awaiting response
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => remove(entry)}
                        disabled={busyId === entry.friendshipId}
                        className="text-white/30 hover:text-red-400 transition-colors disabled:opacity-40"
                        title="Cancel request"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Friends */}
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Users className="w-4 h-4 text-yellow-400" />
                <h2 className="text-sm md:text-lg font-black italic uppercase tracking-tight">
                  Contacts
                </h2>
                <span className="text-[10px] font-bold text-white/30 uppercase tracking-widest">
                  {accepted.length}
                </span>
              </div>

              {accepted.length === 0 ? (
                <p className="text-[10px] font-bold tracking-widest uppercase text-white/25 border border-white/10 bg-white/[0.02] px-4 py-3">
                  Your squad is empty â€” search a username above
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {accepted.map((entry) => (
                    <div
                      key={entry.friendshipId}
                      className="flex items-center justify-between bg-white/5 border border-white/10 p-2.5"
                    >
                      <Link
                        to={profileHref(entry.user)}
                        className="flex items-center gap-3 min-w-0"
                      >
                        <PlayerAvatar profile={entry.user} size={36} />
                        <span className="font-black tracking-widest uppercase text-sm truncate">
                          {entry.user.username ?? "HELLDIVER"}
                        </span>
                      </Link>
                      <button
                        onClick={() => remove(entry)}
                        disabled={busyId === entry.friendshipId}
                        className="text-white/20 hover:text-red-400 transition-colors disabled:opacity-40"
                        title="Remove friend"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default Social;
