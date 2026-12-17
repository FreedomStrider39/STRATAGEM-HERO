"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Grid3x3 } from "lucide-react";
import { Direction } from "@/data/stratagems";
import TouchControls from "@/components/TouchControls";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import { useTerminalArcade } from "@/hooks/useTerminalArcade";
import { audioManager } from "@/utils/audio";
import {
  MAZE_COLS,
  MAZE_PLAYER_START_COL,
  MAZE_PLAYER_START_ROW,
  MAZE_ROWS,
  MazeCell,
  generateMazeLevel,
  mazeStepMs,
} from "@/lib/terminalGames";
import {
  ArcadeFrame,
  ArcadeHud,
  ArcadeIdle,
  ArcadeResult,
} from "@/components/terminal/ArcadeChrome";

const MAZE_BEST_KEY = "sh2_terminal_best_maze";
const WALL_PENALTY_SECONDS = 2;

const DIR_VECTORS: Record<Direction, { dr: number; dc: number }> = {
  U: { dr: -1, dc: 0 },
  D: { dr: 1, dc: 0 },
  L: { dr: 0, dc: -1 },
  R: { dr: 0, dc: 1 },
};

interface PlayerPos {
  row: number;
  col: number;
}

/**
 * Block Maze — the grid scrolls forward (right to left) by itself, so play
 * runs left to right over the board. Yellow walls roll in from the right;
 * steer the red square through the gaps. Getting hit costs 2 seconds. Survive
 * until the striped finish line reaches the red square to clear the level;
 * the next scroll is faster and denser.
 */
const BlockMazeGame: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const arcade = useTerminalArcade(MAZE_BEST_KEY);
  useMenuMusic(arcade.phase !== "playing");

  const [stepMs, setStepMs] = useState(() => mazeStepMs(1));
  const [startIndex, setStartIndex] = useState(0);
  const [player, setPlayer] = useState<PlayerPos>({
    row: MAZE_PLAYER_START_ROW,
    col: MAZE_PLAYER_START_COL,
  });
  const [finishIndex, setFinishIndex] = useState(0);
  const [flashHit, setFlashHit] = useState(false);
  const [shake, setShake] = useState(false);
  const [solved, setSolved] = useState(false);
  const [hitNotice, setHitNotice] = useState<string | null>(null);

  const worldRef = useRef<MazeCell[][]>([]);
  const startIndexRef = useRef(0);
  const playerRef = useRef<PlayerPos>({
    row: MAZE_PLAYER_START_ROW,
    col: MAZE_PLAYER_START_COL,
  });
  const finishRef = useRef(0);
  const lockedRef = useRef(false);
  const phaseRef = useRef(arcade.phase);
  phaseRef.current = arcade.phase;
  const awardRef = useRef(arcade.awardClear);
  awardRef.current = arcade.awardClear;
  const penalizeRef = useRef(arcade.penalize);
  penalizeRef.current = arcade.penalize;

  const solveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRunTimers = useCallback(() => {
    if (solveTimer.current) {
      clearTimeout(solveTimer.current);
      solveTimer.current = null;
    }
    if (hitTimer.current) {
      clearTimeout(hitTimer.current);
      hitTimer.current = null;
    }
    if (noticeTimer.current) {
      clearTimeout(noticeTimer.current);
      noticeTimer.current = null;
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
      setFlashHit(false);
      setShake(false);
      setHitNotice(null);
    }
  }, [arcade.phase, clearRunTimers]);

  const loadLevel = useCallback((level: number) => {
    const lvl = generateMazeLevel(level);
    worldRef.current = lvl.world;
    startIndexRef.current = 0;
    playerRef.current = { row: lvl.playerRow, col: lvl.playerCol };
    finishRef.current = lvl.finishIndex;
    lockedRef.current = false;
    setStartIndex(0);
    setPlayer({ row: lvl.playerRow, col: lvl.playerCol });
    setFinishIndex(lvl.finishIndex);
    setStepMs(lvl.stepMs);
    setFlashHit(false);
    setShake(false);
    setHitNotice(null);
    setSolved(false);
  }, []);

  const arcadeStart = arcade.start;
  const beginRun = useCallback(() => {
    clearRunTimers();
    loadLevel(1);
    arcadeStart();
  }, [arcadeStart, clearRunTimers, loadLevel]);

  const handleSolved = useCallback(() => {
    if (lockedRef.current) return;
    lockedRef.current = true;
    setSolved(true);
    audioManager.playSuccess();
    const nextLevel = awardRef.current();
    solveTimer.current = setTimeout(() => loadLevel(nextLevel), 480);
  }, [loadLevel]);
  const handleSolvedRef = useRef(handleSolved);
  handleSolvedRef.current = handleSolved;

  // World shifts left one column per tick — the grid moves forward by itself.
  const tick = useCallback(() => {
    if (phaseRef.current !== "playing" || lockedRef.current) return;
    const world = worldRef.current;
    if (!world.length) return;
    const nextStart = startIndexRef.current + 1;
    const { row, col } = playerRef.current;
    const cell = world[nextStart + col]?.[row];

    startIndexRef.current = nextStart;
    setStartIndex(nextStart);

    if (cell === 2) {
      handleSolvedRef.current();
      return;
    }
    if (cell === 1) {
      // A yellow wall scrolled into the red square.
      world[nextStart + col][row] = 0;
      penalizeRef.current(WALL_PENALTY_SECONDS);
      audioManager.playError();
      setFlashHit(true);
      setShake(true);
      if (hitTimer.current) clearTimeout(hitTimer.current);
      hitTimer.current = setTimeout(() => {
        setFlashHit(false);
        setShake(false);
        hitTimer.current = null;
      }, 320);
      setHitNotice(`Wall hit −${WALL_PENALTY_SECONDS}s`);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => {
        setHitNotice(null);
        noticeTimer.current = null;
      }, 900);
    }
  }, []);
  const tickRef = useRef(tick);
  tickRef.current = tick;

  useEffect(() => {
    if (arcade.phase !== "playing") return;
    const id = setInterval(() => tickRef.current(), stepMs);
    return () => clearInterval(id);
  }, [arcade.phase, stepMs]);

  const move = useCallback((dr: number, dc: number) => {
    if (phaseRef.current !== "playing" || lockedRef.current) return;
    const world = worldRef.current;
    if (!world.length) return;
    const p = playerRef.current;
    const nr = p.row + dr;
    const nc = p.col + dc;
    if (nr < 0 || nr >= MAZE_ROWS || nc < 0 || nc >= MAZE_COLS) return;

    const cell = world[startIndexRef.current + nc]?.[nr];
    if (cell === 1) {
      // Walls are solid: bump with a buzz, no penalty.
      audioManager.playError();
      setShake(true);
      if (shakeTimer.current) clearTimeout(shakeTimer.current);
      shakeTimer.current = setTimeout(() => {
        setShake(false);
        shakeTimer.current = null;
      }, 160);
      return;
    }

    playerRef.current = { row: nr, col: nc };
    setPlayer({ row: nr, col: nc });
    if (cell === 2) {
      handleSolvedRef.current();
      return;
    }
    audioManager.playHit();
  }, []);
  const moveRef = useRef(move);
  moveRef.current = move;

  // Keyboard: arrows or WASD steer the red square.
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
          title="Block Maze"
          icon={<Grid3x3 size={30} />}
          rules={[
            {
              value: "Auto-scroll",
              label: "The grid moves forward by itself, left to right — yellow walls roll in from the right",
            },
            {
              value: "Avoid the walls",
              label: "Steer the red square through the gaps; a hit costs 2 seconds",
            },
            {
              value: "Reach the finish",
              label: "Survive until the striped finish line reaches you to clear the level",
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

  const world = worldRef.current;
  const remaining = Math.max(0, finishIndex - (startIndex + player.col));
  const status = solved
    ? "Finish line reached"
    : hitNotice
      ? hitNotice
      : remaining <= 12
        ? `Finish line in ${remaining} column${remaining === 1 ? "" : "s"}`
        : "Dodge the yellow walls · reach the finish line";

  const rows = MAZE_ROWS;
  const cols = MAZE_COLS;

  return (
    <ArcadeFrame>
      <div className="w-full h-full flex flex-col overflow-hidden relative">
        <ArcadeHud
          gameTitle="Block Maze"
          level={arcade.level}
          cleared={arcade.cleared}
          score={arcade.score}
          timeLeft={arcade.timeLeft}
          status={status}
        />

        <div className="flex-1 flex flex-col items-center justify-center min-h-0 w-full px-4">
          <div
            className={`relative overflow-hidden bg-black/50 border transition-colors ${
              flashHit ? "border-red-400" : "border-white/10"
            } ${shake ? "animate-shake" : ""}`}
            style={{ width: "min(88vw, 380px, 46vh)", aspectRatio: `${cols} / ${rows}` }}
          >
            {world.length > 0 && (
              <>
                {/* Scrolling world (column-major): shifts left one column every tick. */}
                <div
                  className="absolute left-0 top-0 h-full flex flex-row"
                  style={{
                    width: `${(world.length / cols) * 100}%`,
                    transform: `translateX(-${(startIndex / world.length) * 100}%)`,
                    transition: "transform 120ms linear",
                  }}
                >
                  {world.map((colCells, c) => (
                    <div
                      key={c}
                      className="flex flex-col h-full"
                      style={{ width: `${100 / world.length}%` }}
                    >
                      {colCells.map((cell, r) => (
                        <div
                          key={r}
                          className={`relative w-full border border-white/[0.04] ${
                            cell === 1
                              ? "bg-yellow-400 border-yellow-200/70"
                              : ""
                          }`}
                          style={{
                            height: `${100 / rows}%`,
                            ...(cell === 2
                              ? {
                                  backgroundImage:
                                    "repeating-linear-gradient(45deg, #fde047 0px, #fde047 6px, #111827 6px, #111827 12px)",
                                }
                              : {}),
                          }}
                        >
                          {cell === 1 && (
                            <div className="absolute inset-[14%] bg-yellow-500/70 border border-yellow-700/50" />
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>

                {/* Red square */}
                <div
                  className="absolute pointer-events-none"
                  style={{
                    left: `${(player.col / cols) * 100}%`,
                    top: `${(player.row / rows) * 100}%`,
                    width: `${100 / cols}%`,
                    height: `${100 / rows}%`,
                    transition: "left 70ms linear, top 70ms linear",
                  }}
                >
                  <div className="w-full h-full flex items-center justify-center">
                    <div
                      className={`w-[72%] h-[72%] rounded-[3px] border-2 ${
                        solved
                          ? "bg-emerald-400 border-emerald-100 shadow-[0_0_16px_rgba(52,211,153,0.95)]"
                          : flashHit
                            ? "bg-red-200 border-white shadow-[0_0_20px_rgba(255,255,255,0.95)]"
                            : "bg-red-500 border-red-200 shadow-[0_0_14px_rgba(239,68,68,0.9)]"
                      }`}
                    />
                  </div>
                </div>

                {flashHit && (
                  <div className="absolute inset-0 bg-red-500/25 pointer-events-none" />
                )}
              </>
            )}
          </div>
          <p className="mt-3 text-[8px] md:text-[11px] font-bold tracking-[0.2em] uppercase text-white/35 leading-relaxed text-center max-w-lg">
            The grid scrolls forward on its own · steer the red square through the yellow walls
            into the striped finish line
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

export default BlockMazeGame;
