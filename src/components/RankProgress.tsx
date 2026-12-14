"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { getRankProgress } from "@/lib/ranks";

interface RankProgressProps {
  score: number;
  /** Points earned in the run that just ended, shown as a counting +N. */
  gain?: number;
  className?: string;
  /** Skip the fill animation (e.g. static contexts). */
  animate?: boolean;
}

const ANIMATION_MS = 1100;

/** RANK —— bar ——> NEXT, with the points needed and an optional +N counter. */
const RankProgress: React.FC<RankProgressProps> = ({
  score,
  gain = 0,
  className,
  animate = true,
}) => {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.round(score)) : 0;
  const safeGain = Number.isFinite(gain) ? Math.max(0, Math.round(gain)) : 0;

  const [displayScore, setDisplayScore] = useState(animate ? 0 : safeScore);
  const [earned, setEarned] = useState(animate ? 0 : safeGain);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!animate) {
      setDisplayScore(safeScore);
      setEarned(safeGain);
      return;
    }

    const start = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ANIMATION_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(safeScore * eased));
      setEarned(Math.round(safeGain * eased));
      if (t < 1) frameRef.current = requestAnimationFrame(tick);
    };

    setDisplayScore(0);
    setEarned(0);
    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [safeScore, safeGain, animate]);

  const { current, next, progress, remaining } = getRankProgress(displayScore);

  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-center justify-between gap-2 text-[7px] md:text-[9px] font-black uppercase tracking-widest">
        <span className="text-yellow-400 truncate">{current.name}</span>
        <span className="text-white/40 truncate text-right">{next ? next.name : "MAX RANK"}</span>
      </div>

      <div className="mt-1 h-1.5 md:h-2 bg-black/60 border border-white/10 overflow-hidden">
        <div
          className="h-full bg-yellow-400 shadow-[0_0_10px_rgba(250,204,21,0.6)]"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>

      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-[6px] md:text-[8px] font-bold uppercase tracking-widest text-white/35">
          {next ? `${remaining.toLocaleString()} pts to ${next.name}` : "Top rank reached"}
        </p>

        {safeGain > 0 && (
          <span className="text-[8px] md:text-[11px] font-black italic uppercase tracking-widest text-yellow-400">
            +{earned.toLocaleString()}
          </span>
        )}
      </div>
    </div>
  );
};

export default RankProgress;
