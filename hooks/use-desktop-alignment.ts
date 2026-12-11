"use client";

import { useCallback, useEffect, useState } from "react";

export type DesktopIconAlignment = "left" | "center";

const STORAGE_KEY = "navo_desktop_icon_alignment_v1";
const ALIGNMENT_EVENT = "navo-desktop-alignment-changed";

function readStoredAlignment(): DesktopIconAlignment {
  if (typeof window === "undefined") return "left";
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === "center" ? "center" : "left";
  } catch {
    return "left";
  }
}

export function useDesktopIconAlignment() {
  const [alignment, setAlignmentState] = useState<DesktopIconAlignment>(() => readStoredAlignment());

  useEffect(() => {
    setAlignmentState(readStoredAlignment());

    const handleSync = () => {
      setAlignmentState(readStoredAlignment());
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setAlignmentState(readStoredAlignment());
      }
    };

    window.addEventListener(ALIGNMENT_EVENT, handleSync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(ALIGNMENT_EVENT, handleSync);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const setAlignment = useCallback((next: DesktopIconAlignment) => {
    setAlignmentState(next);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(new CustomEvent(ALIGNMENT_EVENT, { detail: next }));
    }
  }, []);

  return { alignment, setAlignment };
}
