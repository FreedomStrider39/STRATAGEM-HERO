"use client";

import React, { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Fuel, Grid3x3, Play, Trophy } from "lucide-react";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import { ArcadeFrame } from "@/components/terminal/ArcadeChrome";
import FuelRoutingGame from "@/components/terminal/FuelRoutingGame";
import BlockMazeGame from "@/components/terminal/BlockMazeGame";

const FUEL_BEST_KEY = "sh2_terminal_best_fuel";
const MAZE_BEST_KEY = "sh2_terminal_best_maze";

const readBest = (key: string): number => {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
};

type ArcadeGame = "hub" | "fuel" | "maze";

/**
 * Terminal Arcade — hub for the two Helldivers "Wings of Annihilation" style
 * terminal minigames: Fuel Routing (hidden path puzzle) and Block Maze
 * (auto-scrolling grid). Solo, free play, no account needed.
 */
const TerminalArcade = () => {
  const [game, setGame] = useState<ArcadeGame>("hub");
  useMenuMusic(game === "hub");

  if (game === "fuel") return <FuelRoutingGame onExit={() => setGame("hub")} />;
  if (game === "maze") return <BlockMazeGame onExit={() => setGame("hub")} />;

  const fuelBest = readBest(FUEL_BEST_KEY);
  const mazeBest = readBest(MAZE_BEST_KEY);

  const cards = [
    {
      id: "fuel" as const,
      title: "Fuel Routing",
      blurb: "Hidden path · move the fuel cube",
      best: fuelBest,
      icon: <Fuel size={32} className="md:w-10 md:h-10" />,
      iconBox: "bg-orange-500/20 border-orange-500/50 text-orange-300",
      hover: "hover:border-orange-400/50",
      titleColor: "text-orange-300",
    },
    {
      id: "maze" as const,
      title: "Block Maze",
      blurb: "Auto-scrolling grid · dodge yellow walls",
      best: mazeBest,
      icon: <Grid3x3 size={32} className="md:w-10 md:h-10" />,
      iconBox: "bg-yellow-400/15 border-yellow-400/50 text-yellow-300",
      hover: "hover:border-yellow-400/50",
      titleColor: "text-yellow-300",
    },
  ];

  return (
    <ArcadeFrame>
      <div className="w-full h-full page-scroll flex flex-col items-center px-4 py-5 md:py-8 overflow-y-auto">
        <div className="self-start w-full max-w-2xl mb-4">
          <Link
            to="/game"
            className="flex items-center gap-1 text-[10px] md:text-xs font-black tracking-widest uppercase text-white/40 hover:text-yellow-400 transition-colors"
          >
            <ArrowLeft size={14} /> Main Menu
          </Link>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-2xl flex flex-col items-center text-center"
        >
          <h1 className="text-3xl md:text-6xl font-black italic tracking-tighter uppercase leading-none text-yellow-400 text-glow-yellow">
            Terminal Arcade
          </h1>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-5 w-full mt-5 md:mt-8">
            {cards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => setGame(card.id)}
                className={`flex flex-col items-center justify-center p-6 md:p-9 bg-white/5 border border-white/10 ${card.hover} hover:bg-white/10 transition-all gap-3 md:gap-4 text-center group`}
              >
                <div
                  className={`w-16 h-16 md:w-20 md:h-20 border rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform ${card.iconBox}`}
                >
                  {card.icon}
                </div>
                <span
                  className={`text-2xl md:text-3xl font-black italic uppercase tracking-tighter ${card.titleColor}`}
                >
                  {card.title}
                </span>
                <p className="text-[10px] md:text-xs text-white/40 font-black tracking-widest uppercase">
                  {card.blurb}
                </p>
                <div className="flex items-center gap-1.5 text-[9px] md:text-[11px] font-black tracking-[0.2em] uppercase text-white/50">
                  {card.best > 0 ? (
                    <>
                      <Trophy size={12} className="text-yellow-400/80" /> Best{" "}
                      <span className="text-yellow-400 tabular-nums">{card.best}</span>
                    </>
                  ) : (
                    <>
                      <Play size={12} className="text-emerald-400/80" /> No runs yet
                    </>
                  )}
                </div>
              </button>
            ))}
          </div>

          <p className="mt-6 md:mt-8 text-[8px] md:text-[10px] font-bold tracking-widest uppercase text-white/30 max-w-md leading-relaxed">
            60-second timer attack · puzzle clears add +2s and 100 × level points · best scores
            are saved on this device
          </p>
        </motion.div>
      </div>
    </ArcadeFrame>
  );
};

export default TerminalArcade;
