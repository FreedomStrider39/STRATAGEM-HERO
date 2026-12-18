"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Fuel } from "lucide-react";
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

/** The fuel token: a cross with an arrow tip on all four ends. */
const CrossArrows: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <rect x="10.5" y="4.5" width="3" height="15" />
    <rect x="4.5" y="10.5" width="15" height="3" />
    <path d="M12 0.5 L16.2 5.6 H7.8 Z" />
    <path d="M12 23.5 L16.2 18.4 H7.8 Z" />
    <path d="M0.5 12 L5.6 7.8 V16.2 Z" />
    <path d="M23.5 12 L18.4 7.8 V16.2 Z" />
  </svg>
);

/**
 * Fuel Routing — "Redirect fuel to new target". A hidden random path runs left
 * to right from LOCAL STORAGE (START) to the yellow NEW TARGET (FINISH).
 * Move the fuel cube one cell at a time. A wrong move makes EVERY square that
 * is not on the hidden path flash red for a second, then the cube resets to
 * LOCAL STORAGE.
 */
const FuelRoutingGame: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const arcade = useTerminalArcade(FUEL_BEST_KEY);
  useMenuMusic(arcade.phase !== "playing");

  const [puzzle, setPuzzle] = useState<FuelPuzzle>(() => generateFuelPuzzle(1));
  const puzzleRef = useRef(puzzle);
  const [pos, setPos] = useState(0);
  const posRef = useRef(0);
  const [flashing, setFlashing] = useState(false);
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
      setFlashing(false);
      setShake(false);
      lockedRef.current = false;
    }
  }, [arcade.phase, clearRunTimers]);

  const loadPuzzle = useCallback((level: number) => {
    const next = generateFuelPuzzle(level);
    puzzleRef.current = next;
    setPuzzle(next);
    posRef.current = 0;
    setPos(0);
    setFlashing(false);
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
          // Reached the NEW TARGET along the hidden path.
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

      // Wrong move: every square that is NOT part of the hidden path flashes
      // red for a second (revealing the path), then the cube resets to START.
      lockedRef.current = true;
      setFlashing(true);
      audioManager.playError();
      bumpShake(220);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => {
        flashTimer.current = null;
        setFlashing(false);
        setShake(false);
        posRef.current = 0;
        setPos(0);
        lockedRef.current = false;
      }, WRONG_FLASH_MS);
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
              value: "Follow the path",
              label: "White square = next step · grey appears only when the route turns · left to right from LOCAL STORAGE to the yellow NEW TARGET",
            },
            { value: "Move the token", label: "Arrows, WASD or the pad move it one cell" },
            {
              value: "Wrong = reset",
              label: "Wrong move: the whole grid flashes red for 1s, then back to LOCAL STORAGE",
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
  const tokenCell = solved
    ? puzzle.finish
    : puzzle.path[Math.min(pos, puzzle.path.length - 1)];
  // Hint rule: the next square is always shown white. A second (grey) square
  // is only revealed when the route TURNS at the next square; if the route
  // keeps going straight, only the single white square is shown.
  const pathAfterNext = puzzle.path[pos + 2];
  const turnsAtNext = (() => {
    if (solved || !pathAfterNext) return false;
    const cur = puzzle.path[pos];
    const next = puzzle.path[pos + 1];
    if (!cur || !next) return false;
    const d1r = next.r - cur.r;
    const d1c = next.c - cur.c;
    const d2r = pathAfterNext.r - next.r;
    const d2c = pathAfterNext.c - next.c;
    return d1r !== d2r || d1c !== d2c;
  })();
  const status = solved
    ? "Fuel redirected"
    : flashing
      ? "Wrong move — resetting to local storage"
      : "Redirect fuel to the new target · follow the white square";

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

        <div className="flex-1 flex flex-col items-center justify-center min-h-0 w-full px-3">
          <div className="flex flex-col items-center">
            <div className="mb-2 md:mb-3 text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-orange-200/90 text-center">
              Redirect fuel to new target
            </div>

            <div
              className={`flex items-stretch justify-center gap-1.5 sm:gap-3 ${
                shake ? "animate-shake" : ""
              }`}
            >
              {/* Departure label, aligned with the START square on the left edge */}
              <div className="relative w-[12vw] min-w-[44px] max-w-[92px]">
                <span
                  className="absolute right-0 w-full -translate-y-1/2 text-right text-[7px] sm:text-[9px] md:text-[11px] font-black tracking-widest uppercase text-white/60 leading-tight"
                  style={{ top: `${((puzzle.start.r + 0.5) / size) * 100}%` }}
                >
                  Local storage
                </span>
              </div>

              {/* The grid itself — tight cells, no frame or gaps */}
              <div
                className={`relative grid shrink-0 bg-[#0a0d0d] border-t border-l border-white/35 transition-shadow duration-100 ${
                  flashing
                    ? "ring-2 ring-red-500 shadow-[0_0_0_2px_rgba(239,68,68,0.85),0_0_45px_rgba(239,68,68,0.85)]"
                    : ""
                }`}
                style={{
                  width: "min(68vw, 600px, 60vh)",
                  gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
                }}
              >
                {Array.from({ length: size }, (_, r) =>
                  Array.from({ length: size }, (_, c) => {
                    const key = `${r},${c}`;
                    const idx = pathIndex.get(key);
                    const isFinish = r === puzzle.finish.r && c === puzzle.finish.c;
                    const onSolvedPath = solved && idx !== undefined;
                    // White = the immediate next step. Grey = the square after
                    // it, shown only when the route turns at the next square
                    // (going straight shows just the single white square).
                    const isNextStep = !solved && idx !== undefined && idx === pos + 1;
                    const isSecondStep =
                      !solved &&
                      turnsAtNext &&
                      idx !== undefined &&
                      idx === pos + 2;

                    let cellClass =
                      "relative aspect-square border-r border-b border-white/35 transition-colors duration-100 ";
                    if (flashing) {
                      // A mistake flashes the WHOLE grid red — even the path.
                      cellClass += "bg-red-500 ";
                    } else if (isFinish) {
                      cellClass += "bg-yellow-400 ";
                    } else if (onSolvedPath) {
                      cellClass += "bg-emerald-400/80 ";
                    } else if (isNextStep) {
                      cellClass += "bg-white ";
                    } else if (isSecondStep) {
                      cellClass += "bg-zinc-400 ";
                    } else {
                      cellClass += "bg-white/[0.02] ";
                    }

                    return <div key={key} className={cellClass} />;
                  })
                )}

                {/* Fuel token — slides smoothly from cell to cell */}
                <div
                  className="pointer-events-none absolute z-30 flex items-center justify-center"
                  style={{
                    left: `${(tokenCell.c / size) * 100}%`,
                    top: `${(tokenCell.r / size) * 100}%`,
                    width: `${100 / size}%`,
                    height: `${100 / size}%`,
                    transition:
                      "left 120ms cubic-bezier(0.2, 0.8, 0.2, 1), top 120ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                  }}
                >
                  <CrossArrows
                    className={`w-[78%] h-[78%] ${
                      solved
                        ? "text-emerald-300 drop-shadow-[0_0_8px_rgba(52,211,153,0.95)]"
                        : "text-orange-300 drop-shadow-[0_0_8px_rgba(251,146,60,0.95)]"
                    }`}
                  />
                </div>

                {/* Whole-board red flash on a mistake */}
                {flashing && (
                  <div className="pointer-events-none absolute inset-0 z-20 bg-red-600/25 animate-pulse" />
                )}
              </div>

              {/* Arrival label, aligned with the yellow NEW TARGET square on the right edge */}
              <div className="relative w-[12vw] min-w-[44px] max-w-[92px]">
                <span
                  className="absolute left-0 w-full -translate-y-1/2 text-left text-[7px] sm:text-[9px] md:text-[11px] font-black tracking-widest uppercase text-yellow-300/85 leading-tight"
                  style={{ top: `${((puzzle.finish.r + 0.5) / size) * 100}%` }}
                >
                  New target
                </span>
              </div>
            </div>
          </div>

          <p className="mt-3 text-[8px] md:text-[11px] font-bold tracking-[0.2em] uppercase text-white/35 leading-relaxed text-center max-w-lg">
            White = next step · grey only when the route turns · a wrong move flashes the whole
            grid red for 1 second, then resets you to local storage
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
