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
              value: "Hidden path",
              label: "Redirect fuel left to right: LOCAL STORAGE to the yellow NEW TARGET",
            },
            { value: "Move the cube", label: "Arrows, WASD or the pad move it one cell" },
            {
              value: "Wrong = reset",
              label: "Wrong move: every square off the path flashes red for 1s, then back to START",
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
  const status = solved
    ? "Fuel redirected"
    : flashing
      ? "Wrong path — resetting to START"
      : "Redirect fuel to the new target · wrong move reveals the path in red";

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
          <div className="w-full max-w-[600px] flex flex-col items-center">
            {/* Terminal header like the Helldivers fuel terminal */}
            <div className="w-full border border-white/25 border-b-0 bg-black/40 px-3 py-1.5 text-center text-[9px] md:text-xs font-black tracking-[0.25em] uppercase text-orange-200/90">
              Redirect fuel to new target
            </div>

            <div className="w-full border border-white/25 bg-black/40 p-2 md:p-3 flex items-center justify-center gap-2 sm:gap-4">
              <span className="w-[13vw] min-w-[46px] max-w-[96px] text-right text-[7px] sm:text-[9px] md:text-[11px] font-black tracking-widest uppercase text-white/55 leading-tight">
                Local storage
              </span>

              <div
                className={shake ? "animate-shake" : ""}
                style={{ width: "min(62vw, 360px, 44vh)" }}
              >
                <div
                  className={`grid gap-0.5 md:gap-1 p-1 md:p-1.5 bg-[#0a0d0d] border transition-colors ${
                    flashing ? "border-red-400/70" : "border-white/30"
                  }`}
                  style={{
                    gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: size }, (_, r) =>
                    Array.from({ length: size }, (_, c) => {
                      const key = `${r},${c}`;
                      const idx = pathIndex.get(key);
                      const isStart = r === puzzle.start.r && c === puzzle.start.c;
                      const isFinish = r === puzzle.finish.r && c === puzzle.finish.c;
                      const isCube = solved ? isFinish : idx === pos;
                      const visited = idx !== undefined && idx < pos && !solved;
                      const onSolvedPath = solved && idx !== undefined;
                      // On a mistake every square NOT on the hidden path flashes red.
                      const isWrongFlash = flashing && idx === undefined;

                      let cellClass =
                        "relative aspect-square border flex items-center justify-center transition-colors duration-100 ";
                      if (isWrongFlash) {
                        cellClass +=
                          "bg-red-500/85 border-red-300 shadow-[0_0_10px_rgba(239,68,68,0.9)] ";
                      } else if (isFinish) {
                        cellClass +=
                          "bg-yellow-400 border-yellow-200 shadow-[0_0_12px_rgba(250,204,21,0.8)] ";
                      } else if (onSolvedPath) {
                        cellClass += "bg-emerald-400/70 border-emerald-200 ";
                      } else if (visited) {
                        cellClass += "bg-slate-200/80 border-white/70 ";
                      } else if (isStart) {
                        cellClass += "bg-white/[0.06] border-white/50 ";
                      } else {
                        cellClass += "bg-white/[0.03] border-white/25 ";
                      }

                      return (
                        <div key={key} className={cellClass}>
                          {isCube ? (
                            <div
                              className={`w-[72%] h-[72%] border-2 flex items-center justify-center ${
                                solved
                                  ? "bg-emerald-400 border-emerald-100 shadow-[0_0_16px_rgba(52,211,153,0.95)]"
                                  : "bg-zinc-100 border-orange-400 shadow-[0_0_16px_rgba(251,146,60,0.95)]"
                              }`}
                            >
                              <div className="w-[30%] h-[30%] bg-black/55" />
                            </div>
                          ) : isFinish ? (
                            <Flag
                              className={`w-3.5 h-3.5 md:w-5 md:h-5 ${
                                flashing ? "text-white" : "text-black/75"
                              }`}
                              strokeWidth={2.75}
                            />
                          ) : isStart ? (
                            <span
                              className={`w-2.5 h-2.5 md:w-3.5 md:h-3.5 rounded-full border-2 ${
                                flashing
                                  ? "border-white/80"
                                  : "border-emerald-300 bg-emerald-400/40"
                              }`}
                            />
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <span className="w-[13vw] min-w-[46px] max-w-[96px] text-left text-[7px] sm:text-[9px] md:text-[11px] font-black tracking-widest uppercase text-yellow-300/80 leading-tight">
                New target
              </span>
            </div>
          </div>

          <p className="mt-3 text-[8px] md:text-[11px] font-bold tracking-[0.2em] uppercase text-white/35 leading-relaxed text-center max-w-lg">
            Local storage ● → New target ⚑ · a wrong move flashes every off-path square red for
            1 second, then resets the cube to START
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
