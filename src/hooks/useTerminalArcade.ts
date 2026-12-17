import { useCallback, useEffect, useRef, useState } from "react";
import { audioManager } from "@/utils/audio";
import {
  ARCADE_CLEAR_BONUS,
  ARCADE_MAX_TIME,
  ARCADE_START_TIME,
  arcadePointsForLevel,
} from "@/lib/terminalGames";

export type ArcadePhase = "idle" | "playing" | "finished";

const readBest = (key: string): number => {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
};

const writeBest = (key: string, value: number) => {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* storage can be unavailable (private mode) */
  }
};

/**
 * Shared 60-second "timer attack" session for a Terminal Arcade minigame.
 * Clearing a puzzle awards 100 × level points and adds +2s to the clock; the
 * timer never resets. Best score is saved locally per minigame.
 */
export const useTerminalArcade = (bestKey: string) => {
  const [phase, setPhase] = useState<ArcadePhase>("idle");
  const phaseRef = useRef<ArcadePhase>("idle");

  const [timeLeft, setTimeLeft] = useState(ARCADE_START_TIME);
  const timeLeftRef = useRef(ARCADE_START_TIME);
  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);
  const [cleared, setCleared] = useState(0);
  const clearedRef = useRef(0);
  const [level, setLevel] = useState(1);
  const levelRef = useRef(1);
  const [best, setBest] = useState(() => readBest(bestKey));
  const [newBest, setNewBest] = useState(false);
  const lastTickRef = useRef(0);

  const setPhaseBoth = useCallback((next: ArcadePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const finish = useCallback(() => {
    if (phaseRef.current !== "playing") return;
    const finalScore = scoreRef.current;
    const previousBest = readBest(bestKey);
    if (finalScore > previousBest) {
      writeBest(bestKey, finalScore);
      setBest(finalScore);
      setNewBest(true);
    } else {
      setNewBest(false);
    }
    audioManager.playFailure();
    audioManager.stopBgm();
    setPhaseBoth("finished");
  }, [bestKey, setPhaseBoth]);

  // One 60s clock; never resets during a run.
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.25, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      const next = timeLeftRef.current - dt;
      if (next <= 0) {
        clearInterval(id);
        timeLeftRef.current = 0;
        setTimeLeft(0);
        finish();
        return;
      }
      timeLeftRef.current = next;
      setTimeLeft(next);
    }, 50);
    return () => clearInterval(id);
  }, [phase, finish]);

  const start = useCallback(() => {
    timeLeftRef.current = ARCADE_START_TIME;
    setTimeLeft(ARCADE_START_TIME);
    scoreRef.current = 0;
    setScore(0);
    clearedRef.current = 0;
    setCleared(0);
    levelRef.current = 1;
    setLevel(1);
    setNewBest(false);
    lastTickRef.current = Date.now();
    setPhaseBoth("playing");
    audioManager.playStart();
    audioManager.startBgm();
  }, [setPhaseBoth]);

  /** Registers a cleared puzzle. Returns the next level to generate. */
  const awardClear = useCallback((): number => {
    const lvl = levelRef.current;
    scoreRef.current += arcadePointsForLevel(lvl);
    setScore(scoreRef.current);
    clearedRef.current += 1;
    setCleared(clearedRef.current);
    const nextLevel = lvl + 1;
    levelRef.current = nextLevel;
    setLevel(nextLevel);
    timeLeftRef.current = Math.min(
      ARCADE_MAX_TIME,
      timeLeftRef.current + ARCADE_CLEAR_BONUS
    );
    setTimeLeft(timeLeftRef.current);
    audioManager.playCorrect();
    return nextLevel;
  }, []);

  /** Applies a time penalty (e.g. wall hit). Ends the run if it hits zero. */
  const penalize = useCallback(
    (seconds: number) => {
      if (phaseRef.current !== "playing") return;
      const next = Math.max(0, timeLeftRef.current - seconds);
      timeLeftRef.current = next;
      setTimeLeft(next);
      if (next <= 0) finish();
    },
    [finish]
  );

  const reset = useCallback(() => {
    audioManager.stopBgm();
    setPhaseBoth("idle");
    timeLeftRef.current = ARCADE_START_TIME;
    setTimeLeft(ARCADE_START_TIME);
    scoreRef.current = 0;
    setScore(0);
    clearedRef.current = 0;
    setCleared(0);
    levelRef.current = 1;
    setLevel(1);
    setNewBest(false);
  }, [setPhaseBoth]);

  useEffect(() => {
    return () => {
      audioManager.stopBgm();
    };
  }, []);

  return {
    phase,
    timeLeft,
    score,
    cleared,
    level,
    best,
    newBest,
    start,
    awardClear,
    penalize,
    reset,
  };
};
