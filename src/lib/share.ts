/** Share / clipboard helpers shared by result cards, invites and duel codes. */

import { toBlob } from "html-to-image";

/** Base URL of the deployed app (pathname keeps the GitHub Pages subpath). */
export const appUrl = (): string =>
  typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}`;

/**
 * Copy text to the clipboard. The async Clipboard API can reject inside
 * previews / iframes (no clipboard-write permission or no focus), so fall
 * back to the legacy hidden-textarea + execCommand path.
 */
export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/**
 * Share via the native share sheet when the browser has one (mobile), else
 * copy the text + link to the clipboard.
 */
export const shareOrCopy = async (options: {
  title?: string;
  text: string;
  url?: string;
}): Promise<ShareOutcome> => {
  const { title, text, url } = options;
  const full = url ? `${text} ${url}` : text;

  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share({ title, text, url });
      return "shared";
    }
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "AbortError") return "cancelled";
    // Fall through to clipboard copy when the share sheet fails.
  }

  const ok = await copyTextToClipboard(full);
  return ok ? "copied" : "failed";
};

export type ScreenshotShareOutcome = "shared" | "downloaded" | "cancelled" | "failed";

/**
 * Turns a DOM node (the result screen) into a PNG and shares it through the
 * native share sheet when file sharing is available (phones), otherwise saves
 * it as a download on desktop.
 */
export const shareNodeScreenshot = async (
  node: HTMLElement | null,
  options: {
    fileName: string;
    title?: string;
    text?: string;
  }
): Promise<ScreenshotShareOutcome> => {
  if (!node) return "failed";

  let blob: Blob | null = null;
  try {
    blob = await toBlob(node, {
      cacheBust: true,
      backgroundColor: "#0a0c0c",
      pixelRatio: Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1),
      style: {
        padding: "20px",
        boxSizing: "border-box",
      },
    });
  } catch (err) {
    console.debug("Result screenshot failed:", err);
    blob = null;
  }
  if (!blob) return "failed";

  const { fileName, title, text } = options;
  const file = new File([blob], fileName, { type: "image/png" });

  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({ files: [file], title, text });
      return "shared";
    }
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "AbortError") return "cancelled";
    // Fall through to downloading the PNG below.
  }

  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return "downloaded";
  } catch (err) {
    console.debug("Result screenshot download failed:", err);
    return "failed";
  }
};

export type ResultShareOutcome = "shared" | "downloaded" | "copied" | "cancelled" | "failed";

/**
 * Share the result screen as a screenshot; if the screenshot cannot be made
 * (or file sharing is unsupported and download fails) fall back to the old
 * text + link share/copy behaviour.
 */
export const shareResultScreenshot = async (options: {
  node: HTMLElement | null;
  fileName: string;
  title?: string;
  text: string;
  url?: string;
}): Promise<ResultShareOutcome> => {
  const shot = await shareNodeScreenshot(options.node, {
    fileName: options.fileName,
    title: options.title,
    text: options.text,
  });
  if (shot !== "failed") return shot;
  return shareOrCopy({ title: options.title, text: options.text, url: options.url });
};
