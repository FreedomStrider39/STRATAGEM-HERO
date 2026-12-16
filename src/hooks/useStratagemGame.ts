import { useState, useEffect, useCallback, useRef } from "react";
import { STRATAGEMS, Direction, Stratagem, StratagemCategory } from "@/data/stratagems";
import { audioManager } from "@/utils/audio";
import { directionFromKeyboardEvent, InputMethod } from "@/lib/keybinds";

const INITIAL_TIME = 45;
const MAX_TIME = 45;
const BREAK_DURATION = 4;
const BASE_TIME_REWARD = 1.6;
const TIME_REWARD_FALLOFF = 0.04;
const TIME_REWARD_FLOOR = 0.6;
const DRAIN_BASE = 0.1;
const DRAIN_PER_LEVEL = 0.018;
const POINTS_PER_ARROW = 20;
const SPEED_BONUS_WINDOW_MS = 3000;
const SPEED_BONUS_DIVISOR = 18;
const ERROR_PENALTY = 25;
const MAX_COMBO_MULTIPLIER = 2.5;
const LEVEL_BONUS = 120;
const PERFECT_BONUS = 800;
const DISRUPTOR_REFRESH_MS = 2500;
// Jammer destruction reward: +2.0s at round 6, growing gently with the round
// to +3.0s, plus a small score bonus (50 → up to 300 pts).
const DISRUPTOR_BASE_LEVEL = 6;
const DISRUPTOR_TIME_BASE = 2.0;
const DISRUPTOR_TIME_PER_LEVEL = 0.1;
const DISRUPTOR_TIME_MAX = 3.0;
const DISRUPTOR_POINTS_BASE = 50;
const DISRUPTOR_POINTS_PER_LEVEL = 10;
const DISRUPTOR_POINTS_MAX = 300;

const disruptorTimeReward = (lvl: number) =>
  Math.min(
    DISRUPTOR_TIME_MAX,
    DISRUPTOR_TIME_BASE + Math.max(0, lvl - DISRUPTOR_BASE_LEVEL) * DISRUPTOR_TIME_PER_LEVEL
  );

const disruptorPointReward = (lvl: number) =>
  Math.min(
    DISRUPTOR_POINTS_MAX,
    DISRUPTOR_POINTS_BASE + Math.max(0, lvl - DISRUPTOR_BASE_LEVEL) * DISRUPTOR_POINTS_PER_LEVEL
  );

export interface GameStats {
  roundBonus: number;
  perfectBonus: number;
  totalScore: number;
  maxCombo: number;
  accuracy: number;
  mistakes: number;
  /** Stratagems completed this run. */
  codesCalled: number;
  /** Codes cleared without a single wrong arrow. */
  perfectCodes: number;
  /** Fastest completed code, in milliseconds. */
  fastestCodeMs: number;
  /** Which stratagem was fastest. */
  fastestCodeName: string;
  /** Average time per completed code, in milliseconds. */
  avgCodeMs: number;
  /** Correct arrows entered per minute. */
  arrowsPerMinute: number;
  /** Total correct arrows entered. */
  arrowsEntered: number;
  /** Cognitive disruptors (jammers) destroyed. */
  disruptorsDestroyed: number;
  /** Stratagems completed this run, grouped by category. */
  categoryDeployments: Partial<Record<StratagemCategory, number>>;
  /** Seconds spent in the run. */
  playtimeSeconds: number;
}

export const useStratagemGame = (options: { inputMethod?: InputMethod } = {}) => {
  const inputMethodRef = useRef<InputMethod>(options.inputMethod ?? "wasd");
  inputMethodRef.current = options.inputMethod ?? "wasd";

  const [gameState, setGameState] = useState<"idle" | "playing" | "break" | "gameover">("idle");
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [timeLeft, setTimeLeft] = useState(INITIAL_TIME);
  const [breakTimeLeft, setBreakTimeLeft] = useState(0);
  const [inputIndex, setInputIndex] = useState(0);
  const [lastInputCorrect, setLastInputCorrect] = useState<boolean | null>(null);
  
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [totalInputs, setTotalInputs] = useState(0);
  const [correctInputs, setCorrectInputs] = useState(0);
  
  const [isDisrupted, setIsDisrupted] = useState(false);
  const [disruptedCount, setDisruptedCount] = useState(0);
  const [disruptedLimit, setDisruptedLimit] = useState(0);
  const [showDisruptorDestroyed, setShowDisruptorDestroyed] = useState(false);
  const [disruptorBonus, setDisruptorBonus] = useState<{ time: number; points: number } | null>(null);
  const [activeSequence, setActiveSequence] = useState<Direction[]>([]);
  
  const [missionQueue, setMissionQueue] = useState<Stratagem[]>([]);
  const [currentQueueIndex, setCurrentQueueIndex] = useState(0);
  
  const [mistakesInGame, setMistakesInGame] = useState(0);
  const [errorsThisStratagem, setErrorsThisStratagem] = useState(0);

  const [stats, setStats] = useState<GameStats>({
    roundBonus: 0,
    perfectBonus: 0,
    totalScore: 0,
    maxCombo: 0,
    accuracy: 0,
    mistakes: 0,
    codesCalled: 0,
    perfectCodes: 0,
    fastestCodeMs: 0,
    fastestCodeName: "",
    avgCodeMs: 0,
    arrowsPerMinute: 0,
    arrowsEntered: 0,
    disruptorsDestroyed: 0,
    categoryDeployments: {},
    playtimeSeconds: 0
  });
  
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disruptorIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stratagemStartTimeRef = useRef<number>(0);
  const lastDisruptedRoundRef = useRef<number>(0);
  const callTimesRef = useRef<number[]>([]);
  const perfectCodesRef = useRef(0);
  const fastestRef = useRef<{ ms: number; name: string } | null>(null);
  const disruptorsRef = useRef(0);
  const categoryRef = useRef<Partial<Record<StratagemCategory, number>>>({});
  const runStartRef = useRef<number>(0);

  const handleInputRef = useRef<(dir: Direction) => void>(() => {});

  const getRandomDirection = (): Direction => {
    const dirs: Direction[] = ["U", "D", "L", "R"];
    return dirs[Math.floor(Math.random() * dirs.length)];
  };

  const generateRandomSequence = (length: number): Direction[] => {
    return Array.from({ length }, () => getRandomDirection());
  };

  const getRoundSize = (lvl: number) => {
    // Grows forever, but on a square-root curve: 4 at round 1, 6 at round 3,
    // 9 at round 10, ~11 by round 20. Fast early, gently later, no hard cap.
    return 3 + Math.floor(1.9 * Math.sqrt(lvl));
  };

  const generateRound = (size: number) => {
    // Pure random: every stratagem has the same chance on every pick.
    const round: Stratagem[] = [];
    for (let i = 0; i < size; i++) {
      round.push(STRATAGEMS[Math.floor(Math.random() * STRATAGEMS.length)]);
    }
    return round;
  };
  const startGame = () => {
    audioManager.playStart();
    audioManager.startBgm();

    const firstRoundSize = getRoundSize(1);
    const firstRound = generateRound(firstRoundSize);
    
    setScore(0);
    setLevel(1);
    setTimeLeft(INITIAL_TIME);
    setMissionQueue(firstRound);
    setCurrentQueueIndex(0);
    setInputIndex(0);
    setMistakesInGame(0);
    setErrorsThisStratagem(0);
    setCombo(0);
    setMaxCombo(0);
    setTotalInputs(0);
    setCorrectInputs(0);
    setIsDisrupted(false);
    setShowDisruptorDestroyed(false);
    setDisruptorBonus(null);
    lastDisruptedRoundRef.current = 1;
    callTimesRef.current = [];
    perfectCodesRef.current = 0;
    fastestRef.current = null;
    disruptorsRef.current = 0;
    categoryRef.current = {};
    runStartRef.current = Date.now();
    stratagemStartTimeRef.current = Date.now();
    setActiveSequence(firstRound[0].sequence);
    setGameState("playing");
  };

  const abortGame = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (breakTimerRef.current) clearInterval(breakTimerRef.current);
    if (disruptorIntervalRef.current) clearInterval(disruptorIntervalRef.current);
    audioManager.stopBgm();
    setDisruptorBonus(null);
    setGameState("idle");
  };

  const calculateFinalStats = useCallback(() => {
    const times = callTimesRef.current;
    // Bonuses are only earned by an actual run: doing nothing pays 0, and the
    // perfect-run bonus needs at least the four codes of round one cleared
    // without a single mistake.
    const clearedCodes = times.length;
    const hasPlayed = score > 0 && clearedCodes > 0;
    const rBonus = hasPlayed ? level * LEVEL_BONUS : 0;
    const pBonus = hasPlayed && mistakesInGame === 0 && clearedCodes >= 4 ? PERFECT_BONUS : 0;
    const accuracy = totalInputs > 0 ? Math.round((correctInputs / totalInputs) * 100) : 0;
    const fastest = times.length > 0 ? Math.min(...times) : 0;
    const avg = times.length > 0 ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;

    // Guard against a divide-by-zero on instantly-ended runs.
    const minutes = Math.max((Date.now() - runStartRef.current) / 60000, 1 / 60);
    const apm = Math.round(correctInputs / minutes);

    setStats({
      roundBonus: rBonus,
      perfectBonus: pBonus,
      totalScore: score + rBonus + pBonus,
      maxCombo: maxCombo,
      accuracy: accuracy,
      mistakes: mistakesInGame,
      codesCalled: times.length,
      perfectCodes: perfectCodesRef.current,
      fastestCodeMs: fastest,
      fastestCodeName: fastestRef.current?.name ?? "",
      avgCodeMs: avg,
      arrowsPerMinute: apm,
      arrowsEntered: correctInputs,
      disruptorsDestroyed: disruptorsRef.current,
      categoryDeployments: { ...categoryRef.current },
      playtimeSeconds: Math.round((Date.now() - runStartRef.current) / 1000)
    });
  }, [level, mistakesInGame, score, maxCombo, totalInputs, correctInputs]);

  const startNextLevel = useCallback(() => {
    const nextLvl = level + 1;
    const nextRoundSize = getRoundSize(nextLvl);
    const nextRound = generateRound(nextRoundSize);
    
    const roundsSinceLast = nextLvl - lastDisruptedRoundRef.current;
    const canDisrupt = nextLvl >= 6 && roundsSinceLast >= 5; 
    const shouldDisrupt = canDisrupt && Math.random() < 0.2;

    if (shouldDisrupt) {
      audioManager.playError();
      setIsDisrupted(true);
      lastDisruptedRoundRef.current = nextLvl;
      const limit = Math.floor(Math.random() * 3) + 2;
      setDisruptedLimit(limit);
      setDisruptedCount(0);
      const firstFake = generateRandomSequence(nextRound[0].sequence.length);
      setActiveSequence(firstFake);
    } else {
      setIsDisrupted(false);
      setDisruptedLimit(0);
      setDisruptedCount(0);
      setActiveSequence(nextRound[0].sequence);
    }

    setShowDisruptorDestroyed(false);
    setDisruptorBonus(null);
    setLevel(nextLvl);
    setMissionQueue(nextRound);
    setCurrentQueueIndex(0);
    setInputIndex(0);
    setErrorsThisStratagem(0);
    // Reset timer to full for the new level
    setTimeLeft(MAX_TIME);
    stratagemStartTimeRef.current = Date.now();
    setGameState("playing");
  }, [level]);

  useEffect(() => {
    if (gameState === "playing" && isDisrupted) {
      disruptorIntervalRef.current = setInterval(() => {
        const currentStrat = missionQueue[currentQueueIndex];
        if (currentStrat) {
          setActiveSequence(generateRandomSequence(currentStrat.sequence.length));
          setInputIndex(0);
          audioManager.playHit();
        }
      }, DISRUPTOR_REFRESH_MS);
    } else {
      if (disruptorIntervalRef.current) clearInterval(disruptorIntervalRef.current);
    }
    return () => {
      if (disruptorIntervalRef.current) clearInterval(disruptorIntervalRef.current);
    };
  }, [gameState, isDisrupted, currentQueueIndex, missionQueue]);

  const handleInput = useCallback((direction: Direction) => {
    if (gameState !== "playing" || missionQueue.length === 0) return;

    setTotalInputs(prev => prev + 1);

    if (activeSequence[inputIndex] === direction) {
      setCorrectInputs(prev => prev + 1);
      setLastInputCorrect(true);
      const nextInputIdx = inputIndex + 1;
      
      if (nextInputIdx === activeSequence.length) {
        audioManager.playCorrect();

        const timeTaken = Date.now() - stratagemStartTimeRef.current;
        callTimesRef.current.push(timeTaken);

        // Lifetime per-category counter (profile stats).
        const completedStratagem = missionQueue[currentQueueIndex];
        if (completedStratagem) {
          const category = completedStratagem.category;
          categoryRef.current[category] = (categoryRef.current[category] ?? 0) + 1;
        }

        if (errorsThisStratagem === 0) perfectCodesRef.current += 1;

        if (!fastestRef.current || timeTaken < fastestRef.current.ms) {
          fastestRef.current = {
            ms: timeTaken,
            name: missionQueue[currentQueueIndex]?.name ?? ""
          };
        }

        const complexityBonus = activeSequence.length * POINTS_PER_ARROW;
        const speedBonus = Math.max(
          0,
          Math.floor((SPEED_BONUS_WINDOW_MS - timeTaken) / SPEED_BONUS_DIVISOR)
        );
        const errorPenalty = errorsThisStratagem * ERROR_PENALTY;
        
        const currentCombo = errorsThisStratagem === 0 ? combo + 1 : 0;
        setCombo(currentCombo);
        if (currentCombo > maxCombo) setMaxCombo(currentCombo);
        
        const multiplier = Math.min(MAX_COMBO_MULTIPLIER, 1 + currentCombo * 0.1);
        const points = Math.max(20, Math.floor((complexityBonus + speedBonus - errorPenalty) * multiplier));
        setScore(prev => prev + points);
        
        // Time reward softens as levels get harder, but never disappears.
        const levelPenalty = Math.max(0, (level - 1) * TIME_REWARD_FALLOFF);
        const timeReward = Math.max(TIME_REWARD_FLOOR, BASE_TIME_REWARD - levelPenalty);
        setTimeLeft(prev => Math.min(prev + timeReward, MAX_TIME));
        
        const nextQueueIdx = currentQueueIndex + 1;
        
        let nextIsDisrupted = isDisrupted;
        if (isDisrupted) {
          const newCount = disruptedCount + 1;
          setDisruptedCount(newCount);
          if (newCount >= disruptedLimit) {
            nextIsDisrupted = false;
            setIsDisrupted(false);
            setShowDisruptorDestroyed(true);
            disruptorsRef.current += 1;
            // Higher-round jammers are a little more rewarding: +2.0s → +3.0s
            // and +50 → up to +300 points.
            const timeBonus = disruptorTimeReward(level);
            const pointBonus = disruptorPointReward(level);
            setDisruptorBonus({ time: timeBonus, points: pointBonus });
            setTimeLeft(prev => Math.min(prev + timeBonus, MAX_TIME));
            setScore(prev => prev + pointBonus);
            audioManager.playSuccess();
            setTimeout(() => {
              setShowDisruptorDestroyed(false);
              setDisruptorBonus(null);
            }, 3000);
          }
        }

        if (nextQueueIdx >= missionQueue.length) {
          audioManager.playSuccess();
          setGameState("break");
          setBreakTimeLeft(BREAK_DURATION);
        } else {
          const nextStrat = missionQueue[nextQueueIdx];
          setCurrentQueueIndex(nextQueueIdx);
          setInputIndex(0);
          setErrorsThisStratagem(0);
          
          if (nextIsDisrupted) {
            setActiveSequence(generateRandomSequence(nextStrat.sequence.length));
          } else {
            setActiveSequence(nextStrat.sequence);
          }
          
          stratagemStartTimeRef.current = Date.now();
        }
      } else {
        audioManager.playHit();
        setInputIndex(nextInputIdx);
      }
    } else {
      audioManager.playError();
      setLastInputCorrect(false);
      setInputIndex(0);
      setCombo(0);
      
      const newErrors = errorsThisStratagem + 1;
      setErrorsThisStratagem(newErrors);
      setMistakesInGame(prev => prev + 1);
    }

    setTimeout(() => setLastInputCorrect(null), 100);
  }, [gameState, missionQueue, currentQueueIndex, inputIndex, errorsThisStratagem, activeSequence, isDisrupted, disruptedCount, disruptedLimit, combo, maxCombo]);

  useEffect(() => {
    handleInputRef.current = handleInput;
  }, [handleInput]);

  useEffect(() => {
    if (gameState === "playing") {
      timerRef.current = setInterval(() => {
        setTimeLeft(prev => {
          if (prev <= 0) {
            audioManager.playFailure();
            audioManager.stopBgm();
            calculateFinalStats();
            setGameState("gameover");
            return 0;
          }
          // Drain ramps with level, but gently enough that higher rounds stay
          // winnable: ~1.2s/s at level 1 up to ~2.8s/s around level 10.
          const drainRate = DRAIN_BASE + level * DRAIN_PER_LEVEL;
          return prev - drainRate;
        });
      }, 100);
    } else if (gameState === "break") {
      breakTimerRef.current = setInterval(() => {
        setBreakTimeLeft(prev => {
          if (prev <= 0.1) {
            startNextLevel();
            return 0;
          }
          return prev - 0.1;
        });
      }, 100);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (breakTimerRef.current) clearInterval(breakTimerRef.current);
    };
  }, [gameState, level, startNextLevel, calculateFinalStats]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const direction = directionFromKeyboardEvent(e, inputMethodRef.current);
      if (!direction) return;
      e.preventDefault();
      handleInputRef.current(direction);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (gameState === "idle") {
      audioManager.playReady();
    }
  }, [gameState]);

  return {
    gameState,
    setGameState,
    score,
    level,
    timeLeft,
    maxTime: MAX_TIME,
    breakTimeLeft,
    setBreakTimeLeft,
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
  };
};