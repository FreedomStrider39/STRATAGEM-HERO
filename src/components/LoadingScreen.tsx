"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface LoadingScreenProps {
  /**
   * page   — full screen (default)
   * fixed  — fixed overlay, used by the game screen
   * inline — sits inside existing content
   */
  variant?: "page" | "fixed" | "inline";
  /** Caption under the spinner; "DECRYPTING..." everywhere by default. */
  label?: string;
}

/**
 * Shared waiting state: the spinning yellow circle with its caption.
 */
const LoadingScreen: React.FC<LoadingScreenProps> = ({
  variant = "page",
  label = "DECRYPTING...",
}) => (
  <div
    className={cn(
      "flex flex-col items-center justify-center gap-4",
      variant === "page" && "min-h-screen bg-[#0a0c0c]",
      variant === "fixed" && "fixed inset-0 bg-[#0a0c0c]",
      variant === "inline" && "py-16"
    )}
  >
    <Loader2 className="w-8 h-8 text-yellow-400 animate-spin" />
    <p className="text-yellow-400/60 text-[10px] md:text-xs font-black tracking-[0.25em] uppercase italic animate-pulse text-center px-6">
      {label}
    </p>
  </div>
);

export default LoadingScreen;
