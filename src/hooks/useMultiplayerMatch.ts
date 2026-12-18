import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import {
  describeMatchError,
  MatchRow,
  normalizeCallSign,
  randomDuelSeed,
} from "@/lib/multiplayer";

export interface DuelProgress {
  score: number;
  queueIndex: number;
  inputIndex: number;
  mistakes: number;
}

/**
 * A match only ever moves forwards: waiting -> lobby -> playing -> completed.
 * One RPC can update the row several times inside a single transaction, and
 * Postgres `now()` is the same for all of those updates — so Realtime can
 * deliver an intermediate row (e.g. `lobby` right before `playing`) after the
 * final one. Rank is the tie-breaker that keeps stale rows out.
 */
const STATUS_RANK: Record<MatchRow["status"], number> = {
  waiting: 0,
  lobby: 1,
  playing: 2,
  completed: 3,
};

/** Composite RPC results may arrive as either an object or a one-row array. */
const asRow = (data: unknown): MatchRow | null => {
  if (Array.isArray(data)) return (data[0] as MatchRow) ?? null;
  if (data && typeof data === "object") return data as MatchRow;
  return null;
};

const errorMessage = (err: unknown): string => {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message?: unknown }).message ?? "");
  }
  return String(err ?? "");
};

/**
 * Owns the Supabase side of a live duel: creating / joining a room, syncing
 * ready flags and progress over Realtime (with a slow poll as a safety net
 * in case Realtime is unavailable), and locking in the final score.
 */
export const useMultiplayerMatch = (options: {
  userId: string | null;
  displayName: string;
  initialMatchId?: string | null;
}) => {
  const { userId, displayName, initialMatchId } = options;

  const [match, setMatch] = useState<MatchRow | null>(null);
  const [restoring, setRestoring] = useState<boolean>(Boolean(initialMatchId));
  const [busy, setBusy] = useState(false);

  const matchRef = useRef<MatchRow | null>(null);
  const triedRestoreRef = useRef<string | null>(null);
  // Progress RPCs are chained so they reach the server in the order they were
  // made; overlapping requests could otherwise land out of order and make the
  // opponent's progress bar jump backwards or appear frozen.
  const progressChainRef = useRef<Promise<void>>(Promise.resolve());
  // Timer heartbeats are chained separately so they never delay progress.
  const timeChainRef = useRef<Promise<void>>(Promise.resolve());
  // Set once when mp_update_time is missing (SQL patch not applied yet).
  const timeUnsupportedRef = useRef(false);

  useEffect(() => {
    matchRef.current = match;
  }, [match]);

  const replaceMatch = useCallback((row: MatchRow | null) => {
    matchRef.current = row;
    setMatch(row);
  }, []);

  // Accept rows from Realtime / polling only if they are not older than what
  // we already have (protects against a stale poll or out-of-order Realtime
  // event overwriting an RPC reply).
  const applyRow = useCallback((data: unknown) => {
    const next = asRow(data);
    if (!next || typeof next.id !== "string") return;
    setMatch((prev) => {
      if (prev && prev.id !== next.id) return prev;
      if (prev) {
        const prevTime = new Date(prev.updated_at).getTime();
        const nextTime = new Date(next.updated_at).getTime();
        const timesFinite = Number.isFinite(prevTime) && Number.isFinite(nextTime);
        const prevRank = STATUS_RANK[prev.status] ?? 0;
        const nextRank = STATUS_RANK[next.status] ?? 0;

        // Forward status transitions always win, even if the row's timestamp
        // went backwards. Postgres now() is the transaction start time, so two
        // concurrent RPCs (e.g. both players clicking Ready Up) can commit in
        // the opposite order of their timestamps; rejecting that row would
        // leave the lobby stuck on "Not Ready" even though the server is ready.
        if (nextRank <= prevRank) {
          if (timesFinite && nextTime < prevTime) return prev;
          // Status only moves forwards (waiting -> lobby -> playing -> completed),
          // with one exception: a confirmed rematch resets a completed match back
          // to playing in a NEWER transaction. Intermediate rows from one
          // multi-update transaction share the same updated_at, so a downgrade
          // with equal or older time is always a stale delivery.
          if (nextRank < prevRank && !(timesFinite && nextTime > prevTime)) return prev;
        }
      }
      matchRef.current = next;
      return next;
    });
  }, []);

  // Restore an active duel from ?match=<id> after a refresh.
  useEffect(() => {
    if (!userId || !initialMatchId) {
      setRestoring(false);
      return;
    }
    if (matchRef.current) {
      triedRestoreRef.current = initialMatchId;
      setRestoring(false);
      return;
    }
    if (triedRestoreRef.current === initialMatchId) {
      setRestoring(false);
      return;
    }

    triedRestoreRef.current = initialMatchId;
    let cancelled = false;
    setRestoring(true);

    supabase
      .from("matches")
      .select("*")
      .eq("id", initialMatchId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.debug("Match restore failed:", error.message);
          toast.error("COULD NOT RESTORE DUEL");
        } else if (data) {
          replaceMatch(data as MatchRow);
        } else {
          toast.error("DUEL NOT FOUND");
        }
        setRestoring(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, initialMatchId, replaceMatch]);

  // Drop local state if the player signs out.
  useEffect(() => {
    if (!userId && matchRef.current) replaceMatch(null);
  }, [userId, replaceMatch]);

  const matchId = match?.id ?? null;
  const matchStatus = match?.status ?? null;
  // A finished room stays "open" until someone leaves it (closed_at). While it
  // is open both players still need live updates: rematch votes, the rematch
  // starting, or the opponent walking out.
  const matchRoomClosed = Boolean(match?.closed_at);

  // Live updates: Realtime on the single match row.
  useEffect(() => {
    if (!userId || !matchId) return;
    const channel = supabase
      .channel(`mp-match-${matchId}-${Math.random().toString(36).slice(2, 10)}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "matches", filter: `id=eq.${matchId}` },
        (payload) => {
          applyRow(payload.new);
        }
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.debug("Realtime channel issue, falling back to polling:", status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, matchId, applyRow]);

  // Safety net: a light poll while a match is active. If Realtime works this
  // rarely changes anything (old rows are ignored by updated_at).
  useEffect(() => {
    if (!userId || !matchId || matchRoomClosed) return;
    let cancelled = false;

    const poll = () => {
      supabase
        .from("matches")
        .select("*")
        .eq("id", matchId)
        .maybeSingle()
        .then(({ data, error }) => {
          if (cancelled || error || !data) return;
          applyRow(data);
        });
    };

    const interval = setInterval(poll, 1500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [userId, matchId, matchRoomClosed, applyRow]);

  const createMatch = useCallback(async (): Promise<MatchRow | null> => {
    if (!userId) {
      toast.error("SIGN IN TO PLAY MULTIPLAYER");
      return null;
    }
    if (busy) return null;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("mp_create_match", {
        p_seed: randomDuelSeed(),
        p_name: normalizeCallSign(displayName),
      });
      if (error) throw error;
      const row = asRow(data);
      if (!row?.id) throw new Error("COULD NOT CREATE DUEL");
      triedRestoreRef.current = row.id;
      replaceMatch(row);
      return row;
    } catch (err) {
      console.error("Create duel failed:", err);
      toast.error(describeMatchError(errorMessage(err)));
      return null;
    } finally {
      setBusy(false);
    }
  }, [userId, busy, displayName, replaceMatch]);

  const joinMatch = useCallback(
    async (rawCode: string): Promise<MatchRow | null> => {
      if (!userId) {
        toast.error("SIGN IN TO PLAY MULTIPLAYER");
        return null;
      }
      if (busy) return null;
      const code = rawCode.trim().toUpperCase();
      if (code.length !== 6) {
        toast.error("ENTER THE 6-CHARACTER DUEL CODE");
        return null;
      }
      setBusy(true);
      try {
        const { data, error } = await supabase.rpc("mp_join_match", {
          p_code: code,
          p_name: normalizeCallSign(displayName),
        });
        if (error) throw error;
        const row = asRow(data);
        if (!row?.id) throw new Error("MATCH_NOT_FOUND");
        triedRestoreRef.current = row.id;
        replaceMatch(row);
        return row;
      } catch (err) {
        console.error("Join duel failed:", err);
        toast.error(describeMatchError(errorMessage(err)));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [userId, busy, displayName, replaceMatch]
  );

  const setReady = useCallback(
    async (ready: boolean) => {
      const id = matchRef.current?.id;
      if (!id || busy) return;
      setBusy(true);
      try {
        const { data, error } = await supabase.rpc("mp_set_ready", {
          p_match_id: id,
          p_ready: ready,
        });
        if (error) throw error;
        applyRow(data);
      } catch (err) {
        console.error("Ready toggle failed:", err);
        toast.error(describeMatchError(errorMessage(err)));
      } finally {
        setBusy(false);
      }
    },
    [busy, applyRow]
  );

  const pushProgress = useCallback((id: string, progress: DuelProgress) => {
    const startedAt = matchRef.current?.started_at ?? null;
    progressChainRef.current = progressChainRef.current
      .catch(() => {})
      .then(async () => {
        // Skip a queued ping if the duel has ended or a rematch has already
        // reset the room; a stale progress write must never leak into it.
        const current = matchRef.current;
        if (
          !current ||
          current.id !== id ||
          current.status !== "playing" ||
          current.started_at !== startedAt
        ) {
          return;
        }
        const { data, error } = await supabase.rpc("mp_update_progress", {
          p_match_id: id,
          p_score: progress.score,
          p_queue_index: progress.queueIndex,
          p_input_index: progress.inputIndex,
          p_mistakes: progress.mistakes,
        });
        if (error) {
          console.debug("mp progress skipped:", error.message);
        } else if (data) {
          // The RPC may complete the duel when this score passes the
          // opponent's locked score — apply the returned row immediately.
          applyRow(data);
        }
      });
  }, [applyRow]);

  const pushTime = useCallback((id: string, timeLeft: number) => {
    if (timeUnsupportedRef.current) return;
    const startedAt = matchRef.current?.started_at ?? null;
    timeChainRef.current = timeChainRef.current
      .catch(() => {})
      .then(async () => {
        if (timeUnsupportedRef.current) return;
        const current = matchRef.current;
        if (
          !current ||
          current.id !== id ||
          current.status !== "playing" ||
          current.started_at !== startedAt
        ) {
          return;
        }
        const seconds = Number.isFinite(timeLeft) ? Math.max(0, Math.min(45, timeLeft)) : 0;
        const { error } = await supabase.rpc("mp_update_time", {
          p_match_id: id,
          p_time_left: Number(seconds.toFixed(2)),
        });
        if (error) {
          const message = (error.message || "").toLowerCase();
          if (
            error.code === "PGRST202" ||
            message.includes("could not find the function") ||
            message.includes("schema cache")
          ) {
            // SQL patch not applied yet: stop trying; the opponent timer bar
            // simply stays hidden.
            timeUnsupportedRef.current = true;
          } else {
            console.debug("mp time skipped:", error.message);
          }
        }
      });
  }, []);

  const reportLoss = useCallback(
    async (id: string, score: number, mistakes: number, queueIndex: number) => {
      try {
        const { data, error } = await supabase.rpc("mp_lose_duel", {
          p_match_id: id,
          p_score: score,
          p_mistakes: mistakes,
          p_queue_index: queueIndex,
        });
        if (error) throw error;
        applyRow(data);
      } catch (err) {
        console.error("Round loss report failed:", err);
        toast.error(describeMatchError(errorMessage(err)));
      }
    },
    [applyRow]
  );

  const leaveMatch = useCallback(async () => {
    const id = matchRef.current?.id;
    if (id) {
      try {
        const { error } = await supabase.rpc("mp_leave_match", { p_match_id: id });
        if (error) console.debug("mp leave skipped:", error.message);
      } catch (err) {
        console.debug("mp leave skipped:", err);
      }
    }
    replaceMatch(null);
  }, [replaceMatch]);

  /**
   * Answer a rematch request on a finished duel.
   * - `true` = "Play Again": sets my flag; when both players have flagged,
   *   the server resets the room for a fresh round and returns it `playing`.
   * - `false` = withdraw my request / cancel waiting.
   */
  const setRematch = useCallback(
    async (want: boolean): Promise<MatchRow | null> => {
      const id = matchRef.current?.id;
      if (!id || busy) return null;
      setBusy(true);
      try {
        const { data, error } = await supabase.rpc("mp_request_rematch", {
          p_match_id: id,
          p_want: want,
        });
        if (error) throw error;
        const row = asRow(data);
        if (row) applyRow(row);
        return row;
      } catch (err) {
        console.error("Rematch request failed:", err);
        toast.error(describeMatchError(errorMessage(err)));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [busy, applyRow]
  );

  const clearMatch = useCallback(() => {
    replaceMatch(null);
  }, [replaceMatch]);

  return {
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
  };
};
