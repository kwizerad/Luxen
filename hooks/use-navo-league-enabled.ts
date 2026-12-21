"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/e2e-crypto";
import type {
  NavoLeagueCountingMode,
  NavoLeagueNotice,
  NavoLeagueSummary,
} from "@/lib/navo-league";

const STORAGE_KEY = "navo_league_student_enabled_v1";
const FRESH_TTL_MS = 15_000;

export interface NavoLeagueStudentStatus {
  enabled: boolean;
  loaded: boolean;
  hasJoined: boolean;
  requirementsMet: boolean;
  readinessPercent: number;
  isReady: boolean;
  adminUnlocked: boolean;
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  examsPassed: number;
  requiredExams: number;
  scheduledAt: string | null;
  seasonId: string;
  seasonName: string;
  customMessage: string | null;
  qualificationMonths: number;
  periodStartAt: string | null;
  periodEndAt: string | null;
  periodEnded: boolean;
  joinDeadlineAt: string | null;
  joinExpired: boolean;
  countingMode: NavoLeagueCountingMode;
  pendingDeletion: boolean;
  scheduledDeleteAt: string | null;
  deleteDelayLabel: string | null;
  lastNotice: NavoLeagueNotice | null;
  attemptsCount: number;
  enrolledSeasonId: string | null;
  leagues: NavoLeagueSummary[];
}

const DEFAULT_STATUS: NavoLeagueStudentStatus = {
  enabled: false,
  loaded: false,
  hasJoined: false,
  requirementsMet: false,
  readinessPercent: 0,
  isReady: false,
  adminUnlocked: false,
  coursesPassed: 0,
  requiredCourses: 6,
  studyDays: 0,
  requiredDays: 6,
  examsPassed: 0,
  requiredExams: 0,
  scheduledAt: null,
  seasonId: "season-1",
  seasonName: "Navo League",
  customMessage: null,
  qualificationMonths: 1,
  periodStartAt: null,
  periodEndAt: null,
  periodEnded: false,
  joinDeadlineAt: null,
  joinExpired: false,
  countingMode: "window",
  pendingDeletion: false,
  scheduledDeleteAt: null,
  deleteDelayLabel: null,
  lastNotice: null,
  attemptsCount: 0,
  enrolledSeasonId: null,
  leagues: [],
};

function readInitialEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

type Listener = () => void;
const listeners = new Set<Listener>();

let storeUserKey: string | null = null;
let settledForKey: string | null = null;
let sharedStatus: NavoLeagueStudentStatus = {
  ...DEFAULT_STATUS,
  enabled: readInitialEnabled(),
};
let inFlightPromise: Promise<void> | null = null;
let lastFetchedAt = 0;

function emitStoreChange() {
  listeners.forEach((fn) => fn());
}

async function fetchLeagueStatusShared(userId?: string | null, force = false): Promise<void> {
  const targetKey = userId || "__guest__";
  const now = Date.now();

  if (
    !force &&
    settledForKey === targetKey &&
    now - lastFetchedAt < FRESH_TTL_MS
  ) {
    return;
  }

  if (!force && inFlightPromise && storeUserKey === targetKey) {
    return inFlightPromise;
  }

  storeUserKey = targetKey;

  if (!userId) {
    sharedStatus = { ...DEFAULT_STATUS, loaded: true, enabled: false };
    settledForKey = "__guest__";
    lastFetchedAt = now;
    emitStoreChange();
    return;
  }

  inFlightPromise = (async () => {
    try {
      const res = await authFetch("/api/navo-league", { cache: "no-store" });
      if (!res.ok) {
        if (storeUserKey === targetKey) {
          sharedStatus = { ...sharedStatus, loaded: true };
          settledForKey = targetKey;
          lastFetchedAt = Date.now();
          emitStoreChange();
        }
        return;
      }
      const json = await res.json().catch(() => null);
      if (!json) {
        if (storeUserKey === targetKey) {
          sharedStatus = { ...sharedStatus, loaded: true };
          settledForKey = targetKey;
          lastFetchedAt = Date.now();
          emitStoreChange();
        }
        return;
      }

      const leaguesList: NavoLeagueSummary[] = Array.isArray(json.leagues)
        ? json.leagues
        : [];
      const isEnabled =
        json.disabled === true
          ? false
          : leaguesList.length > 0
          ? leaguesList.some((l) => l.enabled)
          : json.config?.enabled !== false;

      try {
        sessionStorage.setItem(STORAGE_KEY, isEnabled ? "true" : "false");
      } catch {
        // ignore
      }

      const q = json.qualification;
      const p = json.period;
      const jd = json.joinDeadline;
      const del = json.deletion;

      if (storeUserKey === targetKey) {
        const hasJoined = Boolean(q?.hasJoined);
        sharedStatus = {
          enabled: isEnabled,
          loaded: true,
          hasJoined,
          requirementsMet: Boolean(q?.requirementsMet || q?.autoQualified || q?.adminUnlocked),
          readinessPercent: Number(q?.readinessPercent ?? 0),
          isReady: Boolean(hasJoined && q?.isQualified),
          adminUnlocked: Boolean(q?.adminUnlocked),
          coursesPassed: Number(q?.coursesPassed ?? 0),
          requiredCourses: Number(q?.requiredCourses ?? json.config?.requiredCourses ?? 6),
          studyDays: Number(q?.studyDays ?? 0),
          requiredDays: Number(q?.requiredDays ?? json.config?.requiredDays ?? 6),
          examsPassed: Number(q?.examsPassed ?? 0),
          requiredExams: Number(q?.requiredExams ?? json.config?.requiredExams ?? 0),
          scheduledAt: json.config?.scheduledAt ?? null,
          seasonId: String(json.config?.seasonId || "season-1"),
          seasonName: json.config?.seasonName || "Navo League",
          customMessage:
            typeof json.config?.customMessage === "string" && json.config.customMessage.trim()
              ? json.config.customMessage.trim()
              : null,
          qualificationMonths: Number(
            p?.qualificationMonths ?? json.config?.qualificationMonths ?? 1
          ),
          periodStartAt: p?.periodStartAt ?? json.config?.periodStartAt ?? null,
          periodEndAt: p?.periodEndAt ?? json.config?.periodEndAt ?? null,
          periodEnded: Boolean(p?.isEnded),
          joinDeadlineAt: jd?.joinDeadlineAt ?? json.config?.joinDeadlineAt ?? null,
          joinExpired: Boolean(jd?.isExpired),
          countingMode:
            json.config?.countingMode === "after_join" ? "after_join" : "window",
          pendingDeletion: Boolean(del?.pendingDeletion),
          scheduledDeleteAt: del?.scheduledDeleteAt ?? json.config?.scheduledDeleteAt ?? null,
          deleteDelayLabel: del?.deleteDelayLabel ?? json.config?.deleteDelayLabel ?? null,
          lastNotice: json.config?.lastNotice ?? null,
          attemptsCount: Number(q?.attemptsCount ?? 0),
          enrolledSeasonId: json.enrolledSeasonId ?? null,
          leagues: leaguesList,
        };
        settledForKey = targetKey;
        lastFetchedAt = Date.now();
        emitStoreChange();
      }
    } catch {
      if (storeUserKey === targetKey) {
        sharedStatus = { ...sharedStatus, loaded: true };
        settledForKey = targetKey;
        lastFetchedAt = Date.now();
        emitStoreChange();
      }
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

let globalListenersBound = false;
function bindGlobalLeagueListeners() {
  if (globalListenersBound || typeof window === "undefined") return;
  globalListenersBound = true;

  const forceRefresh = () => {
    const activeUid = storeUserKey && storeUserKey !== "__guest__" ? storeUserKey : null;
    void fetchLeagueStatusShared(activeUid, true);
  };

  window.addEventListener("navo-study-updated", forceRefresh);
  window.addEventListener("navo-league-config-updated", forceRefresh);
  window.addEventListener("system-config-updated", forceRefresh);
}

export function useNavoLeagueStudentStatus(userId?: string | null) {
  const targetKey = userId || "__guest__";
  const [, setTick] = useState(0);

  useEffect(() => {
    bindGlobalLeagueListeners();
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);

    void fetchLeagueStatusShared(userId);

    return () => {
      listeners.delete(listener);
    };
  }, [userId]);

  const refresh = useCallback(
    () => fetchLeagueStatusShared(userId, true),
    [userId]
  );

  const effectiveStatus: NavoLeagueStudentStatus =
    settledForKey === targetKey
      ? sharedStatus
      : {
          ...sharedStatus,
          loaded: false,
        };

  return { status: effectiveStatus, refresh };
}
