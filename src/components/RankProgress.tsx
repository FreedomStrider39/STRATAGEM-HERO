"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { getRankProgress } from "@/lib/ranks";

interface RankProgressProps {
  score: number;
  className?: string;
  /** Hide the "x pts to next rank" line. */
  hideRemaining?: boolean;
}

/** RANK A —— bar ——> RANK B, with the points needed for the next tier. */
const RankProgress: React.FC<RankProgressProps> = ({ score, className, hideRemaining }) => {
  const { current, next, progress, remaining } = getRankProgress(score);

  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-center justify-between gap-2 text-[7px] md:text-[9px] font-black uppercase tracking-widest">
        <span className="text-yellow-400 truncate">{current.name}</span>
        <span className="text-white/30">→</span>
        <span className="text-white/40 truncate text-right">{next ? next.name : "MAX RANK"}</span>
      </div>

      <div className="mt-1 h-1.5 md:h-2 bg-black/60 border border-white/10 overflow-hidden">
        <div
          className="h-full bg-yellow-400 shadow-[0_0_10px_rgba(250,204,21,0.6)] transition-all duration-300"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>

      {!hideRemaining && (
        <p className="mt-1 text-[6px] md:text-[8px] font-bold uppercase tracking-widest text-white/35 text-center">
          {next
            ? `${remaining.toLocaleString()} pts to ${next.name}`
            : "Top rank reached"}
        </p>
      )}
    </div>
  );
};

export default RankProgress;
