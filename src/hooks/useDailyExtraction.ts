import { useCallback, useEffect, useRef, useState } from "react";
import { Direction } from "@/data/stratagems";
import { audioManager } from "@/utils/audio";
import {
  DAILY_MAX_TIME,
  DAILY_START_TIME,
  dailyDrainRate,
  dailyRoundPoints,
  getDailyCodes,
} from "@/lib/dailyExtraction";

export type DailyPhase = "idle" | "countdown" | "playing" | "finished" | "failed";

/**
 * Gameplay loop for the Daily Mission: 2 rounds of long random arrow codes
 * (same length for both rounds, 12–16 arrows), 18s on the clock shared across
 * every round — it never resets between rounds — and a drain that speeds up as
 * overall progress fills. A wrong arrow restarts the current round's code and
 * adds an error. Clearing a round awards points (arrows + speed − errors);
 * clearing all rounds ends in "finished", the timer hitting 0 ends in "failed"
 * — both are recorded and ranked on the daily leaderboard.
 */
export const useDailyExtraction = (dayKey: string) => {
  const [codes, setCodes] = useState<Direction[][]>(() => getDailyCodes(dayKey));
  const codesRef = useRef<Direction[][]>(codes);
  const totalArrows = codes.reduce((sum, round) => sum + round.length, 0);
  const totalArrowsRef = useRef(totalArrows);

  const [roundIndex, setRoundIndex] = useState(0);
  const roundIndexRef = useRef(0);
  const [completedArrows, setCompletedArrows] = useState(0);
  const completedArrowsRef = useRef(0);

  const code = codes[roundIndex] ?? codes[0] ?? [];
  const roundCount = codes.length;

  const [phase, setPhase] = useState<DailyPhase>("idle");
  const phaseRef = useRef<DailyPhase>("idle");

  const [countdown, setCountdown] = useState(0);
  const [inputIndex, setInputIndex] = useState(0);
  const inputIndexRef = useRef(0);
  const [timeLeft, setTimeLeft] = useState(DAILY_START_TIME);
  const timeLeftRef = useRef(DAILY_START_TIME);
  const [lastInputCorrect, setLastInputCorrect] = useState<boolean | null>(null);
  const [resultMs, setResultMs] = useState(0);
  const [arrowsEntered, setArrowsEntered] = useState(0);

  // Scoring: points + errors + rounds cleared (ranked on the leaderboard).
  const [points, setPoints] = useState(0);
  const pointsRef = useRef(0);
  const [errors, setErrors] = useState(0);
  const errorsRef = useRef(0);
  const roundErrorsRef = useRef(0);
  const [roundsCleared, setRoundsCleared] = useState(0);
  const roundsClearedRef = useRef(0);
  const roundStartRef = useRef(0);

  const elapsedRef = useRef(0);
  const lastTickRef = useRef(0);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flashRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPhaseBoth = useCallback((next: DailyPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (countdownRef.current) {
      clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
    if (flashRef.current) {
      clearTimeout(flashRef.current);
      flashRef.current = null;
    }
  }, []);

  const flash = useCallback((value: boolean | null, duration: number) => {
    if (flashRef.current) clearTimeout(flashRef.current);
    setLastInputCorrect(value);
    flashRef.current = setTimeout(() => setLastInputCorrect(null), duration);
  }, []);

  const resetRunState = useCallback(() => {
    roundIndexRef.current = 0;
    setRoundIndex(0);
    completedArrowsRef.current = 0;
    setCompletedArrows(0);
    inputIndexRef.current = 0;
    setInputIndex(0);
    timeLeftRef.current = DAILY_START_TIME;
    setTimeLeft(DAILY_START_TIME);
    setLastInputCorrect(null);
    setResultMs(0);
    setArrowsEntered(0);
    elapsedRef.current = 0;
    pointsRef.current = 0;
    setPoints(0);
    errorsRef.current = 0;
    setErrors(0);
    roundErrorsRef.current = 0;
    roundsClearedRef.current = 0;
    setRoundsCleared(0);
    roundStartRef.current = Date.now();
  }, []);

  const loadCodes = useCallback((key: string) => {
    const next = getDailyCodes(key);
    codesRef.current = next;
    totalArrowsRef.current = next.reduce((sum, round) => sum + round.length, 0);
    setCodes(next);
  }, []);

  // New UTC day while the page is open: load the new rounds and reset.
  useEffect(() => {
    loadCodes(dayKey);
    clearTimers();
    audioManager.stopBgm();
    setPhaseBoth("idle");
    setCountdown(0);
    resetRunState();
  }, [dayKey, loadCodes, clearTimers, setPhaseBoth, resetRunState]);

  const start = useCallback(() => {
    clearTimers();
    audioManager.stopBgm();
    loadCodes(dayKey);

    let remaining = 3;
    setCountdown(remaining);
    setPhaseBoth("countdown");
    audioManager.playReady();

    countdownRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdown(remaining);
        audioManager.playHit();
        return;
      }
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
      setCountdown(0);
      resetRunState();
      roundStartRef.current = Date.now();
      lastTickRef.current = Date.now();
      setPhaseBoth("playing");
      audioManager.playStart();
      audioManager.startBgm();
    }, 1000);
  }, [clearTimers, dayKey, loadCodes, setPhaseBoth, resetRunState]);

  const cancel = useCallback(() => {
    clearTimers();
    audioManager.stopBgm();
    setCountdown(0);
    setPhaseBoth("idle");
    resetRunState();
  }, [clearTimers, setPhaseBoth, resetRunState]);

  const handleInput = useCallback(
    (direction: Direction) => {
      if (phaseRef.current !== "playing") return;
      const allCodes = codesRef.current;
      const seq = allCodes[roundIndexRef.current];
      if (!seq) return;
      const ii = inputIndexRef.current;
      if (!seq[ii]) return;

      if (seq[ii] === direction) {
        const nextIdx = ii + 1;
        if (nextIdx < seq.length) {
          inputIndexRef.current = nextIdx;
          setInputIndex(nextIdx);
          flash(true, 110);
          audioManager.playHit();
          return;
        }

        // Current round cleared: award its points, then move on (the shared
        // timer keeps running untouched).
        const now = Date.now();
        const timeTaken = Math.max(0, now - roundStartRef.current);
        const gained = dailyRoundPoints(seq.length, timeTaken, roundErrorsRef.current);
        pointsRef.current += gained;
        setPoints(pointsRef.current);
        roundsClearedRef.current += 1;
        setRoundsCleared(roundsClearedRef.current);
        roundErrorsRef.current = 0;
        roundStartRef.current = now;

        const isLastRound = roundIndexRef.current + 1 >= allCodes.length;
        if (!isLastRound) {
          const doneAll = completedArrowsRef.current + seq.length;
          completedArrowsRef.current = doneAll;
          setCompletedArrows(doneAll);
          roundIndexRef.current += 1;
          setRoundIndex(roundIndexRef.current);
          inputIndexRef.current = 0;
          setInputIndex(0);
          flash(true, 180);
          audioManager.playCorrect();
          return;
        }
        // Final round cleared: all rounds done.
        const total = totalArrowsRef.current;
        completedArrowsRef.current = total;
        setCompletedArrows(total);
        const ms = Math.max(1, Math.round(elapsedRef.current * 1000));
        inputIndexRef.current = nextIdx;
        setInputIndex(nextIdx);
        setArrowsEntered(total);
        setResultMs(ms);
        flash(true, 200);
        audioManager.playCorrect();
        audioManager.playSuccess();
        audioManager.stopBgm();
        setPhaseBoth("finished");
        return;
      }

      // Wrong arrow: counts as an error and restarts the current round's code.
      roundErrorsRef.current += 1;
      errorsRef.current += 1;
      setErrors(errorsRef.current);
      audioManager.playError();
      inputIndexRef.current = 0;
      setInputIndex(0);
      flash(false, 150);
    },
    [flash, setPhaseBoth]
  );

  // Timer loop with real elapsed time; one clock for all rounds, no resets.
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.25, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      elapsedRef.current += dt;

      const total = Math.max(1, totalArrowsRef.current);
      const progress =
        (completedArrowsRef.current + inputIndexRef.current) / total;
      const drain = dailyDrainRate(progress);
      const next = timeLeftRef.current - drain * dt;
      if (next <= 0) {
        clearInterval(id);
        timeLeftRef.current = 0;
        setTimeLeft(0);
        setArrowsEntered(completedArrowsRef.current + inputIndexRef.current);
        setResultMs(Math.max(1, Math.round(elapsedRef.current * 1000)));
        audioManager.playFailure();
        audioManager.stopBgm();
        setPhaseBoth("failed");
        return;
      }
      timeLeftRef.current = next;
      setTimeLeft(next);
    }, 50);
    return () => clearInterval(id);
  }, [phase, setPhaseBoth]);

  useEffect(() => {
    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current);
      if (flashRef.current) clearTimeout(flashRef.current);
      audioManager.stopBgm();
    };
  }, []);

  return {
    phase,
    countdown,
    code,
    roundIndex,
    roundCount,
    totalArrows,
    arrowsDone: Math.min(completedArrows + inputIndex, totalArrows),
    inputIndex,
    timeLeft,
    maxTime: DAILY_MAX_TIME,
    lastInputCorrect,
    resultMs,
    arrowsEntered,
    points,
    errors,
    roundsCleared,
    start,
    cancel,
    handleInput,
  };
};
