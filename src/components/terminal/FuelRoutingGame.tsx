"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Flag, Fuel } from "lucide-react";
import { Direction } from "@/data/stratagems";
import TouchControls from "@/components/TouchControls";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import { useTerminalArcade } from "@/hooks/useTerminalArcade";
import { audioManager } from "@/utils/audio";
import { FuelPuzzle, generateFuelPuzzle } from "@/lib/terminalGames";
import {
  ArcadeFrame,
  ArcadeHud,
  ArcadeIdle,
  ArcadeResult,
} from "@/components/terminal/ArcadeChrome";

const FUEL_BEST_KEY = "sh2_terminal_best_fuel";
const WRONG_FLASH_MS = 1000;

const DIR_VECTORS: Record<Direction, { dr: number; dc: number }> = {
  U: { dr: -1, dc: 0 },
  D: { dr: 1, dc: 0 },
  L: { dr: 0, dc: -1 },
  R: { dr: 0, dc: 1 },
};

/**
 * Fuel Routing — a hidden random path runs from START to FINISH on the grid.
 * Move the fuel cube one cell at a time. Pick the wrong cell and every wrong
 * zone found so far flashes red for a second while the cube resets to START.
 */
const FuelRoutingGame: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const arcade = useTerminalArcade(FUEL_BEST_KEY);
  useMenuMusic(arcade.phase !== "playing");

  const [puzzle, setPuzzle] = useState<FuelPuzzle>(() => generateFuelPuzzle(1));
  const puzzleRef = useRef(puzzle);
  const [pos, setPos] = useState(0);
  const posRef = useRef(0);
  const [wrongCells, setWrongCells] = useState<Set<string>>(new Set());
  const wrongRef = useRef<Set<string>>(new Set());
  const [flashWrong, setFlashWrong] = useState(false);
  const [solved, setSolved] = useState(false);
  const [shake, setShake] = useState(false);

  const lockedRef = useRef(false);
  const phaseRef = useRef(arcade.phase);
  phaseRef.current = arcade.phase;
  const awardRef = useRef(arcade.awardClear);
  awardRef.current = arcade.awardClear;

  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const solveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRunTimers = useCallback(() => {
    if (flashTimer.current) {
      clearTimeout(flashTimer.current);
      flashTimer.current = null;
    }
    if (solveTimer.current) {
      clearTimeout(solveTimer.current);
      solveTimer.current = null;
    }
    if (shakeTimer.current) {
      clearTimeout(shakeTimer.current);
      shakeTimer.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearRunTimers();
  }, [clearRunTimers]);

  useEffect(() => {
    if (arcade.phase !== "playing") {
      clearRunTimers();
      setFlashWrong(false);
      setShake(false);
    }
  }, [arcade.phase, clearRunTimers]);

  const loadPuzzle = useCallback((level: number) => {
    const next = generateFuelPuzzle(level);
    puzzleRef.current = next;
    setPuzzle(next);
    posRef.current = 0;
    setPos(0);
    wrongRef.current = new Set();
    setWrongCells(new Set());
    setFlashWrong(false);
    setSolved(false);
    setShake(false);
    lockedRef.current = false;
  }, []);

  const arcadeStart = arcade.start;
  const beginRun = useCallback(() => {
    clearRunTimers();
    loadPuzzle(1);
    arcadeStart();
  }, [arcadeStart, clearRunTimers, loadPuzzle]);

  const bumpShake = useCallback((ms: number) => {
    setShake(true);
    if (shakeTimer.current) clearTimeout(shakeTimer.current);
    shakeTimer.current = setTimeout(() => setShake(false), ms);
  }, []);

  const move = useCallback(
    (dr: number, dc: number) => {
      if (phaseRef.current !== "playing" || lockedRef.current) return;
      const p = puzzleRef.current;
      const cur = p.path[posRef.current];
      if (!cur) return;

      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr < 0 || nc < 0 || nr >= p.size || nc >= p.size) {
        bumpShake(180);
        return;
      }

      const nextIdx = posRef.current + 1;
      const wanted = p.path[nextIdx];

      if (wanted && nr === wanted.r && nc === wanted.c) {
        posRef.current = nextIdx;
        setPos(nextIdx);
        if (nextIdx === p.path.length - 1) {
          // Reached FINISH along the hidden path.
          lockedRef.current = true;
          setSolved(true);
          const nextLevel = awardRef.current();
          audioManager.playSuccess();
          solveTimer.current = setTimeout(() => loadPuzzle(nextLevel), 480);
        } else {
          audioManager.playHit();
        }
        return;
      }

      // Wrong zone: remember it, flash every wrong zone found so far for 1s,
      // then the cube is back at START (it resets immediately).
      const key = `${nr},${nc}`;
      if (!wrongRef.current.has(key)) {
        const nextWrong = new Set(wrongRef.current);
        nextWrong.add(key);
        wrongRef.current = nextWrong;
        setWrongCells(new Set(nextWrong));
      }
      setFlashWrong(true);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => {
        setFlashWrong(false);
        flashTimer.current = null;
      }, WRONG_FLASH_MS);
      audioManager.playError();
      bumpShake(220);
      posRef.current = 0;
      setPos(0);
    },
    [bumpShake, loadPuzzle]
  );
  const moveRef = useRef(move);
  moveRef.current = move;

  // Keyboard: arrows or WASD move the fuel cube.
  useEffect(() => {
    if (arcade.phase !== "playing") return;
    const onKeyDown = (e: KeyboardEvent) => {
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
      let dir: Direction | null = null;
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") dir = "U";
      else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") dir = "D";
      else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") dir = "L";
      else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") dir = "R";
      if (!dir) return;
      e.preventDefault();
      const v = DIR_VECTORS[dir];
      moveRef.current(v.dr, v.dc);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [arcade.phase]);

  const handleExit = () => {
    clearRunTimers();
    arcade.reset();
    onExit();
  };

  if (arcade.phase === "idle") {
    return (
      <ArcadeFrame>
        <ArcadeIdle
          title="Fuel Routing"
          icon={<Fuel size={30} />}
          rules={[
            {
              value: "Hidden path",
              label: "A random fuel route runs left to right from START on the left edge to FINISH on the right edge",
            },
            { value: "Move the cube", label: "Arrows, WASD or the pad move it one cell" },
            {
              value: "Wrong = reset",
              label: "Wrong zones flash red for 1s and the cube returns to START",
            },
          ]}
          best={arcade.best}
          onStart={beginRun}
          onExit={handleExit}
        />
      </ArcadeFrame>
    );
  }

  if (arcade.phase === "finished") {
    return (
      <ArcadeFrame>
        <ArcadeResult
          score={arcade.score}
          cleared={arcade.cleared}
          level={arcade.level}
          best={arcade.best}
          newBest={arcade.newBest}
          onAgain={beginRun}
          onExit={handleExit}
        />
      </ArcadeFrame>
    );
  }

  const size = puzzle.size;
  const pathIndex = new Map<string, number>();
  puzzle.path.forEach((cell, idx) => pathIndex.set(`${cell.r},${cell.c}`, idx));
  const cubeAtFinish = solved;
  const status = solved
    ? "Route complete"
    : flashWrong
      ? "Wrong zone — back to START"
      : "Find the hidden fuel path · wrong zones flash red";

  return (
    <ArcadeFrame>
      <div className="w-full h-full flex flex-col overflow-hidden relative">
        <ArcadeHud
          gameTitle="Fuel Routing"
          level={arcade.level}
          cleared={arcade.cleared}
          score={arcade.score}
          timeLeft={arcade.timeLeft}
          status={status}
        />

        <div className="flex-1 flex flex-col items-center justify-center min-h-0 w-full px-4">
          <div className={shake ? "animate-shake" : ""}>
            <div
              className={`grid gap-1 md:gap-1.5 p-2 bg-black/50 border transition-colors ${
                flashWrong ? "border-red-400/60" : "border-white/10"
              }`}
              style={{
                gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
                width: "min(88vw, 420px, 48vh)",
              }}
            >
              {Array.from({ length: size }, (_, r) =>
                Array.from({ length: size }, (_, c) => {
                  const key = `${r},${c}`;
                  const idx = pathIndex.get(key);
                  const isStart = r === puzzle.start.r && c === puzzle.start.c;
                  const isFinish = r === puzzle.finish.r && c === puzzle.finish.c;
                  const isCube = solved ? cubeAtFinish && isFinish : idx === pos;
                  const visited = idx !== undefined && idx < pos && !solved;
                  const onSolvedPath = solved && idx !== undefined;
                  const isWrongFlash = flashWrong && wrongCells.has(key);

                  let cellClass =
                    "relative aspect-square border flex items-center justify-center transition-colors duration-100 rounded-[2px] ";
                  if (isWrongFlash) {
                    cellClass +=
                      "bg-red-500/85 border-red-200 shadow-[0_0_14px_rgba(239,68,68,0.95)] ";
                  } else if (onSolvedPath) {
                    cellClass += "bg-emerald-400/25 border-emerald-300/70 ";
                  } else if (visited) {
                    cellClass += "bg-yellow-400/20 border-yellow-400/60 ";
                  } else if (isStart) {
                    cellClass += "bg-emerald-500/10 border-emerald-400/50 ";
                  } else if (isFinish) {
                    cellClass += "bg-cyan-400/10 border-cyan-400/50 ";
                  } else {
                    cellClass += "bg-white/[0.04] border-white/10 ";
                  }

                  return (
                    <div key={key} className={cellClass}>
                      {isCube ? (
                        <div
                          className={`w-[68%] h-[68%] rounded-[3px] border-2 flex items-center justify-center ${
                            solved
                              ? "bg-emerald-400 border-emerald-100 shadow-[0_0_16px_rgba(52,211,153,0.95)]"
                              : "bg-orange-400 border-yellow-200 shadow-[0_0_16px_rgba(251,146,60,0.95)]"
                          }`}
                        >
                          <div className="w-[26%] h-[26%] bg-black/45 rounded-[1px]" />
                        </div>
                      ) : isFinish ? (
                        <Flag
                          className={`w-4 h-4 md:w-6 md:h-6 ${
                            isWrongFlash ? "text-white" : "text-cyan-300"
                          }`}
                          strokeWidth={2.5}
                        />
                      ) : isStart ? (
                        <span
                          className={`w-2.5 h-2.5 md:w-3.5 md:h-3.5 rounded-full ${
                            isWrongFlash
                              ? "bg-white"
                              : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                          }`}
                        />
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
          <p className="mt-3 text-[8px] md:text-[11px] font-bold tracking-[0.2em] uppercase text-white/35 leading-relaxed text-center max-w-lg">
            Start ● → Finish ⚑ · a wrong cell flashes red for 1 second and resets the cube to
            START
          </p>
        </div>

        <div className="md:hidden shrink-0 w-full">
          <TouchControls
            onInput={(dir) => {
              const v = DIR_VECTORS[dir];
              moveRef.current(v.dr, v.dc);
            }}
          />
        </div>
      </div>
    </ArcadeFrame>
  );
};

export default FuelRoutingGame;
