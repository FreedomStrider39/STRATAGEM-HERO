"use client";

import React from "react";
import { Link } from "react-router-dom";
import { FileText, ArrowLeft } from "lucide-react";
import { motion } from "framer-motion";

const Terms = () => {
  return (
    <div className="min-h-screen bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen overflow-y-auto">
      <div className="w-full max-w-2xl py-8">
        <div className="flex items-center gap-4 mb-8 border-b-2 border-yellow-400 pb-4">
          <FileText className="w-8 h-8 text-yellow-400" />
          <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase">Terms & Legal Notice</h1>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/5 border border-white/10 p-6 md:p-8 backdrop-blur-md space-y-6"
        >
          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">
              1. Unofficial fan project
            </h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              This is an independent, non-commercial fan project. It is not affiliated with,
              sponsored by, or endorsed by Arrowhead Game Studios, Sony Interactive Entertainment,
              or the owners of the Helldivers franchise. All trademarks and franchise names remain
              the property of their respective owners.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">
              2. Ownership of music, sounds and artwork
            </h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              We do not own the music, sound effects, stratagem names, icons, or any other
              Helldivers material used in this project. Those belong to Arrowhead Game Studios
              and their respective rights holders, and are used here for a free fan tribute only.
              The original idea of Stratagem Hero belongs to Arrowhead Game Studios. This project
              is an unofficial continuation that expands on that idea and is offered 100% free.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">
              3. Original code
            </h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Stratagem Hero 2 is built from scratch. Its code, design and features are original
              work written for this project â€” no code from Helldivers 2 or Arrowhead Game Studios
              is used. Only the Helldivers names, stratagem data, icons, music and sounds belong
              to their original owners.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">
              4. Free to play, donations welcome
            </h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Stratagem Hero 2 is free to play: no ads, no purchases, no subscriptions, nothing
              behind a paywall. If you enjoy it and feel like buying the developer a coffee,
              donations are very welcome — but they are entirely optional and unlock nothing
              in-game. They never affect scores, leaderboards or access to any feature.
              Commercial use of this tool, its name or its assets remains forbidden.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">
              5. Acceptable use
            </h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Do not copy, redistribute, or republish the source code or bundled assets without
              permission. Do not use scripts, bots or any form of cheating to manipulate the global
              leaderboard. Offending accounts may be removed.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">
              6. No warranty
            </h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              The project is provided "as is", without warranty of any kind. Availability,
              leaderboards and saved data may change or be reset at any time.
            </p>
          </section>

          <div className="pt-6 border-t border-white/10">
            <Link
              to="/"
              className="flex items-center justify-center gap-2 text-yellow-400 hover:text-yellow-300 transition-colors text-xs font-black tracking-widest uppercase"
            >
              <ArrowLeft size={16} /> Return to Enrollment
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Terms;
