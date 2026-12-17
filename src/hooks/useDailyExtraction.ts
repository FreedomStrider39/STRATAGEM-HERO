import { useCallback, useEffect, useRef, useState } from "react";
import { Direction, Stratagem } from "@/data/stratagems";
import { audioManager } from "@/utils/audio";
import {
  DAILY_CLEAR_BONUS,
  DAILY_MAX_TIME,
  DAILY_START_TIME,
  DAILY_STEPS,
  dailyDrainRate,
  getDailyQueue,
} from "@/lib/dailyExtraction";

export type DailyPhase = "idle" | "countdown" | "playing" | "finished" | "failed";

/**
 * Gameplay loop for the Daily Extraction challenge. Five stratagems, 18s on
 * the clock, +1.5s per cleared code, drain accelerates each step. Ends when
 * the 5th code is cleared ("finished", with the elapsed time) or the timer
 * hits 0 ("failed").
 */
export const useDailyExtraction = (dayKey: string) => {
  const [queue, setQueue] = useState<Stratagem[]>(() => getDailyQueue(dayKey));
  const queueRef = useRef<Stratagem[]>(queue);

  const [phase, setPhase] = useState<DailyPhase>("idle");
  const phaseRef = useRef<DailyPhase>("idle");

  const [countdown, setCountdown] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const stepIndexRef = useRef(0);
  const [inputIndex, setInputIndex] = useState(0);
  const inputIndexRef = useRef(0);
  const [timeLeft, setTimeLeft] = useState(DAILY_START_TIME);
  const timeLeftRef = useRef(DAILY_START_TIME);
  const [lastInputCorrect, setLastInputCorrect] = useState<boolean | null>(null);
  const [resultMs, setResultMs] = useState(0);
  const [cleared, setCleared] = useState(0);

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

  // New UTC day while the page is open: load the new challenge and reset.
  useEffect(() => {
    const next = getDailyQueue(dayKey);
    queueRef.current = next;
    setQueue(next);
    clearTimers();
    audioManager.stopBgm();
    setPhaseBoth("idle");
    setCountdown(0);
    stepIndexRef.current = 0;
    setStepIndex(0);
    inputIndexRef.current = 0;
    setInputIndex(0);
    timeLeftRef.current = DAILY_START_TIME;
    setTimeLeft(DAILY_START_TIME);
    setLastInputCorrect(null);
    setResultMs(0);
    setCleared(0);
    elapsedRef.current = 0;
  }, [dayKey, clearTimers, setPhaseBoth]);

  const start = useCallback(() => {
    clearTimers();
    audioManager.stopBgm();
    const nextQueue = getDailyQueue(dayKey);
    queueRef.current = nextQueue;
    setQueue(nextQueue);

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
      stepIndexRef.current = 0;
      setStepIndex(0);
      inputIndexRef.current = 0;
      setInputIndex(0);
      timeLeftRef.current = DAILY_START_TIME;
      setTimeLeft(DAILY_START_TIME);
      elapsedRef.current = 0;
      lastTickRef.current = Date.now();
      setResultMs(0);
      setCleared(0);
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
    stepIndexRef.current = 0;
    setStepIndex(0);
    inputIndexRef.current = 0;
    setInputIndex(0);
    timeLeftRef.current = DAILY_START_TIME;
    setTimeLeft(DAILY_START_TIME);
    setResultMs(0);
    setCleared(0);
    setLastInputCorrect(null);
    elapsedRef.current = 0;
  }, [clearTimers, setPhaseBoth]);

  const handleInput = useCallback(
    (direction: Direction) => {
      if (phaseRef.current !== "playing") return;
      const strat = queueRef.current[stepIndexRef.current];
      if (!strat) return;
      const sequence = strat.sequence;
      const ii = inputIndexRef.current;

      if (sequence[ii] === direction) {
        const nextIdx = ii + 1;
        if (nextIdx < sequence.length) {
          inputIndexRef.current = nextIdx;
          setInputIndex(nextIdx);
          flash(true, 120);
          audioManager.playHit();
          return;
        }

        // Cleared this stratagem.
        audioManager.playCorrect();
        if (stepIndexRef.current >= DAILY_STEPS - 1) {
          const ms = Math.max(1, Math.round(elapsedRef.current * 1000));
          setResultMs(ms);
          setCleared(DAILY_STEPS);
          inputIndexRef.current = nextIdx;
          setInputIndex(nextIdx);
          audioManager.playSuccess();
          audioManager.stopBgm();
          setPhaseBoth("finished");
          return;
        }

        const nextStep = stepIndexRef.current + 1;
        stepIndexRef.current = nextStep;
        setStepIndex(nextStep);
        inputIndexRef.current = 0;
        setInputIndex(0);
        timeLeftRef.current = Math.min(
          DAILY_MAX_TIME,
          timeLeftRef.current + DAILY_CLEAR_BONUS
        );
        setTimeLeft(timeLeftRef.current);
        setCleared(nextStep);
        flash(true, 150);
        return;
      }

      // Wrong arrow: restart this stratagem (time keeps draining).
      audioManager.playError();
      inputIndexRef.current = 0;
      setInputIndex(0);
      flash(false, 150);
    },
    [flash, setPhaseBoth]
  );

  // Timer loop with real elapsed time (dt based) while playing.
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.25, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      elapsedRef.current += dt;

      const drain = dailyDrainRate(stepIndexRef.current);
      const next = timeLeftRef.current - drain * dt;
      if (next <= 0) {
        clearInterval(id);
        timeLeftRef.current = 0;
        setTimeLeft(0);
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
    queue,
    stepIndex,
    inputIndex,
    timeLeft,
    maxTime: DAILY_MAX_TIME,
    lastInputCorrect,
    resultMs,
    cleared,
    steps: DAILY_STEPS,
    start,
    cancel,
    handleInput,
  };
};
