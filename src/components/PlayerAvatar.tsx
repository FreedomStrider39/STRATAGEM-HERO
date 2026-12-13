"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface PlayerAvatarProps {
  profile?: {
    username?: string | null;
    avatar_url?: string | null;
    avatar_color?: string | null;
  } | null;
  size?: number;
  className?: string;
}

/** Profile picture, or a colored initial when none is uploaded. */
const PlayerAvatar: React.FC<PlayerAvatarProps> = ({ profile, size = 40, className }) => {
  const initial = (profile?.username || "H").trim().charAt(0).toUpperCase() || "H";
  const color = profile?.avatar_color || "#facc15";

  if (profile?.avatar_url) {
    return (
      <img
        src={profile.avatar_url}
        alt=""
        loading="lazy"
        decoding="async"
        style={{ width: size, height: size }}
        className={cn("object-cover border border-white/20 flex-shrink-0", className)}
      />
    );
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        color,
        borderColor: `${color}80`,
        backgroundColor: `${color}1f`,
        fontSize: Math.max(10, Math.round(size * 0.4)),
      }}
      className={cn(
        "flex items-center justify-center font-black border flex-shrink-0 select-none",
        className
      )}
    >
      {initial}
    </div>
  );
};

export default PlayerAvatar;
