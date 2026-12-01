/**
 * Embed mode: the ShotNode Android app opens web pages in a WebView whose user
 * agent ends with `ShotNodeApp/<version>` and whose URLs carry `embed=1`.
 *
 * Pure functions live at the top (no DOM, no globals) so they run under
 * `node --test`. The browser wrappers below guard every global for SSR/prerender.
 *
 * The inline boot script in index.html repeats the same rules so the first paint
 * is already chrome-less. Keep `embed.test.ts` (which runs that script) in sync.
 */

export const EMBED_PARAM = "embed";
export const EMBED_UA_TOKEN = "ShotNodeApp";
export const EMBED_STORAGE_KEY = "shotnode_embed";
export const EMBED_DATASET_ATTR = "embed";

/** True when this request itself marks an in-app WebView (URL flag or user agent). */
export function isEmbedRequest(search: string, userAgent: string): boolean {
  return new URLSearchParams(search).get(EMBED_PARAM) === "1" || userAgent.includes(EMBED_UA_TOKEN);
}

/**
 * Decide embed mode for one page view. Once a request is embedded, the session
 * stays embedded: `persist` tells the caller to store the flag so internal
 * navigation (which drops `?embed=1`) keeps the chrome-less layout.
 */
export function resolveEmbed(input: {
  search: string;
  userAgent: string;
  stored: string | null;
}): { embedded: boolean; persist: boolean } {
  if (isEmbedRequest(input.search, input.userAgent)) return { embedded: true, persist: true };
  return { embedded: input.stored === "1", persist: false };
}

function readStored(): string | null {
  try {
    return window.sessionStorage.getItem(EMBED_STORAGE_KEY);
  } catch {
    // Private mode, blocked storage, or sandboxed frame.
    return null;
  }
}

function writeStored(): void {
  try {
    window.sessionStorage.setItem(EMBED_STORAGE_KEY, "1");
  } catch {
    // Persistence is best effort; the URL or user agent still marks the page.
  }
}

/** Browser check. Returns false during SSR or prerender. */
export function isEmbedded(): boolean {
  if (typeof window === "undefined") return false;
  const stored = readStored();
  const { embedded, persist } = resolveEmbed({
    search: window.location.search,
    userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent || "",
    stored,
  });
  if (persist && stored !== "1") writeStored();
  return embedded;
}

/** Sets `<html data-embed="1">` when embedded. The boot script normally does this first. */
export function applyEmbedMarker(): boolean {
  const embedded = isEmbedded();
  if (embedded && typeof document !== "undefined") {
    document.documentElement.dataset[EMBED_DATASET_ATTR] = "1";
  }
  return embedded;
}
