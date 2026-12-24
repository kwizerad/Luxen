"use client";

const preloadedViews = new Map<string, Promise<unknown>>();
let registeredImporters: Record<string, () => Promise<unknown>> = {};

export function registerOSViewPreloaders(
  importers: Record<string, () => Promise<unknown>>
): void {
  registeredImporters = { ...registeredImporters, ...importers };
}

/**
 * Deduplicated dynamic import preloader for individual OS app chunks.
 * Safe to call on pointer hover, focus, or touchStart for instant app launches.
 */
export function preloadOSViewChunk(view: string): Promise<unknown> | null {
  if (typeof window === "undefined" || process.env.NODE_ENV !== "production") {
    return null;
  }
  const normalized =
    view === "agora"
      ? "classmates"
      : view === "signs" || view === "traffic-rules" || view === "terminal"
      ? "course"
      : view;

  const existing = preloadedViews.get(normalized);
  if (existing) return existing;

  const importer = registeredImporters[normalized];
  if (!importer) return null;

  const p = importer().catch(() => {
    preloadedViews.delete(normalized);
  });
  preloadedViews.set(normalized, p);
  return p;
}

let allPreloadedPromise: Promise<void> | null = null;

/**
 * Quietly warms all core OS app chunks during browser idle time
 * without blocking initial Desktop paint or interaction.
 */
export function preloadOSAppModules(): Promise<void> {
  if (typeof window === "undefined" || process.env.NODE_ENV !== "production") {
    return Promise.resolve();
  }
  if (!allPreloadedPromise) {
    allPreloadedPromise = Promise.allSettled([
      preloadOSViewChunk("course"),
      preloadOSViewChunk("services"),
      preloadOSViewChunk("results"),
      preloadOSViewChunk("phone"),
      preloadOSViewChunk("navo-league"),
      preloadOSViewChunk("rota"),
      preloadOSViewChunk("classmates"),
      preloadOSViewChunk("settings"),
    ]).then(() => {});
  }
  return allPreloadedPromise;
}
