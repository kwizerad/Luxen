"use client";

const preloadedViews = new Map<string, Promise<unknown>>();

const VIEW_IMPORTERS: Record<string, () => Promise<unknown>> = {
  course: () => import("@/components/spa-views/course-view"),
  signs: () => import("@/components/spa-views/course-view"),
  "traffic-rules": () => import("@/components/spa-views/course-view"),
  terminal: () => import("@/components/spa-views/course-view"),
  services: () => import("@/components/spa-views/services-view"),
  results: () => import("@/components/spa-views/exam-history-view"),
  phone: () => import("@/components/spa-views/phone-view"),
  "navo-league": () => import("@/components/spa-views/navo-league-view"),
  rota: () => import("@/components/spa-views/rota-view"),
  agora: () => import("@/components/spa-views/classmates-view"),
  classmates: () => import("@/components/spa-views/classmates-view"),
  settings: () => import("@/components/spa-views/settings-view"),
};

/**
 * Deduplicated dynamic import preloader for individual OS app chunks.
 * Safe to call on pointer hover, focus, or touchStart for instant app launches.
 */
export function preloadOSViewChunk(view: string): Promise<unknown> | null {
  const normalized =
    view === "agora"
      ? "classmates"
      : view === "signs" || view === "traffic-rules" || view === "terminal"
      ? "course"
      : view;

  const existing = preloadedViews.get(normalized);
  if (existing) return existing;

  const importer = VIEW_IMPORTERS[normalized];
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
