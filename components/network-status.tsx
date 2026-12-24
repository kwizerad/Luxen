"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Wifi, WifiOff, RefreshCw } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { setOfflineState } from "@/lib/offline-status";

type ConnectionState = "online" | "offline" | "checking";

export function NetworkStatus() {
  const { t, language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";

  const [state, setState] = useState<ConnectionState>("online");
  const [wasOffline, setWasOffline] = useState(false);
  const [restoredVisible, setRestoredVisible] = useState(false);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const restoredTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failureCountRef = useRef(0);

  const checkConnection = useCallback(async (forceImmediateOfflineCheck = false) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      failureCountRef.current += 1;
      setState("offline");
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
      const res = await fetch("/api/health", {
        method: "HEAD",
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok || res.status < 500) {
        failureCountRef.current = 0;
        setState("online");
      } else {
        failureCountRef.current += 1;
        if (failureCountRef.current >= 3) {
          setState("offline");
        }
      }
    } catch (err) {
      clearTimeout(timeoutId);
      const isAbort = err instanceof Error && err.name === "AbortError";
      const browserOffline = typeof navigator !== "undefined" && navigator.onLine === false;

      if (browserOffline) {
        failureCountRef.current += 1;
        setState("offline");
        return;
      }

      if (isAbort && !forceImmediateOfflineCheck) {
        // Ignore transient dev-server route compile delays when browser reports online
        return;
      }

      failureCountRef.current += 1;
      if (forceImmediateOfflineCheck || failureCountRef.current >= 3) {
        setState("offline");
      }
    }
  }, []);

  useEffect(() => {
    void checkConnection(false);

    const handleOnline = () => {
      failureCountRef.current = 0;
      setState("checking");
      void checkConnection(false);
    };
    const handleOffline = () => {
      void checkConnection(true);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    heartbeatRef.current = setInterval(() => {
      void checkConnection(false);
    }, 30000);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (heartbeatRef.current) clearInterval(heartbeatRef.current);
      if (restoredTimerRef.current) clearTimeout(restoredTimerRef.current);
    };
  }, [checkConnection]);

  useEffect(() => {
    if (state === "offline") {
      setWasOffline(true);
      setRestoredVisible(false);
    } else if (state === "online" && wasOffline) {
      setRestoredVisible(true);
      if (restoredTimerRef.current) clearTimeout(restoredTimerRef.current);
      restoredTimerRef.current = setTimeout(() => {
        setRestoredVisible(false);
        setWasOffline(false);
      }, 3500);
    }
  }, [state, wasOffline]);

  const isOffline = state === "offline";

  useEffect(() => {
    setOfflineState(isOffline);
  }, [isOffline]);

  return (
    <>
      <AnimatePresence>
        {isOffline && (
          <motion.div
            initial={{ opacity: 0, y: -32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -32 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="fixed top-2.5 sm:top-10 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100vw-1.5rem)] max-w-md pointer-events-auto"
          >
            <div className="flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl bg-zinc-950/95 border border-amber-500/40 text-zinc-100 shadow-lg text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <WifiOff className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-amber-300 truncate">
                    {isRw
                      ? "Nta murandasi (Offline Mode)"
                      : isFr
                      ? "Mode hors ligne actif"
                      : "Offline Mode Active"}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {isRw
                      ? "Urikoresha amasomo yabitswe kuri telefoni."
                      : isFr
                      ? "Cours et panneaux en cache disponibles."
                      : "Cached courses & road signs remain available."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setState("checking");
                  void checkConnection(true);
                }}
                className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                {t("retry") !== "retry" ? t("retry") : "Retry"}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Restored notification toast */}
      <AnimatePresence>
        {restoredVisible && state === "online" && (
          <motion.div
            initial={{ opacity: 0, y: -20, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: -20, x: "-50%" }}
            transition={{ duration: 0.25 }}
            className="fixed top-4 left-1/2 z-[9999]"
          >
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-card/95 backdrop-blur-md shadow-lg px-3.5 py-2 text-xs font-semibold text-foreground">
              <Wifi className="h-4 w-4 text-emerald-500" />
              <span>{t("backOnline") || "Back Online"}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Checking indicator */}
      <AnimatePresence>
        {state === "checking" && !isOffline && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999]"
          >
            <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-card/95 backdrop-blur-md shadow-lg px-3.5 py-2 text-xs font-medium text-foreground">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-500" />
              <span>{t("checkingConnection") || "Checking connection..."}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
