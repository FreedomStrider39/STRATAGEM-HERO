import { useState, useEffect, useCallback, useRef } from "react";
import { STRATAGEMS, Direction, Stratagem } from "@/data/stratagems";
import { audioManager } from "@/utils/audio";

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
const TRUMP_CARD_POINTS = 2000;
const DISRUPTOR_REFRESH_MS = 2500;
const TRUMP_CARD_COOLDOWN = 5; 
const STRUGGLE_THRESHOLD = 3; 
const MEMORY_FIRST_ROUND = 1;
const MEMORY_COOLDOWN = 2;
const MEMORY_CHANCE = 0.3;
const MEMORY_REVEAL_MS = 900;

/** Deterministic RNG so the daily challenge deals the same string to everyone. */
const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export interface GameModeOptions {
  /** Fixed seed: the same seed always deals the same string / rounds. */
  seed?: number;
  /** Starting / maximum clock in seconds. */
  timer?: number;
  /** Multiplier on the timer drain (>1 is harder). */
  drainMultiplier?: number;
  /** Multiplier on the time gained per correct input. */
  timeRewardMultiplier?: number;
  /** Chance per round that the arrows vanish once you start typing. */
  memoryChance?: number;
  /** Allow the 500kg "trump card" mercy. */
  allowTrumpCard?: boolean;
  /** Pure random arrows instead of stratagem codes. */
  timeAttack?: boolean;
}

export interface GameStats {
  roundBonus: number;
  perfectBonus: number;
  totalScore: number;
  maxCombo: number;
  accuracy: number;
  mistakes: number;
}

export const useStratagemGame = (mode: GameModeOptions = {}) => {
  const [gameState, setGameState] = useState<"idle" | "playing" | "break" | "gameover" | "strike">("idle");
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
  const [activeSequence, setActiveSequence] = useState<Direction[]>([]);

  // "Terminal recall" event: the code is visible until the first keypress,
  // then the arrows vanish and you have to finish it from memory.
  const [isMemoryRound, setIsMemoryRound] = useState(false);
  const [memoryLocked, setMemoryLocked] = useState(false);
  
  const [missionQueue, setMissionQueue] = useState<Stratagem[]>([]);
  const [currentQueueIndex, setCurrentQueueIndex] = useState(0);
  const [isTrumpCard, setIsTrumpCard] = useState(false);
  
  const [mistakesInGame, setMistakesInGame] = useState(0);
  const [errorsThisStratagem, setErrorsThisStratagem] = useState(0);

  const [stats, setStats] = useState<GameStats>({
    roundBonus: 0,
    perfectBonus: 0,
    totalScore: 0,
    maxCombo: 0,
    accuracy: 0,
    mistakes: 0
  });
  
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disruptorIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const memoryRevealRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stratagemStartTimeRef = useRef<number>(0);
  const lastDisruptedRoundRef = useRef<number>(0);
  const lastMemoryRoundRef = useRef<number>(0);
  const lastTrumpCardRoundRef = useRef<number>(-10);
  const rngRef = useRef<() => number>(Math.random);

  const optionsRef = useRef(mode);
  optionsRef.current = mode;

  const timeLimit = mode.timer ?? MAX_TIME;
  const memoryChance = mode.memoryChance ?? MEMORY_CHANCE;

  const rand = () => rngRef.current();

  const handleInputRef = useRef<(dir: Direction) => void>(() => {});

  const getRandomDirection = (): Direction => {
    const dirs: Direction[] = ["U", "D", "L", "R"];
    return dirs[Math.floor(rand() * dirs.length)];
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
    const pool = optionsRef.current.longCodesOnly
      ? STRATAGEMS.filter((s) => s.sequence.length >= 6)
      : STRATAGEMS;
    const source = pool.length > 0 ? pool : STRATAGEMS;

    const round: Stratagem[] = [];
    for (let i = 0; i < size; i++) {
      const randomStrat = source[Math.floor(rand() * source.length)];
      round.push(randomStrat);
    }
    return round;
  };

  const startGame = () => {
    audioManager.playStart();
    audioManager.startBgm();

    // Daily runs replay the same string / rounds on every attempt.
    rngRef.current = mode.seed != null ? mulberry32(mode.seed) : Math.random;

    if (mode.timeAttack) {
      startTimeAttack();
      return;
    }

    const firstRoundSize = getRoundSize(1);
    const firstRound = generateRound(firstRoundSize);
    
    setScore(0);
    setLevel(1);
    setTimeLeft(timeLimit);
    setMissionQueue(firstRound);
    setCurrentQueueIndex(0);
    setInputIndex(0);
    setMistakesInGame(0);
    setErrorsThisStratagem(0);
    setCombo(0);
    setMaxCombo(0);
    setTotalInputs(0);
    setCorrectInputs(0);
    setIsTrumpCard(false);
    setIsDisrupted(false);
    setIsMemoryRound(false);
    setMemoryLocked(false);
    setShowDisruptorDestroyed(false);
    lastDisruptedRoundRef.current = 1;
    lastMemoryRoundRef.current = 1;
    lastTrumpCardRoundRef.current = -10;
    stratagemStartTimeRef.current = Date.now();
    setActiveSequence(firstRound[0].sequence);
    setGameState("playing");
  };

  /** Time Attack: one endless, completely random arrow string. Longer strings over time, faster drain. */
  const startTimeAttack = () => {
    setScore(0);
    setLevel(1);
    setCombo(0);
    setMaxCombo(0);
    setTotalInputs(0);
    setCorrectInputs(0);
    setMistakesInGame(0);
    setErrorsThisStratagem(0);
    setIsTrumpCard(false);
    setIsDisrupted(false);
    setIsMemoryRound(false);
    setMemoryLocked(false);
    setShowDisruptorDestroyed(false);
    lastTrumpCardRoundRef.current = -10;

    // Time attack starts at 40 arrows and grows by ~1 every 3 rounds.
    const initialLength = 40 + Math.floor(1 / 3);
    const firstString = generateRandomSequence(initialLength);

    setTimeLeft(timeLimit);
    // A dummy stratagem entry keeps the display alive; arrows come from activeSequence.
    setMissionQueue([{
      name: "",
      iconUrl: "",
      category: "Orbital",
      sequence: firstString
    } as unknown as Stratagem]);
    setCurrentQueueIndex(0);
    setInputIndex(0);
    stratagemStartTimeRef.current = Date.now();
    setActiveSequence(firstString);
    setGameState("playing");
  };

  const abortGame = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (breakTimerRef.current) clearInterval(breakTimerRef.current);
    if (disruptorIntervalRef.current) clearInterval(disruptorIntervalRef.current);
    if (memoryRevealRef.current) clearTimeout(memoryRevealRef.current);
    audioManager.stopBgm();
    setGameState("idle");
  };

  const calculateFinalStats = useCallback(() => {
    const rBonus = level * LEVEL_BONUS;
    const pBonus = mistakesInGame === 0 ? PERFECT_BONUS : 0;
    const accuracy = totalInputs > 0 ? Math.round((correctInputs / totalInputs) * 100) : 0;
    
    setStats({
      roundBonus: rBonus,
      perfectBonus: pBonus,
      totalScore: score + rBonus + pBonus,
      maxCombo: maxCombo,
      accuracy: accuracy,
      mistakes: mistakesInGame
    });
  }, [level, mistakesInGame, score, maxCombo, totalInputs, correctInputs]);

  const startNextLevel = useCallback(() => {
    const nextLvl = level + 1;
    const nextRoundSize = getRoundSize(nextLvl);
    const nextRound = generateRound(nextRoundSize);
    
    const roundsSinceLast = nextLvl - lastDisruptedRoundRef.current;
    const canDisrupt = nextLvl >= 6 && roundsSinceLast >= 5; 
    const shouldDisrupt = canDisrupt && rand() < 0.2;

    const roundsSinceMemory = nextLvl - lastMemoryRoundRef.current;
    const canMemory = nextLvl >= MEMORY_FIRST_ROUND && roundsSinceMemory >= MEMORY_COOLDOWN;
    const shouldMemory = !shouldDisrupt && canMemory && rand() < memoryChance;

    if (shouldDisrupt) {
      audioManager.playError();
      setIsDisrupted(true);
      lastDisruptedRoundRef.current = nextLvl;
      const limit = Math.floor(rand() * 3) + 2;
      setDisruptedLimit(limit);
      setDisruptedCount(0);
      setIsTrumpCard(false);
      const firstFake = generateRandomSequence(nextRound[0].sequence.length);
      setActiveSequence(firstFake);
    } else {
      setIsDisrupted(false);
      setDisruptedLimit(0);
      setDisruptedCount(0);
      setIsTrumpCard(false);
      setActiveSequence(nextRound[0].sequence);
    }

    // The terminal-recall event only runs on rounds that are not scrambled.
    if (shouldMemory) {
      lastMemoryRoundRef.current = nextLvl;
      setIsMemoryRound(true);
      setMemoryLocked(false);
      audioManager.playReady();
    } else {
      setIsMemoryRound(false);
      setMemoryLocked(false);
    }

    setShowDisruptorDestroyed(false);
    setLevel(nextLvl);
    setMissionQueue(nextRound);
    setCurrentQueueIndex(0);
    setInputIndex(0);
    setErrorsThisStratagem(0);
    // Reset timer to full for the new level
    setTimeLeft(timeLimit);
    stratagemStartTimeRef.current = Date.now();
    setGameState("playing");
  }, [level, timeLimit, memoryChance]);

  useEffect(() => {
    if (gameState === "playing" && isDisrupted && !isTrumpCard) {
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
  }, [gameState, isDisrupted, isTrumpCard, currentQueueIndex, missionQueue]);

  const handleInput = useCallback((direction: Direction) => {
    if (gameState !== "playing") return;

    // Time Attack: no mission queue, just the active arrow string.
    if (mode.timeAttack) {
      setTotalInputs(prev => prev + 1);

      if (activeSequence[inputIndex] === direction) {
        setCorrectInputs(prev => prev + 1);
        setLastInputCorrect(true);
        const nextInputIdx = inputIndex + 1;

        if (nextInputIdx === activeSequence.length) {
          // String complete: spawn a longer one, drain resets partially.
          audioManager.playCorrect();
          setCombo(prev => prev + 1);
          if (combo + 1 > maxCombo) setMaxCombo(combo + 1);

          const timeTaken = Date.now() - stratagemStartTimeRef.current;
          const speedBonus = Math.max(
            0,
            Math.floor((SPEED_BONUS_WINDOW_MS - timeTaken) / SPEED_BONUS_DIVISOR)
          );
          const points = Math.max(
            20,
            Math.floor((activeSequence.length * POINTS_PER_ARROW + speedBonus) * (1 + combo * 0.1))
          );
          setScore(prev => prev + points);

          // Longer string each time, capped so it stays readable.
          const nextLength = Math.min(90, activeSequence.length + 1);
          const nextString = generateRandomSequence(nextLength);
          setActiveSequence(nextString);
          setInputIndex(0);
          setErrorsThisStratagem(0);
          setMistakesInGame(0);
          stratagemStartTimeRef.current = Date.now();

          // Small time top-up per completed string.
          setTimeLeft(prev => Math.min(prev + 1.5, timeLimit));
        } else {
          audioManager.playHit();
          setInputIndex(nextInputIdx);
        }
      } else {
        audioManager.playError();
        setLastInputCorrect(false);
        setInputIndex(0);
        setCombo(0);
        setErrorsThisStratagem(prev => prev + 1);
        setMistakesInGame(prev => prev + 1);
      }

      setTimeout(() => setLastInputCorrect(null), 100);
      return;
    }

    setTotalInputs(prev => prev + 1);

    // Terminal recall: the code disappears as soon as you commit an input.
    if (isMemoryRound && !memoryLocked) {
      setMemoryLocked(true);
    }

    if (activeSequence[inputIndex] === direction) {
      setCorrectInputs(prev => prev + 1);
      setLastInputCorrect(true);
      const nextInputIdx = inputIndex + 1;
      
      if (nextInputIdx === activeSequence.length) {
        audioManager.playCorrect();
        
        if (isTrumpCard) {
          audioManager.playEagleStrike();
          setScore(prev => prev + TRUMP_CARD_POINTS);
          setGameState("strike");
          return;
        }

        const timeTaken = Date.now() - stratagemStartTimeRef.current;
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
        const timeReward =
          Math.max(TIME_REWARD_FLOOR, BASE_TIME_REWARD - levelPenalty) *
          (optionsRef.current.timeRewardMultiplier ?? 1);
        setTimeLeft(prev => Math.min(prev + timeReward, timeLimit));
        
        const nextQueueIdx = currentQueueIndex + 1;
        
        let nextIsDisrupted = isDisrupted;
        if (isDisrupted) {
          const newCount = disruptedCount + 1;
          setDisruptedCount(newCount);
          if (newCount >= disruptedLimit) {
            nextIsDisrupted = false;
            setIsDisrupted(false);
            setShowDisruptorDestroyed(true);
            setTimeLeft(prev => Math.min(prev + 2.0, timeLimit)); 
            audioManager.playSuccess();
            setTimeout(() => setShowDisruptorDestroyed(false), 3000);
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
          setMemoryLocked(false);
          if (memoryRevealRef.current) clearTimeout(memoryRevealRef.current);
          
          setIsTrumpCard(false);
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

      // Memory rounds are unforgiving: a mistake only buys a brief glimpse
      // of the code before it hides again.
      if (isMemoryRound) {
        setMemoryLocked(false);
        if (memoryRevealRef.current) clearTimeout(memoryRevealRef.current);
        memoryRevealRef.current = setTimeout(() => setMemoryLocked(true), MEMORY_REVEAL_MS);
      }

      if (
        isDisrupted && 
        !isTrumpCard && 
        optionsRef.current.allowTrumpCard !== false &&
        newErrors >= STRUGGLE_THRESHOLD &&
        level > lastTrumpCardRoundRef.current + TRUMP_CARD_COOLDOWN &&
        rand() < 0.4
      ) {
        setIsTrumpCard(true);
        lastTrumpCardRoundRef.current = level;
        
        const eagle500kg = STRATAGEMS.find(s => s.name === "Eagle 500kg Bomb") || missionQueue[currentQueueIndex];
        missionQueue[currentQueueIndex] = eagle500kg;
        setActiveSequence(eagle500kg.sequence);
        setInputIndex(0);
        
        if (disruptorIntervalRef.current) clearInterval(disruptorIntervalRef.current);
      }
    }

    setTimeout(() => setLastInputCorrect(null), 100);
  }, [gameState, mode.timeAttack, missionQueue, currentQueueIndex, inputIndex, errorsThisStratagem, activeSequence, isDisrupted, isTrumpCard, isMemoryRound, memoryLocked, disruptedCount, disruptedLimit, combo, maxCombo, level, timeLimit]);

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
          // Drain ramps with level / string length, but gently enough to stay winnable.
          const drainRate =
            (DRAIN_BASE + level * DRAIN_PER_LEVEL) * (optionsRef.current.drainMultiplier ?? 1);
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
      if (e.key === "ArrowUp" || e.key === "w") handleInputRef.current("U");
      if (e.key === "ArrowDown" || e.key === "s") handleInputRef.current("D");
      if (e.key === "ArrowLeft" || e.key === "a") handleInputRef.current("L");
      if (e.key === "ArrowRight" || e.key === "d") handleInputRef.current("R");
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
    maxTime: timeLimit,
    breakTimeLeft,
    setBreakTimeLeft,
    missionQueue,
    currentQueueIndex,
    inputIndex,
    lastInputCorrect,
    isDisrupted,
    isTrumpCard,
    isMemoryRound,
    memoryLocked,
    showDisruptorDestroyed,
    activeSequence,
    stats,
    combo,
    startGame,
    abortGame,
    handleInput
  };
};
