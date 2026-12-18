"use client";

import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useStratagemGame } from "@/hooks/useStratagemGame";
import StratagemDisplay from "@/components/StratagemDisplay";
import TouchControls from "@/components/TouchControls";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, CheckCircle2, Trophy, Zap, BarChart3, LogOut, LogIn, Loader2, X, Globe, Book, Target, ShieldAlert, User as UserIcon, Volume2, VolumeX, Activity, Users, Coffee, Flame, Share2, Clock, Gamepad2 } from "lucide-react";
import { getRank } from "@/data/stratagems";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import { toast } from "sonner";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import RankProgress from "@/components/RankProgress";
import LoadingScreen from "@/components/LoadingScreen";
import { InputMethod, isInputMethod } from "@/lib/keybinds";
import { StreakInfo, fetchStreak, recordDailyStreak } from "@/lib/streak";
import {
  addLocalLifetimeScore,
  ensureLocalLifetimeScore,
  fetchLifetimeScore,
  recordRunScore,
} from "@/lib/ranks";
import { audioManager } from "@/utils/audio";
import { appUrl, shareResultScreenshot } from "@/lib/share";

const LOCAL_BEST_KEY = "stratagemHeroPersonalBest";

const readLocalBest = () => {
  try {
    return Number(localStorage.getItem(LOCAL_BEST_KEY)) || 0;
  } catch {
    return 0;
  }
};

const Game = () => {
  const navigate = useNavigate();
  const { user, signOut, loading: authLoading } = useAuth();
  const [inputMethod, setInputMethod] = useState<InputMethod>("wasd");

  const {
    gameState,
    score,
    level,
    timeLeft,
    maxTime,
    breakTimeLeft,
    missionQueue,
    currentQueueIndex,
    inputIndex,
    lastInputCorrect,
    isDisrupted,
    showDisruptorDestroyed,
    disruptorBonus,
    activeSequence,
    stats,
    combo,
    startGame,
    abortGame,
    handleInput
  } = useStratagemGame({ inputMethod });

  const [highScore, setHighScore] = useState(0);
  // Name read from the profile row. Deliberately not derived from the volatile
  // auth state: a token refresh or a tab waking up must not make the Profile
  // link vanish from the menu.
  const [profileName, setProfileName] = useState<string | null>(null);
  const username = profileName ?? "HELLDIVER";
  const [isProfileLoading, setIsProfileLoading] = useState(true);
  const [globalRank, setGlobalRank] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [streak, setStreak] = useState<StreakInfo | null>(null);
  // Lifetime score across every finished Normal run; drives the player's rank.
  const [lifetimeScore, setLifetimeScore] = useState(0);
  // New rank name when the finished run earned a promotion (banner on game over).
  const [promotedTo, setPromotedTo] = useState<string | null>(null);
  // Start-screen anthem; only the menu (idle) plays it.
  const { enabled: musicOn, blocked: musicBlocked, toggle: toggleMenuMusic } =
    useMenuMusic(gameState === "idle");
  
  const submissionTriggeredRef = useRef(false);
  const bestBeforeRunRef = useRef(0);
  const lifetimeBeforeRunRef = useRef(0);
  const lifetimeRecordedRef = useRef(false);
  const resultShotRef = useRef<HTMLDivElement>(null);

  // Mode picker: press any key on idle opens this instead of starting straight away.
  const [modePickerOpen, setModePickerOpen] = useState(false);

  const fetchUserData = async () => {
    const localBest = readLocalBest();

    if (!user) {
      setHighScore(localBest);
      setStreak(null);
      setLifetimeScore(ensureLocalLifetimeScore(localBest));
      setIsProfileLoading(false);
      return;
    }
    
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('username, input_method')
        .eq('id', user.id)
        .maybeSingle();
      
      if (profile) {
        setProfileName(profile.username || null);
        if (isInputMethod(profile.input_method)) setInputMethod(profile.input_method);
      }

      const { data: leaderboard } = await supabase
        .from('leaderboard')
        .select('score')
        .eq('user_id', user.id)
        .maybeSingle();

      const serverBest = leaderboard?.score ?? 0;
      setHighScore(Math.max(localBest, serverBest));
      setStreak(await fetchStreak(user.id));
      // Lifetime total from the server; fall back to the local total (seeded
      // with the best run) if the lifetime-rank SQL patch is not applied yet.
      const serverLifetime = await fetchLifetimeScore(user.id);
      setLifetimeScore(
        serverLifetime ?? ensureLocalLifetimeScore(Math.max(localBest, serverBest))
      );
    } catch (err) {
      console.error("Failed to fetch user data:", err);
      setHighScore(localBest);
    } finally {
      setIsProfileLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading) {
      fetchUserData();
    }
  }, [user, authLoading, gameState === "idle"]);

  const fetchGlobalRank = async (currentScore: number) => {
    if (!user) return;
    try {
      const { count } = await supabase
        .from('leaderboard')
        .select('*', { count: 'exact', head: true })
        .gt('score', currentScore);
      
      setGlobalRank((count || 0) + 1);
    } catch (err) {
      console.error("Failed to fetch global rank:", err);
    }
  };

  const submitScore = async () => {
    if (!user || stats.totalScore <= 0 || isSubmitting) return;

    setIsSubmitting(true);
    try {
      if (stats.totalScore > highScore) {
        // Submit through the server RPC: it only touches the caller's own row,
        // only ever raises the score, and rejects implausible values.
        const { error: rpcError } = await supabase.rpc("submit_leaderboard_score", {
          p_score: stats.totalScore,
          p_level: level,
        });

        let error = rpcError;
        if (rpcError) {
          const msg = (rpcError.message || "").toLowerCase();
          const missing =
            rpcError.code === "PGRST202" ||
            msg.includes("could not find the function") ||
            msg.includes("schema cache");
          if (missing) {
            // SQL patch not applied yet: fall back to the legacy direct write
            // so the leaderboard keeps working until the setup script is run.
            const { error: legacyError } = await supabase
              .from('leaderboard')
              .upsert(
                { user_id: user.id, score: stats.totalScore, level },
                { onConflict: 'user_id' }
              );
            error = legacyError;
          }
        }

        if (error) throw error;
        setHighScore(stats.totalScore);
        toast.success("NEW PERSONAL BEST RECORDED!");
      }
      
      await fetchGlobalRank(stats.totalScore > highScore ? stats.totalScore : highScore);
    } catch (err: any) {
      console.error("Score submission failed:", err);
      toast.error("FAILED TO UPLOAD INTEL");
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (gameState === "gameover" && user && stats.totalScore > 0 && !submissionTriggeredRef.current) {
      submissionTriggeredRef.current = true;
      submitScore();
    }
    if (gameState === "playing") {
      submissionTriggeredRef.current = false;
    }
  }, [gameState, user, stats.totalScore]);

  // Snapshot the record when a run starts, so the results screen can animate
  // from the old record to the new one.
  useEffect(() => {
    if (gameState === "playing") {
      bestBeforeRunRef.current = Math.max(readLocalBest(), highScore);
      lifetimeBeforeRunRef.current = lifetimeScore;
    }
  }, [gameState]);

  // Keep personal best even without an account (or when offline).
  useEffect(() => {
    if (gameState !== "gameover" || stats.totalScore <= 0) return;
    const best = Math.max(readLocalBest(), stats.totalScore);
    try {
      localStorage.setItem(LOCAL_BEST_KEY, String(best));
    } catch {
      /* storage unavailable */
    }
    setHighScore((prev) => Math.max(prev, best));
  }, [gameState, stats.totalScore]);

  // Additive only: report the finished run for lifetime profile stats.
  // Purely a side effect - no gameplay code reads this, and deleting this
  // block leaves the game exactly as it was.
  useEffect(() => {
    if (gameState !== "gameover" || !user || stats.totalScore <= 0) return;
    void supabase
      .rpc("record_run", {
        p_codes: stats.codesCalled,
        p_arrows: stats.arrowsEntered,
        p_best_combo: stats.maxCombo,
        p_perfect_codes: stats.perfectCodes,
        p_disruptors: stats.disruptorsDestroyed,
        // The 500kg rescue was retired; the column stays for old data.
        p_trump_cards: 0,
        p_perfect_run: stats.mistakes === 0 ? 1 : 0,
        p_best_round: level,
        p_fastest_ms: stats.fastestCodeMs,
        p_playtime: stats.playtimeSeconds,
      })
      .then(({ error }) => {
        if (error) console.debug("record_run skipped:", error.message);
      });

    // Per-category totals go in their own call: if the column/function is not
    // set up yet, only the new counters are skipped, never the run itself.
    const categories = stats.categoryDeployments;
    if (Object.keys(categories).length > 0) {
      void supabase
        .rpc("record_category_run", { p_counts: categories })
        .then(({ error }) => {
          if (error) console.debug("category stats skipped:", error.message);
        });
    }
  }, [gameState]);

  // Daily streak: finishing a run marks today as played. The server keeps it
  // idempotent, so any number of runs in one day still adds a single day.
  useEffect(() => {
    if (gameState !== "gameover" || !user) return;
    void recordDailyStreak();
  }, [gameState, user]);

  // Lifetime score: every finished run adds its score to the career total that
  // determines rank. Signed-in players add it on the server (atomic RPC);
  // guests - or a missing SQL patch - use the local cumulative total.
  useEffect(() => {
    if (gameState === "playing") {
      lifetimeRecordedRef.current = false;
      setPromotedTo(null);
      return;
    }
    if (gameState === "idle") {
      setPromotedTo(null);
      return;
    }
    if (gameState !== "gameover" || stats.totalScore <= 0) return;
    if (lifetimeRecordedRef.current) return;
    lifetimeRecordedRef.current = true;

    const applyTotal = (total: number) => {
      const before = getRank(lifetimeBeforeRunRef.current);
      const after = getRank(total);
      setLifetimeScore(total);
      if (after !== before) {
        setPromotedTo(after);
        // Let the failure sting play first, then the promotion fanfare.
        window.setTimeout(() => audioManager.playSuccess(), 450);
      }
    };

    const runScore = stats.totalScore;
    if (!user) {
      applyTotal(addLocalLifetimeScore(runScore));
      return;
    }

    void recordRunScore(runScore).then((total) => {
      applyTotal(total ?? addLocalLifetimeScore(runScore));
    });
  }, [gameState, user, stats.totalScore]);

  useEffect(() => {
    const handleGlobalInput = (e: any) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('a') || target.closest('button') || target.closest('input')) return;

      if (gameState === "idle") {
        setModePickerOpen(true);
      } else if (gameState === "gameover") {
        startGame();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (modePickerOpen && e.key === "Escape") {
        setModePickerOpen(false);
      }
    };

    window.addEventListener("keydown", handleGlobalInput);
    window.addEventListener("mousedown", handleGlobalInput);
    window.addEventListener("touchstart", handleGlobalInput, { passive: true });
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleGlobalInput);
      window.removeEventListener("mousedown", handleGlobalInput);
      window.removeEventListener("touchstart", handleGlobalInput);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [gameState, startGame, modePickerOpen]);
  const handleShareResult = async () => {
    const rankName = getRank(lifetimeScore);
    const text = `I scored ${stats.totalScore.toLocaleString()} pts (${rankName}, round ${level}) in Stratagem Hero 2 — beat me:`;
    const res = await shareResultScreenshot({
      node: resultShotRef.current,
      fileName: `stratagem-hero-2-${stats.totalScore}-pts.png`,
      title: "Stratagem Hero 2",
      text,
      url: appUrl(),
    });
    if (res === "shared") toast.success("RESULT SHARED");
    else if (res === "downloaded") toast.success("SCREENSHOT SAVED — SHARE IT ANYWHERE");
    else if (res === "copied") toast.success("RESULT COPIED — SHARE IT ANYWHERE");
    else if (res === "failed") toast.error("COULD NOT SHARE — COPY THE LINK MANUALLY");
  };

  if (authLoading || isProfileLoading) {
    return <LoadingScreen variant="fixed" label="Please Wait Democratically" />;
  }

  return (
    <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
      <div className={`w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden`}>
        
        <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />

        <div className="w-full h-full z-10 flex flex-col justify-center overflow-hidden">
          <AnimatePresence mode="wait">
            {gameState === "idle" && (
              <>
              <motion.div 
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center text-center w-full h-full justify-start gap-4 md:gap-8 overflow-y-auto overflow-x-hidden py-4"
              >
                <div className="flex flex-col items-center shrink-0 mt-auto">
                  <h1 className="text-4xl md:text-7xl font-black tracking-tighter text-white mb-1 md:mb-2 italic drop-shadow-[0_0_40px_rgba(255,255,255,0.3)] leading-none uppercase">
                    Stratagem Hero <span className="text-yellow-400">2</span>
                  </h1>
                  <div className="h-1 w-32 md:h-2 md:w-[24rem] bg-yellow-400 mb-4 md:mb-8 shadow-[0_0_20px_rgba(250,204,21,0.8)]" />
                  
                  <div className="flex flex-col items-center gap-2 mb-4 md:mb-8">
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col items-start">
                        <div className="flex items-center gap-2">
                          <span className="text-white text-sm md:text-2xl font-black italic tracking-widest uppercase">{username}</span>
                          <span className="flex items-center gap-0.5 text-orange-400" title="Daily streak">
                            <Flame size={12} className="md:w-5 md:h-5 fill-orange-400" />
                            <span className="text-xs md:text-xl font-black italic">{streak?.current ?? 0}</span>
                          </span>
                        </div>
                        <span className="text-yellow-400 text-[10px] md:text-sm font-black tracking-widest uppercase italic">{getRank(lifetimeScore)}</span>
                      </div>
                    </div>
                    
                    <div className="flex flex-wrap justify-center gap-4 md:gap-6 mt-4">
                      <Link to="/intel" className="text-[10px] md:text-sm font-bold text-white/40 hover:text-yellow-400 flex items-center gap-1 transition-colors uppercase">
                        <Book size={12} className="md:w-5 md:h-5" /> Intel
                      </Link>
                      <Link to="/stats" className="text-[10px] md:text-sm font-bold text-white/40 hover:text-yellow-400 flex items-center gap-1 transition-colors uppercase">
                        <BarChart3 size={12} className="md:w-5 md:h-5" /> Stats
                      </Link>
                      <Link to="/social" className="text-[10px] md:text-sm font-bold text-white/40 hover:text-yellow-400 flex items-center gap-1 transition-colors uppercase">
                        <Users size={12} className="md:w-5 md:h-5" /> Social
                      </Link>
                      {/* Always exactly one identity slot, so the row never
                          changes shape: Profile when the name is known,
                          Profile (edit screen) when signed in but unnamed,
                          Sign In when there is no session at all. */}
                      {profileName ? (
                        <Link
                          to={`/u/${encodeURIComponent(profileName)}`}
                          className="text-[10px] md:text-sm font-bold text-white/40 hover:text-yellow-400 flex items-center gap-1 transition-colors uppercase"
                        >
                          <UserIcon size={12} className="md:w-5 md:h-5" /> Profile
                        </Link>
                      ) : user ? (
                        <Link
                          to="/auth"
                          className="text-[10px] md:text-sm font-bold text-white/40 hover:text-yellow-400 flex items-center gap-1 transition-colors uppercase"
                        >
                          <UserIcon size={12} className="md:w-5 md:h-5" /> Profile
                        </Link>
                      ) : (
                        <Link
                          to="/login"
                          className="text-[10px] md:text-sm font-bold text-white/40 hover:text-yellow-400 flex items-center gap-1 transition-colors uppercase"
                        >
                          <LogIn size={12} className="md:w-5 md:h-5" /> Sign In
                        </Link>
                      )}
                      <button
                        onClick={toggleMenuMusic}
                        title={musicOn ? "Mute start-screen music" : "Play start-screen music"}
                        className={`text-[10px] md:text-sm font-bold flex items-center gap-1 transition-colors uppercase ${
                          musicBlocked ? "text-yellow-400 animate-pulse" : "text-white/40 hover:text-yellow-400"
                        }`}
                      >
                        {musicOn ? <Volume2 size={12} className="md:w-5 md:h-5" /> : <VolumeX size={12} className="md:w-5 md:h-5" />}
                        {musicBlocked ? "Enable Audio" : musicOn ? "Audio" : "Muted"}
                      </button>
                      <a
                        href="https://ko-fi.com/sierraecho_"
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Buy me a coffee"
                        className="text-[8px] md:text-[10px] font-bold text-white/25 hover:text-yellow-400 flex items-center gap-0.5 transition-colors uppercase"
                      >
                        <Coffee size={9} className="md:w-3.5 md:h-3.5" /> Support
                      </a>
                      <button 
                        onClick={() => signOut().then(() => navigate("/"))}
                        className="text-[10px] md:text-sm font-bold text-red-500/60 hover:text-red-500 flex items-center gap-1 transition-colors uppercase"
                      >
                        <LogOut size={12} className="md:w-5 md:h-5" /> Exit
                      </button>
                    </div>
                  </div>

                  <motion.p 
                    animate={{ opacity: [0.4, 1, 0.4], scale: [1, 1.05, 1] }}
                    transition={{ duration: 2, repeat: Infinity }}
                    className="text-yellow-400 text-xl md:text-5xl font-black tracking-[0.2em] md:tracking-[0.4em] text-glow-yellow mb-4 md:mb-8 uppercase italic"
                  >
                    {('ontouchstart' in window) ? 'Tap to Start' : 'Press Any Key to Start'}
                  </motion.p>
                </div>

                <div className="text-white/40 text-xs md:text-2xl tracking-widest mt-4 shrink-0 uppercase font-black italic">
                  Personal Best: <span className="text-yellow-400">{highScore.toLocaleString()}</span>
                </div>

                <div className="w-full max-w-[260px] mt-2 mb-auto shrink-0">
                  <RankProgress score={lifetimeScore} />
                </div>
              </motion.div>

              {/* Mode picker overlay — shown when you press any key on idle. */}
              {modePickerOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/95 z-[100] overflow-y-auto overscroll-contain"
                >
                  <div className="min-h-full w-full flex flex-col items-center justify-center px-5 py-10 md:px-10 md:py-12">
                  <h2 className="text-4xl md:text-6xl font-black text-yellow-400 mb-8 md:mb-12 italic tracking-tighter text-glow-yellow leading-none uppercase">
                    Select Mode
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5 w-full max-w-6xl">
                    {/* NORMAL */}
                    <button
                      onClick={() => {
                        setModePickerOpen(false);
                        startGame();
                      }}
                      className="flex flex-col items-center justify-center p-7 md:p-10 bg-white/5 border border-white/10 hover:bg-white/10 hover:border-yellow-40/50 transition-all flex-col gap-4 text-center group"
                    >
                      <div className="w-16 h-16 md:w-20 md:h-20 bg-yellow-400/20 border border-yellow-400/50 rounded-lg flex items-center justify-center gap-[3px] md:gap-1 group-hover:scale-110 transition-transform">
                        {(["U", "R", "D", "L"] as const).map((dir) => (
                          <svg
                            key={dir}
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden="true"
                            className={`w-3 h-3 md:w-4 md:h-4 text-yellow-400 drop-shadow-[0_0_6px_rgba(250,204,21,0.85)] ${
                              {
                                U: "rotate-0",
                                R: "rotate-90",
                                D: "rotate-180",
                                L: "-rotate-90",
                              }[dir]
                            }`}
                          >
                            <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
                          </svg>
                        ))}
                      </div>
                      <span className="text-2xl md:text-3xl font-black text-white italic uppercase tracking-tighter">
                        Normal
                      </span>
                      <p className="text-[10px] md:text-sm text-white/40 font-black tracking-widest uppercase">
                        Original endless mode
                      </p>
                    </button>

                    {/* MULTIPLAYER */}
                    <button
                      onClick={() => {
                        setModePickerOpen(false);
                        navigate("/multiplayer");
                      }}
                      className="flex flex-col items-center justify-center p-7 md:p-10 bg-white/5 border border-white/10 hover:bg-white/10 hover:border-cyan-50/50 transition-all flex-col gap-4 text-center group"
                    >
                      <div className="w-16 h-16 md:w-20 md:h-20 bg-cyan-500/20 border border-cyan-500/50 rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                        <span className="text-cyan-400 text-2xl md:text-4xl font-black">👥</span>
                      </div>
                      <span className="text-2xl md:text-3xl font-black text-cyan-300 italic uppercase tracking-tighter">
                        Multiplayer
                      </span>
                      <p className="text-[10px] md:text-sm text-white/40 font-black tracking-widest uppercase">
                        Head-to-head duel
                      </p>
                    </button>

                    {/* DAILY MISSION */}
                    <button
                      onClick={() => {
                        setModePickerOpen(false);
                        navigate("/daily");
                      }}
                      className="flex flex-col items-center justify-center p-7 md:p-10 bg-white/5 border border-white/10 hover:bg-white/10 hover:border-orange-400/50 transition-all flex-col gap-4 text-center group"
                    >
                      <div className="w-16 h-16 md:w-20 md:h-20 bg-orange-500/20 border border-orange-500/50 rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                        <Clock className="w-8 h-8 md:w-10 md:h-10 text-orange-300" />
                      </div>
                      <span className="text-2xl md:text-3xl font-black text-orange-300 italic uppercase tracking-tighter">
                        Daily Mission
                      </span>
                      <p className="text-[10px] md:text-sm text-white/40 font-black tracking-widest uppercase">
                        3 rounds · one timer · one try a day
                      </p>
                    </button>

                    {/* TERMINAL ARCADE */}
                    <button
                      onClick={() => {
                        setModePickerOpen(false);
                        navigate("/terminal");
                      }}
                      className="flex flex-col items-center justify-center p-7 md:p-10 bg-white/5 border border-white/10 hover:bg-white/10 hover:border-emerald-400/50 transition-all flex-col gap-4 text-center group"
                    >
                      <div className="w-16 h-16 md:w-20 md:h-20 bg-emerald-500/20 border border-emerald-500/50 rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                        <Gamepad2 className="w-8 h-8 md:w-10 md:h-10 text-emerald-300" />
                      </div>
                      <span className="text-2xl md:text-3xl font-black text-emerald-300 italic uppercase tracking-tighter">
                        Terminal Arcade
                      </span>
                      <p className="text-[10px] md:text-sm text-white/40 font-black tracking-widest uppercase">
                        Fuel Routing · hidden path
                      </p>
                    </button>
                  </div>
                  <p className="mt-8 md:mt-12 text-white/30 text-[10px] md:text-xs font-black tracking-widest uppercase">
                    Esc to go back
                  </p>
                  </div>
                </motion.div>
              )}
              </>
            )}

            {gameState === "playing" && (
              <motion.div 
                key="active"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="w-full h-full flex flex-col items-center justify-center overflow-hidden p-0 relative"
              >
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    abortGame();
                  }}
                  className="absolute top-6 right-6 z-[60] p-2 text-white/20 hover:text-red-500 transition-colors flex flex-col items-center gap-1 group"
                >
                  <X size={24} className="md:w-8 md:h-8" />
                  <span className="text-[8px] font-black tracking-widest opacity-0 group-hover:opacity-100 transition-opacity uppercase">Abort</span>
                </button>

                <div className="w-full h-full flex flex-col overflow-hidden">
                  <div className="h-6 md:h-10 flex flex-col gap-1 shrink-0 mt-4 md:mt-8">
                    <AnimatePresence>
                      {isDisrupted && (
                        <motion.div 
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="flex items-center justify-center gap-2 bg-purple-600/30 border border-purple-500/50 py-1 px-4 backdrop-blur-md"
                        >
                          <AlertTriangle className="w-3 h-3 md:w-5 md:h-5 text-purple-400 animate-pulse" />
                          <span className="text-purple-400 text-[8px] md:text-sm font-bold tracking-[0.1em] animate-pulse text-center uppercase">
                            Cognitive Disruptor Detected
                          </span>
                        </motion.div>
                      )}
                      {showDisruptorDestroyed && (
                        <motion.div 
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="flex items-center justify-center gap-2 bg-orange-600/30 border border-orange-500/50 py-1 px-4 backdrop-blur-md"
                        >
                          <CheckCircle2 className="w-3 h-3 md:w-5 md:h-5 text-orange-400 shrink-0" />
                          <span className="text-white text-[8px] md:text-sm font-bold tracking-[0.1em] text-center uppercase">
                            Disruptor Destroyed
                            {disruptorBonus && (
                              <span className="text-orange-300">
                                {" "}· +{disruptorBonus.time.toFixed(1)}s · +{disruptorBonus.points} pts
                              </span>
                            )}
                          </span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className={`flex-1 flex flex-col items-center justify-center w-full relative ${isDisrupted ? 'animate-flicker' : ''} overflow-hidden`}>
                    {missionQueue[currentQueueIndex] && (
                      <StratagemDisplay 
                        stratagem={missionQueue[currentQueueIndex]} 
                        currentIndex={inputIndex}
                        isError={lastInputCorrect === false}
                        queue={missionQueue.slice(currentQueueIndex)}
                        isDisrupted={isDisrupted}
                        activeSequence={activeSequence}
                        round={level}
                        score={score}
                      />
                    )}
                    
                    <AnimatePresence>
                      {combo > 1 && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.5, y: 10 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 1.5 }}
                          className="absolute top-1/2 right-4 md:right-16 flex flex-col items-center z-20"
                        >
                          <div className="flex items-center gap-1 text-yellow-400">
                            <Zap className="w-4 h-4 md:w-8 md:h-8 fill-yellow-400" />
                            <span className="text-xl md:text-5xl font-black italic text-glow-yellow">x{combo}</span>
                          </div>
                          <span className="text-[8px] md:text-sm font-bold tracking-[0.1em] text-white/60 uppercase">Combo</span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="w-full flex flex-col items-center gap-2 mb-4 md:mb-12 shrink-0">
                    <div className="w-full px-6 md:px-16">
                      <div className="relative h-2 md:h-6 bg-black/60 border md:border-[3px] border-white/20 overflow-hidden">
                        <motion.div 
                          className={`absolute inset-y-0 left-0 shadow-[0_0_15px_rgba(250,204,21,0.6)] ${isDisrupted ? 'bg-purple-500' : 'bg-yellow-400'}`}
                          style={{ width: `${(timeLeft / maxTime) * 100}%` }}
                          transition={{ duration: 0.1 }}
                        />
                      </div>
                    </div>

                    <div className="md:hidden w-full">
                      <TouchControls onInput={handleInput} />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {gameState === "break" && (
              <motion.div 
                key="break"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center text-center z-30 bg-black/80 p-8 md:p-16 border-y-[3px] md:border-y-[6px] border-yellow-400 w-full"
              >
                <h2 className="text-2xl md:text-6xl font-black text-yellow-400 mb-2 md:mb-6 italic tracking-tighter text-glow-yellow leading-none uppercase">
                  Round Complete
                </h2>
                <div className="h-1 w-16 md:h-2 md:w-[16rem] bg-white/20 mb-4 md:mb-8" />
                <p className="text-xs md:text-3xl font-bold text-white mb-2 md:mb-6 tracking-widest uppercase">Preparing Next Wave</p>
                <div className="text-3xl md:text-77xl font-black text-yellow-400 animate-pulse italic">
                  {Math.ceil(breakTimeLeft)}S
                </div>
              </motion.div>
            )}

            {gameState === "gameover" && (
              <motion.div
                key="gameover"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full h-full z-10 px-4 md:px-8 py-6 md:py-10 overflow-y-auto no-scrollbar flex flex-col items-center"
              >
                <div
                  ref={resultShotRef}
                  className="w-full max-w-4xl flex-1 flex flex-col items-center justify-between gap-5 md:gap-6"
                >
                  <div className="flex flex-col items-center gap-3 md:gap-4">
                    {promotedTo && (
                      <motion.div
                        initial={{ opacity: 0, y: -14, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ type: "spring", stiffness: 260, damping: 18 }}
                        className="flex items-center gap-2 bg-yellow-400 text-black px-4 py-1.5 md:px-8 md:py-3 shadow-[0_0_35px_rgba(250,204,21,0.75)]"
                      >
                        <Trophy className="w-4 h-4 md:w-6 md:h-6" />
                        <span className="text-sm md:text-2xl font-black italic uppercase tracking-tight leading-none">
                          Promoted — {promotedTo}
                        </span>
                      </motion.div>
                    )}
                    <h2 className="text-5xl md:text-8xl font-black text-yellow-400 italic tracking-tighter drop-shadow-[0_0_25px_rgba(250,204,21,0.5)] leading-none uppercase text-center">
                      GAME OVER
                    </h2>
                    <div className="h-0.5 w-24 md:w-56 bg-yellow-400 shadow-[0_0_12px_rgba(250,204,21,0.5)]" />
                    {globalRank !== null ? (
                      <div className="flex items-center gap-2 bg-cyan-400/10 border border-cyan-400/30 px-4 py-2 backdrop-blur-md">
                        <Globe className="text-cyan-400 w-4 h-4 md:w-6 md:h-6" />
                        <div className="flex flex-col leading-none">
                          <span className="text-[7px] md:text-[10px] text-cyan-400/60 font-black tracking-[0.2em] uppercase">
                            Global Standing
                          </span>
                          <span className="text-lg md:text-3xl font-black text-cyan-400 italic">
                            #{globalRank}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-white/20">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span className="text-[8px] font-black tracking-widest uppercase">Ranking...</span>
                      </div>
                    )}
                  </div>

                  <div className="w-full max-w-xl">
                    <RankProgress
                      score={lifetimeScore}
                      from={lifetimeBeforeRunRef.current}
                      showGain={lifetimeScore > lifetimeBeforeRunRef.current}
                    />
                  </div>

                  <div className="w-full flex flex-col gap-4 md:gap-6">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 w-full">
                      <div className="bg-black/60 p-2.5 md:p-4 border border-white/10 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 text-white/40">
                          <Zap size={12} />
                          <span className="text-[7px] md:text-[10px] font-black tracking-widest uppercase">Max Combo</span>
                        </div>
                        <span className="text-xl md:text-3xl font-black text-yellow-400 italic">{stats.maxCombo}</span>
                      </div>

                      <div className="bg-black/60 p-2.5 md:p-4 border border-white/10 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 text-white/40">
                          <Target size={12} />
                          <span className="text-[7px] md:text-[10px] font-black tracking-widest uppercase">Accuracy</span>
                        </div>
                        <span className="text-xl md:text-3xl font-black text-yellow-400 italic">{stats.accuracy}%</span>
                      </div>

                      <div className="bg-black/60 p-2.5 md:p-4 border border-white/10 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 text-white/40">
                          <ShieldAlert size={12} />
                          <span className="text-[7px] md:text-[10px] font-black tracking-widest uppercase">Mistakes</span>
                        </div>
                        <span className="text-xl md:text-3xl font-black text-red-500 italic">{stats.mistakes}</span>
                      </div>

                      <div className="bg-yellow-400/10 p-2.5 md:p-4 border border-yellow-400/30 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 text-yellow-400/60">
                          <Trophy size={12} />
                          <span className="text-[7px] md:text-[10px] font-black tracking-widest uppercase">Total Score</span>
                        </div>
                        <span className="text-xl md:text-3xl font-black text-yellow-400 italic text-glow-yellow leading-none">
                          {stats.totalScore.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="w-full">
                      <div className="flex items-center gap-2 mb-2.5">
                        <Activity size={12} className="text-yellow-400/60" />
                        <span className="text-[8px] md:text-[10px] font-black tracking-[0.25em] uppercase text-white/35">
                          Performance
                        </span>
                        <div className="flex-1 h-px bg-white/10" />
                      </div>

                      <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5 md:gap-3">
                        <div className="bg-black/50 p-2 md:p-3 border border-white/10 flex flex-col">
                          <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                            Stratagems
                          </span>
                          <span className="text-base md:text-xl font-black text-white italic">{stats.codesCalled}</span>
                        </div>

                        <div className="bg-black/50 p-2 md:p-3 border border-white/10 flex flex-col">
                          <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                            Perfect
                          </span>
                          <span className="text-base md:text-xl font-black text-emerald-400 italic">{stats.perfectCodes}</span>
                        </div>

                        <div className="bg-black/50 p-2 md:p-3 border border-white/10 flex flex-col min-w-0">
                          <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                            Fastest
                          </span>
                          <span className="text-base md:text-xl font-black text-yellow-400 italic">
                            {stats.fastestCodeMs > 0 ? (stats.fastestCodeMs / 1000).toFixed(2) + "s" : "-"}
                          </span>
                          {stats.fastestCodeName && (
                            <span className="text-[6px] md:text-[8px] font-bold uppercase tracking-wider text-white/35 truncate">
                              {stats.fastestCodeName}
                            </span>
                          )}
                        </div>

                        <div className="bg-black/50 p-2 md:p-3 border border-white/10 flex flex-col">
                          <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                            Avg Code
                          </span>
                          <span className="text-base md:text-xl font-black text-white italic">
                            {stats.avgCodeMs > 0 ? (stats.avgCodeMs / 1000).toFixed(2) + "s" : "-"}
                          </span>
                        </div>

                        <div className="bg-black/50 p-2 md:p-3 border border-white/10 flex flex-col">
                          <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                            Arrows/min
                          </span>
                          <span className="text-base md:text-xl font-black text-cyan-400 italic">{stats.arrowsPerMinute}</span>
                        </div>

                        <div className="bg-black/50 p-2 md:p-3 border border-white/10 flex flex-col">
                          <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                            Arrows
                          </span>
                          <span className="text-base md:text-xl font-black text-white italic">{stats.arrowsEntered}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-3 md:gap-4 w-full">
                    <span className="text-base md:text-2xl font-black text-white italic uppercase tracking-widest">
                      {username}
                    </span>

                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2 md:gap-3 w-full max-w-[560px]">
                      <button
                        onClick={() => void handleShareResult()}
                        className="w-full sm:flex-1 bg-yellow-400 text-black px-5 py-3 hover:bg-yellow-500 transition-all text-[10px] md:text-sm font-black tracking-[0.2em] uppercase flex items-center justify-center gap-2"
                      >
                        <Share2 size={14} /> Share Result
                      </button>
                      <button
                        onClick={abortGame}
                        className="w-full sm:flex-1 bg-white/5 border border-white/20 px-5 py-3 hover:bg-white/10 hover:border-yellow-400/50 transition-all text-[10px] md:text-sm font-black tracking-[0.2em] uppercase"
                      >
                        Main Menu
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};

export default Game;