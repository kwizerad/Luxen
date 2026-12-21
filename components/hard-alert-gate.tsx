"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  Info,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { authFetch } from "@/lib/e2e-crypto";
import { formatKigaliDateTime } from "@/lib/navo-league";
import {
  sanitizeActionUrl,
  urlBase64ToUint8Array,
  type HardAlertRecord,
} from "@/lib/hard-notifications";

function playAlertChime(severity: HardAlertRecord["severity"]) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = severity === "critical" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(severity === "critical" ? 660 : 520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      severity === "critical" ? 440 : 620,
      ctx.currentTime + 0.22
    );
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay restrictions silently
  }
}

export function HardAlertGate() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = useCallback(
    (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const [alerts, setAlerts] = useState<HardAlertRecord[]>([]);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [subCount, setSubCount] = useState(0);
  const [acknowledging, setAcknowledging] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const chimedIdsRef = useRef<Set<string>>(new Set());

  const fetchAlerts = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await authFetch("/api/notifications/hard-alerts", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data) return;
      const nextAlerts: HardAlertRecord[] = Array.isArray(data.alerts) ? data.alerts : [];
      setAlerts(nextAlerts);
      setPushConfigured(Boolean(data.pushConfigured));
      setVapidPublicKey(typeof data.vapidPublicKey === "string" ? data.vapidPublicKey : null);
      setSubCount(Number(data.subscriptionCount || 0));
    } catch {
      // Non-critical polling error
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) {
      setAlerts([]);
      return;
    }
    void fetchAlerts();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchAlerts();
      }
    }, 90_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void fetchAlerts();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchAlerts, user?.id]);

  const activeAlert = alerts[0] || null;

  useEffect(() => {
    if (!activeAlert) return;
    if (chimedIdsRef.current.has(activeAlert.id)) return;
    chimedIdsRef.current.add(activeAlert.id);
    if (activeAlert.playSound) {
      playAlertChime(activeAlert.severity);
      try {
        navigator.vibrate?.(activeAlert.severity === "critical" ? [200, 100, 200] : [140]);
      } catch {
        // ignore unsupported vibrate API
      }
    }
  }, [activeAlert]);

  const handleAcknowledge = async () => {
    if (!activeAlert || acknowledging) return;
    setAcknowledging(true);
    try {
      const res = await authFetch("/api/notifications/hard-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId: activeAlert.id }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || "Failed to acknowledge alert");
      }
      setAlerts((prev) => prev.filter((a) => a.id !== activeAlert.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save acknowledgment.");
    } finally {
      setAcknowledging(false);
    }
  };

  const handleQuickEnablePush = async () => {
    if (!vapidPublicKey || enablingPush) return;
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      toast.error(loc("Iki gikoresho ntigishyigikira amamenyesha.", "Appareil non pris en charge.", "This browser does not support push alerts."));
      return;
    }
    setEnablingPush(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error(
          loc(
            "Utabyemeye mu mikorere ya mushakisha.",
            "Permission refusée dans votre navigateur.",
            "Notification permission was blocked."
          )
        );
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
      const res = await authFetch("/api/notifications/push-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      });
      if (!res.ok) throw new Error("Failed to register device alerts");
      setSubCount((c) => Math.max(1, c));
      toast.success(
        loc("Amamenyesha y'igikoresho yafunguwe!", "Alertes activées !", "Device push alerts enabled!")
      );
    } catch {
      toast.error(loc("Ntibyakunze gufungura amamenyesha.", "Échec d'activation.", "Could not enable push alerts."));
    } finally {
      setEnablingPush(false);
    }
  };

  if (!activeAlert) return null;

  const safeUrl = sanitizeActionUrl(activeAlert.actionUrl);
  const isCritical = activeAlert.severity === "critical";
  const isWarning = activeAlert.severity === "warning";

  const borderClass = isCritical
    ? "border-rose-500/70"
    : isWarning
    ? "border-amber-500/70"
    : "border-emerald-500/60";
  const headerBgClass = isCritical
    ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
    : isWarning
    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  const buttonClass = isCritical
    ? "bg-rose-600 hover:bg-rose-700 text-white"
    : isWarning
    ? "bg-amber-600 hover:bg-amber-700 text-white"
    : "bg-emerald-600 hover:bg-emerald-700 text-white";

  const Icon = isCritical ? ShieldAlert : isWarning ? AlertTriangle : Info;
  const canPromptPush =
    pushConfigured &&
    Boolean(vapidPublicKey) &&
    subCount === 0 &&
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission !== "denied";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="hard-alert-title"
      aria-describedby="hard-alert-message"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
    >
      <div
        className={`w-full max-w-lg rounded-2xl border-2 ${borderClass} bg-card dark:bg-zinc-950 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200`}
      >
        <div className={`px-5 py-4 flex items-center justify-between gap-3 ${headerBgClass}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon className="h-5 w-5 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wider truncate">
              {isCritical
                ? loc("Itangazo Rikomeye", "Alerte critique", "Critical Alert")
                : isWarning
                ? loc("Iburira Ry'Ingenzi", "Avertissement important", "Important Warning")
                : loc("Itangazo Rya Navo", "Avis important", "Important Notice")}
            </span>
          </div>
          {alerts.length > 1 && (
            <span className="text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded-md bg-black/10 dark:bg-white/10 shrink-0">
              1 / {alerts.length}
            </span>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="space-y-2">
            <h2
              id="hard-alert-title"
              className="text-lg sm:text-xl font-bold text-foreground leading-snug"
            >
              {activeAlert.title}
            </h2>
            <p
              id="hard-alert-message"
              className="text-sm text-foreground/90 whitespace-pre-line leading-relaxed max-h-60 overflow-y-auto pr-1"
            >
              {activeAlert.message}
            </p>
            <p className="text-[11px] font-mono text-muted-foreground tabular-nums pt-1">
              {formatKigaliDateTime(activeAlert.createdAt, true)}
            </p>
          </div>

          {canPromptPush && (
            <button
              type="button"
              disabled={enablingPush}
              onClick={() => void handleQuickEnablePush()}
              className="w-full rounded-xl border border-border bg-muted/50 hover:bg-muted px-3.5 py-2.5 text-xs font-medium text-foreground flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <BellRing className="h-4 w-4 text-emerald-500 shrink-0" />
                <span className="truncate">
                  {loc(
                    "Fungura amamenyesha ku gikoresho cyawe",
                    "Activer les notifications sur cet appareil",
                    "Enable lock-screen alerts on this device"
                  )}
                </span>
              </span>
              {enablingPush ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">
                  {loc("Fungura", "Activer", "Enable")}
                </span>
              )}
            </button>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-border">
            {safeUrl && (
              <a
                href={safeUrl}
                onClick={() => void handleAcknowledge()}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>{activeAlert.actionLabel || loc("Reba", "Ouvrir", "Open")}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              disabled={acknowledging}
              onClick={() => void handleAcknowledge()}
              className={`min-h-[42px] px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${buttonClass}`}
            >
              {acknowledging ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>
                {loc("Nabyumvise", "J'ai compris", "I Understand")}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
