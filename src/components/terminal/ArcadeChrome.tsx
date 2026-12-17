"use client";

import React from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Play, RotateCcw, Trophy } from "lucide-react";
import { ARCADE_MAX_TIME, formatArcadeTime } from "@/lib/terminalGames";

/** Full-screen frame matching the Daily Mission / Normal CRTs. */
export const ArcadeFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center overflow-hidden">
    <div className="w-full h-full bg-[#121616] relative flex flex-col items-center justify-center crt-screen border-x-[2px] md:border-x-[6px] border-[#1a1f1f] overflow-hidden">
      <div className="absolute inset-0 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />
      <div className="w-full h-full z-10 relative flex flex-col overflow-hidden">{children}</div>
    </div>
  </div>
);

/** Top-left back link used on every arcade screen. */
export const ArcadeBackLink: React.FC<{ label: string; onClick: () => void }> = ({
  label,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="flex items-center gap-1 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
  >
    <ArrowLeft size={14} /> {label}
  </button>
);

/** Idle / intro screen for a minigame. */
export const ArcadeIdle: React.FC<{
  title: string;
  icon: React.ReactNode;
  rules: { value: string; label: string }[];
  best: number;
  onStart: () => void;
  onExit: () => void;
}> = ({ title, icon, rules, best, onStart, onExit }) => (
  <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-5 md:py-8 overflow-y-auto">
    <div className="self-start w-full max-w-2xl mb-4">
      <ArcadeBackLink label="Terminal Arcade" onClick={onExit} />
    </div>
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-2xl flex flex-col items-center text-center"
    >
      <div className="w-14 h-14 md:w-16 md:h-16 bg-orange-500/15 border border-orange-500/40 rounded-lg flex items-center justify-center mb-3 text-orange-300">
        {icon}
      </div>
      <h1 className="text-3xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-orange-300 drop-shadow-[0_0_25px_rgba(251,146,60,0.45)]">
        {title}
      </h1>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3 w-full mt-5">
        {rules.map((rule) => (
          <div
            key={rule.value}
            className="flex flex-col items-center bg-white/5 border border-white/10 px-3 py-3"
          >
            <span className="text-sm md:text-xl font-black italic text-orange-300 uppercase leading-none">
              {rule.value}
            </span>
            <span className="mt-1.5 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/40 leading-relaxed text-center">
              {rule.label}
            </span>
          </div>
        ))}
      </div>

      {best > 0 && (
        <div className="mt-4 flex items-center gap-2 text-[10px] md:text-xs font-black tracking-widest uppercase text-yellow-400/80">
          <Trophy size={14} /> Best score: <span className="tabular-nums">{best}</span>
        </div>
      )}

      <button
        type="button"
        onClick={onStart}
        className="mt-5 md:mt-6 w-full max-w-xs bg-yellow-400 text-black py-3.5 md:py-4 font-black text-sm md:text-base tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
      >
        <Play size={18} /> Start Run
      </button>
      <p className="mt-2 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30 max-w-sm leading-relaxed">
        60 seconds on the clock · +2s and 100 × level points for every puzzle cleared
      </p>
    </motion.div>
  </div>
);

/** In-run HUD: game name, level, cleared count, score, clock and timer bar. */
export const ArcadeHud: React.FC<{
  gameTitle: string;
  level: number;
  cleared: number;
  score: number;
  timeLeft: number;
  status?: React.ReactNode;
}> = ({ gameTitle, level, cleared, score, timeLeft, status }) => {
  const lowTime = timeLeft <= 10;
  return (
    <>
      <div className="shrink-0 w-full px-3 md:px-6 pt-3 md:pt-4 flex flex-col items-center gap-2">
        <div className="w-full max-w-3xl flex items-center justify-between gap-2">
          <span className="text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-orange-300/80">
            {gameTitle} · Lv <span className="text-orange-200">{level}</span>
          </span>
          <div className="flex items-center gap-3 md:gap-5 text-[9px] md:text-xs font-black uppercase tracking-widest">
            <span className="text-white/40">
              Cleared <span className="text-yellow-400 tabular-nums">{cleared}</span>
            </span>
            <span className="text-white/40">
              Score <span className="text-yellow-400 tabular-nums">{score}</span>
            </span>
            <span
              className={`tabular-nums text-sm md:text-xl font-black italic ${
                lowTime ? "text-red-400 animate-pulse" : "text-white"
              }`}
            >
              {formatArcadeTime(timeLeft)}
            </span>
          </div>
        </div>
        {status && (
          <div className="w-full max-w-3xl text-center text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-white/45 min-h-[16px]">
            {status}
          </div>
        )}
      </div>

      {/* Timer bar — same look as Normal mode */}
      <div className="w-full flex flex-col items-center gap-2 shrink-0 mt-1">
        <div className="w-full px-6 md:px-16">
          <div className="relative h-2 md:h-6 bg-black/60 border md:border-[3px] border-white/20 overflow-hidden">
            <motion.div
              className={`absolute inset-y-0 left-0 shadow-[0_0_15px_rgba(250,204,21,0.6)] ${
                lowTime ? "bg-red-500" : "bg-yellow-400"
              }`}
              style={{
                width: `${Math.max(0, Math.min(100, (timeLeft / ARCADE_MAX_TIME) * 100))}%`,
              }}
              transition={{ duration: 0.1 }}
            />
          </div>
        </div>
      </div>
    </>
  );
};

/** Run-over summary screen. */
export const ArcadeResult: React.FC<{
  score: number;
  cleared: number;
  level: number;
  best: number;
  newBest: boolean;
  onAgain: () => void;
  onExit: () => void;
}> = ({ score, cleared, level, best, newBest, onAgain, onExit }) => (
  <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-5 md:py-8 overflow-y-auto">
    <div className="self-start w-full max-w-2xl mb-4">
      <ArcadeBackLink label="Terminal Arcade" onClick={onExit} />
    </div>
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="w-full max-w-2xl flex flex-col items-center text-center"
    >
      <span className="text-[9px] md:text-xs font-black tracking-[0.3em] uppercase text-orange-300/80">
        Terminal Arcade
      </span>
      <h1 className="text-4xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-red-400">
        Time's Up
      </h1>

      <div className="grid grid-cols-2 gap-2 md:gap-4 w-full max-w-md mt-4">
        <div className="bg-white/5 border border-yellow-400/30 p-3 md:p-4 flex flex-col items-center">
          <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
            Score
          </span>
          <span className="text-2xl md:text-4xl font-black italic text-yellow-400 tabular-nums leading-tight">
            {score}
          </span>
        </div>
        <div className="bg-white/5 border border-cyan-400/30 p-3 md:p-4 flex flex-col items-center">
          <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
            Puzzles cleared
          </span>
          <span className="text-2xl md:text-4xl font-black italic text-cyan-300 tabular-nums leading-tight">
            {cleared}
          </span>
        </div>
        <div className="bg-white/5 border border-white/15 p-2.5 md:p-3 flex flex-col items-center">
          <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
            Highest level
          </span>
          <span className="text-lg md:text-2xl font-black italic text-white/80 tabular-nums leading-tight">
            {level}
          </span>
        </div>
        <div className="bg-white/5 border border-white/15 p-2.5 md:p-3 flex flex-col items-center">
          <span className="text-[7px] md:text-[9px] font-black tracking-[0.2em] uppercase text-white/40">
            Best score
          </span>
          <span className="text-lg md:text-2xl font-black italic text-yellow-400/90 tabular-nums leading-tight">
            {best}
          </span>
        </div>
      </div>

      {newBest && (
        <div className="mt-3 flex items-center gap-2 text-[10px] md:text-xs font-black tracking-[0.25em] uppercase text-emerald-400 animate-pulse">
          <Trophy size={14} /> New personal best
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2 md:gap-3 w-full max-w-md mt-4">
        <button
          type="button"
          onClick={onAgain}
          className="flex-1 bg-yellow-400 text-black py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:bg-yellow-500 transition-all flex items-center justify-center gap-2"
        >
          <RotateCcw size={16} /> Play Again
        </button>
        <button
          type="button"
          onClick={onExit}
          className="flex-1 border border-white/20 text-white/60 py-3 md:py-4 font-black text-xs md:text-sm tracking-[0.2em] uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
        >
          <ArrowLeft size={16} /> Terminal Arcade
        </button>
      </div>
    </motion.div>
  </div>
);
