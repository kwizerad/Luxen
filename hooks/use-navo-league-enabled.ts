"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/e2e-crypto";

const STORAGE_KEY = "navo_league_student_enabled_v1";

export interface NavoLeagueStudentStatus {
  enabled: boolean;
  loaded: boolean;
  readinessPercent: number;
  isReady: boolean;
  adminUnlocked: boolean;
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  scheduledAt: string | null;
  seasonName: string;
}

const DEFAULT_STATUS: NavoLeagueStudentStatus = {
  enabled: false,
  loaded: false,
  readinessPercent: 0,
  isReady: false,
  adminUnlocked: false,
  coursesPassed: 0,
  requiredCourses: 6,
  studyDays: 0,
  requiredDays: 6,
  scheduledAt: null,
  seasonName: "Navo League",
};

export function useNavoLeagueStudentStatus(userId?: string | null) {
  const [settledForKey, setSettledForKey] = useState<string | null>(null);
  const [status, setStatus] = useState<NavoLeagueStudentStatus>(() => {
    if (typeof window === "undefined") return DEFAULT_STATUS;
    try {
      const cached = sessionStorage.getItem(STORAGE_KEY);
      if (cached === "true") {
        return { ...DEFAULT_STATUS, enabled: true };
      }
      if (cached === "false") {
        return { ...DEFAULT_STATUS, enabled: false };
      }
    } catch {
      // ignore
    }
    return DEFAULT_STATUS;
  });

  const targetKey = userId || "__guest__";

  const refresh = useCallback(async () => {
    if (!userId) {
      setStatus({ ...DEFAULT_STATUS, loaded: true, enabled: false });
      setSettledForKey("__guest__");
      return;
    }
    try {
      const res = await authFetch("/api/navo-league", { cache: "no-store" });
      if (!res.ok) {
        setStatus((prev) => ({ ...prev, loaded: true }));
        return;
      }
      const json = await res.json().catch(() => null);
      if (!json) {
        setStatus((prev) => ({ ...prev, loaded: true }));
        return;
      }

      const isEnabled = json.disabled === true ? false : json.config?.enabled !== false;
      try {
        sessionStorage.setItem(STORAGE_KEY, isEnabled ? "true" : "false");
      } catch {
        // ignore
      }

      const q = json.qualification;
      setStatus({
        enabled: isEnabled,
        loaded: true,
        readinessPercent: Number(q?.readinessPercent ?? 0),
        isReady: Boolean(q?.isQualified || q?.adminUnlocked),
        adminUnlocked: Boolean(q?.adminUnlocked),
        coursesPassed: Number(q?.coursesPassed ?? 0),
        requiredCourses: Number(q?.requiredCourses ?? json.config?.requiredCourses ?? 6),
        studyDays: Number(q?.studyDays ?? 0),
        requiredDays: Number(q?.requiredDays ?? json.config?.requiredDays ?? 6),
        scheduledAt: json.config?.scheduledAt ?? null,
        seasonName: json.config?.seasonName || "Navo League",
      });
    } catch {
      setStatus((prev) => ({ ...prev, loaded: true }));
    } finally {
      setSettledForKey(userId);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
    if (typeof window === "undefined") return;

    const handleRefresh = () => void refresh();
    window.addEventListener("navo-study-updated", handleRefresh);
    window.addEventListener("navo-league-config-updated", handleRefresh);
    window.addEventListener("system-config-updated", handleRefresh);
    window.addEventListener("focus", handleRefresh);

    return () => {
      window.removeEventListener("navo-study-updated", handleRefresh);
      window.removeEventListener("navo-league-config-updated", handleRefresh);
      window.removeEventListener("system-config-updated", handleRefresh);
      window.removeEventListener("focus", handleRefresh);
    };
  }, [refresh]);

  const effectiveStatus: NavoLeagueStudentStatus = {
    ...status,
    loaded: status.loaded && settledForKey === targetKey,
  };

  return { status: effectiveStatus, refresh };
}
