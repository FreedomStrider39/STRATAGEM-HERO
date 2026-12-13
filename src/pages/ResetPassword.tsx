"use client";

import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ShieldCheck,
  Lock,
  Loader2,
  ArrowLeft,
  Mail,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
} from "lucide-react";
import { supabase, isRecoveryLinkExpired, authRedirectUrl } from "@/integrations/supabase/client";
import { useAuth } from "@/components/AuthProvider";
import { toast } from "sonner";

const ResetPassword = () => {
  const navigate = useNavigate();
  const { session, user, loading } = useAuth();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (user?.email) setEmail(user.email);
  }, [user?.email]);

  const hasSession = Boolean(session);
  const linkExpired = isRecoveryLinkExpired && !hasSession;

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (password.length < 8) {
      toast.error("PASSWORD MUST BE AT LEAST 8 CHARACTERS");
      return;
    }
    if (password !== confirm) {
      toast.error("PASSWORDS DO NOT MATCH");
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPassword("");
      setConfirm("");
      setDone(true);
      toast.success("PASSWORD UPDATED");
    } catch (err: any) {
      toast.error(String(err?.message ?? err).toUpperCase());
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!email.trim()) {
      toast.error("ENTER YOUR EMAIL");
      return;
    }

    setSending(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: authRedirectUrl(),
      });
      if (error) throw error;
      setSent(true);
      toast.success("RESET LINK SENT - CHECK INBOX AND SPAM");
    } catch (err: any) {
      toast.error(String(err?.message ?? err).toUpperCase());
    } finally {
      setSending(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen overflow-y-auto">
      <div className="w-full max-w-md py-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/5 border border-white/10 p-6 md:p-8 backdrop-blur-md"
        >
          <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4">
            <ShieldCheck className="w-7 h-7 text-yellow-400" />
            <h1 className="text-xl md:text-2xl font-black italic tracking-tighter uppercase text-glow-yellow">
              Password Recovery
            </h1>
          </div>
          {children}
        </motion.div>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
      </div>
    );
  }

  if (done) {
    return shell(
      <div className="text-center space-y-5">
        <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
        <p className="text-sm font-black tracking-widest uppercase text-white/70">
          Your password has been changed.
        </p>
        <button
          onClick={() => navigate(hasSession ? "/game" : "/login", { replace: true })}
          className="w-full bg-yellow-400 text-black py-4 font-black text-lg hover:bg-yellow-500 transition-all"
        >
          {hasSession ? "RETURN TO MISSION" : "GO TO LOGIN"}
        </button>
      </div>
    );
  }

  if (!hasSession) {
    return shell(
      <form onSubmit={handleResend} className="space-y-5">
        <div className="flex items-start gap-3 bg-yellow-400/10 border border-yellow-400/30 p-3">
          <AlertTriangle className="w-5 h-5 text-yellow-400 shrink-0 mt-0.5" />
          <p className="text-[11px] font-bold tracking-wide uppercase text-yellow-400/90 leading-relaxed">
            {linkExpired
              ? "This reset link has expired or was already used."
              : "This page needs a valid reset link."}{" "}
            Request a new one below.
          </p>
        </div>

        <div>
          <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
            EMAIL ADDRESS
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="HELLDIVER@SUPER-EARTH.GOV"
              className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-white font-bold focus:outline-none focus:border-yellow-400 transition-all placeholder:text-white/15 placeholder:text-[10px]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={sending || sent}
          className="w-full bg-yellow-400 text-black py-4 font-black text-lg hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-3"
        >
          {sending ? <Loader2 className="animate-spin" size={20} /> : <Mail size={20} />}
          {sent ? "LINK SENT" : "SEND RESET LINK"}
        </button>

        {sent && (
          <p className="text-[10px] font-bold tracking-[0.15em] uppercase text-white/40 text-center leading-relaxed">
            If that email has an account, a link is on its way. It can take a
            minute - check spam.
          </p>
        )}

        <Link
          to="/login"
          className="w-full border border-white/10 text-white/40 py-3 font-black text-center text-[11px] tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
        >
          <ArrowLeft size={16} /> BACK TO LOGIN
        </Link>
      </form>
    );
  }

  return shell(
    <form onSubmit={handleSetPassword} className="space-y-5">
      <div className="flex items-center gap-3">
        <KeyRound className="w-5 h-5 text-yellow-400" />
        <p className="text-[10px] font-black tracking-widest uppercase text-white/50">
          {user?.email ? `Recovering ${user.email}` : "Choose a new password"}
        </p>
      </div>

      <div>
        <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
          NEW PASSWORD
        </label>
        <div className="relative">
          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="MINIMUM 8 CHARACTERS"
            autoComplete="new-password"
            className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-white font-bold focus:outline-none focus:border-yellow-400 transition-all placeholder:text-white/15 placeholder:text-[10px]"
          />
        </div>
      </div>

      <div>
        <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
          CONFIRM PASSWORD
        </label>
        <div className="relative">
          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="REPEAT PASSWORD"
            autoComplete="new-password"
            className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-white font-bold focus:outline-none focus:border-yellow-400 transition-all placeholder:text-white/15 placeholder:text-[10px]"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={busy}
        className="w-full bg-yellow-400 text-black py-4 font-black text-lg hover:bg-yellow-500 disabled:opacity-30 transition-all flex items-center justify-center gap-3 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
      >
        {busy ? <Loader2 className="animate-spin" size={20} /> : <ShieldCheck size={20} />} SET PASSWORD
      </button>

      <Link
        to="/game"
        className="w-full border border-white/10 text-white/40 py-3 font-black text-center text-[11px] tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
      >
        <ArrowLeft size={16} /> CANCEL
      </Link>
    </form>
  );
};

export default ResetPassword;
