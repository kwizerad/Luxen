"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Lightbulb, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { useThemeConfig } from "@/lib/theme-config";
import {
  getWaruzikoHeading,
  sanitizeSafeImageUrl,
  type DidYouKnowTip,
  type EmojiAnimationPreset,
} from "@/lib/navo-features";
import { spaCache } from "@/lib/spa-cache";

const TIPS_CACHE_KEY = "navo_did_you_know_tips_v1";

function AnimatedTipEmoji({
  emoji,
  preset,
}: {
  emoji: string;
  preset: EmojiAnimationPreset;
}) {
  const prefersReduced = useReducedMotion();
  const { config } = useThemeConfig();

  if (!emoji) return null;
  if (prefersReduced || config.backgroundEnabled === false || preset === "none") {
    return <span className="text-2xl sm:text-3xl leading-none select-none">{emoji}</span>;
  }

  const animateProps =
    preset === "bounce"
      ? { y: [0, -6, 0] }
      : preset === "pulse"
      ? { scale: [1, 1.15, 1] }
      : preset === "wiggle"
      ? { rotate: [0, -10, 10, -5, 5, 0] }
      : { y: [0, -4, 0], rotate: [0, 3, -3, 0] };

  return (
    <motion.span
      aria-hidden="true"
      className="inline-block text-2xl sm:text-3xl leading-none select-none"
      animate={animateProps}
      transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
    >
      {emoji}
    </motion.span>
  );
}

export function DidYouKnowWidget() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const [tips, setTips] = useState<DidYouKnowTip[]>(
    () => spaCache.get<DidYouKnowTip[]>(TIPS_CACHE_KEY) || []
  );
  const [loaded, setLoaded] = useState<boolean>(
    () => spaCache.get<DidYouKnowTip[]>(TIPS_CACHE_KEY) !== null
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [widgetClosed, setWidgetClosed] = useState(false);
  const [popoutOpen, setPopoutOpen] = useState(false);
  const [gifLoadFailed, setGifLoadFailed] = useState(false);

  const lastFetchedAtRef = useRef<number>(0);

  const userScope = user?.id || "guest";
  const widgetDismissKey = `navo_waruziko_widget_closed_${userScope}`;
  const popoutSeenKey = `navo_waruziko_popout_seen_${userScope}`;

  const fetchActiveTips = useCallback(
    async (isInitial: boolean) => {
      try {
        if (isInitial && !spaCache.isStale(TIPS_CACHE_KEY, 60_000)) {
          const cached = spaCache.get<DidYouKnowTip[]>(TIPS_CACHE_KEY);
          if (cached) {
            setTips(cached);
            setLoaded(true);
            return;
          }
        }
        lastFetchedAtRef.current = Date.now();
        const res = await fetch("/api/did-you-know", { cache: "no-store" });
        const data = await res.json();
        const list = Array.isArray(data?.tips) ? (data.tips as DidYouKnowTip[]) : [];
        spaCache.set(TIPS_CACHE_KEY, list);
        setTips(list);
        setLoaded(true);

        if (isInitial && list.length > 0) {
          try {
            const alreadySeen = sessionStorage.getItem(popoutSeenKey) === "1";
            const widgetWasClosed = sessionStorage.getItem(widgetDismissKey) === "1";
            if (!alreadySeen && !widgetWasClosed) {
              setPopoutOpen(true);
            }
          } catch {
            setPopoutOpen(true);
          }
        }
      } catch {
        setLoaded(true);
      }
    },
    [popoutSeenKey, widgetDismissKey]
  );

  useEffect(() => {
    try {
      if (sessionStorage.getItem(widgetDismissKey) === "1") {
        setWidgetClosed(true);
      } else {
        setWidgetClosed(false);
      }
    } catch {
      // ignore storage errors
    }

    void fetchActiveTips(true);

    const handleRefreshIfStale = () => {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastFetchedAtRef.current > 30_000) {
        void fetchActiveTips(false);
      }
    };

    window.addEventListener("focus", handleRefreshIfStale);
    document.addEventListener("visibilitychange", handleRefreshIfStale);
    return () => {
      window.removeEventListener("focus", handleRefreshIfStale);
      document.removeEventListener("visibilitychange", handleRefreshIfStale);
    };
  }, [fetchActiveTips, widgetDismissKey]);

  // Gently rotate automatically if Admin published multiple tips (view-only, no controls)
  useEffect(() => {
    if (tips.length <= 1) return;
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % tips.length);
    }, 9000);
    return () => clearInterval(interval);
  }, [tips.length]);

  const currentTip = useMemo(() => {
    if (tips.length === 0) return null;
    return tips[activeIndex % tips.length];
  }, [tips, activeIndex]);

  const safeGifUrl = useMemo(
    () => sanitizeSafeImageUrl(currentTip?.gif_url),
    [currentTip?.gif_url]
  );

  useEffect(() => {
    setGifLoadFailed(false);
  }, [currentTip?.id, safeGifUrl]);

  const heading = getWaruzikoHeading(language);

  const handleCloseWidget = () => {
    setWidgetClosed(true);
    setPopoutOpen(false);
    try {
      sessionStorage.setItem(widgetDismissKey, "1");
      sessionStorage.setItem(popoutSeenKey, "1");
    } catch {
      // ignore
    }
  };

  const handleClosePopout = () => {
    setPopoutOpen(false);
    try {
      sessionStorage.setItem(popoutSeenKey, "1");
    } catch {
      // ignore
    }
  };

  if (!loaded || !currentTip) {
    return null;
  }

  const showGif = Boolean(safeGifUrl && !gifLoadFailed);
  const hasAssets = Boolean(currentTip.emoji || showGif);

  return (
    <>
      {/* Under-Apps Desktop Widget (Solid, View + Top-Right X Close Only) */}
      {!widgetClosed && (
        <motion.section
          aria-label={heading}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="relative w-full rounded-2xl bg-white dark:bg-[#111318] border border-zinc-200 dark:border-zinc-800 shadow-lg p-4 sm:p-5 text-zinc-900 dark:text-zinc-100"
        >
          <button
            type="button"
            onClick={handleCloseWidget}
            aria-label="Close"
            className="absolute top-3 right-3 h-8 w-8 rounded-lg flex items-center justify-center bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="pr-10 flex items-center gap-2 mb-2.5">
            <span className="h-7 w-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Lightbulb className="h-4 w-4" />
            </span>
            <h3 className="text-sm sm:text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {heading}
            </h3>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={currentTip.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col min-[400px]:flex-row items-start min-[400px]:items-center gap-3 sm:gap-3.5"
            >
              {hasAssets && (
                <div className="flex items-center gap-2.5 shrink-0">
                  {currentTip.emoji && (
                    <div className="h-12 w-12 rounded-xl bg-zinc-100 dark:bg-[#181B22] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                      <AnimatedTipEmoji
                        emoji={currentTip.emoji}
                        preset={currentTip.emoji_animation || "float"}
                      />
                    </div>
                  )}
                  {showGif && (
                    <div className="rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#181B22] shrink-0 p-0.5">
                      <img
                        src={safeGifUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() => setGifLoadFailed(true)}
                        className="h-14 sm:h-16 w-auto max-w-[110px] sm:max-w-[150px] object-contain block rounded-lg"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1">
                {currentTip.title && (
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                    {currentTip.title}
                  </p>
                )}
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed break-words">
                  {currentTip.message}
                </p>
              </div>
            </motion.div>
          </AnimatePresence>
        </motion.section>
      )}

      {/* Login Popout Card (Solid, View + Top-Right X Close Only) */}
      <AnimatePresence>
        {popoutOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/55"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={heading}
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.2 }}
              className="relative w-full max-w-md rounded-2xl bg-white dark:bg-[#111318] border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 sm:p-6 text-zinc-900 dark:text-zinc-100"
            >
              <button
                type="button"
                onClick={handleClosePopout}
                aria-label="Close"
                className="absolute top-3.5 right-3.5 h-9 w-9 rounded-lg flex items-center justify-center bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="pr-10 flex items-center gap-2.5 mb-4">
                <span className="h-8 w-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <Lightbulb className="h-4 w-4" />
                </span>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {heading}
                </h2>
              </div>

              <div className="space-y-3.5">
                {showGif && (
                  <div className="w-full rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#181B22] flex items-center justify-center p-1">
                    <img
                      src={safeGifUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setGifLoadFailed(true)}
                      className="w-full max-h-52 object-contain block rounded-lg"
                    />
                  </div>
                )}

                <div className="flex items-start gap-3">
                  {currentTip.emoji && (
                    <div className="h-12 w-12 rounded-xl bg-zinc-100 dark:bg-[#181B22] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                      <AnimatedTipEmoji
                        emoji={currentTip.emoji}
                        preset={currentTip.emoji_animation || "float"}
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    {currentTip.title && (
                      <p className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                        {currentTip.title}
                      </p>
                    )}
                    <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed break-words">
                      {currentTip.message}
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
