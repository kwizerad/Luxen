"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { getIsOfflineNow } from "@/lib/offline-status";
import { syncOfflineVaultInBackground } from "@/lib/offline-vault";

export function ServiceWorkerRegistration() {
  const { user } = useAuth();
  const { language } = useLanguage();

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });

        if (registration.waiting) {
          registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }

        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (newWorker) {
            newWorker.addEventListener("statechange", () => {
              if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                newWorker.postMessage({ type: "SKIP_WAITING" });
              }
            });
          }
        });

        let refreshing = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (!refreshing) {
            refreshing = true;
            window.location.reload();
          }
        });
      } catch {
        // Silent fail — SW registration is a progressive enhancement
      }
    };

    if (process.env.NODE_ENV === "production") {
      register();
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
        .catch(() => {});
    }
  }, []);

  // Silent background caching & per-user viewed vault backfill when online
  useEffect(() => {
    if (typeof window === "undefined" || !user?.id) return;

    let cancelled = false;
    let idleId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const triggerSync = (force = false) => {
      if (cancelled || getIsOfflineNow()) return;
      void syncOfflineVaultInBackground(user.id, language, { force });
    };

    const scheduleIdleSync = () => {
      if (getIsOfflineNow()) return;
      const win = window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === "function") {
        idleId = win.requestIdleCallback(() => triggerSync(false), { timeout: 5000 });
      } else {
        timeoutId = setTimeout(() => triggerSync(false), 2500);
      }
    };

    scheduleIdleSync();

    const onOnline = () => {
      triggerSync(false);
    };
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      const win = window as unknown as {
        cancelIdleCallback?: (id: number) => void;
      };
      if (idleId !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    };
  }, [user?.id, language]);

  return null;
}
