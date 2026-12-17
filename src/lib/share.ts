/** Share / clipboard helpers shared by result cards, invites and duel codes. */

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
