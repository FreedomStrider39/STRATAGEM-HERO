import { useCallback, useEffect, useRef, useState } from "react";
import { Direction } from "@/data/stratagems";
import { audioManager } from "@/utils/audio";
import {
  DAILY_MAX_TIME,
  DAILY_START_TIME,
  dailyDrainRate,
  getDailyCode,
} from "@/lib/dailyExtraction";

export type DailyPhase = "idle" | "countdown" | "playing" | "finished" | "failed";

/**
 * Gameplay loop for the Daily Mission: one long random arrow code (12–16
 * arrows), 18s on the clock and a drain that speeds up as you enter more
 * arrows. A wrong arrow resets the code to the first arrow. Clearing it ends
 * in "finished" with the elapsed ms; the timer hitting 0 ends in "failed".
 */
export const useDailyExtraction = (dayKey: string) => {
  const [code, setCode] = useState<Direction[]>(() => getDailyCode(dayKey));
  const codeRef = useRef<Direction[]>(code);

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

  // New UTC day while the page is open: load the new code and reset.
  useEffect(() => {
    const next = getDailyCode(dayKey);
    codeRef.current = next;
    setCode(next);
    clearTimers();
    audioManager.stopBgm();
    setPhaseBoth("idle");
    setCountdown(0);
    inputIndexRef.current = 0;
    setInputIndex(0);
    timeLeftRef.current = DAILY_START_TIME;
    setTimeLeft(DAILY_START_TIME);
    setLastInputCorrect(null);
    setResultMs(0);
    setArrowsEntered(0);
    elapsedRef.current = 0;
  }, [dayKey, clearTimers, setPhaseBoth]);

  const start = useCallback(() => {
    clearTimers();
    audioManager.stopBgm();
    const nextCode = getDailyCode(dayKey);
    codeRef.current = nextCode;
    setCode(nextCode);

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
      inputIndexRef.current = 0;
      setInputIndex(0);
      timeLeftRef.current = DAILY_START_TIME;
      setTimeLeft(DAILY_START_TIME);
      elapsedRef.current = 0;
      lastTickRef.current = Date.now();
      setResultMs(0);
      setArrowsEntered(0);
      setLastInputCorrect(null);
      setPhaseBoth("playing");
      audioManager.playStart();
      audioManager.startBgm();
    }, 1000);
  }, [clearTimers, dayKey, setPhaseBoth]);

  const cancel = useCallback(() => {
    clearTimers();
    audioManager.stopBgm();
    setCountdown(0);
    setPhaseBoth("idle");
    inputIndexRef.current = 0;
    setInputIndex(0);
    timeLeftRef.current = DAILY_START_TIME;
    setTimeLeft(DAILY_START_TIME);
    setResultMs(0);
    setArrowsEntered(0);
    setLastInputCorrect(null);
    elapsedRef.current = 0;
  }, [clearTimers, setPhaseBoth]);

  const handleInput = useCallback(
    (direction: Direction) => {
      if (phaseRef.current !== "playing") return;
      const seq = codeRef.current;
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
        // Whole code cleared.
        const ms = Math.max(1, Math.round(elapsedRef.current * 1000));
        inputIndexRef.current = nextIdx;
        setInputIndex(nextIdx);
        setArrowsEntered(seq.length);
        setResultMs(ms);
        flash(true, 200);
        audioManager.playCorrect();
        audioManager.playSuccess();
        audioManager.stopBgm();
        setPhaseBoth("finished");
        return;
      }

      // Wrong arrow: restart the code from the first arrow.
      audioManager.playError();
      inputIndexRef.current = 0;
      setInputIndex(0);
      flash(false, 150);
    },
    [flash, setPhaseBoth]
  );

  // Timer loop with real elapsed time; drain speeds up with progress.
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.25, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      elapsedRef.current += dt;

      const len = Math.max(1, codeRef.current.length);
      const drain = dailyDrainRate(inputIndexRef.current / len);
      const next = timeLeftRef.current - drain * dt;
      if (next <= 0) {
        clearInterval(id);
        timeLeftRef.current = 0;
        setTimeLeft(0);
        setArrowsEntered(inputIndexRef.current);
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
    inputIndex,
    timeLeft,
    maxTime: DAILY_MAX_TIME,
    lastInputCorrect,
    resultMs,
    arrowsEntered,
    start,
    cancel,
    handleInput,
  };
};
