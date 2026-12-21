"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { X, Download, Smartphone } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { SKIP_COOLDOWN_MS } from "@/lib/skip-cooldown";

export function PWAInstallPrompt() {
  const { t } = useLanguage();
  const { isInstallable, isInstalled, isIOS, promptInstall, dismissInstall } = usePwaInstall();
  const [isVisible, setIsVisible] = useState(false);
  const [hasEngaged, setHasEngaged] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    const markEngaged = () => setHasEngaged(true);
    window.addEventListener("pointerdown", markEngaged, { once: true, passive: true });
    window.addEventListener("keydown", markEngaged, { once: true, passive: true });
    window.addEventListener("scroll", markEngaged, { once: true, passive: true });

    return () => {
      window.removeEventListener("pointerdown", markEngaged);
      window.removeEventListener("keydown", markEngaged);
      window.removeEventListener("scroll", markEngaged);
    };
  }, []);

  useEffect(() => {
    if (!mounted || isInstalled || !hasEngaged) return;
    if (!isInstallable && !isIOS) return;

    const dismissed = localStorage.getItem("navo-pwa-dismissed");
    const dismissedTime = dismissed ? Number(dismissed) : 0;
    if (dismissed && Number.isFinite(dismissedTime) && Date.now() - dismissedTime < SKIP_COOLDOWN_MS) {
      return;
    }

    const timer = setTimeout(() => {
      setIsVisible(true);
    }, 10000);

    return () => clearTimeout(timer);
  }, [mounted, isInstalled, hasEngaged, isInstallable, isIOS]);

  const handleInstall = async () => {
    await promptInstall();
    setIsVisible(false);
  };

  const handleDismiss = () => {
    dismissInstall();
    setIsVisible(false);
  };

  if (!mounted || isInstalled || !isVisible) return null;

  return (
    <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] left-3 right-3 lg:left-auto lg:right-4 lg:w-80 lg:bottom-4 z-50 animate-in slide-in-from-bottom-4 fade-in duration-300">
      <div className="bg-card/95 backdrop-blur-md border border-border rounded-xl shadow-lg p-3.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              {isIOS ? <Smartphone className="w-4 h-4" /> : <Download className="w-4 h-4" />}
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-sm leading-tight text-foreground">
                {t("pwa.installNavoLite")}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                {isIOS ? t("pwa.iosInstallDescription") : t("pwa.installDescription")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer shrink-0"
            aria-label={t("dismissInstallPrompt")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isIOS && (
          <div className="mt-2.5">
            <Button
              type="button"
              onClick={() => void handleInstall()}
              className="w-full min-h-[44px] gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Download className="w-4 h-4" />
              {t("installApp")}
            </Button>
          </div>
        )}

        {isIOS && (
          <div className="mt-2.5 text-xs text-muted-foreground bg-muted rounded-lg px-3 py-2">
            <strong>{t("pwa.howToInstall")}</strong>
            <ol className="mt-1 ml-4 list-decimal space-y-0.5">
              <li>{t("pwa.iosStepOne")}</li>
              <li>{t("pwa.iosStepTwo")}</li>
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
