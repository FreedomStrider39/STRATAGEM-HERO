"use client";

import coin1 from "../assets/audio/coin1.wav";
import coin2 from "../assets/audio/coin2.wav";
import correct1 from "../assets/audio/correct1.wav";
import correct2 from "../assets/audio/correct2.wav";
import correct3 from "../assets/audio/correct3.wav";
import correct4 from "../assets/audio/correct4.wav";
import error1 from "../assets/audio/error1.wav";
import error2 from "../assets/audio/error2.wav";
import error3 from "../assets/audio/error3.wav";
import error4 from "../assets/audio/error4.wav";
import hit1 from "../assets/audio/hit1.wav";
import hit2 from "../assets/audio/hit2.wav";
import hit3 from "../assets/audio/hit3.wav";
import hit4 from "../assets/audio/hit4.wav";
import success1 from "../assets/audio/success1.wav";
import success2 from "../assets/audio/success2.wav";
import success3 from "../assets/audio/success3.wav";
import failureFull from "../assets/audio/failurefull.wav";
import startSfx from "../assets/audio/start.wav";
import readySfx from "../assets/audio/ready.wav";
import playingWav from "../assets/audio/playing.wav";
import eagleStrikeSfx from "../assets/audio/eagle_strike.wav";
import menuThemeMp3 from "../assets/audio/menu_theme.mp3";

class AudioManager {
  private sounds: Record<string, HTMLAudioElement> = {};
  private bgm: HTMLAudioElement | null = null;
  private menuBgm: HTMLAudioElement | null = null;
  private menuFade: number | null = null;
  private menuRequest = 0;
  private correctIndex = 0;
  private errorIndex = 0;
  private hitIndex = 0;
  private successIndex = 0;
  private initialized = false;
  private menuEnabled: boolean | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      this.init();
    }
  }

  private init() {
    if (this.initialized) return;
    
    this.loadSound("coin1", coin1);
    this.loadSound("coin2", coin2);
    this.loadSound("correct1", correct1);
    this.loadSound("correct2", correct2);
    this.loadSound("correct3", correct3);
    this.loadSound("correct4", correct4);
    this.loadSound("error1", error1);
    this.loadSound("error2", error2);
    this.loadSound("error3", error3);
    this.loadSound("error4", error4);
    this.loadSound("hit1", hit1);
    this.loadSound("hit2", hit2);
    this.loadSound("hit3", hit3);
    this.loadSound("hit4", hit4);
    this.loadSound("success1", success1);
    this.loadSound("success2", success2);
    this.loadSound("success3", success3);
    this.loadSound("failurefull", failureFull);
    this.loadSound("start", startSfx);
    this.loadSound("ready", readySfx);
    this.loadSound("eagle_strike", eagleStrikeSfx);
    
    this.bgm = new Audio(playingWav);
    this.bgm.loop = true;
    this.bgm.volume = 0.4;

    // Menu / start-screen music. Starts at 0 and fades in once it is allowed
    // to play (browsers block audio until the user interacts with the page).
    this.menuBgm = new Audio(menuThemeMp3);
    this.menuBgm.loop = true;
    this.menuBgm.volume = 0;
    this.menuBgm.preload = "auto";
    
    this.initialized = true;
  }

  private loadSound(name: string, url: string) {
    if (!url) return;
    const audio = new Audio(url);
    audio.preload = "auto";
    // Ensure eagle strike is always at max volume
    if (name === "eagle_strike") {
      audio.volume = 1.0;
    }
    this.sounds[name] = audio;
  }

  private playSound(name: string) {
    const sound = this.sounds[name];
    if (sound) {
      sound.currentTime = 0;
      sound.play().catch((err) => {
        console.debug(`Audio play failed for ${name}:`, err);
      });
    }
  }

  private stopSound(name: string) {
    const sound = this.sounds[name];
    if (sound) {
      sound.pause();
      sound.currentTime = 0;
    }
  }

  startBgm() {
    if (this.bgm) {
      this.bgm.currentTime = 0;
      this.bgm.volume = 0.4;
      this.bgm.play().catch((err) => {
        console.warn("BGM play failed:", err);
      });
    }
  }

  stopBgm() {
    if (this.bgm) {
      this.bgm.pause();
      this.bgm.currentTime = 0;
    }
  }

  setBgmVolume(volume: number) {
    if (this.bgm) {
      this.bgm.volume = volume;
    }
  }

  private fadeMenuTo(target: number, durationMs: number, onDone?: () => void) {
    const audio = this.menuBgm;
    if (!audio) return;

    if (this.menuFade !== null) {
      window.clearInterval(this.menuFade);
      this.menuFade = null;
    }

    const from = audio.volume;
    const steps = Math.max(1, Math.round(durationMs / 50));
    let step = 0;

    this.menuFade = window.setInterval(() => {
      step += 1;
      const t = Math.min(1, step / steps);
      audio.volume = Math.max(0, Math.min(1, from + (target - from) * t));

      if (step >= steps) {
        window.clearInterval(this.menuFade!);
        this.menuFade = null;
        onDone?.();
      }
    }, 50);
  }

  /** Start-screen music is enabled unless the player muted it. */
  get menuMusicEnabled() {
    if (this.menuEnabled === null) {
      try {
        this.menuEnabled = localStorage.getItem("menuMusic") !== "off";
      } catch {
        // Storage can be unavailable (private mode); default to playing.
        this.menuEnabled = true;
      }
    }
    return this.menuEnabled;
  }

  setMenuMusicEnabled(enabled: boolean) {
    this.menuEnabled = enabled;
    try {
      localStorage.setItem("menuMusic", enabled ? "on" : "off");
    } catch {
      /* storage can be unavailable in private mode */
    }
    if (!enabled) this.stopMenuMusic();
  }

  /**
   * Start the start-screen music. Resolves false when the browser blocked
   * playback because the page hasn't been interacted with yet, or when the
   * player has muted it.
   */
  async startMenuMusic(volume = 0.35): Promise<boolean> {
    const audio = this.menuBgm;
    if (!audio || !this.menuMusicEnabled) return false;

    // Every start/stop bumps this, so a play() that resolves late cannot
    // fade the music back in after the run has already begun.
    const request = ++this.menuRequest;

    if (!audio.paused) {
      // A screen that just unmounted may still be fading the track out (for
      // example the redirect that passes through the welcome page). Take that
      // fade back, otherwise its pending pause silences the menu for good.
      this.fadeMenuTo(volume, 600);
      return true;
    }

    try {
      await audio.play();
      if (request !== this.menuRequest) return false;
      this.fadeMenuTo(volume, 1200);
      return true;
    } catch {
      audio.volume = 0;
      return false;
    }
  }

  stopMenuMusic(fadeMs = 700) {
    const audio = this.menuBgm;
    if (!audio) return;

    this.menuRequest++;
    this.fadeMenuTo(0, fadeMs, () => {
      audio.pause();
      audio.currentTime = 0;
    });
  }

  isMenuMusicPlaying() {
    return Boolean(this.menuBgm && !this.menuBgm.paused);
  }

  playStart() {
    this.stopSound("ready");
    const coin = Math.random() > 0.5 ? "coin1" : "coin2";
    this.playSound(coin);
  }

  playReady() {
    this.playSound("ready");
  }

  playCorrect() {
    const names = ["correct1", "correct2", "correct3", "correct4"];
    this.playSound(names[this.correctIndex]);
    this.correctIndex = (this.correctIndex + 1) % names.length;
  }

  playError() {
    const names = ["error1", "error2", "error3", "error4"];
    this.playSound(names[this.errorIndex]);
    this.errorIndex = (this.errorIndex + 1) % names.length;
  }

  playHit() {
    const names = ["hit1", "hit2", "hit3", "hit4"];
    this.playSound(names[this.hitIndex]);
    this.hitIndex = (this.hitIndex + 1) % names.length;
  }

  playSuccess() {
    const names = ["success1", "success2", "success3"];
    const chosen = names[this.successIndex];
    // Never let two success jingles play over each other (e.g. a fast round
    // clear right after a disruptor kill, or a promotion fanfare after the
    // round-end fanfare). Stop the other variants first.
    for (const name of names) {
      if (name !== chosen) this.stopSound(name);
    }
    this.playSound(chosen);
    this.successIndex = (this.successIndex + 1) % names.length;
  }

  playFailure() {
    this.playSound("failurefull");
  }

  playEagleStrike() {
    this.playSound("eagle_strike");
  }
}

export const audioManager = new AudioManager();
