export const SKIP_COOLDOWN_DAYS = 3;
export const SKIP_COOLDOWN_MS = SKIP_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

/**
 * Checks whether a prompt/banner cooldown key stored in localStorage is still active.
 * Automatically clears expired entries so the prompt reappears after the cooldown window.
 */
export function isPromptInCooldown(key: string, nowMs: number = Date.now()): boolean {
  if (typeof window === "undefined" || !key) return false;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return false;

    const trimmed = raw.trim();
    let untilMs = NaN;

    if (trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed) as { until?: unknown };
      untilMs = Number(parsed?.until);
    } else {
      untilMs = Number(trimmed);
    }

    if (!Number.isFinite(untilMs) || untilMs <= 0) {
      window.localStorage.removeItem(key);
      return false;
    }

    if (nowMs < untilMs) {
      return true;
    }

    window.localStorage.removeItem(key);
    return false;
  } catch {
    return false;
  }
}

/**
 * Stores a localStorage cooldown timestamp `durationMs` (default 3 days) into the future.
 */
export function setPromptCooldown(
  key: string,
  durationMs: number = SKIP_COOLDOWN_MS,
  nowMs: number = Date.now()
): void {
  if (typeof window === "undefined" || !key) return;
  try {
    const safeDuration = Math.max(60_000, Number(durationMs) || SKIP_COOLDOWN_MS);
    window.localStorage.setItem(key, String(nowMs + safeDuration));
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export function clearPromptCooldown(key: string): void {
  if (typeof window === "undefined" || !key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
