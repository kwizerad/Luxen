"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import { isPromptInCooldown, setPromptCooldown } from "@/lib/skip-cooldown";

const TIPS_CACHE_KEY = "navo_did_you_know_tips_v1";

function AnimatedTipEmoji({
  emoji,
  preset,
  compact = false,
}: {
  emoji: string;
  preset: EmojiAnimationPreset;
  compact?: boolean;
}) {
  const prefersReduced = useReducedMotion();
  const { config } = useThemeConfig();
  const sizeClass = compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl";

  if (!emoji) return null;
  if (prefersReduced || config.backgroundEnabled === false || preset === "none") {
    return <span className={`${sizeClass} leading-none select-none`}>{emoji}</span>;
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
      className={`inline-block ${sizeClass} leading-none select-none`}
      animate={animateProps}
      transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
    >
      {emoji}
    </motion.span>
  );
}

export function useDidYouKnowState() {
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
  const [dismissedTipIds, setDismissedTipIds] = useState<string[]>([]);
  const [popoutOpen, setPopoutOpen] = useState(false);

  const lastFetchedAtRef = useRef<number>(0);

  const userScope = user?.id || "guest";
  const widgetDismissKey = `navo_waruziko_widget_cooldown_${userScope}`;
  const popoutSeenKey = `navo_waruziko_popout_cooldown_${userScope}`;
  const tipCooldownKey = useCallback(
    (tipId: string) => `navo_waruziko_tip_cooldown_${userScope}_${tipId}`,
    [userScope]
  );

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

        const activeTips = list.filter((t) => !isPromptInCooldown(tipCooldownKey(t.id)));
        if (isInitial && activeTips.length > 0) {
          try {
            const popoutInCooldown = isPromptInCooldown(popoutSeenKey);
            const widgetInCooldown = isPromptInCooldown(widgetDismissKey);
            if (!popoutInCooldown && !widgetInCooldown) {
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
    [popoutSeenKey, tipCooldownKey, widgetDismissKey]
  );

  useEffect(() => {
    try {
      setWidgetClosed(isPromptInCooldown(widgetDismissKey));
      const cached = spaCache.get<DidYouKnowTip[]>(TIPS_CACHE_KEY);
      if (cached) {
        setDismissedTipIds(
          cached.filter((t) => isPromptInCooldown(tipCooldownKey(t.id))).map((t) => t.id)
        );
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
  }, [fetchActiveTips, tipCooldownKey, widgetDismissKey]);

  const visibleTips = useMemo(
    () =>
      widgetClosed
        ? []
        : tips.filter(
            (t) => !dismissedTipIds.includes(t.id) && !isPromptInCooldown(tipCooldownKey(t.id))
          ),
    [tips, widgetClosed, dismissedTipIds, tipCooldownKey]
  );

  useEffect(() => {
    if (visibleTips.length <= 1) return;
    const interval = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % visibleTips.length);
    }, 9000);
    return () => clearInterval(interval);
  }, [visibleTips.length]);

  const currentTip = useMemo(() => {
    if (visibleTips.length === 0) return null;
    return visibleTips[activeIndex % visibleTips.length];
  }, [visibleTips, activeIndex]);

  const heading = getWaruzikoHeading(language);

  const closeWidget = useCallback(() => {
    setWidgetClosed(true);
    setPopoutOpen(false);
    setPromptCooldown(widgetDismissKey);
    setPromptCooldown(popoutSeenKey);
  }, [widgetDismissKey, popoutSeenKey]);

  const dismissTip = useCallback(
    (tipId: string) => {
      setPromptCooldown(tipCooldownKey(tipId));
      setDismissedTipIds((prev) => {
        const next = prev.includes(tipId) ? prev : [...prev, tipId];
        const remaining = tips.filter(
          (t) => !next.includes(t.id) && !isPromptInCooldown(tipCooldownKey(t.id))
        );
        if (remaining.length === 0) {
          setWidgetClosed(true);
          setPromptCooldown(widgetDismissKey);
          setPromptCooldown(popoutSeenKey);
        }
        return next;
      });
    },
    [tips, tipCooldownKey, widgetDismissKey, popoutSeenKey]
  );

  const closePopout = useCallback(() => {
    setPopoutOpen(false);
    setPromptCooldown(popoutSeenKey);
  }, [popoutSeenKey]);

  return {
    loaded,
    tips: visibleTips,
    currentTip,
    widgetClosed,
    popoutOpen,
    heading,
    closeWidget,
    dismissTip,
    closePopout,
  };
}

export function DidYouKnowCard({
  tip,
  heading,
  onClose,
  compact = false,
  isQueuedBehind = false,
  queueControls,
}: {
  tip: DidYouKnowTip;
  heading: string;
  onClose: () => void;
  compact?: boolean;
  isQueuedBehind?: boolean;
  queueControls?: ReactNode;
}) {
  const [gifLoadFailed, setGifLoadFailed] = useState(false);
  const safeGifUrl = useMemo(() => sanitizeSafeImageUrl(tip.gif_url), [tip.gif_url]);

  useEffect(() => {
    setGifLoadFailed(false);
  }, [tip.id, safeGifUrl]);

  const showGif = Boolean(safeGifUrl && !gifLoadFailed);
  const hasAssets = Boolean(tip.emoji || showGif);

  return (
    <section
      aria-label={heading}
      className={`relative w-full rounded-2xl bg-card/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-zinc-200/85 dark:border-zinc-800 shadow-lg text-zinc-900 dark:text-zinc-100 ${
        compact ? "p-3 sm:p-3.5" : "p-4 sm:p-5"
      }`}
    >
      <div className={`flex items-center justify-between gap-2 ${compact ? "mb-1.5" : "mb-2.5"}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`${
              compact ? "h-6 w-6 rounded-lg" : "h-7 w-7 rounded-lg"
            } bg-amber-500 text-white flex items-center justify-center shrink-0`}
          >
            <Lightbulb className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
          </span>
          <h3 className="text-xs sm:text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-50 truncate">
            {heading}
          </h3>
        </div>

        <div className={`flex items-center gap-1 shrink-0 ${isQueuedBehind ? "pointer-events-none" : ""}`}>
          {queueControls}
          <button
            type="button"
            onClick={onClose}
            tabIndex={isQueuedBehind ? -1 : undefined}
            aria-label="Close"
            className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-start sm:items-center gap-2.5 sm:gap-3">
        {hasAssets && (
          <div className="flex items-center gap-2 shrink-0">
            {tip.emoji && (
              <div
                className={`${
                  compact ? "h-10 w-10" : "h-12 w-12"
                } rounded-xl bg-zinc-100 dark:bg-[#181B22] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0`}
              >
                <AnimatedTipEmoji
                  emoji={tip.emoji}
                  preset={tip.emoji_animation || "float"}
                  compact={compact}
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
                  className={`${
                    compact ? "h-10 sm:h-12 max-w-[84px]" : "h-14 sm:h-16 max-w-[110px] sm:max-w-[150px]"
                  } w-auto object-contain block rounded-lg`}
                />
              </div>
            )}
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-0.5">
          {tip.title && (
            <p className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-snug truncate">
              {tip.title}
            </p>
          )}
          <p
            className={`text-xs text-zinc-600 dark:text-zinc-300 leading-snug break-words ${
              compact ? "line-clamp-2" : "sm:text-sm leading-relaxed"
            }`}
          >
            {tip.message}
          </p>
        </div>
      </div>
    </section>
  );
}

export function DidYouKnowPopoutModal({
  open,
  tip,
  heading,
  onClose,
}: {
  open: boolean;
  tip: DidYouKnowTip | null;
  heading: string;
  onClose: () => void;
}) {
  const [gifLoadFailed, setGifLoadFailed] = useState(false);
  const safeGifUrl = useMemo(() => sanitizeSafeImageUrl(tip?.gif_url), [tip?.gif_url]);

  useEffect(() => {
    setGifLoadFailed(false);
  }, [tip?.id, safeGifUrl]);

  if (!tip) return null;
  const showGif = Boolean(safeGifUrl && !gifLoadFailed);

  return (
    <AnimatePresence>
      {open && (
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
              onClick={onClose}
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
                {tip.emoji && (
                  <div className="h-12 w-12 rounded-xl bg-zinc-100 dark:bg-[#181B22] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                    <AnimatedTipEmoji
                      emoji={tip.emoji}
                      preset={tip.emoji_animation || "float"}
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  {tip.title && (
                    <p className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                      {tip.title}
                    </p>
                  )}
                  <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed break-words">
                    {tip.message}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function DidYouKnowWidget() {
  const {
    loaded,
    currentTip,
    widgetClosed,
    popoutOpen,
    heading,
    closeWidget,
    closePopout,
  } = useDidYouKnowState();

  if (!loaded || !currentTip) {
    return null;
  }

  return (
    <>
      {!widgetClosed && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          <DidYouKnowCard tip={currentTip} heading={heading} onClose={closeWidget} />
        </motion.div>
      )}

      <DidYouKnowPopoutModal
        open={popoutOpen}
        tip={currentTip}
        heading={heading}
        onClose={closePopout}
      />
    </>
  );
}
