"use client";

import React, { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Check, Gamepad2, Keyboard, Loader2, Save } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/integrations/supabase/client";
import { INPUT_METHODS, InputMethod, isInputMethod, inputMethodPreview, DIRECTION_LABELS } from "@/lib/keybinds";
import { toast } from "sonner";

const InputSetup = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [method, setMethod] = useState<InputMethod>("wasd");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    supabase
      .from("profiles")
      .select("input_method")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (isInputMethod(data?.input_method)) setMethod(data.input_method);
        setLoading(false);
      });
  }, [user]);

  const save = async (next: InputMethod) => {
    if (!user) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .upsert(
          {
            id: user.id,
            input_method: next,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
      if (error) throw error;

      setMethod(next);
      toast.success("CONTROLS SAVED");
      navigate("/game", { replace: true });
    } catch (err: any) {
      console.error("Input setup failed:", err);
      toast.error(String(err?.message ?? "COULD NOT SAVE").toUpperCase());
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-[#0a0c0c] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="page-scroll bg-[#0a0c0c] text-white crt-screen">
      <div className="min-h-full flex items-center justify-center p-4">
        <div className="w-full max-w-2xl py-8">
          <div className="flex items-center gap-4 mb-6 border-b-2 border-yellow-400 pb-4">
            <Gamepad2 className="w-8 h-8 text-yellow-400" />
            <div>
              <h1 className="text-2xl md:text-4xl font-black italic tracking-tighter uppercase leading-none">
                Choose your controls
              </h1>
              <p className="text-[10px] md:text-xs font-bold tracking-[0.25em] uppercase text-white/40 mt-1">
                One-time setup · change it any time in your profile
              </p>
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white/5 border border-white/10 p-4 md:p-6 backdrop-blur-md"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {INPUT_METHODS.map((option) => {
                const selected = method === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setMethod(option.id)}
                    className={`text-left p-4 border transition-colors flex flex-col gap-1 ${
                      selected
                        ? "border-yellow-400 bg-yellow-400/10"
                        : "border-white/10 bg-black/30 hover:border-yellow-400/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm md:text-base font-black uppercase tracking-widest italic ${
                          selected ? "text-yellow-400" : "text-white"
                        }`}
                      >
                        {option.label}
                      </span>
                      {selected && <Check size={16} className="text-yellow-400" />}
                    </div>
                    <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-wide text-white/40">
                      {option.hint}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-start gap-2 mt-4 text-white/30">
              <Keyboard size={14} className="mt-0.5 shrink-0" />
              <p className="text-[9px] md:text-[10px] font-bold uppercase tracking-wide leading-relaxed">
                Every layout above uses the same four physical keys, so the right one is simply
                the keyboard you type on. Arrow keys always work too, and Ctrl / Alt / Cmd
                shortcuts are ignored.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
              {inputMethodPreview(method).map(({ key, label }) => (
                <div
                  key={key}
                  className="border border-white/10 bg-black/30 px-2 py-2 text-center"
                >
                  <div className="text-[8px] font-black uppercase tracking-widest text-white/30">
                    {DIRECTION_LABELS[key]}
                  </div>
                  <div className="text-sm font-black uppercase text-yellow-400 leading-tight">
                    {label}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-3 mt-6">
              <button
                onClick={() => save(method)}
                disabled={saving}
                className="w-full bg-yellow-400 text-black py-4 font-black text-sm md:text-base tracking-widest uppercase hover:bg-yellow-500 disabled:opacity-40 transition-all flex items-center justify-center gap-3 shadow-[0_0_20px_rgba(250,204,21,0.3)]"
              >
                {saving ? <Loader2 className="animate-spin" size={20} /> : <Save size={18} />}
                SAVE & DEPLOY
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
};

export default InputSetup;
