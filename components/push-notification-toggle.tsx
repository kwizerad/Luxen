"use client";

import { useCallback, useEffect, useState } from "react";
import { BellOff, BellRing, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { authFetch } from "@/lib/e2e-crypto";
import { urlBase64ToUint8Array } from "@/lib/hard-notifications";

export function PushNotificationToggle() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = useCallback(
    (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [pushConfigured, setPushConfigured] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [subCount, setSubCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    if (typeof window === "undefined") return;
    const isOk =
      "Notification" in window &&
      "serviceWorker" in navigator &&
      "PushManager" in window;
    setSupported(isOk);
    if ("Notification" in window) {
      setPermission(Notification.permission);
    }
    if (!user?.id) {
      setLoading(false);
      return;
    }
    try {
      const res = await authFetch("/api/notifications/hard-alerts", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data) {
          setPushConfigured(Boolean(data.pushConfigured));
          setVapidPublicKey(typeof data.vapidPublicKey === "string" ? data.vapidPublicKey : null);
          setSubCount(Number(data.subscriptionCount || 0));
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleEnable = async () => {
    if (!supported || !vapidPublicKey || busy) return;
    setBusy(true);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted") {
        toast.error(
          loc(
            "Utabyemeye mu mikorere ya mushakisha.",
            "Permission bloquée dans votre navigateur.",
            "Permission was blocked in your browser settings."
          )
        );
        return;
      }

      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
        }));

      const res = await authFetch("/api/notifications/push-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Could not save subscription");
      }
      setSubCount(Number(json?.subscriptionCount || 1));
      toast.success(
        loc(
          "Amamenyesha y'igikoresho yafunguwe!",
          "Notifications sur l'appareil activées !",
          "Device push notifications enabled!"
        )
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to enable push notifications.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let endpoint: string | undefined;
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const existing = await reg?.pushManager.getSubscription();
        if (existing) {
          endpoint = existing.endpoint;
          await existing.unsubscribe().catch(() => {});
        }
      }
      const res = await authFetch("/api/notifications/push-subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      const json = await res.json().catch(() => null);
      setSubCount(Number(json?.subscriptionCount || 0));
      toast.success(
        loc("Amamenyesha yafunzwe.", "Notifications désactivées.", "Device notifications disabled.")
      );
    } catch {
      toast.error(loc("Ntibyakunze gufunga.", "Erreur lors de la désactivation.", "Failed to disable alerts."));
    } finally {
      setBusy(false);
    }
  };

  const isEnabled = subCount > 0 && permission === "granted";

  return (
    <div className="rounded-2xl border border-border dark:border-zinc-800 bg-card dark:bg-zinc-900/40 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-0.5 min-w-0">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-emerald-500 shrink-0" />
          <h2 className="text-sm font-bold text-foreground dark:text-zinc-100">
            {loc("Amamenyesha y'Igikoresho", "Notifications push", "Device Push Alerts")}
          </h2>
          {isEnabled && (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              <Check className="h-2.5 w-2.5" />
              {loc("Birakora", "Actif", "On")}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground dark:text-zinc-400">
          {!supported
            ? loc(
                "Iki gikoresho ntigishyigikira amamenyesha ya mushakisha (kuri iPhone, banza wongere Navo ku rupapuro rw'ibanze).",
                "Non pris en charge sur ce navigateur (sur iPhone, ajoutez d'abord Navo à l'écran d'accueil).",
                "Not supported in this browser. On iPhone/iPad, add Navo to your Home Screen first."
              )
            : !pushConfigured
            ? loc(
                "Amamenyesha y'ikoranabuhanga ntarafungurwa n'ubuyobozi; ubutumwa bukomeye buzajya bugaragara muri Navo.",
                "Push non encore configuré par l'admin ; les alertes importantes s'afficheront dans Navo.",
                "Push keys aren't configured on the server yet. Urgent alerts will still appear inside Navo."
              )
            : permission === "denied"
            ? loc(
                "Amamenyesha yafunzwe mu mikorere ya mushakisha. Yafungure mu igenamiterere rya mushakisha.",
                "Notifications bloquées dans votre navigateur. Réactivez-les dans les paramètres.",
                "Blocked in browser settings. Re-enable notifications for this site to receive alerts."
              )
            : loc(
                "Akira iburira ry'ibizamini na Navo League n'iyo Navo yaba ifunze.",
                "Recevez les alertes d'examen et Navo League même lorsque l'application est fermée.",
                "Receive urgent exam and Navo League alerts even when Navo is closed."
              )}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : isEnabled ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDisable()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellOff className="h-3.5 w-3.5" />}
            <span>{loc("Funga", "Désactiver", "Disable")}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || !supported || !pushConfigured || permission === "denied"}
            onClick={() => void handleEnable()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
            <span>{loc("Fungura Amamenyesha", "Activer", "Enable Alerts")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
