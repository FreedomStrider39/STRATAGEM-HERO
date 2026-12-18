"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  LogIn,
  RotateCcw,
  Share2,
  Skull,
  Users,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/integrations/supabase/client";
import { InputMethod, isInputMethod } from "@/lib/keybinds";
import { recordDailyStreak } from "@/lib/streak";
import { getRank } from "@/data/stratagems";
import { fetchLifetimeScore } from "@/lib/ranks";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import { useMultiplayerGame } from "@/hooks/useMultiplayerGame";
import { useMultiplayerMatch } from "@/hooks/useMultiplayerMatch";
import {
  DUEL_SEQUENCE_LENGTH,
  MatchStatus,
  generateDuelQueue,
  locateDuelIndex,
  normalizeCallSign,
} from "@/lib/multiplayer";
import StratagemDisplay from "@/components/StratagemDisplay";
import TouchControls from "@/components/TouchControls";
import OpponentPov, { DuelProgress } from "@/components/OpponentPov";
import LoadingScreen from "@/components/LoadingScreen";
import { appUrl, copyTextToClipboard, shareOrCopy, shareResultScreenshot } from "@/lib/share";

const Multiplayer = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, user, loading: authLoading } = useAuth();

  // Captured once on mount so clearing the URL later cannot cancel a restore.
  const initialMatchIdRef = useRef<string | null>(searchParams.get("match"));
  const resultShotRef = useRef<HTMLDivElement>(null);

  const [profileName, setProfileName] = useState<string | null>(null);
  const [inputMethod, setInputMethod] = useState<InputMethod>("wasd");
  const [profileLoading, setProfileLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setProfileName(null);
      setInputMethod("wasd");
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    supabase
      .from("profiles")
      .select("username, input_method")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        if (data) {
          setProfileName(data.username ?? null);
          if (isInputMethod(data.input_method)) setInputMethod(data.input_method);
        }
        setProfileLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const displayName = normalizeCallSign(profileName ?? "HELLDIVER");

  const {
    match,
    restoring,
    busy,
    createMatch,
    joinMatch,
    setReady,
    pushProgress,
    pushTime,
    reportLoss,
    leaveMatch,
    setRematch,
    clearMatch,
  } = useMultiplayerMatch({
    userId: user?.id ?? null,
    displayName,
    initialMatchId: initialMatchIdRef.current,
  });

  const game = useMultiplayerGame({ inputMethod });
  // Latest local round timer, read by the timer heartbeat without re-arming it.
  const localTimeRef = useRef(0);
  localTimeRef.current = game.timeLeft;

  const matchId = match?.id ?? null;
  const matchStatus: MatchStatus | null = match?.status ?? null;
  const matchSeed = match?.seed ?? null;
  const matchHostId = match?.host_id ?? null;
  const matchOpponentId = match?.opponent_id ?? null;
  const inviteCode = (searchParams.get("join") ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);

  // Menu music everywhere except while a duel is actually running.
  useMenuMusic(matchStatus !== "playing");

  // Keep the active match id in the URL so a refresh puts you back in the room.
  useEffect(() => {
    if (matchId) {
      if (searchParams.get("match") !== matchId) {
        setSearchParams({ match: matchId }, { replace: true });
      }
    } else if (!restoring && searchParams.get("match")) {
      setSearchParams({}, { replace: true });
    }
  }, [matchId, restoring, searchParams, setSearchParams]);

  // The shared endless run only changes when the server hands out a new seed.
  const duelQueue = useMemo(
    () => (matchSeed === null ? [] : generateDuelQueue(Number(matchSeed) >>> 0, DUEL_SEQUENCE_LENGTH)),
    [matchSeed]
  );

  const startedRoundRef = useRef<string | null>(null);
  const reportedRef = useRef<string | null>(null);
  const forfeitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultRoomRef = useRef<string | null>(null);
  const accessTokenRef = useRef<string | null>(null);

  const [codeInput, setCodeInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const autoJoinRef = useRef<string | null>(null);
  const [confirmForfeit, setConfirmForfeit] = useState(false);
  // True after I hit "Play Again" and the server accepted my rematch request.
  const [rematchPending, setRematchPending] = useState(false);
  // Banner shown on the multiplayer menu (e.g. "Opponent has left the room").
  const [lobbyNotice, setLobbyNotice] = useState<string | null>(null);
  // Lifetime career totals of both duelists, shown as rank badges.
  const [playerRanks, setPlayerRanks] = useState<{
    host: number | null;
    opponent: number | null;
  }>({ host: null, opponent: null });

  // Each round has its own start time + seed, so a confirmed rematch is just a
  // brand-new round in the same room.
  const roundKey = matchId && match?.started_at ? `${matchId}:${match.started_at}:${match.seed}` : null;

  // Invite links: /multiplayer?join=CODE prefills the room code and joins as
  // soon as the player is signed in with no active room. Guests are sent to
  // sign in and come straight back here (Login.tsx + pendingDuelInvite).
  useEffect(() => {
    if (!inviteCode) return;
    setCodeInput(inviteCode);
    if (inviteCode.length !== 6) return;
    if (!user) {
      if (!authLoading) {
        try {
          sessionStorage.setItem("pendingDuelInvite", inviteCode);
        } catch {
          /* storage unavailable */
        }
      }
      return;
    }
    if (authLoading || profileLoading || restoring || match) return;
    if (autoJoinRef.current === inviteCode) return;
    autoJoinRef.current = inviteCode;
    try {
      sessionStorage.removeItem("pendingDuelInvite");
    } catch {
      /* ignore */
    }
    const removeJoinParam = () => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("join");
          return next;
        },
        { replace: true }
      );
    };
    void joinMatch(inviteCode).finally(removeJoinParam);
  }, [
    inviteCode,
    user,
    authLoading,
    profileLoading,
    restoring,
    match,
    joinMatch,
    setSearchParams,
  ]);

  // Start (or restart, after a confirmed rematch) the local duel once the
  // server flips the match to "playing"; stop it when the match is completed
  // or cleared (for example, the opponent forfeited).
  useEffect(() => {
    if (matchId && matchStatus === "playing") {
      if (roundKey && startedRoundRef.current !== roundKey) {
        startedRoundRef.current = roundKey;
        reportedRef.current = null;
        setRematchPending(false);
        game.startDuel(generateDuelQueue(Number(matchSeed) >>> 0, DUEL_SEQUENCE_LENGTH));
      }
      return;
    }

    if (game.phase !== "idle") game.cancelDuel();
    // The duel is not (or no longer) running. Clear the guard so the next
    // "playing" row (a rematch, or recovery from a dropped update) starts
    // cleanly instead of being stuck on the decryption screen.
    startedRoundRef.current = null;
    if (!matchId || matchStatus === "completed") {
      reportedRef.current = null;
    }
  }, [matchId, matchStatus, matchSeed, roundKey, game.phase]);

  // Opponent walked out of the result room while I was waiting for them to
  // accept the rematch: send me back to the menu with a clear message.
  useEffect(() => {
    if (!rematchPending || !match) return;
    if (match.status !== "completed" || !match.started_at) return;
    if (match.closed_at && match.closed_by && match.closed_by !== user?.id) {
      setRematchPending(false);
      setLobbyNotice("Opponent has left the room.");
      setCodeInput("");
      game.cancelDuel();
      clearMatch();
    }
  }, [rematchPending, match, user?.id, clearMatch, game.cancelDuel]);

  // Only the finished result room should be "left" when a player closes the
  // tab or navigates away — refreshing mid-duel must still resume the duel, so
  // this intentionally ignores waiting / lobby / playing rows.
  accessTokenRef.current = session?.access_token ?? null;
  resultRoomRef.current =
    match && match.status === "completed" && match.started_at && !match.closed_at && user
      ? match.id
      : null;

  useEffect(() => {
    const leaveResultRoom = () => {
      const id = resultRoomRef.current;
      const token = accessTokenRef.current;
      if (!id) return;
      resultRoomRef.current = null;
      if (!token) return;
      try {
        void fetch(`${SUPABASE_URL}/rest/v1/rpc/mp_leave_match`, {
          method: "POST",
          keepalive: true,
          headers: {
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ p_match_id: id }),
        });
      } catch {
        /* best effort */
      }
    };
    window.addEventListener("pagehide", leaveResultRoom);
    return () => {
      window.removeEventListener("pagehide", leaveResultRoom);
      leaveResultRoom();
    };
  }, []);

  // Starting a duel counts as playing that day for the daily streak.
  const streakDayRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || matchStatus !== "playing") return;
    const day = new Date().toISOString().slice(0, 10);
    if (streakDayRef.current === day) return;
    streakDayRef.current = day;
    void recordDailyStreak();
  }, [user, matchStatus]);

  // Fetch both duelists' career totals so their rank badges can be shown in
  // the lobby and on the result card. Missing SQL patch -> null -> hidden.
  useEffect(() => {
    if (!matchHostId && !matchOpponentId) {
      setPlayerRanks({ host: null, opponent: null });
      return;
    }
    let cancelled = false;
    Promise.all([
      matchHostId ? fetchLifetimeScore(matchHostId) : Promise.resolve(null),
      matchOpponentId ? fetchLifetimeScore(matchOpponentId) : Promise.resolve(null),
    ]).then(([host, opponent]) => {
      if (!cancelled) setPlayerRanks({ host, opponent });
    });
    return () => {
      cancelled = true;
    };
  }, [matchHostId, matchOpponentId]);

  // Report that my timer ran out once. My score is locked in; the server then
  // either ends the duel (opponent finished / already ahead) or lets the
  // opponent keep playing to chase my locked score. Highest score wins.
  useEffect(() => {
    if (game.phase !== "finished") return;
    if (!matchId || matchStatus !== "playing") return;
    if (reportedRef.current === matchId) return;
    reportedRef.current = matchId;
    void reportLoss(matchId, game.score, game.mistakes, game.queueIndex);
  }, [game.phase, game.score, game.mistakes, game.queueIndex, matchId, matchStatus, reportLoss]);

  // Live progress pings for the opponent POV panel. "break" is included so the
  // last code of a round is sent immediately instead of waiting out the break.
  useEffect(() => {
    if (game.phase !== "playing" && game.phase !== "break") return;
    if (!matchId || matchStatus !== "playing") return;
    pushProgress(matchId, {
      score: game.score,
      queueIndex: game.queueIndex,
      inputIndex: game.inputIndex,
      mistakes: game.mistakes,
    });
  }, [
    game.phase,
    game.score,
    game.queueIndex,
    game.inputIndex,
    game.mistakes,
    matchId,
    matchStatus,
    pushProgress,
  ]);

  // Timer heartbeat: tell the server our remaining round time ~2.5×/s so the
  // opponent's POV box can show our timer. Stops as soon as the round/duel ends.
  const heartbeatOn =
    matchStatus === "playing" && (game.phase === "playing" || game.phase === "break");
  useEffect(() => {
    if (!matchId || !heartbeatOn) return;
    pushTime(matchId, localTimeRef.current);
    const interval = setInterval(() => pushTime(matchId, localTimeRef.current), 400);
    return () => clearInterval(interval);
  }, [matchId, heartbeatOn, pushTime]);

  useEffect(() => {
    if (matchStatus !== "playing") {
      setConfirmForfeit(false);
      if (forfeitTimerRef.current) {
        clearTimeout(forfeitTimerRef.current);
        forfeitTimerRef.current = null;
      }
    }
  }, [matchStatus]);

  useEffect(() => {
    return () => {
      if (forfeitTimerRef.current) clearTimeout(forfeitTimerRef.current);
    };
  }, []);

  const handleCopyCode = async (event?: React.MouseEvent<HTMLElement>) => {
    if (!match?.code) return;
    const ok = await copyTextToClipboard(match.code);
    if (ok) {
      setCopied(true);
      toast.success("CODE COPIED");
      setTimeout(() => setCopied(false), 2000);
      return;
    }

    // Clipboard blocked (e.g. sandboxed preview): preselect the code so
    // Ctrl+C / long-press copy works immediately.
    const codeEl = event?.currentTarget.querySelector<HTMLElement>("[data-duel-code]");
    if (codeEl) {
      const range = document.createRange();
      range.selectNodeContents(codeEl);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    toast.error("COPY BLOCKED — PRESS CTRL+C TO COPY THE SELECTED CODE");
  };

  const handleInvite = async () => {
    if (!match?.code) return;
    const link = `${appUrl()}#/multiplayer?join=${match.code}`;
    const res = await shareOrCopy({
      title: "Stratagem Hero 2 — 1v1 Duel",
      text: `Duel me in Stratagem Hero 2! Join room ${match.code}:`,
      url: link,
    });
    if (res === "copied") {
      setInviteCopied(true);
      toast.success("INVITE LINK COPIED");
      setTimeout(() => setInviteCopied(false), 2000);
    } else if (res === "failed") {
      toast.error(`COULD NOT SHARE — SEND ROOM CODE ${match.code}`);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLobbyNotice(null);
    await joinMatch(codeInput);
  };

  const handleForfeitClick = async () => {
    if (!confirmForfeit) {
      setConfirmForfeit(true);
      if (forfeitTimerRef.current) clearTimeout(forfeitTimerRef.current);
      forfeitTimerRef.current = setTimeout(() => setConfirmForfeit(false), 3000);
      return;
    }
    if (forfeitTimerRef.current) {
      clearTimeout(forfeitTimerRef.current);
      forfeitTimerRef.current = null;
    }
    setConfirmForfeit(false);
    await leaveMatch();
    game.cancelDuel();
    setCodeInput("");
  };

  const backToLobby = () => {
    clearMatch();
    game.cancelDuel();
    setCodeInput("");
  };

  /**
   * Leave the current room (result screen or run-complete screen). The server
   * marks the room as left, so an opponent who is waiting for a rematch gets
   * sent back to the menu with "Opponent has left the room".
   */
  const handleLeaveRoom = async (destination: "lobby" | "menu") => {
    const opponentLeft = Boolean(
      match?.started_at && match?.closed_at && match.closed_by && match.closed_by !== user?.id
    );
    setRematchPending(false);
    if (destination === "lobby" && opponentLeft) {
      setLobbyNotice("Opponent has left the room.");
    }
    await leaveMatch();
    game.cancelDuel();
    setCodeInput("");
    if (destination === "menu") {
      setLobbyNotice(null);
      navigate("/game");
    }
  };

  /**
   * Result screen "Play Again": ask the server for a rematch. Nothing starts
   * until the opponent also clicks Play Again; once both have, the same room
   * restarts with a fresh seed and the round effect above launches the duel.
   */
  const handlePlayAgain = async () => {
    if (!match || busy) return;
    if (!match.started_at) {
      // Pre-duel cancelled room: there is nothing to rematch.
      backToLobby();
      return;
    }
    const opponentLeft = Boolean(match.closed_at && match.closed_by && match.closed_by !== user?.id);
    if (match.closed_at) {
      // The room was already left (by the opponent, or by me earlier): it can
      // never start a rematch, so simply go back.
      if (opponentLeft) await handleLeaveRoom("lobby");
      else backToLobby();
      return;
    }
    setRematchPending(true);
    const row = await setRematch(true);
    if (!row) setRematchPending(false);
  };

  /** Withdraw my rematch request and go back to the result card. */
  const handleCancelRematch = async () => {
    setRematchPending(false);
    await setRematch(false);
  };

  const handleShareDuel = async () => {
    if (!match) return;
    const resultLine =
      outcome === "win"
        ? `I beat ${oppName} ${myScore.toLocaleString()}–${oppScore.toLocaleString()}`
        : outcome === "lose"
          ? `I lost to ${oppName} ${myScore.toLocaleString()}–${oppScore.toLocaleString()}`
          : `I drew ${oppName} ${myScore.toLocaleString()}–${oppScore.toLocaleString()}`;
    const text = `${resultLine} in a Stratagem Hero 2 duel — beat me:`;
    const res = await shareResultScreenshot({
      node: resultShotRef.current,
      fileName: "stratagem-hero-duel-result.png",
      title: "Stratagem Hero 2 — 1v1 Duel",
      text,
      url: `${appUrl()}#/multiplayer`,
    });
    if (res === "shared") toast.success("RESULT SHARED");
    else if (res === "downloaded") toast.success("SCREENSHOT SAVED — SHARE IT ANYWHERE");
    else if (res === "copied") toast.success("RESULT COPIED — SHARE IT ANYWHERE");
    else if (res === "failed") toast.error("COULD NOT SHARE");
  };

  if (authLoading || (user && profileLoading) || restoring) {
    return <LoadingScreen variant="fixed" label="Please Wait Democratically" />;
  }

  if (!user) {
    return (
      <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
        <div className="w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden">
          <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />
          <div className="w-full h-full z-10 page-scroll flex flex-col items-center justify-center p-6 text-center gap-5">
            <div className="w-16 h-16 md:w-20 md:h-20 bg-cyan-500/20 border border-cyan-500/50 rounded-lg flex items-center justify-center">
              <Users className="w-8 h-8 md:w-10 md:h-10 text-cyan-400" />
            </div>
            <h1 className="text-3xl md:text-5xl font-black text-cyan-300 italic uppercase tracking-tighter">
              Multiplayer
            </h1>
            <p className="text-[10px] md:text-xs font-bold tracking-widest uppercase text-white/50 max-w-sm leading-relaxed">
              Live 1v1 duel. Sign in to create or join a room — both players get the exact same
              endless stratagem sequence.
            </p>
            {inviteCode.length === 6 && (
              <p className="text-[10px] md:text-xs font-black tracking-[0.2em] uppercase text-cyan-300">
                You're invited to duel in room {inviteCode} — sign in to join.
              </p>
            )}
            <Link
              to="/login"
              className="flex items-center justify-center gap-2 bg-yellow-400 text-black px-8 py-4 font-black text-sm md:text-base tracking-widest uppercase hover:bg-yellow-500 transition-all shadow-[0_0_20px_rgba(250,204,21,0.4)]"
            >
              <LogIn size={18} /> Sign In To Play
            </Link>
            <Link
              to="/game"
              className="flex items-center gap-2 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
            >
              <ArrowLeft size={14} /> Back To Main Menu
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isHost = Boolean(match && match.host_id === user.id);
  const myName = displayName;
  const oppName = (isHost ? match?.opponent_name : match?.host_name) ?? "HELLDIVER";
  const myRankScore = isHost ? playerRanks.host : playerRanks.opponent;
  const oppRankScore = isHost ? playerRanks.opponent : playerRanks.host;
  const myRank = myRankScore !== null ? getRank(myRankScore) : null;
  const oppRank = oppRankScore !== null ? getRank(oppRankScore) : null;
  const oppTimeRaw = isHost ? match?.opponent_time_left : match?.host_time_left;
  const oppTimeLeft =
    oppTimeRaw === null || oppTimeRaw === undefined || !Number.isFinite(Number(oppTimeRaw))
      ? null
      : Math.max(0, Math.min(45, Number(oppTimeRaw)));
  const myReady = Boolean(isHost ? match?.host_ready : match?.opponent_ready);
  const oppReady = Boolean(isHost ? match?.opponent_ready : match?.host_ready);
  const myScore = isHost ? match?.host_score ?? 0 : match?.opponent_score ?? 0;
  const oppScore = isHost ? match?.opponent_score ?? 0 : match?.host_score ?? 0;
  const oppQueueIndex = isHost ? match?.opponent_queue_index ?? 0 : match?.host_queue_index ?? 0;
  const oppInputIndex = isHost ? match?.opponent_input_index ?? 0 : match?.host_input_index ?? 0;
  const myLocation = locateDuelIndex(game.queueIndex);
  const oppLocation = locateDuelIndex(oppQueueIndex);
  const myFinishedAt = isHost ? match?.host_finished_at ?? null : match?.opponent_finished_at ?? null;
  const oppFinishedAt = isHost ? match?.opponent_finished_at ?? null : match?.host_finished_at ?? null;
  const oppLocked = Boolean(oppFinishedAt);
  const outcome: "win" | "lose" | "draw" = !match?.winner_id
    ? "draw"
    : match.winner_id === user.id
    ? "win"
    : "lose";

  // Rematch state for the completed-result card.
  const oppWantsRematch = Boolean(isHost ? match?.opponent_rematch : match?.host_rematch);
  const roomClosed = Boolean(match?.started_at && match?.closed_at);
  const oppLeftRoom = Boolean(
    match?.started_at && match?.closed_at && match.closed_by && match.closed_by !== user.id
  );
  const rematchWaiting = Boolean(
    rematchPending && match && match.status === "completed" && match.started_at && !match.closed_at
  );

  return (
    <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
      <div className="w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden">
        <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />

        <div className="w-full h-full z-10 relative flex flex-col overflow-hidden">
          {/* ============ LOBBY (no active match) ============ */}
          {!match && (
            <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-5 md:py-8">
              <div className="self-start w-full max-w-3xl flex items-center justify-between gap-3 mb-4">
                <Link
                  to="/game"
                  className="flex items-center gap-1 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
                >
                  <ArrowLeft size={14} /> Main Menu
                </Link>
                <Link
                  to="/stats?board=mp"
                  className="flex items-center gap-1 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
                >
                  Leaderboard <Zap size={13} />
                </Link>
              </div>

              {lobbyNotice && (
                <div
                  role="alert"
                  className="w-full max-w-3xl mb-4 flex items-center justify-between gap-3 border border-red-500/50 bg-red-500/10 px-4 py-3 text-red-300"
                >
                  <span className="flex items-center gap-2 text-[10px] md:text-xs font-black tracking-[0.2em] uppercase">
                    <Users size={14} className="shrink-0" /> {lobbyNotice}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLobbyNotice(null)}
                    aria-label="Dismiss message"
                    className="shrink-0 text-red-300/70 hover:text-red-200 transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-3xl flex flex-col items-center text-center pb-4"
              >
                <h1 className="text-3xl md:text-6xl font-black text-yellow-400 italic tracking-tighter text-glow-yellow leading-none uppercase">
                  Multiplayer
                </h1>
                <p className="mt-2 text-[8px] md:text-[10px] font-black tracking-[0.2em] uppercase text-cyan-400/50">
                  Signed in as {myName}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 w-full mt-5 md:mt-8">
                  {/* CREATE */}
                  <div className="flex flex-col bg-white/5 border border-white/10 p-5 md:p-7 gap-4 items-center">
                    <div className="w-12 h-12 bg-yellow-400/20 border border-yellow-400/50 rounded-lg flex items-center justify-center">
                      <Users className="w-6 h-6 text-yellow-400" />
                    </div>
                    <h2 className="text-xl md:text-2xl font-black text-white italic uppercase tracking-tighter">
                      Create Duel
                    </h2>
                    <p className="text-[9px] md:text-[11px] font-bold tracking-widest uppercase text-white/40 leading-relaxed min-h-[2.5rem]">
                      Open a room and share the 6-character code with your opponent.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setLobbyNotice(null);
                        void createMatch();
                      }}
                      disabled={busy}
                      className="w-full bg-yellow-400 text-black py-3 md:py-4 font-black tracking-widest uppercase text-xs md:text-sm hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
                    >
                      {busy ? <Loader2 size={16} className="animate-spin" /> : <Users size={16} />}{" "}
                      Create Duel
                    </button>
                  </div>

                  {/* JOIN */}
                  <form
                    onSubmit={handleJoin}
                    className="flex flex-col bg-white/5 border border-white/10 p-5 md:p-7 gap-4 items-center"
                  >
                    <div className="w-12 h-12 bg-cyan-500/20 border border-cyan-500/50 rounded-lg flex items-center justify-center">
                      <LogIn className="w-6 h-6 text-cyan-400" />
                    </div>
                    <h2 className="text-xl md:text-2xl font-black text-cyan-300 italic uppercase tracking-tighter">
                      Join Duel
                    </h2>
                    <p className="text-[9px] md:text-[11px] font-bold tracking-widest uppercase text-white/40 leading-relaxed min-h-[2.5rem]">
                      Enter the code your opponent shared with you.
                    </p>
                    <input
                      value={codeInput}
                      onChange={(e) =>
                        setCodeInput(
                          e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, "")
                            .slice(0, 6)
                        )
                      }
                      placeholder="ABC123"
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      maxLength={6}
                      aria-label="Duel code"
                      className="w-full bg-black/50 border border-cyan-400/40 px-3 py-3 text-center text-xl md:text-2xl font-black tracking-[0.5em] text-cyan-300 placeholder:text-white/10 focus:outline-none focus:border-cyan-300 transition-colors uppercase"
                    />
                    <button
                      type="submit"
                      disabled={busy || codeInput.length !== 6}
                      className="w-full bg-cyan-400 text-black py-3 md:py-4 font-black tracking-widest uppercase text-xs md:text-sm hover:bg-cyan-300 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
                    >
                      {busy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}{" "}
                      Join Duel
                    </button>
                  </form>
                </div>

              </motion.div>
            </div>
          )}

          {/* ============ WAITING FOR OPPONENT ============ */}
          {match && matchStatus === "waiting" && (
            <div className="w-full h-full page-scroll flex flex-col items-center justify-center p-4 md:p-6">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-md bg-white/5 border border-white/10 p-5 md:p-9 flex flex-col items-center gap-4 md:gap-5 text-center"
              >
                <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-cyan-400/70">
                  Duel Room · Waiting For Opponent
                </span>
                <h1 className="text-2xl md:text-4xl font-black text-yellow-400 italic tracking-tighter text-glow-yellow uppercase leading-none">
                  Share This Code
                </h1>
                <button
                  type="button"
                  onClick={(e) => void handleCopyCode(e)}
                  title="Copy code"
                  className="group flex items-center gap-3 md:gap-4 bg-black/60 border border-yellow-400/50 px-4 md:px-8 py-4 md:py-6 hover:bg-yellow-400/10 transition-colors"
                >
                  <span data-duel-code className="text-3xl md:text-5xl font-black tracking-[0.3em] text-yellow-400 italic text-glow-yellow select-all">
                    {match.code}
                  </span>
                  {copied ? (
                    <Check className="w-5 h-5 md:w-6 md:h-6 text-emerald-400 shrink-0" />
                  ) : (
                    <Copy className="w-5 h-5 md:w-6 md:h-6 text-yellow-400/60 group-hover:text-yellow-400 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleInvite()}
                  className="flex items-center justify-center gap-2 border border-cyan-400/40 text-cyan-300 px-5 py-2.5 text-[10px] md:text-xs font-black tracking-[0.2em] uppercase hover:bg-cyan-400/10 transition-colors"
                >
                  <Share2 size={14} /> {inviteCopied ? "Invite Link Copied" : "Share Invite Link"}
                </button>
                <p className="text-[9px] md:text-[11px] font-bold tracking-widest uppercase text-white/40 leading-relaxed">
                  Your opponent joins from Multiplayer → Join Duel with this code, or opens your invite link.
                </p>
                <div className="flex items-center gap-2 text-cyan-300 animate-pulse">
                  <Loader2 size={14} className="animate-spin" />
                  <span className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase">
                    Waiting for opponent...
                  </span>
                </div>
                <div className="w-full border-t border-white/10 pt-4 flex flex-col gap-2 items-center">
                  <span className="text-[8px] md:text-[10px] font-black tracking-widest uppercase text-white/30">
                    Playing as {myName}
                  </span>
                  {myRank && (
                    <span className="text-[8px] md:text-[10px] font-black tracking-[0.2em] uppercase text-yellow-400/80">
                      {myRank}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void leaveMatch()}
                    disabled={busy}
                    className="w-full border border-red-500/30 text-red-400/80 py-3 font-black text-[10px] md:text-xs tracking-widest uppercase hover:bg-red-500/10 hover:text-red-400 disabled:opacity-40 transition-colors"
                  >
                    Cancel Duel
                  </button>
                </div>
              </motion.div>
            </div>
          )}

          {/* ============ LOBBY: BOTH IN, READY UP ============ */}
          {match && matchStatus === "lobby" && (
            <div className="w-full h-full page-scroll flex flex-col items-center justify-center p-4 md:p-6">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-2xl bg-white/5 border border-white/10 p-5 md:p-8 flex flex-col items-center gap-4 md:gap-5 text-center"
              >
                <div className="flex items-center gap-2 flex-wrap justify-center">
                  <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-cyan-400/70">
                    Duel Lobby
                  </span>
                  <button
                    type="button"
                    onClick={(e) => void handleCopyCode(e)}
                    title="Copy code"
                    className="flex items-center gap-1.5 bg-black/50 border border-white/15 px-2 py-1 text-[9px] md:text-xs font-black tracking-[0.25em] text-yellow-400 hover:border-yellow-400/50 transition-colors"
                  >
                    <span data-duel-code>{match.code}</span>
                    {copied ? (
                      <Check size={12} className="text-emerald-400" />
                    ) : (
                      <Copy size={12} className="text-white/40" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInvite()}
                    title="Share invite link"
                    className="flex items-center gap-1.5 bg-black/50 border border-cyan-400/30 px-2 py-1 text-[9px] md:text-xs font-black tracking-[0.2em] text-cyan-300 hover:border-cyan-300/60 transition-colors"
                  >
                    <Share2 size={12} /> {inviteCopied ? "Copied" : "Invite"}
                  </button>
                </div>

                <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-2 md:gap-4">
                  <div
                    className={`flex flex-col items-center gap-1.5 md:gap-2 p-3 md:p-5 border ${
                      myReady
                        ? "border-emerald-400/60 bg-emerald-400/10"
                        : "border-yellow-400/30 bg-black/30"
                    }`}
                  >
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-yellow-400/70">
                      You
                    </span>
                    <span className="text-xs md:text-lg font-black tracking-widest text-white uppercase break-all">
                      {myName}
                    </span>
                    {myRank && (
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-yellow-400/80">
                        {myRank}
                      </span>
                    )}
                    <span
                      className={`text-[8px] md:text-[10px] font-black tracking-widest uppercase flex items-center gap-1 ${
                        myReady ? "text-emerald-400" : "text-white/35"
                      }`}
                    >
                      {myReady ? (
                        <>
                          <CheckCircle2 size={12} /> Ready
                        </>
                      ) : (
                        "Not Ready"
                      )}
                    </span>
                  </div>

                  <span className="text-lg md:text-3xl font-black italic text-yellow-400 text-glow-yellow">
                    VS
                  </span>

                  <div
                    className={`flex flex-col items-center gap-1.5 md:gap-2 p-3 md:p-5 border ${
                      oppReady
                        ? "border-emerald-400/60 bg-emerald-400/10"
                        : "border-cyan-400/30 bg-black/30"
                    }`}
                  >
                    <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-cyan-400/70">
                      Opponent
                    </span>
                    <span className="text-xs md:text-lg font-black tracking-widest text-cyan-300 uppercase break-all">
                      {oppName}
                    </span>
                    {oppRank && (
                      <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-cyan-300/80">
                        {oppRank}
                      </span>
                    )}
                    <span
                      className={`text-[8px] md:text-[10px] font-black tracking-widest uppercase flex items-center gap-1 ${
                        oppReady ? "text-emerald-400" : "text-white/35"
                      }`}
                    >
                      {oppReady ? (
                        <>
                          <CheckCircle2 size={12} /> Ready
                        </>
                      ) : (
                        "Not Ready"
                      )}
                    </span>
                  </div>
                </div>

                {!myReady ? (
                  <button
                    type="button"
                    onClick={() => void setReady(true)}
                    disabled={busy}
                    className="w-full max-w-xs bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
                  >
                    {busy ? <Loader2 size={18} className="animate-spin" /> : <Zap size={18} />}{" "}
                    Ready Up
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-2 w-full">
                    <div className="flex items-center gap-2 text-cyan-300 animate-pulse">
                      <Loader2 size={14} className="animate-spin" />
                      <span className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase">
                        {oppReady ? "Starting duel..." : `Waiting for ${oppName}...`}
                      </span>
                    </div>
                    {!oppReady && (
                      <button
                        type="button"
                        onClick={() => void setReady(false)}
                        disabled={busy}
                        className="text-[9px] md:text-[10px] font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 underline underline-offset-4 disabled:opacity-40 transition-colors"
                      >
                        Cancel ready
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void leaveMatch()}
                  disabled={busy}
                  className="w-full max-w-xs border border-red-500/30 text-red-400/80 py-2.5 font-black text-[9px] md:text-[10px] tracking-widest uppercase hover:bg-red-500/10 hover:text-red-400 disabled:opacity-40 transition-colors"
                >
                  Leave Lobby
                </button>
              </motion.div>
            </div>
          )}

          {/* ============ LIVE DUEL ============ */}
          {match && matchStatus === "playing" && game.phase !== "finished" && (
            <div className="w-full h-full flex flex-col overflow-hidden relative">
              {/* Top bar: forfeit + opponent POV + race bars */}
              <div className="shrink-0 w-full px-2 md:px-6 pt-2 md:pt-4 flex flex-col gap-1.5 md:gap-2 items-center relative z-30">
                <div className="w-full flex items-center justify-between gap-1.5 md:gap-3 max-w-3xl">
                  <button
                    type="button"
                    onClick={() => void handleForfeitClick()}
                    title="Forfeit duel"
                    className={`shrink-0 px-2 py-1.5 md:px-3 md:py-2 border text-[8px] md:text-[10px] font-black tracking-widest uppercase transition-colors flex items-center gap-1 ${
                      confirmForfeit
                        ? "border-red-500 bg-red-500/20 text-red-300 animate-pulse"
                        : "border-white/15 text-white/40 hover:text-red-400 hover:border-red-500/40"
                    }`}
                  >
                    <X size={11} className="md:w-3.5 md:h-3.5" />
                    {confirmForfeit ? "Sure?" : "Forfeit"}
                  </button>

                  <OpponentPov
                    name={oppName}
                    queue={duelQueue}
                    queueIndex={oppQueueIndex}
                    inputIndex={oppInputIndex}
                    score={oppScore}
                    finished={oppLocked}
                    location={oppLocation}
                    timeLeft={oppTimeLeft}
                    maxTime={game.maxTime}
                    className="flex-1 justify-center min-w-0 max-w-[400px] md:max-w-[480px]"
                  />

                  <div className="shrink-0 w-[58px] md:w-[76px]" aria-hidden="true" />
                </div>

                <DuelProgress mine={myLocation} theirs={oppLocation} />

                {oppLocked && !myFinishedAt && (
                  <div className="px-3 py-1 bg-yellow-400/15 border border-yellow-400/40 text-[8px] md:text-[10px] font-black tracking-widest uppercase text-yellow-300 text-center">
                    {oppName} locked in {oppScore.toLocaleString()} pts — reach{" "}
                    {(oppScore + 1).toLocaleString()} to win
                  </div>
                )}
              </div>

              {/* Main play area — same structure as Normal mode: flex-1 column
                  with the timer bar as a sibling below it. */}
              <div className="flex-1 flex flex-col items-center justify-center w-full relative overflow-hidden min-h-0">
                {game.queue[game.queueIndex] ? (
                  <StratagemDisplay
                    stratagem={game.queue[game.queueIndex]}
                    currentIndex={game.inputIndex}
                    isError={game.lastInputCorrect === false}
                    queue={game.queue.slice(game.queueIndex, myLocation.end)}
                    isDisrupted={false}
                    activeSequence={game.queue[game.queueIndex].sequence}
                    round={game.level}
                    score={game.score}
                  />
                ) : (
                  <LoadingScreen variant="inline" label="Decrypting..." />
                )}

                {game.phase === "countdown" && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute inset-0 bg-black/85 z-40 flex flex-col items-center justify-center gap-3 md:gap-5 p-4 text-center"
                  >
                    <span className="text-[10px] md:text-sm font-black tracking-[0.3em] uppercase text-cyan-400/80">
                      Get Ready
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
                      Same endless stratagem sequence for both players
                    </p>
                    <p className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-cyan-300/70">
                      VS {oppName}
                    </p>
                  </motion.div>
                )}

                {game.phase === "break" && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="absolute inset-0 bg-black/85 z-40 flex flex-col items-center justify-center gap-2 md:gap-4 p-4 text-center"
                  >
                    <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-emerald-400/80">
                      Round {game.level} Complete
                    </span>
                    <h2 className="text-3xl md:text-5xl font-black text-yellow-400 italic tracking-tighter text-glow-yellow uppercase leading-none">
                      Next Wave
                    </h2>
                    <p className="text-[8px] md:text-[10px] font-black tracking-widest uppercase text-white/40">
                      Timer resets · Both players keep the same sequence
                    </p>
                    <div className="text-4xl md:text-6xl font-black text-yellow-400 italic animate-pulse">
                      {Math.ceil(game.breakTimeLeft)}S
                    </div>
                  </motion.div>
                )}
              </div>

              <div className="w-full flex flex-col items-center gap-2 mb-4 md:mb-12 shrink-0">
                <div className="w-full px-6 md:px-16">
                  <div className="relative h-2 md:h-6 bg-black/60 border md:border-[3px] border-white/20 overflow-hidden">
                    <motion.div 
                      className={`absolute inset-y-0 left-0 shadow-[0_0_15px_rgba(250,204,21,0.6)] ${game.timeLeft <= 8 ? 'bg-red-500' : 'bg-yellow-400'}`}
                      style={{ width: `${(game.timeLeft / game.maxTime) * 100}%` }}
                      transition={{ duration: 0.1 }}
                    />
                  </div>
                </div>

                <div className="md:hidden w-full">
                  <TouchControls onInput={game.handleInput} />
                </div>
              </div>
            </div>
          )}

          {/* ============ ROUND LOST: RESOLVING ============ */}
          {match && matchStatus === "playing" && game.phase === "finished" && (
            <div className="w-full h-full page-scroll flex flex-col items-center justify-center p-4 md:p-6">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-lg bg-white/5 border border-red-400/30 p-5 md:p-8 flex flex-col items-center gap-4 text-center"
              >
                <Skull className="w-10 h-10 md:w-14 md:h-14 text-red-400/80" />
                <h1 className="text-3xl md:text-5xl font-black text-yellow-400 italic tracking-tighter uppercase leading-none">
                  Run Locked In
                </h1>
                <p className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-white/50">
                  You ran out of time. Your score is safe — {oppName} keeps playing until they
                  beat {myScore.toLocaleString()} or run out of time.
                </p>

                <div className="flex items-center gap-4 md:gap-6">
                  <div className="flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                      Your Score
                    </span>
                    <span className="text-xl md:text-3xl font-black text-yellow-400 italic">
                      {myScore.toLocaleString()}
                    </span>
                  </div>
                  <div className="w-px h-8 md:h-10 bg-white/10" />
                  <div className="flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                      {oppName}
                    </span>
                    <span className="text-xl md:text-3xl font-black text-cyan-300 italic">
                      {oppScore.toLocaleString()}
                    </span>
                  </div>
                  <div className="w-px h-8 md:h-10 bg-white/10" />
                  <div className="flex flex-col items-center">
                    <span className="text-[7px] md:text-[9px] font-black tracking-widest uppercase text-white/40">
                      Round Reached
                    </span>
                    <span className="text-xl md:text-3xl font-black text-white italic">
                      {game.level}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-cyan-300 animate-pulse">
                  <Loader2 size={14} className="animate-spin" />
                  <span className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase">
                    Waiting for {oppName}...
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLeaveRoom("lobby")}
                  disabled={busy}
                  className="w-full max-w-xs border border-white/15 text-white/50 py-3 font-black text-[10px] md:text-xs tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/40 transition-colors"
                >
                  Back To Lobby
                </button>
              </motion.div>
            </div>
          )}

          {/* ============ RESULT ============ */}
          {match && matchStatus === "completed" && (
            <div className="w-full h-full page-scroll flex flex-col items-center justify-center p-4 md:p-6">
              <motion.div
                ref={resultShotRef}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-lg bg-white/5 border border-white/10 p-5 md:p-8 flex flex-col items-center gap-4 md:gap-5 text-center"
              >
                {!match.started_at ? (
                  <>
                    <Users className="w-10 h-10 md:w-14 md:h-14 text-white/30" />
                    <h1 className="text-2xl md:text-4xl font-black text-white italic tracking-tighter uppercase leading-none">
                      Duel Cancelled
                    </h1>
                    <p className="text-[9px] md:text-xs font-bold tracking-widest uppercase text-white/45 leading-relaxed max-w-sm">
                      Your opponent left the lobby before the duel began. No score was recorded.
                    </p>
                  </>
                ) : (
                  <>
                    <h1
                      className={`text-4xl md:text-6xl font-black italic tracking-tighter uppercase leading-none ${
                        outcome === "win"
                          ? "text-yellow-400 text-glow-yellow"
                          : outcome === "lose"
                          ? "text-red-400"
                          : "text-white"
                      }`}
                    >
                      {outcome === "win" ? "Victory" : outcome === "lose" ? "Defeat" : "Draw"}
                    </h1>
                    {outcome === "win" && !myFinishedAt && (
                      <p className="text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-cyan-300/80">
                        Opponent forfeited
                      </p>
                    )}
                    {myFinishedAt && oppFinishedAt && (
                      <p className="text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-cyan-300/80">
                        {outcome === "draw" ? "Scores tied" : "Highest score wins"}
                      </p>
                    )}

                    <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-2 md:gap-4">
                      <div
                        className={`p-3 md:p-5 border flex flex-col items-center gap-1 min-w-0 ${
                          outcome === "win"
                            ? "border-yellow-400/60 bg-yellow-400/10"
                            : "border-white/10 bg-black/30"
                        }`}
                      >
                        <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-yellow-400/70">
                          You
                        </span>
                        <span className="text-[10px] md:text-sm font-black tracking-widest uppercase text-white truncate max-w-full">
                          {myName}
                        </span>
                        {myRank && (
                          <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-yellow-400/80">
                            {myRank}
                          </span>
                        )}
                        <span className="text-2xl md:text-4xl font-black text-yellow-400 italic">
                          {myScore.toLocaleString()}
                        </span>
                      </div>
                      <span className="text-base md:text-2xl font-black italic text-white/30">VS</span>
                      <div
                        className={`p-3 md:p-5 border flex flex-col items-center gap-1 min-w-0 ${
                          outcome === "lose"
                            ? "border-cyan-400/60 bg-cyan-400/10"
                            : "border-white/10 bg-black/30"
                        }`}
                      >
                        <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-cyan-400/70">
                          Opponent
                        </span>
                        <span className="text-[10px] md:text-sm font-black tracking-widest uppercase text-cyan-300 truncate max-w-full">
                          {oppName}
                        </span>
                        {oppRank && (
                          <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-cyan-300/80">
                            {oppRank}
                          </span>
                        )}
                        <span className="text-2xl md:text-4xl font-black text-cyan-300 italic">
                          {oppScore.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/35">
                      Endless rounds · identical shared sequence · highest score wins
                    </p>
                  </>
                )}

                {/* Rematch handshake / opponent-left status (real duels only) */}
                {match.started_at && !rematchWaiting && oppLeftRoom && (
                  <p className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-red-300/90">
                    Opponent has left the room.
                  </p>
                )}
                {match.started_at && !rematchWaiting && !oppLeftRoom && oppWantsRematch && (
                  <p className="text-[9px] md:text-xs font-black tracking-[0.2em] uppercase text-cyan-300 animate-pulse">
                    {oppName} wants a rematch
                  </p>
                )}

                {match.started_at && rematchWaiting ? (
                  <div className="w-full max-w-md mt-1 flex flex-col items-center gap-3">
                    <div className="flex items-center gap-2 text-cyan-300 animate-pulse">
                      <Loader2 size={14} className="animate-spin" />
                      <span className="text-[10px] md:text-xs font-black tracking-[0.2em] uppercase">
                        Waiting for {oppName}...
                      </span>
                    </div>
                    <p className="text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/40 leading-relaxed max-w-sm">
                      Rematch requested. The next duel starts as soon as your opponent accepts.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full">
                      <button
                        type="button"
                        onClick={() => void handleCancelRematch()}
                        disabled={busy}
                        className="flex-1 border border-white/15 text-white/60 py-3 md:py-4 font-black text-[10px] md:text-xs tracking-[0.2em] uppercase hover:text-yellow-400 hover:border-yellow-400/50 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
                      >
                        Cancel Request
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLeaveRoom("menu")}
                        disabled={busy}
                        className="flex-1 border border-red-500/30 text-red-400/80 py-3 md:py-4 font-black text-[10px] md:text-xs tracking-[0.2em] uppercase hover:bg-red-500/10 hover:text-red-400 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
                      >
                        <ArrowLeft size={16} /> Main Menu
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-1">
                    <button
                      type="button"
                      onClick={() => void handlePlayAgain()}
                      disabled={busy}
                      className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
                    >
                      <RotateCcw size={16} />{" "}
                      {match.started_at ? (roomClosed ? "Back To Lobby" : "Play Again") : "Back To Lobby"}
                    </button>
                    {match.started_at && (
                      <button
                        type="button"
                        onClick={() => void handleShareDuel()}
                        className="flex-1 border border-cyan-400/30 text-cyan-300 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-cyan-400/10 transition-all flex items-center justify-center gap-2"
                      >
                        <Share2 size={16} /> Share
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleLeaveRoom("menu")}
                      disabled={busy}
                      className="flex-1 border border-white/20 text-white/60 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:text-yellow-400 hover:border-yellow-400/50 disabled:opacity-40 transition-all flex items-center justify-center gap-2"
                    >
                      <ArrowLeft size={16} /> Main Menu
                    </button>
                  </div>
                )}
              </motion.div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Multiplayer;
