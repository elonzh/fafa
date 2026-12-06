export const SIDEBAR_DEFAULT_WIDTH = 264;
export const SIDEBAR_MIN_WIDTH = 220;
export const SIDEBAR_MAX_WIDTH = 480;

const SIDEBAR_WIDTH_STORAGE_KEY = "fafa.web.sidebarWidth";

export function clampSidebarWidth(width: number, viewportWidth?: number): number {
  const maxByViewport =
    viewportWidth && viewportWidth > 0
      ? Math.max(SIDEBAR_MIN_WIDTH, Math.floor(viewportWidth * 0.45))
      : SIDEBAR_MAX_WIDTH;
  const effectiveMax = Math.min(SIDEBAR_MAX_WIDTH, maxByViewport);
  const rounded = Math.round(width);
  if (!Number.isFinite(rounded)) {
    return SIDEBAR_DEFAULT_WIDTH;
  }
  return Math.min(effectiveMax, Math.max(SIDEBAR_MIN_WIDTH, rounded));
}

export function loadSavedSidebarWidth(viewportWidth?: number): number {
  try {
    const raw = globalThis.localStorage?.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    if (raw) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed)) {
        return clampSidebarWidth(parsed, viewportWidth);
      }
    }
  } catch {
    // Ignore storage access failures.
  }
  return SIDEBAR_DEFAULT_WIDTH;
}

export function saveSidebarWidth(width: number): void {
  try {
    globalThis.localStorage?.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clampSidebarWidth(width)));
  } catch {
    // Ignore storage access failures.
  }
}
