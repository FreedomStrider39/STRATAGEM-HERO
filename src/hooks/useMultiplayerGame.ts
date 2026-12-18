import { useCallback, useEffect, useRef, useState } from "react";
import { Direction, Stratagem } from "@/data/stratagems";
import { audioManager } from "@/utils/audio";
import { directionFromKeyboardEvent, InputMethod } from "@/lib/keybinds";
import { locateDuelIndex } from "@/lib/multiplayer";

const POINTS_PER_ARROW = 20;
const SPEED_BONUS_WINDOW_MS = 3000;
const SPEED_BONUS_DIVISOR = 18;
const ERROR_PENALTY = 25;
const MAX_COMBO_MULTIPLIER = 2.5;
const COUNTDOWN_FROM = 3;

// Endless-round rules. These deliberately mirror the feel of Normal mode but
// are kept here so Normal's code (useStratagemGame) is never touched.
const ROUND_TIME = 45;
const BREAK_DURATION = 4;
const BASE_TIME_REWARD = 1.6;
const TIME_REWARD_FALLOFF = 0.04;
const TIME_REWARD_FLOOR = 0.6;
const DRAIN_BASE = 0.1;
const DRAIN_PER_LEVEL = 0.018;

export type DuelPhase = "idle" | "countdown" | "playing" | "break" | "finished";

/**
 * Duel gameplay loop for Multiplayer only.
 *
 * Endless rounds: both players receive the same shared, seeded stratagem
 * sequence. Each round has a draining timer; clearing a code adds time back.
 * When a player's timer reaches zero their run ends and their score is locked
 * in — the opponent keeps playing to chase it and the higher score wins the
 * duel. Normal mode is untouched.
 */
export const useMultiplayerGame = (options: { inputMethod?: InputMethod } = {}) => {
  const inputMethodRef = useRef<InputMethod>(options.inputMethod ?? "wasd");
  inputMethodRef.current = options.inputMethod ?? "wasd";

  const [phase, setPhase] = useState<DuelPhase>("idle");
  const phaseRef = useRef<DuelPhase>("idle");

  const [countdown, setCountdown] = useState(0);
  const [queue, setQueue] = useState<Stratagem[]>([]);
  const queueRef = useRef<Stratagem[]>([]);

  const [queueIndex, setQueueIndex] = useState(0);
  const queueIndexRef = useRef(0);

  const [inputIndex, setInputIndex] = useState(0);
  const inputIndexRef = useRef(0);

  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);

  const [combo, setCombo] = useState(0);
  const comboRef = useRef(0);
  const [maxCombo, setMaxCombo] = useState(0);

  const [mistakes, setMistakes] = useState(0);
  const mistakesRef = useRef(0);

  const [lastInputCorrect, setLastInputCorrect] = useState<boolean | null>(null);

  const [level, setLevel] = useState(1);
  const levelRef = useRef(1);

  const [timeLeft, setTimeLeft] = useState(ROUND_TIME);
  const timeLeftRef = useRef(ROUND_TIME);
  const [breakTimeLeft, setBreakTimeLeft] = useState(0);

  const errorsThisCodeRef = useRef(0);
  const stratagemStartRef = useRef(0);

  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleInputRef = useRef<(direction: Direction) => void>(() => {});

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  }, []);

  const setPhaseBoth = useCallback((next: DuelPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const cancelDuel = useCallback(() => {
    clearTimers();
    audioManager.stopBgm();
    setPhaseBoth("idle");
    setCountdown(0);
    queueRef.current = [];
    setQueue([]);
    queueIndexRef.current = 0;
    setQueueIndex(0);
    inputIndexRef.current = 0;
    setInputIndex(0);
    scoreRef.current = 0;
    setScore(0);
    comboRef.current = 0;
    setCombo(0);
    setMaxCombo(0);
    mistakesRef.current = 0;
    setMistakes(0);
    errorsThisCodeRef.current = 0;
    setLastInputCorrect(null);
    levelRef.current = 1;
    setLevel(1);
    timeLeftRef.current = ROUND_TIME;
    setTimeLeft(ROUND_TIME);
    setBreakTimeLeft(0);
  }, [clearTimers, setPhaseBoth]);

  const startDuel = useCallback(
    (nextQueue: Stratagem[]) => {
      clearTimers();
      audioManager.stopBgm();

      queueRef.current = nextQueue;
      setQueue(nextQueue);
      queueIndexRef.current = 0;
      setQueueIndex(0);
      inputIndexRef.current = 0;
      setInputIndex(0);
      scoreRef.current = 0;
      setScore(0);
      comboRef.current = 0;
      setCombo(0);
      setMaxCombo(0);
      mistakesRef.current = 0;
      setMistakes(0);
      errorsThisCodeRef.current = 0;
      setLastInputCorrect(null);
      levelRef.current = 1;
      setLevel(1);
      timeLeftRef.current = ROUND_TIME;
      setTimeLeft(ROUND_TIME);
      setBreakTimeLeft(0);

      let remaining = COUNTDOWN_FROM;
      setCountdown(remaining);
      setPhaseBoth("countdown");
      audioManager.playReady();

      countdownTimerRef.current = setInterval(() => {
        remaining -= 1;
        if (remaining > 0) {
          setCountdown(remaining);
          audioManager.playHit();
          return;
        }

        if (countdownTimerRef.current) {
          clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(0);
        const now = Date.now();
        stratagemStartRef.current = now;
        setPhaseBoth("playing");
        audioManager.playStart();
        audioManager.startBgm();
      }, 1000);
    },
    [clearTimers, setPhaseBoth]
  );

  const startNextRound = useCallback(() => {
    const nextLevel = levelRef.current + 1;
    levelRef.current = nextLevel;
    setLevel(nextLevel);
    timeLeftRef.current = ROUND_TIME;
    setTimeLeft(ROUND_TIME);
    setBreakTimeLeft(0);
    inputIndexRef.current = 0;
    setInputIndex(0);
    errorsThisCodeRef.current = 0;
    stratagemStartRef.current = Date.now();
    setPhaseBoth("playing");
    // BGM keeps running across rounds, exactly like Normal mode.
  }, [setPhaseBoth]);

  const flashInputState = useCallback((value: boolean | null, duration: number) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setLastInputCorrect(value);
    flashTimerRef.current = setTimeout(() => setLastInputCorrect(null), duration);
  }, []);

  const handleInput = useCallback(
    (direction: Direction) => {
      if (phaseRef.current !== "playing") return;

      const q = queueRef.current;
      const qi = queueIndexRef.current;
      const strat = q[qi];
      if (!strat) return;

      const sequence = strat.sequence;
      const ii = inputIndexRef.current;

      if (sequence[ii] === direction) {
        const nextIdx = ii + 1;

        if (nextIdx < sequence.length) {
          inputIndexRef.current = nextIdx;
          setInputIndex(nextIdx);
          flashInputState(true, 120);
          audioManager.playHit();
          return;
        }

        // Code completed.
        const now = Date.now();
        const timeTaken = Math.max(0, now - stratagemStartRef.current);
        const errors = errorsThisCodeRef.current;
        const newCombo = errors === 0 ? comboRef.current + 1 : 0;
        comboRef.current = newCombo;
        setCombo(newCombo);
        setMaxCombo((prev) => Math.max(prev, newCombo));

        const multiplier = Math.min(MAX_COMBO_MULTIPLIER, 1 + newCombo * 0.1);
        const complexityBonus = sequence.length * POINTS_PER_ARROW;
        const speedBonus = Math.max(
          0,
          Math.floor((SPEED_BONUS_WINDOW_MS - timeTaken) / SPEED_BONUS_DIVISOR)
        );
        const errorPenalty = errors * ERROR_PENALTY;
        const points = Math.max(
          20,
          Math.floor((complexityBonus + speedBonus - errorPenalty) * multiplier)
        );

        scoreRef.current += points;
        setScore(scoreRef.current);

        // Time reward softens as rounds get harder, but never disappears.
        const levelPenalty = Math.max(0, (levelRef.current - 1) * TIME_REWARD_FALLOFF);
        const timeReward = Math.max(TIME_REWARD_FLOOR, BASE_TIME_REWARD - levelPenalty);
        const nextTime = Math.min(ROUND_TIME, timeLeftRef.current + timeReward);
        timeLeftRef.current = nextTime;
        setTimeLeft(nextTime);

        errorsThisCodeRef.current = 0;
        const nextQueueIdx = qi + 1;
        queueIndexRef.current = nextQueueIdx;
        setQueueIndex(nextQueueIdx);
        inputIndexRef.current = 0;
        setInputIndex(0);
        flashInputState(true, 150);

        // Rounds are contiguous slices of the one shared sequence. Ending the
        // slice clears the round; the next round starts after a short break.
        const completedRound = locateDuelIndex(nextQueueIdx - 1);
        audioManager.playCorrect();
        if (nextQueueIdx >= completedRound.end) {
          audioManager.playSuccess();
          setBreakTimeLeft(BREAK_DURATION);
          setPhaseBoth("break");
        } else {
          stratagemStartRef.current = now;
        }
        return;
      }

      // Wrong arrow: restart the current code and drop the combo, same as Normal.
      audioManager.playError();
      inputIndexRef.current = 0;
      setInputIndex(0);
      comboRef.current = 0;
      setCombo(0);
      errorsThisCodeRef.current += 1;
      mistakesRef.current += 1;
      setMistakes(mistakesRef.current);
      flashInputState(false, 150);
    },
    [flashInputState, setPhaseBoth]
  );

  useEffect(() => {
    handleInputRef.current = handleInput;
  }, [handleInput]);

  // Round timer: drain while playing, break countdown between rounds.
  useEffect(() => {
    if (phase === "playing") {
      const interval = setInterval(() => {
        const next = timeLeftRef.current - (DRAIN_BASE + levelRef.current * DRAIN_PER_LEVEL);
        if (next <= 0) {
          clearInterval(interval);
          timeLeftRef.current = 0;
          setTimeLeft(0);
          audioManager.playFailure();
          audioManager.stopBgm();
          setPhaseBoth("finished");
          return;
        }

        timeLeftRef.current = next;
        setTimeLeft(next);
      }, 100);

      return () => clearInterval(interval);
    }

    if (phase === "break") {
      const endsAt = Date.now() + BREAK_DURATION * 1000;
      const interval = setInterval(() => {
        const remaining = Math.max(0, (endsAt - Date.now()) / 1000);
        setBreakTimeLeft(remaining);
        if (remaining <= 0) {
          clearInterval(interval);
          startNextRound();
        }
      }, 100);

      return () => clearInterval(interval);
    }
  }, [phase, setPhaseBoth, startNextRound]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== "playing") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const direction = directionFromKeyboardEvent(e, inputMethodRef.current);
      if (!direction) return;
      e.preventDefault();
      handleInputRef.current(direction);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      audioManager.stopBgm();
    };
  }, []);

  return {
    phase,
    countdown,
    queue,
    queueIndex,
    inputIndex,
    score,
    combo,
    maxCombo,
    mistakes,
    lastInputCorrect,
    level,
    timeLeft,
    maxTime: ROUND_TIME,
    breakTimeLeft,
    startDuel,
    cancelDuel,
    handleInput,
  };
};
