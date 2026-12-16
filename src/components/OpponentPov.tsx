"use client";

import React from "react";
import { CheckCircle2 } from "lucide-react";
import { Direction, Stratagem } from "@/data/stratagems";
import { DuelLocation } from "@/lib/multiplayer";
import { cn } from "@/lib/utils";
import StratagemIcon from "./StratagemIcon";

const ROTATION: Record<Direction, string> = {
  U: "rotate-0",
  D: "rotate-180",
  L: "-rotate-90",
  R: "rotate-90",
};

const MiniArrow: React.FC<{ direction: Direction; done: boolean }> = ({ direction, done }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={cn(
      "w-2 h-2 md:w-3.5 md:h-3.5 shrink-0 transition-colors duration-100",
      ROTATION[direction],
      done ? "text-cyan-300 drop-shadow-[0_0_4px_rgba(0,255,255,0.8)]" : "text-white/20"
    )}
  >
    <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
  </svg>
);

interface OpponentPovProps {
  name: string;
  queue: Stratagem[];
  /** Global cleared-code count, shared by both clients. */
  queueIndex: number;
  /** How many arrows of their current stratagem they have entered. */
  inputIndex: number;
  score: number;
  finished: boolean;
  /** Current round and in-round progress, derived from `queueIndex`. */
  location: DuelLocation;
  /** Opponent's remaining round timer in seconds (null/undefined hides the bar). */
  timeLeft?: number | null;
  /** Full round timer length, used to size the bar. */
  maxTime?: number;
  className?: string;
}

/**
 * Small live "opponent POV" strip for Multiplayer. Both players share the same
 * endless sequence, so the opponent's current stratagem is `queue[queueIndex]`
 * with their arrow progress overlaid. Under it sits the opponent's round timer.
 */
const OpponentPov: React.FC<OpponentPovProps> = ({
  name,
  queue,
  queueIndex,
  inputIndex,
  score,
  finished,
  location,
  timeLeft,
  maxTime = 45,
  className,
}) => {
  const safeIndex = Math.max(0, Math.min(queueIndex, Math.max(0, queue.length - 1)));
  const currentStrat = finished ? null : queue[safeIndex];
  const inRound = Math.min(location.index, location.size);

  const safeTime =
    timeLeft === null || timeLeft === undefined || !Number.isFinite(Number(timeLeft))
      ? null
      : Math.max(0, Math.min(maxTime, Number(timeLeft)));
  const showTimer = safeTime !== null && !finished;
  const lowTime = safeTime !== null && safeTime <= 8;
  const outOfTime = safeTime !== null && safeTime <= 0;

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 bg-black/60 border border-cyan-400/30 px-3 py-1.5 md:px-5 md:py-2.5 backdrop-blur-sm min-w-0 overflow-hidden",
        className
      )}
    >
      <div className="flex items-center gap-2 md:gap-3 min-w-0 w-full">
        <div className="flex flex-col items-start leading-none shrink-0 pr-1 md:pr-2">
          <span className="text-[6px] md:text-[8px] font-black tracking-[0.2em] text-cyan-400/60 uppercase">
            Opponent POV
          </span>
          <span className="hidden sm:block text-[8px] md:text-xs font-black tracking-widest text-cyan-300 uppercase truncate max-w-[96px] md:max-w-[160px]">
            {name}
          </span>
        </div>

        {finished ? (
          <div className="flex items-center gap-1 text-emerald-400 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 md:w-5 md:h-5" />
            <span className="text-[7px] md:text-[11px] font-black tracking-widest uppercase">
              Out
            </span>
          </div>
        ) : currentStrat ? (
          <>
            <div className="w-6 h-6 md:w-9 md:h-9 border border-cyan-400/40 bg-black/40 p-0.5 shrink-0 overflow-hidden">
              <StratagemIcon
                url={currentStrat.iconUrl}
                category={currentStrat.category}
                className="w-full h-full"
              />
            </div>
            <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
              {currentStrat.sequence.map((dir, idx) => (
                <MiniArrow key={idx} direction={dir} done={idx < inputIndex} />
              ))}
            </div>
          </>
        ) : null}

        <div className="flex flex-col items-end leading-none shrink-0 ml-auto">
          <span className="text-[8px] md:text-[11px] font-black text-white italic tracking-wider tabular-nums">
            R{location.round} {inRound}/{location.size}
          </span>
          <span className="text-[8px] md:text-[11px] font-black text-cyan-300 italic tracking-wider tabular-nums">
            {score.toLocaleString()} PTS
          </span>
        </div>
      </div>

      {showTimer && safeTime !== null && (
        <div className="flex items-center gap-2 w-full" title="Opponent's remaining round time">
          <span className="text-[6px] md:text-[8px] font-black tracking-[0.2em] uppercase text-cyan-400/60 shrink-0">
            Time
          </span>
          <div className="flex-1 h-1 md:h-1.5 bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-500 ease-linear ${
                outOfTime
                  ? "bg-red-500"
                  : lowTime
                    ? "bg-red-500 animate-pulse"
                    : "bg-cyan-400"
              }`}
              style={{ width: `${(safeTime / Math.max(1, maxTime)) * 100}%` }}
            />
          </div>
          {outOfTime ? (
            <span className="text-[7px] md:text-[9px] font-black uppercase tracking-[0.2em] text-red-400 whitespace-nowrap animate-pulse">
              Out of time
            </span>
          ) : (
            <span
              className={`text-[7px] md:text-[9px] font-black uppercase tracking-[0.15em] tabular-nums whitespace-nowrap ${
                lowTime ? "text-red-400" : "text-cyan-300/70"
              }`}
            >
              {Math.ceil(safeTime)}s
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/** Two-line race bar: your round progress (yellow) against the opponent's (cyan). */
export const DuelProgress: React.FC<{ mine: DuelLocation; theirs: DuelLocation }> = ({
  mine,
  theirs,
}) => {
  const minePct = Math.min(100, Math.max(0, (mine.index / Math.max(1, mine.size)) * 100));
  const theirsPct = Math.min(100, Math.max(0, (theirs.index / Math.max(1, theirs.size)) * 100));

  return (
    <div className="w-full max-w-md mx-auto flex flex-col gap-1 px-1">
      <div className="flex items-center gap-2">
        <span className="text-[7px] md:text-[9px] font-black tracking-widest text-yellow-400/80 w-14 md:w-16 shrink-0 whitespace-nowrap text-left uppercase">
          You
        </span>
        <div className="flex-1 h-1 md:h-1.5 bg-white/10 overflow-hidden">
          <div
            className="h-full bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.6)] transition-all duration-300"
            style={{ width: `${minePct}%` }}
          />
        </div>
        <span className="text-[7px] md:text-[9px] font-black text-yellow-400 w-14 shrink-0 text-right tabular-nums">
          R{mine.round} {Math.min(mine.index, mine.size)}/{mine.size}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[7px] md:text-[9px] font-black tracking-widest text-cyan-400/80 w-14 md:w-16 shrink-0 whitespace-nowrap text-left uppercase">
          Opponent
        </span>
        <div className="flex-1 h-1 md:h-1.5 bg-white/10 overflow-hidden">
          <div
            className="h-full bg-cyan-400 shadow-[0_0_8px_rgba(0,255,255,0.6)] transition-all duration-300"
            style={{ width: `${theirsPct}%` }}
          />
        </div>
        <span className="text-[7px] md:text-[9px] font-black text-cyan-400 w-14 shrink-0 text-right tabular-nums">
          R{theirs.round} {Math.min(theirs.index, theirs.size)}/{theirs.size}
        </span>
      </div>
    </div>
  );
};

export default OpponentPov;
