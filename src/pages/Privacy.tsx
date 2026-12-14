"use client";

import React from "react";
import { Link } from "react-router-dom";
import { Shield, ArrowLeft } from "lucide-react";
import { motion } from "framer-motion";

const Privacy = () => {
  return (
    <div className="page-scroll bg-[#0a0c0c] text-white flex items-start justify-center p-4 crt-screen">
      <div className="w-full max-w-2xl py-8">
        <div className="flex items-center gap-4 mb-8 border-b-2 border-yellow-400 pb-4">
          <Shield className="w-8 h-8 text-yellow-400" />
          <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase">Privacy Policy</h1>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/5 border border-white/10 p-6 md:p-8 backdrop-blur-md space-y-6"
        >
          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">What we collect</h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Your email address is used only to create your account and link your game data
              (scores, progression, username). Your profile also stores what you choose to add:
              bio, favorite stratagem, avatar and banner.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">Public information</h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Your username, rank, best score and profile page are visible to other players, and
              appear on the global and friends leaderboards. Uploaded avatars and banners are
              stored in public storage buckets — anyone with the link can view them. Do not upload
              anything you want to keep private.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">What we never do</h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              We do not sell, rent or share your data with third parties for commercial purposes,
              and this project does not display advertising or run analytics profiling.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">Where it is stored</h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Accounts and game data are stored securely through Supabase (EU-hosted infrastructure).
              Passwords are handled by Supabase Auth and are never visible to us.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">Deleting your data</h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              You can delete your account yourself at any time: open Edit profile → Danger zone →
              Delete account, confirm, and it is gone. No email or waiting required.
            </p>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              This deletes the login account itself, so you are signed out immediately and cannot
              sign in with that email until you register again. It also deletes your profile
              (bio, avatar, banner, favourite stratagem), your scores on the leaderboard, your
              friends and requests, your lifetime stats, and your uploaded images. Once deleted,
              the data cannot be recovered.
            </p>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              If you prefer, you can also contact us and we will remove everything manually.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-black tracking-[0.25em] uppercase text-yellow-400">Third-party content</h2>
            <p className="text-sm md:text-base font-bold tracking-wide uppercase leading-relaxed text-white/80">
              Helldivers 2, its stratagems, music and sound effects belong to Arrowhead Game
              Studios. This is an unofficial, 100% free fan project. See the legal notice in the
              Terms of Use for details.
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

export default Privacy;
