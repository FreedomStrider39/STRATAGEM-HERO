"use client";

import React, { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  User,
  ArrowLeft,
  ShieldCheck,
  Loader2,
  Mail,
  Lock,
  Save,
  ImagePlus,
  Users,
  Trophy,
  Activity,
  Zap,
  Camera,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/integrations/supabase/client";
import { STRATAGEMS } from "@/data/stratagems";
import PlayerAvatar from "@/components/PlayerAvatar";
import { PlayerStats, fetchPlayerStats, uploadProfileImage } from "@/lib/social";
import { toast } from "sonner";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const Auth = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [favorite, setFavorite] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [uploading, setUploading] = useState<"avatar" | "banner" | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [best, setBest] = useState<{ score: number; level: number } | null>(null);

  useEffect(() => {
    const fetchProfile = async () => {
      if (!user) {
        setInitialLoading(false);
        return;
      }

      const { data } = await supabase
        .from("profiles")
        .select("username, bio, favorite_stratagem, avatar_url, banner_url")
        .eq("id", user.id)
        .maybeSingle();

      if (data) {
        setUsername(data.username || "HELLDIVER");
        setBio(data.bio || "");
        setFavorite(data.favorite_stratagem || "");
        setAvatarUrl(data.avatar_url || null);
        setBannerUrl(data.banner_url || null);
      } else {
        setUsername("HELLDIVER");
      }

      const [statsRow, bestRow] = await Promise.all([
        fetchPlayerStats(user.id),
        supabase.from("leaderboard").select("score, level").eq("user_id", user.id).maybeSingle(),
      ]);
      setStats(statsRow);
      setBest(bestRow.data ?? null);

      setNewEmail(user.email || "");
      setInitialLoading(false);
    };

    if (!authLoading) {
      fetchProfile();
    }
  }, [user, authLoading]);

  const handleImage = async (kind: "avatar" | "banner", file: File) => {
    if (!user) return;
    if (!file.type.startsWith("image/")) {
      toast.error("CHOOSE AN IMAGE FILE");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("IMAGE MUST BE UNDER 2 MB");
      return;
    }

    setUploading(kind);
    try {
      const url = await uploadProfileImage(kind === "avatar" ? "avatars" : "banners", user.id, file);
      const patch = kind === "avatar" ? { avatar_url: url } : { banner_url: url };

      const { error } = await supabase
        .from("profiles")
        .upsert(
          { id: user.id, username: username.trim().toUpperCase() || "HELLDIVER", ...patch },
          { onConflict: "id" }
        );

      if (error) throw error;

      if (kind === "avatar") setAvatarUrl(url);
      else setBannerUrl(url);
      toast.success(kind === "avatar" ? "AVATAR UPDATED" : "BANNER UPDATED");
    } catch (err: any) {
      console.error("Upload failed:", err);
      toast.error(String(err?.message ?? "UPLOAD FAILED").toUpperCase());
    } finally {
      setUploading(null);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSaving) return;

    setIsSaving(true);
    try {
      const finalUsername = username.trim().toUpperCase() || "HELLDIVER";

      const { error: profileError } = await supabase
        .from("profiles")
        .upsert(
          {
            id: user.id,
            username: finalUsername,
            bio: bio.trim() ? bio.trim().slice(0, 200) : null,
            favorite_stratagem: favorite || null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );

      if (profileError) throw profileError;

      if (newEmail !== user.email) {
        const { error } = await supabase.auth.updateUser({ email: newEmail });
        if (error) throw error;
        toast.info("CHECK NEW EMAIL FOR CONFIRMATION");
      }

      if (newPassword) {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        setNewPassword("");
        toast.success("PASSWORD UPDATED");
      }

      toast.success("INTEL UPDATED SUCCESSFULLY");
    } catch (err: any) {
      console.error("Update error:", err);
      toast.error(String(err?.message ?? "UPDATE FAILED").toUpperCase());
    } finally {
      setIsSaving(false);
    }
  };

  if (authLoading || initialLoading) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen">
        <div className="text-center space-y-6">
          <ShieldCheck className="w-16 h-16 text-yellow-400 mx-auto animate-pulse" />
          <h1 className="text-2xl font-black italic tracking-widest">ENROLLMENT REQUIRED</h1>
          <Link to="/" className="inline-block bg-yellow-400 text-black px-8 py-4 font-black hover:bg-yellow-500 transition-all">
            PROCEED TO LOGIN
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0c0c] text-white flex items-center justify-center p-4 crt-screen overflow-y-auto">
      <div className="w-full max-w-md py-8">
        <div className="flex items-center gap-4 mb-8 border-b-2 border-yellow-400 pb-4">
          <ShieldCheck className="w-8 h-8 text-yellow-400" />
          <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter">HELLDIVER PROFILE</h1>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/5 border border-white/10 p-6 md:p-8 backdrop-blur-md"
        >
          {/* Avatar + banner uploads */}
          <div className="mb-6">
            <label className="text-[10px] font-black tracking-widest text-white/40 mb-2 block">
              SQUAD BANNER
            </label>
            <div className="relative h-24 border border-white/10 overflow-hidden bg-black/40">
              {bannerUrl ? (
                <img src={bannerUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-r from-yellow-400/20 to-transparent" />
              )}
              <label className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 hover:opacity-100 transition-opacity cursor-pointer">
                {uploading === "banner" ? (
                  <Loader2 className="w-5 h-5 text-yellow-400 animate-spin" />
                ) : (
                  <span className="flex items-center gap-2 text-[10px] font-black tracking-widest uppercase text-yellow-400">
                    <ImagePlus size={14} /> Upload banner
                  </span>
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImage("banner", file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex items-center gap-4 mb-6">
            <div className="relative">
              <PlayerAvatar
                profile={{ username, avatar_url: avatarUrl }}
                size={64}
                className="border-2"
              />
              <label className="absolute -bottom-1 -right-1 bg-yellow-400 text-black p-1 cursor-pointer hover:bg-yellow-500 transition-colors">
                {uploading === "avatar" ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Camera size={12} />
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImage("avatar", file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <div className="min-w-0">
              <p className="text-sm font-black tracking-widest uppercase truncate">
                {username || "HELLDIVER"}
              </p>
              <p className="text-[9px] font-bold tracking-widest uppercase text-white/35">
                Max PNG/JPG/WebP · 2 MB
              </p>
            </div>
          </div>

          <form onSubmit={handleUpdateProfile} className="space-y-5">
            <div>
              <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
                DESIGNATION (USERNAME)
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
                <input
                  type="text"
                  maxLength={12}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toUpperCase())}
                  className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-yellow-400 font-black tracking-widest focus:outline-none focus:border-yellow-400 transition-all"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
                BIO <span className="text-white/20">({bio.length}/200)</span>
              </label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value.slice(0, 200))}
                rows={3}
                placeholder="FOR SUPER EARTH. SAMPLE ENTHUSIAST. ALLERGIC TO BUGS."
                className="w-full bg-black/40 border border-white/20 px-3 py-2 text-white text-xs font-bold focus:outline-none focus:border-yellow-400 transition-all resize-none placeholder:text-white/15 placeholder:text-[10px]"
              />
            </div>

            <div>
              <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
                FAVORITE STRATAGEM
              </label>
              <select
                value={favorite}
                onChange={(e) => setFavorite(e.target.value)}
                className="w-full bg-black/40 border border-white/20 px-3 py-3 text-white text-xs font-bold focus:outline-none focus:border-yellow-400 transition-all"
              >
                <option value="">— none —</option>
                {STRATAGEMS.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="border-t border-white/10 pt-4">
              <label className="text-[10px] font-black tracking-widest text-white/40 mb-1 block">
                EMAIL ADDRESS
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-white font-bold focus:outline-none focus:border-yellow-400 transition-all"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-black tracking-widest text-yellow-400/60 mb-1 block uppercase">
                Optional: Change Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-yellow-400/50" />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="LEAVE BLANK TO KEEP CURRENT"
                  className="w-full bg-black/40 border border-white/20 pl-10 pr-4 py-3 text-white font-bold focus:outline-none focus:border-yellow-400 transition-all placeholder:text-white/10 placeholder:text-[10px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <div className="bg-black/40 border border-white/10 p-2.5">
                <span className="block text-[8px] font-black tracking-widest uppercase text-white/35">Best score</span>
                <span className="text-base font-black italic text-yellow-400">
                  {best?.score ? best.score.toLocaleString() : "—"}
                </span>
              </div>
              <div className="bg-black/40 border border-white/10 p-2.5">
                <span className="block text-[8px] font-black tracking-widest uppercase text-white/35">Best round</span>
                <span className="text-base font-black italic text-yellow-400">{best?.level ?? "—"}</span>
              </div>
              <div className="bg-black/40 border border-white/10 p-2.5">
                <span className="block text-[8px] font-black tracking-widest uppercase text-white/35">Runs</span>
                <span className="text-base font-black italic text-white">{stats?.runs ?? 0}</span>
              </div>
              <div className="bg-black/40 border border-white/10 p-2.5">
                <span className="block text-[8px] font-black tracking-widest uppercase text-white/35">Stratagems</span>
                <span className="text-base font-black italic text-white">{stats?.codes ?? 0}</span>
              </div>
            </div>

            <div className="flex flex-col gap-3 pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="w-full bg-yellow-400 text-black py-4 font-black text-lg hover:bg-yellow-500 disabled:opacity-30 transition-all flex items-center justify-center gap-3 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
              >
                {isSaving ? <Loader2 className="animate-spin" /> : <Save size={20} />} SAVE CHANGES
              </button>

              <Link
                to="/social"
                className="w-full border border-white/10 text-white/50 py-3 font-black text-center text-xs tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
              >
                <Users size={16} /> Squad & friends
              </Link>

              <Link
                to="/game"
                className="w-full border border-white/10 text-white/40 py-3 font-black text-center text-xs tracking-widest uppercase hover:text-yellow-400 hover:border-yellow-400/50 transition-all flex items-center justify-center gap-2"
              >
                <ArrowLeft size={16} /> RETURN TO MISSION
              </Link>
            </div>
          </form>
        </motion.div>
      </div>
    </div>
  );
};

export default Auth;
