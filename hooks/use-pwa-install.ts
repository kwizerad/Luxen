"use client";

import { useState, useEffect, useCallback } from "react";
import { SKIP_COOLDOWN_MS } from "@/lib/skip-cooldown";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

declare global {
  interface Window {
    __navoDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== "undefined" ? window.__navoDeferredInstallPrompt || null : null
  );
  const [isInstallable, setIsInstallable] = useState<boolean>(() =>
    typeof window !== "undefined" ? Boolean(window.__navoDeferredInstallPrompt) : false
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showInstallPrompt, setShowInstallPrompt] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const checkInstalled = () => {
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsInstalled(standalone);
      return standalone;
    };

    const isAppInstalled = checkInstalled();
    const isIOSDevice =
      /iPad|iPhone|iPod/.test(window.navigator.userAgent) &&
      !(window as Window & { MSStream?: unknown }).MSStream;
    setIsIOS(isIOSDevice);

    if (window.__navoDeferredInstallPrompt) {
      setDeferredPrompt(window.__navoDeferredInstallPrompt);
      setIsInstallable(true);
    }

    const checkDismissed = () => {
      const installDismissed = localStorage.getItem("navo-pwa-dismissed");
      if (!installDismissed) return false;
      const parsedTs = Number(installDismissed);
      const dismissedMs = Number.isFinite(parsedTs) && parsedTs > 0
        ? parsedTs
        : new Date(installDismissed).getTime();
      if (!Number.isFinite(dismissedMs)) return false;
      return Date.now() - dismissedMs < SKIP_COOLDOWN_MS;
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__navoDeferredInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
      setIsInstallable(true);
      if (!isAppInstalled && !checkDismissed()) {
        setShowInstallPrompt(true);
      }
    };

    const handleAppInstalled = () => {
      window.__navoDeferredInstallPrompt = null;
      setIsInstalled(true);
      setIsInstallable(false);
      setDeferredPrompt(null);
      setShowInstallPrompt(false);
      localStorage.removeItem("navo-pwa-dismissed");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const activePrompt =
      deferredPrompt || (typeof window !== "undefined" ? window.__navoDeferredInstallPrompt : null);
    if (!activePrompt) return false;

    await activePrompt.prompt();
    const choiceResult = await activePrompt.userChoice;

    if (choiceResult.outcome === "accepted") {
      setIsInstalled(true);
    }

    if (typeof window !== "undefined") {
      window.__navoDeferredInstallPrompt = null;
    }
    setDeferredPrompt(null);
    setIsInstallable(false);
    setShowInstallPrompt(false);
    return choiceResult.outcome === "accepted";
  }, [deferredPrompt]);

  const dismissInstall = useCallback(() => {
    setShowInstallPrompt(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("navo-pwa-dismissed", String(Date.now()));
    }
  }, []);

  return {
    isInstallable,
    isInstalled,
    isIOS,
    showInstallPrompt,
    promptInstall,
    dismissInstall,
  };
}
