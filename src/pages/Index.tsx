"use client";

import React, { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { motion, Variants } from "framer-motion";
import { Shield, FileText, LogIn, Volume2, VolumeX, Coffee, Bug, Github, Users } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { useMenuMusic } from "@/hooks/useMenuMusic";
import { supabase } from "@/integrations/supabase/client";

const Welcome = () => {
  const { user, loading } = useAuth();
  const { enabled: musicOn, blocked: musicBlocked, toggle: toggleMusic } =
    useMenuMusic(!loading && !user);
  const [diverCount, setDiverCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .then(({ count, error }) => {
        if (cancelled || error) return;
        if (typeof count === "number") setDiverCount(count);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return null;

  // If user is already signed in, redirect them directly to the game's "Press to Start" screen
  if (user) {
    return <Navigate to="/game" replace />;
  }

  const deployedLine =
    diverCount === null ? (
      "HELLDIVERS DEPLOYED"
    ) : diverCount === 0 ? (
      "BE THE FIRST HELLDIVER DEPLOYED"
    ) : diverCount === 1 ? (
      "1 HELLDIVER DEPLOYED · BE NEXT"
    ) : (
      <>
        JOIN THE{" "}
        <span className="text-yellow-400">{diverCount.toLocaleString()}</span> HELLDIVERS
        DEPLOYED
      </>
    );

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.15,
        delayChildren: 0.2
      }
    }
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: 20 },
    visible: { 
      opacity: 1, 
      y: 0,
      transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] }
    }
  };

  return (
    <div className="fixed inset-0 bg-[#0a0c0c] text-white font-sans flex items-center justify-center p-0 overflow-hidden">
      <div className="w-full h-full max-w-full bg-[#121616] relative flex flex-col items-center justify-center px-4 md:px-12 crt-screen border-x-[2px] md:border-x-[8px] border-[#1a1f1f] overflow-y-auto">
        
        <div className="absolute inset-0 md:inset-4 border-[2px] md:border-[6px] border-yellow-400/80 shadow-[inset_0_0_15px_rgba(250,204,21,0.3),0_0_15px_rgba(250,204,21,0.3)] pointer-events-none z-50" />

        <motion.div 
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="flex flex-col items-center text-center z-10 max-w-xl w-full py-4 md:py-8"
        >
          <motion.div variants={itemVariants} className="relative mb-1 md:mb-2 mt-8 md:mt-0">
            {/* Large background '2' */}
            <motion.span 
              initial={{ opacity: 0, scale: 0.5, x: 20 }}
              animate={{ opacity: 0.15, scale: 1, x: 0 }}
              transition={{ duration: 1, delay: 0.8, ease: "easeOut" }}
              className="absolute -right-4 -top-6 md:-right-12 md:-top-12 text-7xl md:text-[14rem] font-black text-yellow-400 italic select-none pointer-events-none z-0 leading-none"
            >
              2
            </motion.span>
            
            <h1 className="text-2xl md:text-6xl font-black tracking-tighter text-white italic leading-none uppercase relative z-10">
              Stratagem <span className="text-yellow-400">Hero</span>
            </h1>
          </motion.div>

          <motion.div 
            variants={itemVariants}
            className="h-0.5 md:h-1 w-12 md:w-32 bg-yellow-400 mb-6 md:mb-10 shadow-[0_0_15px_rgba(250,204,21,0.6)]" 
          />

          <motion.div variants={itemVariants} className="flex flex-col gap-3 w-full max-w-[200px] md:max-w-xs mb-6 md:mb-10">
            <Link 
              to="/login"
              className="flex items-center justify-center gap-2 bg-yellow-400 text-black px-4 py-3 md:px-6 md:py-4 font-black text-xs md:text-lg tracking-widest hover:bg-yellow-500 transition-all shadow-[0_0_20px_rgba(250,204,21,0.4)] uppercase group"
            >
              <LogIn size={16} className="md:w-5 md:h-5 group-hover:translate-x-1 transition-transform" /> Sign In to Play
            </Link>
            <p className="flex items-center justify-center gap-1.5 text-[8px] md:text-[11px] font-black uppercase tracking-[0.18em] text-white/40 leading-none">
              <Users size={11} className="text-yellow-400/70 md:w-3.5 md:h-3.5 shrink-0" />
              <span>{deployedLine}</span>
            </p>
          </motion.div>

          <motion.div variants={itemVariants} className="flex flex-col items-center gap-2 md:gap-4 w-full pt-3 md:pt-4 border-t border-white/10">
            <button
              onClick={toggleMusic}
              title={musicOn ? "Mute music" : "Play music"}
              className={`flex items-center gap-1.5 font-black tracking-widest uppercase transition-colors ${
                musicBlocked
                  ? "text-yellow-400 animate-pulse text-[9px] md:text-[11px]"
                  : "text-white/40 hover:text-yellow-400 text-[7px] md:text-[10px]"
              }`}
            >
              {musicOn ? <Volume2 size={10} className="md:w-3 md:h-3" /> : <VolumeX size={10} className="md:w-3 md:h-3" />}
              {musicBlocked ? "Tap for audio" : musicOn ? "Music on" : "Music off"}
            </button>
            <div className="flex items-center gap-3 md:gap-4">
              <Link
                to="/privacy"
                className="flex items-center gap-1 text-[7px] md:text-[10px] text-yellow-400 hover:text-black hover:bg-yellow-400 border border-yellow-400/50 px-2 py-1 font-black tracking-widest uppercase transition-colors"
              >
                <Shield size={10} className="md:w-3 md:h-3" /> Privacy
              </Link>
              <Link
                to="/terms"
                className="flex items-center gap-1 text-[7px] md:text-[10px] text-yellow-400 hover:text-black hover:bg-yellow-400 border border-yellow-400/50 px-2 py-1 font-black tracking-widest uppercase transition-colors"
              >
                <FileText size={10} className="md:w-3 md:h-3" /> Terms &amp; Legal Notice
              </Link>
            </div>
            <p className="text-[6px] md:text-[8px] text-white/20 font-bold tracking-widest uppercase">
              © 2024 Stratagem Hero 2 - Fan-made tool
            </p>
            <p className="text-[6px] md:text-[8px] text-white/20 font-bold tracking-widest uppercase">
              Unofficial fan project · not affiliated with Arrowhead Game Studios
            </p>
            <a
              href="https://ko-fi.com/sierraecho_"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-[7px] md:text-[10px] text-white/30 hover:text-yellow-400 font-black tracking-widest uppercase transition-colors"
            >
              <Coffee size={10} className="md:w-3 md:h-3" /> Buy me a coffee
            </a>
            <div className="flex items-center gap-3 md:gap-4">
              <a
                href="https://github.com/FreedomStrider39/STRATAGEM-HERO/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[6px] md:text-[8px] text-white/20 hover:text-yellow-400 font-bold tracking-widest uppercase transition-colors"
              >
                <Bug size={9} className="md:w-3 md:h-3" /> Report an issue
              </a>
              <a
                href="https://github.com/FreedomStrider39/STRATAGEM-HERO"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[6px] md:text-[8px] text-white/20 hover:text-yellow-400 font-bold tracking-widest uppercase transition-colors"
              >
                <Github size={9} className="md:w-3 md:h-3" /> Source
              </a>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
};

export default Welcome;