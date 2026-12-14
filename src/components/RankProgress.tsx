"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { getRankProgress } from "@/lib/ranks";

interface RankProgressProps {
  /** Final score shown at the end of the animation. */
  score: number;
  /** Where the bar starts (e.g. the previous record). Defaults to 0. */
  from?: number;
  /** Show the difference draining into the bar as a countdown (+N -> 0). */
  showGain?: boolean;
  className?: string;
  animate?: boolean;
}

const ANIMATION_MS = 1300;

/**
 * RANK —— bar ——> NEXT.
 * On mount the bar fills from `from` to `score`; when `showGain` is set, the
 * difference is shown as a counter that counts down to zero as the bar rises.
 */
const RankProgress: React.FC<RankProgressProps> = ({
  score,
  from = 0,
  showGain = false,
  className,
  animate = true,
}) => {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.round(score)) : 0;
  const safeFrom = Number.isFinite(from) ? Math.max(0, Math.min(Math.round(from), safeScore)) : 0;
  const gainTotal = Math.max(0, safeScore - safeFrom);

  const [displayScore, setDisplayScore] = useState(animate ? safeFrom : safeScore);
  const [gainLeft, setGainLeft] = useState(animate && showGain ? gainTotal : 0);
  const [animatedProgress, setAnimatedProgress] = useState(animate ? 0 : getRankProgress(safeScore).progress);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const fromInfo = getRankProgress(safeFrom);
    const toInfo = getRankProgress(safeScore);
    const sameTier = fromInfo.current.name === toInfo.current.name;
    // Crossing into a new rank resets the bar: fill the new tier from zero
    // instead of sliding backwards against a different scale.
    const startProgress = sameTier ? fromInfo.progress : 0;

    if (!animate) {
      setDisplayScore(safeScore);
      setGainLeft(0);
      setAnimatedProgress(toInfo.progress);
      return;
    }

    const start = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ANIMATION_MS);
      const eased = 1 - Math.pow(1 - t, 3);

      setDisplayScore(Math.round(safeFrom + (safeScore - safeFrom) * eased));
      setGainLeft(showGain ? Math.round(gainTotal * (1 - eased)) : 0);
      setAnimatedProgress(startProgress + (toInfo.progress - startProgress) * eased);

      if (t < 1) frameRef.current = requestAnimationFrame(tick);
    };

    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [safeScore, safeFrom, gainTotal, showGain, animate]);

  const { current, next, remaining } = getRankProgress(displayScore);

  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-center justify-between gap-2 text-[7px] md:text-[9px] font-black uppercase tracking-widest">
        <span className="text-yellow-400 truncate">{current.name}</span>
        <span className="text-white/40 truncate text-right">{next ? next.name : "MAX RANK"}</span>
      </div>

      <div className="mt-1 h-1.5 md:h-2 bg-black/60 border border-white/10 overflow-hidden">
        <div
          className="h-full bg-yellow-400 shadow-[0_0_10px_rgba(250,204,21,0.6)]"
          style={{ width: `${Math.round(animatedProgress * 100)}%` }}
        />
      </div>

      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="text-[6px] md:text-[8px] font-bold uppercase tracking-widest text-white/35">
          {next ? `${remaining.toLocaleString()} pts to ${next.name}` : "Top rank reached"}
        </p>

        {showGain && gainTotal > 0 && gainLeft > 0 && (
          <span className="text-[9px] md:text-[12px] font-black italic uppercase tracking-widest text-yellow-400">
            +{gainLeft.toLocaleString()}
          </span>
        )}
      </div>
    </div>
  );
};

export default RankProgress;
