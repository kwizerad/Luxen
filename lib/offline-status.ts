"use client";

import { useEffect, useState } from "react";

const OFFLINE_EVENT = "navo-offline-state-changed";
let syncedOfflineState: boolean | null = null;

export function getIsOfflineNow(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (syncedOfflineState !== null) {
    return syncedOfflineState;
  }
  return false;
}

export function setOfflineState(offline: boolean): void {
  const next = Boolean(offline);
  const changed = syncedOfflineState !== next;
  syncedOfflineState = next;
  if (typeof window !== "undefined" && changed) {
    try {
      window.dispatchEvent(new CustomEvent(OFFLINE_EVENT, { detail: { offline: next } }));
    } catch {}
  }
}

export function useIsOffline(): boolean {
  const [isOffline, setIsOffline] = useState<boolean>(false);

  useEffect(() => {
    const update = () => {
      setIsOffline(getIsOfflineNow());
    };

    update();

    const handleCustom = (ev: Event) => {
      const custom = ev as CustomEvent<{ offline?: boolean }>;
      if (typeof custom.detail?.offline === "boolean") {
        setIsOffline(custom.detail.offline || (typeof navigator !== "undefined" && navigator.onLine === false));
      } else {
        update();
      }
    };

    window.addEventListener(OFFLINE_EVENT, handleCustom);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);

    return () => {
      window.removeEventListener(OFFLINE_EVENT, handleCustom);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return isOffline;
}
