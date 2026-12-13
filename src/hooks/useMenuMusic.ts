"use client";

import { useCallback, useEffect, useState } from "react";
import { audioManager } from "@/utils/audio";

/**
 * Start-screen music, shared by every pre-game screen.
 *
 * The audio element lives in the `audioManager` singleton, so navigating
 * between the welcome page, the sign-in page and the game's start screen does
 * not interrupt the track. Music only stops when `active` turns false (a run
 * has started) or the player mutes it.
 *
 * Browsers refuse to play audio before the page has been interacted with, so
 * the first click/keypress anywhere retries playback. `blocked` reports that
 * state so the UI can offer an explicit "enable audio" affordance.
 */
export const useMenuMusic = (active = true) => {
  const [enabled, setEnabled] = useState(() => audioManager.menuMusicEnabled);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!active || !enabled) {
      audioManager.stopMenuMusic();
      setBlocked(false);
      return;
    }

    let cancelled = false;

    const attempt = () => {
      audioManager.startMenuMusic().then((started) => {
        if (!cancelled) setBlocked(!started);
      });
    };

    attempt();

    // Autoplay policies: the first real interaction unlocks playback.
    const unlock = () => {
      if (!audioManager.isMenuMusicPlaying()) attempt();
    };

    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("touchstart", unlock, { passive: true });

    return () => {
      cancelled = true;
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
    };
  }, [active, enabled]);

  const toggle = useCallback(() => {
    const next = !audioManager.menuMusicEnabled;
    audioManager.setMenuMusicEnabled(next);
    setEnabled(next);
    setBlocked(false);
    if (next) {
      audioManager.startMenuMusic().then((started) => setBlocked(!started));
    }
  }, []);

  return { enabled, blocked, toggle };
};
