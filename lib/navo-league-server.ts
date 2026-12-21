import type { SupabaseClient } from "@supabase/supabase-js";
import { CACHE_KEYS, getCached, invalidateCache } from "@/lib/server-cache";
import { getExternalAdminClient, isExternalModuleId } from "@/lib/supabase/external";
import { DEFAULT_EXAM_SETTINGS } from "@/lib/exam-settings";
import {
  DEFAULT_NAVO_LEAGUE_CONFIG,
  computeReadinessPercent,
  getCurrentKigaliMonthStartIso,
  getDeletionWarningState,
  getDisplayInitials,
  getJoinDeadlineState,
  getParticipationPeriodState,
  getScheduleState,
  sortLeaderboardEntries,
  type NavoLeagueAdminStudentRow,
  type NavoLeagueArchive,
  type NavoLeagueAttemptResult,
  type NavoLeagueCandidatePublic,
  type NavoLeagueClientQuestion,
  type NavoLeagueConfig,
  type NavoLeagueCountingMode,
  type NavoLeagueLeaderboardEntry,
  type NavoLeagueManualUnlock,
  type NavoLeagueMembership,
  type NavoLeagueNotice,
  type NavoLeaguePagination,
  type NavoLeaguePeriodState,
  type NavoLeagueQualification,
  type NavoLeagueSummary,
} from "@/lib/navo-league";
import {
  readStudyLedger,
  recordStudyActivity,
  toKigaliDateKey,
  type StudyLedgerStore,
} from "@/lib/study-ledger";
import {
  getBuiltinFallbackQuestions,
  normalizeExamQuestion,
  seededShuffleArray,
} from "@/lib/exam-question-utils";
import {
  resolveTargetLang,
  translateQuestionBatch,
} from "@/lib/ai/exam-translator";

const CONFIG_KEY = "navo_league_config_v1";
const LEAGUES_KEY = "navo_league_leagues_v1";
const UNLOCKS_KEY = "navo_league_unlocks_v1";
const MEMBERSHIPS_KEY = "navo_league_memberships_v1";
const LEADERBOARD_KEY = "navo_league_entries_v1";
const ATTEMPTS_KEY = "navo_league_attempts_v1";
const SESSIONS_KEY = "navo_league_sessions_v1";
const ARCHIVES_KEY = "navo_league_archives_v1";
const MAX_NOTICES_PER_LEAGUE = 25;
const MAX_ARCHIVES = 50;

interface ServerQuizQuestion extends NavoLeagueClientQuestion {
  correct_answer: "A" | "B" | "C" | "D";
  explanation?: string | null;
}

interface StoredQuizSession {
  sessionId: string;
  userId: string;
  seasonId: string;
  startedAt: string;
  durationMinutes: number;
  passingPercentage: number;
  questions: ServerQuizQuestion[];
  submitted?: boolean;
}

async function readSystemJsonWithPresence<T>(
  adminSupabase: SupabaseClient,
  key: string,
  fallback: T
): Promise<{ exists: boolean; value: T }> {
  try {
    const { data, error } = await adminSupabase
      .from("system_config")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error || !data || data.value === null || data.value === undefined) {
      return { exists: false, value: fallback };
    }
    const parsed = JSON.parse(String(data.value));
    return { exists: true, value: (parsed ?? fallback) as T };
  } catch {
    return { exists: false, value: fallback };
  }
}

async function readSystemJson<T>(
  adminSupabase: SupabaseClient,
  key: string,
  fallback: T
): Promise<T> {
  const { value } = await readSystemJsonWithPresence(adminSupabase, key, fallback);
  return value;
}

async function writeSystemJson(
  adminSupabase: SupabaseClient,
  key: string,
  value: unknown,
  description: string
): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await adminSupabase.from("system_config").upsert(
    {
      key,
      value: JSON.stringify(value),
      description,
      updated_at: now,
    },
    { onConflict: "key" }
  );
  if (error) throw error;
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
}

function parseIsoOrNull(val: unknown): string | null {
  if (typeof val !== "string" || !val.trim()) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeLastNotice(raw: unknown): NavoLeagueNotice | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const message = typeof obj.message === "string" ? obj.message.trim().slice(0, 400) : "";
  if (!message) return null;
  const type = obj.type === "deletion" ? "deletion" : "update";
  const id =
    typeof obj.id === "string" && obj.id.trim()
      ? obj.id.trim()
      : `${type}-${Date.now()}`;
  const createdAt = parseIsoOrNull(obj.createdAt) || new Date().toISOString();
  return { id, type, message, createdAt };
}

function normalizeNoticesList(raw: unknown, fallbackLast: NavoLeagueNotice | null): NavoLeagueNotice[] {
  const seen = new Set<string>();
  const out: NavoLeagueNotice[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const n = normalizeLastNotice(item);
      if (!n || seen.has(n.id)) continue;
      seen.add(n.id);
      out.push(n);
    }
  }
  if (fallbackLast && !seen.has(fallbackLast.id)) {
    out.unshift(fallbackLast);
  }
  out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return out.slice(0, MAX_NOTICES_PER_LEAGUE);
}

export async function readNavoLeagueArchives(
  adminSupabase: SupabaseClient
): Promise<NavoLeagueArchive[]> {
  const raw = await readSystemJson<NavoLeagueArchive[]>(adminSupabase, ARCHIVES_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a) => a && typeof a === "object" && typeof a.seasonId === "string")
    .sort((a, b) => new Date(b.archivedAt).getTime() - new Date(a.archivedAt).getTime())
    .slice(0, MAX_ARCHIVES);
}

async function appendLeagueArchives(
  adminSupabase: SupabaseClient,
  leaguesToArchive: NavoLeagueConfig[],
  reason: "scheduled_removal" | "manual_archive",
  overrideMessage?: string | null
): Promise<void> {
  if (leaguesToArchive.length === 0) return;
  try {
    const [existingArchives, allLeaderboard, allMemberships] = await Promise.all([
      readNavoLeagueArchives(adminSupabase),
      readNavoLeagueLeaderboard(adminSupabase),
      readNavoLeagueMemberships(adminSupabase),
    ]);
    const nowIso = new Date().toISOString();
    const newRecords: NavoLeagueArchive[] = leaguesToArchive.map((league) => {
      const board = sortLeaderboardEntries(
        allLeaderboard.filter((e) => e.seasonId === league.seasonId)
      );
      const members = allMemberships[league.seasonId] || {};
      const joinedCount = Object.values(members).filter((m) => m?.joined).length;
      const notices = normalizeNoticesList(league.notices, league.lastNotice);
      const removalMsg =
        (typeof overrideMessage === "string" && overrideMessage.trim()) ||
        (league.lastNotice?.type === "deletion" ? league.lastNotice.message : null);
      return {
        archiveId: `arc-${league.seasonId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        seasonId: league.seasonId,
        seasonName: league.seasonName,
        archivedAt: nowIso,
        reason,
        removalMessage: removalMsg,
        periodStartAt: league.periodStartAt,
        periodEndAt: league.periodEndAt,
        requiredCourses: league.requiredCourses,
        requiredDays: league.requiredDays,
        requiredExams: league.requiredExams,
        countingMode: league.countingMode,
        leaderboard: board,
        notices,
        totalParticipants: Math.max(joinedCount, board.length),
        totalWinners: board.filter((e) => e.passed).length,
      };
    });
    const combined = [...newRecords, ...existingArchives].slice(0, MAX_ARCHIVES);
    await writeSystemJson(
      adminSupabase,
      ARCHIVES_KEY,
      combined,
      "Archived Navo League seasons, standings, winners, and notice histories"
    );
  } catch {
    // Non-critical archival error
  }
}

export function normalizeLeagueConfig(raw: Partial<NavoLeagueConfig>): NavoLeagueConfig {
  const periodStartAt = parseIsoOrNull(raw.periodStartAt) || getCurrentKigaliMonthStartIso();
  const rawEnd = parseIsoOrNull(raw.periodEndAt);
  const startMs = new Date(periodStartAt).getTime();
  const periodEndAt = rawEnd && new Date(rawEnd).getTime() > startMs ? rawEnd : null;
  const countingMode: NavoLeagueCountingMode =
    raw.countingMode === "after_join" ? "after_join" : "window";

  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_NAVO_LEAGUE_CONFIG.enabled,
    seasonId:
      typeof raw.seasonId === "string" && raw.seasonId.trim()
        ? raw.seasonId.trim().slice(0, 64)
        : DEFAULT_NAVO_LEAGUE_CONFIG.seasonId,
    seasonName:
      typeof raw.seasonName === "string" && raw.seasonName.trim()
        ? raw.seasonName.trim().slice(0, 120)
        : DEFAULT_NAVO_LEAGUE_CONFIG.seasonName,
    requiredCourses: Math.min(
      50,
      Math.max(1, Math.round(Number(raw.requiredCourses) || DEFAULT_NAVO_LEAGUE_CONFIG.requiredCourses))
    ),
    requiredDays: Math.min(
      365,
      Math.max(1, Math.round(Number(raw.requiredDays) || DEFAULT_NAVO_LEAGUE_CONFIG.requiredDays))
    ),
    requiredExams: Math.min(
      50,
      Math.max(0, Math.round(Number(raw.requiredExams ?? DEFAULT_NAVO_LEAGUE_CONFIG.requiredExams) || 0))
    ),
    qualificationMonths: Math.min(
      24,
      Math.max(
        1,
        Math.round(Number(raw.qualificationMonths) || DEFAULT_NAVO_LEAGUE_CONFIG.qualificationMonths)
      )
    ),
    periodStartAt,
    periodEndAt,
    joinDeadlineAt: parseIsoOrNull(raw.joinDeadlineAt),
    countingMode,
    customMessage:
      typeof raw.customMessage === "string" && raw.customMessage.trim()
        ? raw.customMessage.trim().slice(0, 320)
        : null,
    scheduledAt: parseIsoOrNull(raw.scheduledAt),
    questionCount: Math.min(
      50,
      Math.max(5, Math.round(Number(raw.questionCount) || DEFAULT_NAVO_LEAGUE_CONFIG.questionCount))
    ),
    durationMinutes: Math.min(
      180,
      Math.max(5, Math.round(Number(raw.durationMinutes) || DEFAULT_NAVO_LEAGUE_CONFIG.durationMinutes))
    ),
    passingPercentage: Math.min(
      100,
      Math.max(
        40,
        Math.round(Number(raw.passingPercentage) || DEFAULT_NAVO_LEAGUE_CONFIG.passingPercentage)
      )
    ),
    lastNotice: normalizeLastNotice(raw.lastNotice),
    notices: normalizeNoticesList(raw.notices, normalizeLastNotice(raw.lastNotice)),
    scheduledDeleteAt: parseIsoOrNull(raw.scheduledDeleteAt),
    deleteDelayLabel:
      typeof raw.deleteDelayLabel === "string" && raw.deleteDelayLabel.trim()
        ? raw.deleteDelayLabel.trim().slice(0, 40)
        : null,
    createdAt: parseIsoOrNull(raw.createdAt) || undefined,
    updatedAt: parseIsoOrNull(raw.updatedAt) || new Date().toISOString(),
  };
}

export async function readAllNavoLeagueConfigs(
  adminSupabase: SupabaseClient
): Promise<NavoLeagueConfig[]> {
  const { exists, value: rawList } = await readSystemJsonWithPresence<Partial<NavoLeagueConfig>[]>(
    adminSupabase,
    LEAGUES_KEY,
    []
  );

  let list: NavoLeagueConfig[] = [];
  let shouldPersist = false;

  if (!exists) {
    // First-time migration from single CONFIG_KEY -> LEAGUES_KEY
    const legacyRaw = await readSystemJson<Partial<NavoLeagueConfig>>(
      adminSupabase,
      CONFIG_KEY,
      {}
    );
    const migrated = normalizeLeagueConfig(legacyRaw);
    list = [migrated];
    shouldPersist = true;
  } else if (Array.isArray(rawList)) {
    const seen = new Set<string>();
    for (const item of rawList) {
      if (!item || typeof item !== "object") continue;
      const norm = normalizeLeagueConfig(item);
      if (seen.has(norm.seasonId)) continue;
      seen.add(norm.seasonId);
      list.push(norm);
    }
  }

  const nowMs = Date.now();
  const expiredLeagues: NavoLeagueConfig[] = [];
  const expiredIds: string[] = [];
  const activeList = list.filter((league) => {
    const delState = getDeletionWarningState(league, nowMs);
    if (delState.isExpiredForRemoval) {
      expiredLeagues.push(league);
      expiredIds.push(league.seasonId);
      return false;
    }
    return true;
  });

  if (expiredIds.length > 0) {
    shouldPersist = true;
    // Archive expired leagues so standings, winners, and notices are preserved
    await appendLeagueArchives(adminSupabase, expiredLeagues, "scheduled_removal");
    // Remove memberships for deleted leagues so students aren't stuck in expired enrollments
    try {
      const memberships = await readNavoLeagueMemberships(adminSupabase);
      let membershipsChanged = false;
      for (const sid of expiredIds) {
        if (memberships[sid]) {
          delete memberships[sid];
          membershipsChanged = true;
        }
      }
      if (membershipsChanged) {
        await writeSystemJson(
          adminSupabase,
          MEMBERSHIPS_KEY,
          memberships,
          "Per-season student Navo League opt-in memberships"
        );
      }
    } catch {
      // ignore cleanup errors
    }
  }

  if (shouldPersist) {
    await writeSystemJson(
      adminSupabase,
      LEAGUES_KEY,
      activeList,
      "List of configured Navo League seasons"
    ).catch(() => {});
    if (activeList[0]) {
      await writeSystemJson(
        adminSupabase,
        CONFIG_KEY,
        activeList[0],
        "Navo League qualification thresholds, schedule, and competition settings"
      ).catch(() => {});
    }
  }

  return activeList;
}

async function persistLeaguesList(
  adminSupabase: SupabaseClient,
  leagues: NavoLeagueConfig[]
): Promise<void> {
  await writeSystemJson(
    adminSupabase,
    LEAGUES_KEY,
    leagues,
    "List of configured Navo League seasons"
  );
  if (leagues[0]) {
    await writeSystemJson(
      adminSupabase,
      CONFIG_KEY,
      leagues[0],
      "Navo League qualification thresholds, schedule, and competition settings"
    ).catch(() => {});
  }
}

export async function readNavoLeagueConfig(
  adminSupabase: SupabaseClient,
  seasonId?: string
): Promise<NavoLeagueConfig> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  if (seasonId) {
    const found = leagues.find((l) => l.seasonId === seasonId);
    if (found) return found;
  }
  return leagues[0] || normalizeLeagueConfig(DEFAULT_NAVO_LEAGUE_CONFIG);
}

function buildConfigFromPatch(
  base: NavoLeagueConfig,
  patch: Partial<NavoLeagueConfig>
): NavoLeagueConfig {
  let nextScheduledAt = base.scheduledAt;
  if (patch.scheduledAt !== undefined) {
    if (!patch.scheduledAt) {
      nextScheduledAt = null;
    } else {
      const parsed = new Date(patch.scheduledAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error("Invalid competition exam date and time");
      }
      nextScheduledAt = parsed.toISOString();
    }
  }

  let nextPeriodStartAt = base.periodStartAt || getCurrentKigaliMonthStartIso();
  if (patch.periodStartAt !== undefined) {
    if (!patch.periodStartAt) {
      nextPeriodStartAt = getCurrentKigaliMonthStartIso();
    } else {
      const parsedStart = new Date(patch.periodStartAt);
      if (Number.isNaN(parsedStart.getTime())) {
        throw new Error("Invalid qualification period start date");
      }
      nextPeriodStartAt = parsedStart.toISOString();
    }
  }

  let nextPeriodEndAt = base.periodEndAt;
  if (patch.periodEndAt !== undefined) {
    if (!patch.periodEndAt) {
      nextPeriodEndAt = null;
    } else {
      const parsedEnd = new Date(patch.periodEndAt);
      if (Number.isNaN(parsedEnd.getTime())) {
        throw new Error("Invalid qualification period end date");
      }
      if (parsedEnd.getTime() <= new Date(nextPeriodStartAt).getTime()) {
        throw new Error("Period end date must be after the start date");
      }
      nextPeriodEndAt = parsedEnd.toISOString();
    }
  } else if (
    nextPeriodEndAt &&
    new Date(nextPeriodEndAt).getTime() <= new Date(nextPeriodStartAt).getTime()
  ) {
    nextPeriodEndAt = null;
  }

  let nextJoinDeadlineAt = base.joinDeadlineAt;
  if (patch.joinDeadlineAt !== undefined) {
    if (!patch.joinDeadlineAt) {
      nextJoinDeadlineAt = null;
    } else {
      const parsedJoin = new Date(patch.joinDeadlineAt);
      if (Number.isNaN(parsedJoin.getTime())) {
        throw new Error("Invalid last date to join");
      }
      nextJoinDeadlineAt = parsedJoin.toISOString();
    }
  }

  const nextCustomMessage =
    patch.customMessage !== undefined
      ? typeof patch.customMessage === "string" && patch.customMessage.trim()
        ? patch.customMessage.trim().slice(0, 320)
        : null
      : base.customMessage;

  const countingMode: NavoLeagueCountingMode =
    patch.countingMode !== undefined
      ? patch.countingMode === "after_join"
        ? "after_join"
        : "window"
      : base.countingMode;

  return {
    ...base,
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : base.enabled,
    seasonId:
      typeof patch.seasonId === "string" && patch.seasonId.trim()
        ? patch.seasonId.trim().slice(0, 64)
        : base.seasonId,
    seasonName:
      typeof patch.seasonName === "string" && patch.seasonName.trim()
        ? patch.seasonName.trim().slice(0, 120)
        : base.seasonName,
    requiredCourses:
      patch.requiredCourses !== undefined
        ? Math.min(50, Math.max(1, Math.round(Number(patch.requiredCourses) || 6)))
        : base.requiredCourses,
    requiredDays:
      patch.requiredDays !== undefined
        ? Math.min(365, Math.max(1, Math.round(Number(patch.requiredDays) || 6)))
        : base.requiredDays,
    requiredExams:
      patch.requiredExams !== undefined
        ? Math.min(50, Math.max(0, Math.round(Number(patch.requiredExams) || 0)))
        : base.requiredExams,
    qualificationMonths:
      patch.qualificationMonths !== undefined
        ? Math.min(24, Math.max(1, Math.round(Number(patch.qualificationMonths) || 1)))
        : base.qualificationMonths,
    periodStartAt: nextPeriodStartAt,
    periodEndAt: nextPeriodEndAt,
    joinDeadlineAt: nextJoinDeadlineAt,
    countingMode,
    customMessage: nextCustomMessage,
    scheduledAt: nextScheduledAt,
    questionCount:
      patch.questionCount !== undefined
        ? Math.min(50, Math.max(5, Math.round(Number(patch.questionCount) || 20)))
        : base.questionCount,
    durationMinutes:
      patch.durationMinutes !== undefined
        ? Math.min(180, Math.max(5, Math.round(Number(patch.durationMinutes) || 20)))
        : base.durationMinutes,
    passingPercentage:
      patch.passingPercentage !== undefined
        ? Math.min(100, Math.max(40, Math.round(Number(patch.passingPercentage) || 70)))
        : base.passingPercentage,
    updatedAt: new Date().toISOString(),
  };
}

export async function createNavoLeague(
  adminSupabase: SupabaseClient,
  payload: Partial<NavoLeagueConfig>
): Promise<NavoLeagueConfig> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const seasonNum = leagues.length + 1;
  const generatedId = `league-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const seasonId =
    typeof payload.seasonId === "string" && payload.seasonId.trim()
      ? payload.seasonId.trim().slice(0, 64)
      : generatedId;

  if (leagues.some((l) => l.seasonId === seasonId)) {
    throw new Error("A league with this ID already exists");
  }

  const now = new Date().toISOString();
  const base = normalizeLeagueConfig({
    ...DEFAULT_NAVO_LEAGUE_CONFIG,
    seasonId,
    seasonName:
      typeof payload.seasonName === "string" && payload.seasonName.trim()
        ? payload.seasonName.trim()
        : `Navo League Season ${seasonNum}`,
    requiredExams: payload.requiredExams !== undefined ? Number(payload.requiredExams) : 2,
    periodStartAt: getCurrentKigaliMonthStartIso(),
    createdAt: now,
    updatedAt: now,
  });

  const created = buildConfigFromPatch(base, {
    ...payload,
    seasonId,
  });
  created.createdAt = now;
  created.lastNotice = null;
  created.scheduledDeleteAt = null;
  created.deleteDelayLabel = null;
  created.notices = [];

  const updatedList = [...leagues, created];
  await persistLeaguesList(adminSupabase, updatedList);
  return created;
}

export async function saveNavoLeagueConfig(
  adminSupabase: SupabaseClient,
  patch: Partial<NavoLeagueConfig> & { changeNotice?: string | null; requireNotice?: boolean }
): Promise<NavoLeagueConfig> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const targetSeasonId =
    typeof patch.seasonId === "string" && patch.seasonId.trim()
      ? patch.seasonId.trim()
      : leagues[0]?.seasonId;

  const idx = leagues.findIndex((l) => l.seasonId === targetSeasonId);
  if (idx === -1) {
    throw new Error("Target Navo League was not found");
  }

  const changeNotice =
    typeof patch.changeNotice === "string" ? patch.changeNotice.trim().slice(0, 400) : "";
  if (patch.requireNotice !== false && !changeNotice) {
    throw new Error(
      "Please write an update message notifying students about what changed in this league."
    );
  }

  const current = leagues[idx];
  const next = buildConfigFromPatch(current, patch);
  if (changeNotice) {
    const noticeObj: NavoLeagueNotice = {
      id: `upd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: "update",
      message: changeNotice,
      createdAt: new Date().toISOString(),
    };
    next.lastNotice = noticeObj;
    next.notices = normalizeNoticesList(
      [noticeObj, ...(current.notices || [])],
      noticeObj
    );
  }

  const nextList = [...leagues];
  nextList[idx] = next;
  await persistLeaguesList(adminSupabase, nextList);
  return next;
}

export async function scheduleDeleteNavoLeague(
  adminSupabase: SupabaseClient,
  seasonId: string,
  opts: {
    message: string;
    delayValue: number;
    delayUnit: "hours" | "days";
  }
): Promise<NavoLeagueConfig> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const idx = leagues.findIndex((l) => l.seasonId === seasonId);
  if (idx === -1) {
    throw new Error("Target Navo League was not found");
  }

  const cleanMsg = String(opts.message || "").trim().slice(0, 400);
  if (!cleanMsg) {
    throw new Error("Please write a warning message notifying students why this league is being removed.");
  }

  const unit = opts.delayUnit === "days" ? "days" : "hours";
  const maxVal = unit === "days" ? 30 : 720;
  const val = Math.min(maxVal, Math.max(1, Math.round(Number(opts.delayValue) || 0)));
  if (!Number.isFinite(val) || val < 1) {
    throw new Error("Please set at least 1 hour or 1 day before removing this league.");
  }

  const delayMs = unit === "days" ? val * 24 * 60 * 60 * 1000 : val * 60 * 60 * 1000;
  const now = new Date();
  const scheduledDeleteAt = new Date(now.getTime() + delayMs).toISOString();
  const delayLabel =
    unit === "days" ? `${val} ${val === 1 ? "day" : "days"}` : `${val} ${val === 1 ? "hour" : "hours"}`;

  const deletionNotice: NavoLeagueNotice = {
    id: `del-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    type: "deletion",
    message: cleanMsg,
    createdAt: now.toISOString(),
  };

  const updated: NavoLeagueConfig = {
    ...leagues[idx],
    scheduledDeleteAt,
    deleteDelayLabel: delayLabel,
    lastNotice: deletionNotice,
    notices: normalizeNoticesList(
      [deletionNotice, ...(leagues[idx].notices || [])],
      deletionNotice
    ),
    updatedAt: now.toISOString(),
  };

  const nextList = [...leagues];
  nextList[idx] = updated;
  await persistLeaguesList(adminSupabase, nextList);
  return updated;
}

export async function cancelDeleteNavoLeague(
  adminSupabase: SupabaseClient,
  seasonId: string,
  changeNotice?: string | null
): Promise<NavoLeagueConfig> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const idx = leagues.findIndex((l) => l.seasonId === seasonId);
  if (idx === -1) {
    throw new Error("Target Navo League was not found");
  }

  const cleanMsg = typeof changeNotice === "string" ? changeNotice.trim().slice(0, 400) : "";
  const nowIso = new Date().toISOString();
  const cancelNotice: NavoLeagueNotice | null = cleanMsg
    ? {
        id: `upd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: "update",
        message: cleanMsg,
        createdAt: nowIso,
      }
    : null;
  const updated: NavoLeagueConfig = {
    ...leagues[idx],
    scheduledDeleteAt: null,
    deleteDelayLabel: null,
    lastNotice: cancelNotice,
    notices: normalizeNoticesList(
      cancelNotice ? [cancelNotice, ...(leagues[idx].notices || [])] : leagues[idx].notices,
      cancelNotice
    ),
    updatedAt: nowIso,
  };

  const nextList = [...leagues];
  nextList[idx] = updated;
  await persistLeaguesList(adminSupabase, nextList);
  return updated;
}

export async function archiveNavoLeagueNow(
  adminSupabase: SupabaseClient,
  seasonId: string,
  note?: string | null
): Promise<{ archivedSeasonId: string; remainingCount: number }> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const target = leagues.find((l) => l.seasonId === seasonId);
  if (!target) {
    throw new Error("Target Navo League was not found");
  }
  const cleanNote = typeof note === "string" && note.trim() ? note.trim().slice(0, 400) : null;
  if (cleanNote) {
    const n: NavoLeagueNotice = {
      id: `upd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: "update",
      message: cleanNote,
      createdAt: new Date().toISOString(),
    };
    target.notices = normalizeNoticesList([n, ...(target.notices || [])], n);
    target.lastNotice = n;
  }
  await appendLeagueArchives(adminSupabase, [target], "manual_archive", cleanNote);
  const remaining = leagues.filter((l) => l.seasonId !== seasonId);
  await persistLeaguesList(adminSupabase, remaining);

  try {
    const memberships = await readNavoLeagueMemberships(adminSupabase);
    if (memberships[seasonId]) {
      delete memberships[seasonId];
      await writeSystemJson(
        adminSupabase,
        MEMBERSHIPS_KEY,
        memberships,
        "Per-season student Navo League opt-in memberships"
      );
    }
  } catch {
    // non-critical
  }

  return { archivedSeasonId: seasonId, remainingCount: remaining.length };
}

// Per-season unlocks store with seamless backward migration from legacy flat map
export async function readAllNavoLeagueUnlocks(
  adminSupabase: SupabaseClient,
  fallbackSeasonId = "season-1"
): Promise<Record<string, Record<string, NavoLeagueManualUnlock>>> {
  const raw = await readSystemJson<Record<string, any>>(adminSupabase, UNLOCKS_KEY, {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};

  const firstVal = Object.values(raw)[0];
  // Legacy flat map check: values are { unlocked: boolean, ... }
  if (firstVal && typeof firstVal === "object" && "unlocked" in firstVal) {
    return { [fallbackSeasonId]: raw as Record<string, NavoLeagueManualUnlock> };
  }
  return raw as Record<string, Record<string, NavoLeagueManualUnlock>>;
}

export async function setStudentNavoUnlock(
  adminSupabase: SupabaseClient,
  seasonId: string,
  userId: string,
  unlocked: boolean,
  adminUserId: string,
  note?: string | null
): Promise<Record<string, NavoLeagueManualUnlock>> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const all = await readAllNavoLeagueUnlocks(
    adminSupabase,
    leagues[0]?.seasonId || "season-1"
  );
  const seasonUnlocks =
    all[seasonId] && typeof all[seasonId] === "object" ? { ...all[seasonId] } : {};

  if (unlocked) {
    seasonUnlocks[userId] = {
      unlocked: true,
      unlockedBy: adminUserId,
      note: note ? String(note).trim().slice(0, 200) : null,
      updatedAt: new Date().toISOString(),
    };
  } else {
    delete seasonUnlocks[userId];
  }
  all[seasonId] = seasonUnlocks;

  await writeSystemJson(
    adminSupabase,
    UNLOCKS_KEY,
    all,
    "Per-season Admin manual Navo League qualification overrides"
  );
  return seasonUnlocks;
}

export async function readNavoLeagueMemberships(
  adminSupabase: SupabaseClient
): Promise<Record<string, Record<string, NavoLeagueMembership>>> {
  const raw = await readSystemJson<Record<string, Record<string, NavoLeagueMembership>>>(
    adminSupabase,
    MEMBERSHIPS_KEY,
    {}
  );
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export function findStudentActiveSeasonId(
  leagues: NavoLeagueConfig[],
  allMemberships: Record<string, Record<string, NavoLeagueMembership>>,
  userId: string
): string | null {
  for (const league of leagues) {
    if (allMemberships[league.seasonId]?.[userId]?.joined) {
      return league.seasonId;
    }
  }
  return null;
}

export async function joinNavoLeagueSeason(
  adminSupabase: SupabaseClient,
  userId: string,
  requestedSeasonId?: string,
  opts?: { switchActive?: boolean }
): Promise<{ membership: NavoLeagueMembership; seasonId: string }> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const config =
    (requestedSeasonId ? leagues.find((l) => l.seasonId === requestedSeasonId) : null) ||
    leagues.find((l) => l.enabled) ||
    leagues[0];

  if (!config) {
    throw new Error("No active Navo League is currently available.");
  }
  if (!config.enabled) {
    throw new Error("This Navo League is currently paused by Admin.");
  }
  const deletion = getDeletionWarningState(config);
  if (deletion.pendingDeletion || deletion.isExpiredForRemoval) {
    throw new Error("This league is scheduled for removal and is no longer accepting new entries.");
  }
  const period = getParticipationPeriodState(config);
  if (period.isEnded) {
    throw new Error("Participation for this Navo League period has ended.");
  }
  const joinDeadline = getJoinDeadlineState(config.joinDeadlineAt);
  if (joinDeadline.isExpired) {
    throw new Error("The registration / join deadline for this league has expired.");
  }

  const all = await readNavoLeagueMemberships(adminSupabase);

  // Enforce strictly ONE active joined league at a time per student
  for (const other of leagues) {
    if (other.seasonId !== config.seasonId && all[other.seasonId]?.[userId]?.joined) {
      if (!opts?.switchActive) {
        throw new Error(
          `You are already enrolled in "${other.seasonName}". Quit it first before joining "${config.seasonName}".`
        );
      }
      const prevOther = all[other.seasonId][userId];
      all[other.seasonId] = {
        ...all[other.seasonId],
        [userId]: {
          joined: false,
          joinedAt: prevOther?.joinedAt || null,
          quitAt: new Date().toISOString(),
        },
      };
    }
  }

  const seasonMap =
    all[config.seasonId] && typeof all[config.seasonId] === "object"
      ? { ...all[config.seasonId] }
      : {};
  const now = new Date().toISOString();
  const membership: NavoLeagueMembership = {
    joined: true,
    joinedAt: now,
    quitAt: null,
  };
  seasonMap[userId] = membership;
  all[config.seasonId] = seasonMap;

  await writeSystemJson(
    adminSupabase,
    MEMBERSHIPS_KEY,
    all,
    "Per-season student Navo League opt-in memberships"
  );
  return { membership, seasonId: config.seasonId };
}

export async function quitNavoLeagueSeason(
  adminSupabase: SupabaseClient,
  userId: string,
  requestedSeasonId?: string
): Promise<{ membership: NavoLeagueMembership; seasonId: string }> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const all = await readNavoLeagueMemberships(adminSupabase);
  const enrolledId = findStudentActiveSeasonId(leagues, all, userId);
  const targetSeasonId = requestedSeasonId || enrolledId || leagues[0]?.seasonId || "season-1";

  const seasonMap =
    all[targetSeasonId] && typeof all[targetSeasonId] === "object"
      ? { ...all[targetSeasonId] }
      : {};
  const prev = seasonMap[userId];
  const now = new Date().toISOString();
  const membership: NavoLeagueMembership = {
    joined: false,
    joinedAt: prev?.joinedAt || null,
    quitAt: now,
  };
  seasonMap[userId] = membership;
  all[targetSeasonId] = seasonMap;

  await writeSystemJson(
    adminSupabase,
    MEMBERSHIPS_KEY,
    all,
    "Per-season student Navo League opt-in memberships"
  );
  return { membership, seasonId: targetSeasonId };
}

export async function readNavoLeagueLeaderboard(
  adminSupabase: SupabaseClient,
  seasonId?: string
): Promise<NavoLeagueLeaderboardEntry[]> {
  const raw = await readSystemJson<NavoLeagueLeaderboardEntry[]>(
    adminSupabase,
    LEADERBOARD_KEY,
    []
  );
  const list = Array.isArray(raw) ? raw : [];
  const filtered = seasonId ? list.filter((e) => e.seasonId === seasonId) : list;
  return sortLeaderboardEntries(filtered);
}

export async function deleteNavoLeagueLeaderboardEntry(
  adminSupabase: SupabaseClient,
  entryId: string
): Promise<NavoLeagueLeaderboardEntry[]> {
  const raw = await readSystemJson<NavoLeagueLeaderboardEntry[]>(
    adminSupabase,
    LEADERBOARD_KEY,
    []
  );
  const updated = (Array.isArray(raw) ? raw : []).filter(
    (e) => e.id !== entryId && e.userId !== entryId
  );
  await writeSystemJson(
    adminSupabase,
    LEADERBOARD_KEY,
    updated,
    "Navo League season leaderboard entries"
  );
  return sortLeaderboardEntries(updated);
}

export async function resetNavoLeagueSeason(
  adminSupabase: SupabaseClient,
  newSeasonName?: string,
  targetSeasonId?: string
): Promise<NavoLeagueConfig> {
  return createNavoLeague(adminSupabase, {
    seasonName: newSeasonName?.trim() || undefined,
    ...(targetSeasonId ? {} : {}),
  });
}

export async function readNavoLeagueAttempts(
  adminSupabase: SupabaseClient
): Promise<Record<string, NavoLeagueAttemptResult[]>> {
  const raw = await readSystemJson<Record<string, NavoLeagueAttemptResult[]>>(
    adminSupabase,
    ATTEMPTS_KEY,
    {}
  );
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

interface CurriculumSnapshot {
  isExternalPublished: boolean;
  extChapters: Array<{ id: string; lessonIds: string[]; hasExam: boolean }>;
  internalModules: Array<{ id: string; lessonIds: string[]; hasExam: boolean }>;
}

async function loadCurriculumSnapshot(
  adminSupabase: SupabaseClient
): Promise<CurriculumSnapshot> {
  return getCached("navo:curriculum_snapshot", 20_000, async () => {
    const [extPubRes, modulesRes, lessonsRes, examSettingsRes, examQuestionsRes] =
      await Promise.allSettled([
        adminSupabase
          .from("system_config")
          .select("value")
          .eq("key", "external_course_published")
          .maybeSingle(),
        adminSupabase
          .from("course_modules")
          .select("id, status, is_published")
          .is("deleted_at", null),
        adminSupabase
          .from("course_lessons")
          .select("id, module_id, status, is_published")
          .is("deleted_at", null),
        adminSupabase
          .from("module_exam_settings")
          .select("module_id, status, question_count")
          .is("deleted_at", null),
        adminSupabase
          .from("module_exam_questions")
          .select("id, module_id")
          .is("deleted_at", null),
      ]);

    const isExternalPublished =
      extPubRes.status === "fulfilled" &&
      String(extPubRes.value.data?.value || "").toLowerCase() === "true";

    const extChapters: CurriculumSnapshot["extChapters"] = [];
    if (isExternalPublished) {
      try {
        const extSb = await getExternalAdminClient();
        if (extSb) {
          const [chRes, secRes, lesRes, qRes] = await Promise.all([
            extSb.from("chapters").select("id").order("chapter_number", { ascending: true }),
            extSb.from("sections").select("id, chapter_id"),
            extSb.from("lessons").select("id, section_id"),
            extSb.from("questions").select("id, chapter_id"),
          ]);
          const chapters = chRes.data || [];
          const sections = secRes.data || [];
          const lessons = lesRes.data || [];
          const questions = qRes.data || [];

          const secToChap = new Map<string, string>();
          for (const s of sections) {
            secToChap.set(String(s.id), String(s.chapter_id));
          }

          const lesByChap = new Map<string, string[]>();
          for (const l of lessons) {
            const cid = secToChap.get(String(l.section_id));
            if (!cid) continue;
            const list = lesByChap.get(cid) || [];
            list.push(`ext-les-${l.id}`);
            lesByChap.set(cid, list);
          }

          const qCountByChap = new Map<string, number>();
          for (const q of questions) {
            if (q.chapter_id) {
              const cid = String(q.chapter_id);
              qCountByChap.set(cid, (qCountByChap.get(cid) || 0) + 1);
            }
          }
          const totalExtQ = questions.length;

          for (const ch of chapters) {
            const cid = String(ch.id);
            const chapSpecificQ = qCountByChap.get(cid) || 0;
            const hasExam = chapSpecificQ > 0 || totalExtQ > 0;
            extChapters.push({
              id: `ext-mod-${cid}`,
              lessonIds: lesByChap.get(cid) || [],
              hasExam,
            });
          }
        }
      } catch {
        // ignore external failure
      }
    }

    const mods =
      modulesRes.status === "fulfilled" && Array.isArray(modulesRes.value.data)
        ? modulesRes.value.data
        : [];
    const lessons =
      lessonsRes.status === "fulfilled" && Array.isArray(lessonsRes.value.data)
        ? lessonsRes.value.data
        : [];
    const examSettings =
      examSettingsRes.status === "fulfilled" && Array.isArray(examSettingsRes.value.data)
        ? examSettingsRes.value.data
        : [];
    const examQuestions =
      examQuestionsRes.status === "fulfilled" && Array.isArray(examQuestionsRes.value.data)
        ? examQuestionsRes.value.data
        : [];

    const lessonsByMod = new Map<string, string[]>();
    for (const l of lessons) {
      if (!l.module_id) continue;
      const list = lessonsByMod.get(String(l.module_id)) || [];
      list.push(String(l.id));
      lessonsByMod.set(String(l.module_id), list);
    }

    const qCountByMod = new Map<string, number>();
    for (const q of examQuestions) {
      if (!q.module_id) continue;
      const mid = String(q.module_id);
      qCountByMod.set(mid, (qCountByMod.get(mid) || 0) + 1);
    }

    const settingsByMod = new Map<
      string,
      { status?: string | null; question_count?: number | null }
    >();
    for (const es of examSettings) {
      if (es.module_id) settingsByMod.set(String(es.module_id), es);
    }

    const internalModules: CurriculumSnapshot["internalModules"] = mods.map((m: any) => {
      const mid = String(m.id);
      const es = settingsByMod.get(mid);
      const qCount = qCountByMod.get(mid) || 0;
      const hasExam = Boolean(es && es.status !== "draft" && qCount > 0);
      return {
        id: mid,
        lessonIds: lessonsByMod.get(mid) || [],
        hasExam,
      };
    });

    return {
      isExternalPublished,
      extChapters,
      internalModules,
    };
  });
}

interface RawActivitySnapshot {
  leagues: NavoLeagueConfig[];
  ledger: StudyLedgerStore;
  allUnlocks: Record<string, Record<string, NavoLeagueManualUnlock>>;
  allMemberships: Record<string, Record<string, NavoLeagueMembership>>;
  allLeaderboard: NavoLeagueLeaderboardEntry[];
  attemptsByUser: Record<string, NavoLeagueAttemptResult[]>;
  curriculum: CurriculumSnapshot;
  lessonRows: any[];
  moduleRows: any[];
  examRows: any[];
  modExamRows: any[];
  passingByCategory: Map<string, number>;
  lessonRowsByUser: Map<string, any[]>;
  moduleRowsByUser: Map<string, any[]>;
  examRowsByUser: Map<string, any[]>;
  modExamRowsByUser: Map<string, any[]>;
  moduleMetaMap: Map<string, { id: string; lessonIds: string[]; hasExam: boolean }>;
}

async function loadRawActivitySnapshot(
  adminSupabase: SupabaseClient
): Promise<RawActivitySnapshot> {
  const leagues = await readAllNavoLeagueConfigs(adminSupabase);
  const [
    ledger,
    allUnlocks,
    allMemberships,
    allLeaderboard,
    attemptsByUser,
    curriculum,
    lessonProgRes,
    moduleProgRes,
    examAttRes,
    modExamAttRes,
    examSettingsRes,
  ] = await Promise.all([
    readStudyLedger(adminSupabase),
    readAllNavoLeagueUnlocks(adminSupabase, leagues[0]?.seasonId || "season-1"),
    readNavoLeagueMemberships(adminSupabase),
    readNavoLeagueLeaderboard(adminSupabase),
    readNavoLeagueAttempts(adminSupabase),
    loadCurriculumSnapshot(adminSupabase),
    adminSupabase
      .from("student_lesson_progress")
      .select("user_id, lesson_id, module_id, completed, updated_at, completed_at, created_at"),
    adminSupabase
      .from("student_module_progress")
      .select(
        "user_id, module_id, exam_passed, lessons_completed, total_lessons, completed_at, updated_at"
      ),
    adminSupabase
      .from("exam_attempts")
      .select(
        "id, user_id, category_id, score_percentage, total_questions, correct_answers, status, soft_deleted, completed_at, started_at, created_at"
      ),
    adminSupabase
      .from("module_exam_attempts")
      .select("user_id, module_id, passed, score_percentage, completed_at, started_at, created_at"),
    adminSupabase.from("exam_settings").select("category_id, passing_percentage"),
  ]);

  const lessonRows = Array.isArray(lessonProgRes.data) ? lessonProgRes.data : [];
  const moduleRows = Array.isArray(moduleProgRes.data) ? moduleProgRes.data : [];
  const examRows = Array.isArray(examAttRes.data) ? examAttRes.data : [];
  const modExamRows = Array.isArray(modExamAttRes.data) ? modExamAttRes.data : [];
  const examSettingsRows = Array.isArray(examSettingsRes.data) ? examSettingsRes.data : [];

  const passingByCategory = new Map<string, number>();
  for (const s of examSettingsRows) {
    if (s?.category_id && Number.isFinite(Number(s.passing_percentage))) {
      passingByCategory.set(String(s.category_id), Number(s.passing_percentage));
    }
  }

  const groupByUser = (rows: any[]) => {
    const map = new Map<string, any[]>();
    for (const r of rows) {
      if (!r?.user_id) continue;
      let list = map.get(r.user_id);
      if (!list) {
        list = [];
        map.set(r.user_id, list);
      }
      list.push(r);
    }
    return map;
  };

  return {
    leagues,
    ledger,
    allUnlocks,
    allMemberships,
    allLeaderboard,
    attemptsByUser,
    curriculum,
    lessonRows,
    moduleRows,
    examRows,
    modExamRows,
    passingByCategory,
    lessonRowsByUser: groupByUser(lessonRows),
    moduleRowsByUser: groupByUser(moduleRows),
    examRowsByUser: groupByUser(examRows),
    modExamRowsByUser: groupByUser(modExamRows),
    moduleMetaMap: new Map(curriculum.internalModules.map((m) => [m.id, m])),
  };
}

function computeUserActivityInWindow(
  userId: string,
  startMs: number,
  endMs: number,
  isAfterJoinStrict: boolean,
  snapshot: RawActivitySnapshot
): { coursesPassed: number; studyDays: number; examsPassed: number } {
  if (startMs > endMs) {
    return { coursesPassed: 0, studyDays: 0, examsPassed: 0 };
  }

  const startDayKey = toKigaliDateKey(startMs) || "0000-00-00";
  const endDayKey = toKigaliDateKey(endMs) || "9999-12-31";
  const isTsInWindow = (ts?: string | number | null): boolean => {
    if (!ts) return false;
    const ms = new Date(ts).getTime();
    if (!Number.isFinite(ms)) return false;
    return ms >= startMs && ms <= endMs;
  };

  const daysSet = new Set<string>();
  const addDayKey = (dayKey: string | null) => {
    if (!dayKey) return;
    if (dayKey < startDayKey || dayKey > endDayKey) return;
    daysSet.add(dayKey);
  };

  const rec = snapshot.ledger[userId];
  if (rec) {
    for (const [dayKey, flag] of Object.entries(rec.days || {})) {
      if (!flag) continue;
      // In after_join mode, date-only ledger keys only auto-include days strictly AFTER join day
      // so same-day studying before joining still requires a timestamp >= joinedAtMs.
      if (isAfterJoinStrict && dayKey <= startDayKey) continue;
      addDayKey(dayKey);
    }
    for (const les of Object.values(rec.extLessons || {})) {
      if (les?.updatedAt && isTsInWindow(les.updatedAt)) {
        addDayKey(toKigaliDateKey(les.updatedAt));
      }
    }
    for (const mod of Object.values(rec.extPassedModules || {})) {
      if (mod?.passedAt && isTsInWindow(mod.passedAt)) {
        addDayKey(toKigaliDateKey(mod.passedAt));
      }
    }
  }

  const userLessonRows = snapshot.lessonRowsByUser.get(userId) || [];
  const userModuleRows = snapshot.moduleRowsByUser.get(userId) || [];
  const userExamRows = snapshot.examRowsByUser.get(userId) || [];
  const userModExamRows = snapshot.modExamRowsByUser.get(userId) || [];

  const completedLessonMap = new Map<string, number>();
  for (const lp of userLessonRows) {
    const ts = lp.completed_at || lp.updated_at || lp.created_at;
    if (isTsInWindow(ts)) addDayKey(toKigaliDateKey(ts));
    if (lp.completed && lp.lesson_id) {
      const ms = ts ? new Date(ts).getTime() : NaN;
      completedLessonMap.set(String(lp.lesson_id), Number.isFinite(ms) ? ms : 0);
    }
  }

  const passedModuleIds = new Set<string>();
  for (const mp of userModuleRows) {
    const ts = mp.completed_at || mp.updated_at;
    if (isTsInWindow(ts)) {
      addDayKey(toKigaliDateKey(ts));
      if (mp.module_id) {
        const modMeta = snapshot.moduleMetaMap.get(String(mp.module_id));
        if (mp.exam_passed) {
          passedModuleIds.add(String(mp.module_id));
        } else if (modMeta && !modMeta.hasExam) {
          const totalL = Number(mp.total_lessons || modMeta.lessonIds.length || 0);
          const doneL = Number(mp.lessons_completed || 0);
          if (mp.completed_at || (totalL > 0 && doneL >= totalL)) {
            passedModuleIds.add(String(mp.module_id));
          }
        }
      }
    }
  }

  for (const att of userModExamRows) {
    const ts = att.completed_at || att.started_at || att.created_at;
    if (isTsInWindow(ts)) {
      addDayKey(toKigaliDateKey(ts));
      if (att.module_id && (att.passed || Number(att.score_percentage || 0) >= 70)) {
        passedModuleIds.add(String(att.module_id));
      }
    }
  }

  for (const mod of snapshot.curriculum.internalModules) {
    if (!mod.hasExam && mod.lessonIds.length > 0) {
      if (mod.lessonIds.every((lid) => completedLessonMap.has(lid))) {
        const latestMs = mod.lessonIds.reduce(
          (max, lid) => Math.max(max, completedLessonMap.get(lid) || 0),
          0
        );
        if (latestMs >= startMs && latestMs <= endMs) {
          passedModuleIds.add(mod.id);
        }
      }
    }
  }

  if (rec) {
    for (const [modId, passInfo] of Object.entries(rec.extPassedModules || {})) {
      if (passInfo?.passed && isTsInWindow(passInfo.passedAt)) {
        passedModuleIds.add(modId);
      }
    }
    for (const extCh of snapshot.curriculum.extChapters) {
      if (!extCh.hasExam && extCh.lessonIds.length > 0) {
        const allDone = extCh.lessonIds.every((lid) => rec.extLessons?.[lid]?.completed);
        if (allDone) {
          const latestExtMs = extCh.lessonIds.reduce((max, lid) => {
            const ms = rec.extLessons?.[lid]?.updatedAt
              ? new Date(rec.extLessons[lid].updatedAt).getTime()
              : 0;
            return Number.isFinite(ms) ? Math.max(max, ms) : max;
          }, 0);
          if (latestExtMs >= startMs && latestExtMs <= endMs) {
            passedModuleIds.add(extCh.id);
          }
        }
      }
    }
  }

  // Count passed practice exams inside the user's qualification window
  let examsPassed = 0;
  const seenExamIds = new Set<string>();
  for (const ex of userExamRows) {
    const ts = ex.completed_at || ex.started_at || ex.created_at;
    if (!isTsInWindow(ts)) continue;
    addDayKey(toKigaliDateKey(ts));

    if (ex.soft_deleted === true) continue;
    if (ex.status === "abandoned" || ex.status === "in_progress") continue;

    const totalQ = Math.max(1, Number(ex.total_questions || 20));
    const correctA = Number(ex.correct_answers || 0);
    const scorePct =
      typeof ex.score_percentage === "number" && Number.isFinite(ex.score_percentage)
        ? ex.score_percentage
        : Math.round((correctA / totalQ) * 100);
    const threshold =
      snapshot.passingByCategory.get(String(ex.category_id || "")) ??
      DEFAULT_EXAM_SETTINGS.passing_percentage;

    if (scorePct >= threshold) {
      const rowKey = ex.id ? String(ex.id) : `${ts}-${scorePct}`;
      if (!seenExamIds.has(rowKey)) {
        seenExamIds.add(rowKey);
        examsPassed += 1;
      }
    }
  }

  return {
    coursesPassed: passedModuleIds.size,
    studyDays: daysSet.size,
    examsPassed,
  };
}

function buildQualificationFromSnapshot(
  userId: string,
  config: NavoLeagueConfig,
  period: NavoLeaguePeriodState,
  snapshot: RawActivitySnapshot,
  nowMs: number,
  opts?: { maskUnjoined?: boolean }
): NavoLeagueQualification {
  const membership = snapshot.allMemberships[config.seasonId]?.[userId];
  const hasJoined = Boolean(membership?.joined);
  const seasonUnlocks = snapshot.allUnlocks[config.seasonId] || {};
  const adminUnlocked = Boolean(seasonUnlocks[userId]?.unlocked);
  const seasonLeaderboard = sortLeaderboardEntries(
    snapshot.allLeaderboard.filter((e) => e.seasonId === config.seasonId)
  );
  const lbEntry = seasonLeaderboard.find((e) => e.userId === userId);
  const userAttempts = (snapshot.attemptsByUser[userId] || []).filter(
    (a) => a.seasonId === config.seasonId
  );
  const isWinner = Boolean(lbEntry?.passed);

  if (opts?.maskUnjoined && !hasJoined) {
    return {
      userId,
      hasJoined: false,
      joinedAt: membership?.joinedAt || null,
      quitAt: membership?.quitAt || null,
      coursesPassed: 0,
      requiredCourses: config.requiredCourses,
      studyDays: 0,
      requiredDays: config.requiredDays,
      examsPassed: 0,
      requiredExams: config.requiredExams,
      readinessPercent: 0,
      autoQualified: false,
      adminUnlocked,
      requirementsMet: false,
      isQualified: false,
      isWinner,
      status: isWinner ? "winner" : "not_joined",
      bestScore: lbEntry ? lbEntry.bestScore : null,
      bestDurationSeconds: lbEntry ? lbEntry.bestDurationSeconds : null,
      attemptsCount: userAttempts.length,
      lastAttemptAt: userAttempts[0]?.completedAt || lbEntry?.achievedAt || null,
    };
  }

  let userStartMs = period.periodStartMs;
  let isAfterJoinStrict = false;
  if (config.countingMode === "after_join") {
    if (!hasJoined || !membership?.joinedAt) {
      // Nothing earned until student joins in after_join mode
      userStartMs = period.periodEndMs + 1;
    } else {
      const joinedMs = new Date(membership.joinedAt).getTime();
      if (Number.isFinite(joinedMs)) {
        userStartMs = Math.max(period.periodStartMs, joinedMs);
        isAfterJoinStrict = true;
      }
    }
  }

  const effectiveEndMs = Math.min(nowMs, period.periodEndMs);
  const activity = computeUserActivityInWindow(
    userId,
    userStartMs,
    effectiveEndMs,
    isAfterJoinStrict,
    snapshot
  );

  const autoQualified =
    activity.coursesPassed >= config.requiredCourses &&
    activity.studyDays >= config.requiredDays &&
    (config.requiredExams === 0 || activity.examsPassed >= config.requiredExams);
  const requirementsMet = autoQualified || adminUnlocked;
  const isQualified = hasJoined && requirementsMet;
  const readinessPercent = adminUnlocked
    ? 100
    : computeReadinessPercent(
        activity.coursesPassed,
        config.requiredCourses,
        activity.studyDays,
        config.requiredDays,
        activity.examsPassed,
        config.requiredExams
      );

  return {
    userId,
    hasJoined,
    joinedAt: membership?.joinedAt || null,
    quitAt: membership?.quitAt || null,
    coursesPassed: activity.coursesPassed,
    requiredCourses: config.requiredCourses,
    studyDays: activity.studyDays,
    requiredDays: config.requiredDays,
    examsPassed: activity.examsPassed,
    requiredExams: config.requiredExams,
    readinessPercent,
    autoQualified,
    adminUnlocked,
    requirementsMet,
    isQualified,
    isWinner,
    status: isWinner
      ? "winner"
      : !hasJoined
      ? "not_joined"
      : isQualified
      ? "qualified"
      : "in_progress",
    bestScore: lbEntry ? lbEntry.bestScore : null,
    bestDurationSeconds: lbEntry ? lbEntry.bestDurationSeconds : null,
    attemptsCount: userAttempts.length,
    lastAttemptAt: userAttempts[0]?.completedAt || lbEntry?.achievedAt || null,
  };
}

function buildLeagueSummaryForUser(
  league: NavoLeagueConfig,
  userId: string,
  snapshot: RawActivitySnapshot,
  nowMs: number,
  maskUnjoined: boolean
): NavoLeagueSummary {
  const period = getParticipationPeriodState(league, nowMs);
  const joinDeadline = getJoinDeadlineState(league.joinDeadlineAt, nowMs);
  const delState = getDeletionWarningState(league, nowMs);
  const qual = buildQualificationFromSnapshot(userId, league, period, snapshot, nowMs, {
    maskUnjoined,
  });

  return {
    seasonId: league.seasonId,
    seasonName: league.seasonName,
    enabled: league.enabled,
    requiredCourses: league.requiredCourses,
    requiredDays: league.requiredDays,
    requiredExams: league.requiredExams,
    qualificationMonths: league.qualificationMonths,
    periodStartAt: period.periodStartAt,
    periodEndAt: period.periodEndAt,
    joinDeadlineAt: joinDeadline.joinDeadlineAt,
    countingMode: league.countingMode,
    scheduledAt: league.scheduledAt,
    hasJoined: qual.hasJoined,
    joinedAt: qual.joinedAt,
    isQualified: qual.isQualified,
    isWinner: qual.isWinner,
    readinessPercent: qual.readinessPercent,
    coursesPassed: qual.coursesPassed,
    studyDays: qual.studyDays,
    examsPassed: qual.examsPassed,
    pendingDeletion: delState.pendingDeletion,
    scheduledDeleteAt: delState.scheduledDeleteAt,
    deleteDelayLabel: delState.deleteDelayLabel,
    lastNotice: league.lastNotice,
    periodEnded: period.isEnded,
    joinExpired: joinDeadline.isExpired,
    customMessage: league.customMessage,
  };
}

export async function getStudentNavoLeagueOverview(
  adminSupabase: SupabaseClient,
  userId: string,
  requestedSeasonId?: string,
  candidateOptions?: {
    page?: number;
    pageSize?: number;
    search?: string;
    tab?: "ready" | "studying";
  }
) {
  const nowMs = Date.now();
  const [snapshot, archives] = await Promise.all([
    loadRawActivitySnapshot(adminSupabase),
    readNavoLeagueArchives(adminSupabase),
  ]);
  const visibleLeagues = snapshot.leagues.filter((l) => l.enabled);

  if (visibleLeagues.length === 0) {
    const fallbackConfig = snapshot.leagues[0] || normalizeLeagueConfig(DEFAULT_NAVO_LEAGUE_CONFIG);
    const fallbackPeriod = getParticipationPeriodState(fallbackConfig, nowMs);
    return {
      disabled: true,
      config: { ...fallbackConfig, enabled: false },
      period: fallbackPeriod,
      joinDeadline: getJoinDeadlineState(fallbackConfig.joinDeadlineAt, nowMs),
      deletion: getDeletionWarningState(fallbackConfig, nowMs),
      leagues: [] as NavoLeagueSummary[],
      enrolledSeasonId: null as string | null,
      enrolledSeasonName: null as string | null,
      serverNow: new Date(nowMs).toISOString(),
      schedule: getScheduleState(fallbackConfig.scheduledAt, nowMs),
      qualification: {
        userId,
        hasJoined: false,
        joinedAt: null,
        quitAt: null,
        coursesPassed: 0,
        requiredCourses: fallbackConfig.requiredCourses,
        studyDays: 0,
        requiredDays: fallbackConfig.requiredDays,
        examsPassed: 0,
        requiredExams: fallbackConfig.requiredExams,
        readinessPercent: 0,
        autoQualified: false,
        adminUnlocked: false,
        requirementsMet: false,
        isQualified: false,
        isWinner: false,
        status: "not_joined" as const,
        bestScore: null,
        bestDurationSeconds: null,
        attemptsCount: 0,
        lastAttemptAt: null,
      },
      candidates: [],
      candidatePagination: undefined as NavoLeaguePagination | undefined,
      readyCandidatesCount: 0,
      inProgressCandidatesCount: 0,
      leaderboard: [],
      attempts: [],
      archives,
    };
  }

  const enrolledSeasonId = findStudentActiveSeasonId(
    visibleLeagues,
    snapshot.allMemberships,
    userId
  );
  const enrolledLeague = enrolledSeasonId
    ? visibleLeagues.find((l) => l.seasonId === enrolledSeasonId) || null
    : null;

  const selectedLeague =
    (requestedSeasonId ? visibleLeagues.find((l) => l.seasonId === requestedSeasonId) : null) ||
    enrolledLeague ||
    visibleLeagues[0];

  const period = getParticipationPeriodState(selectedLeague, nowMs);
  const joinDeadline = getJoinDeadlineState(selectedLeague.joinDeadlineAt, nowMs);
  const deletion = getDeletionWarningState(selectedLeague, nowMs);

  const { data: profilesData } = await adminSupabase
    .from("user_profiles")
    .select("id, full_name, first_name, last_name, username, avatar_url, role, banned")
    .eq("banned", false);
  const profiles = Array.isArray(profilesData) ? profilesData : [];

  const qualification = buildQualificationFromSnapshot(
    userId,
    selectedLeague,
    period,
    snapshot,
    nowMs,
    { maskUnjoined: true }
  );

  const candidates: NavoLeagueCandidatePublic[] = [];
  for (const p of profiles) {
    if (!p?.id) continue;
    const roleStr = String(p.role || "Student").toLowerCase();
    const q = buildQualificationFromSnapshot(p.id, selectedLeague, period, snapshot, nowMs, {
      maskUnjoined: true,
    });
    if (!q.hasJoined) continue;
    if (
      roleStr === "admin" &&
      q.coursesPassed === 0 &&
      q.studyDays === 0 &&
      q.examsPassed === 0 &&
      p.id !== userId
    ) {
      continue;
    }

    const displayName =
      p.full_name?.trim() ||
      [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
      p.username?.trim() ||
      "Candidate";

    candidates.push({
      userId: p.id,
      displayName,
      initials: getDisplayInitials(displayName),
      avatarUrl: p.avatar_url || null,
      coursesPassed: q.coursesPassed,
      requiredCourses: q.requiredCourses,
      studyDays: q.studyDays,
      requiredDays: q.requiredDays,
      examsPassed: q.examsPassed,
      requiredExams: q.requiredExams,
      readinessPercent: q.readinessPercent,
      isReady: q.isQualified,
      adminUnlocked: q.adminUnlocked,
      bestScore: q.bestScore,
    });
  }

  candidates.sort((a, b) => {
    if (a.isReady !== b.isReady) return a.isReady ? -1 : 1;
    if (b.readinessPercent !== a.readinessPercent) return b.readinessPercent - a.readinessPercent;
    return b.coursesPassed - a.coursesPassed;
  });

  const seasonLeaderboard = sortLeaderboardEntries(
    snapshot.allLeaderboard.filter((e) => e.seasonId === selectedLeague.seasonId)
  );
  const userAttempts = (snapshot.attemptsByUser[userId] || [])
    .filter((a) => a.seasonId === selectedLeague.seasonId)
    .slice(0, 10);

  const leagueSummaries = visibleLeagues.map((l) =>
    buildLeagueSummaryForUser(l, userId, snapshot, nowMs, true)
  );

  const readyCandidatesCount = candidates.filter((c) => c.isReady).length;
  const inProgressCandidatesCount = candidates.filter((c) => !c.isReady).length;

  let filteredCandidates = candidates;
  if (candidateOptions?.tab === "ready") {
    filteredCandidates = filteredCandidates.filter((c) => c.isReady);
  } else if (candidateOptions?.tab === "studying") {
    filteredCandidates = filteredCandidates.filter((c) => !c.isReady);
  }
  const cSearch = candidateOptions?.search?.trim().toLowerCase();
  if (cSearch) {
    filteredCandidates = filteredCandidates.filter((c) =>
      c.displayName.toLowerCase().includes(cSearch)
    );
  }

  let pagedCandidates = filteredCandidates;
  let candidatePagination: NavoLeaguePagination | undefined;
  if (candidateOptions) {
    const pageSize = Math.min(100, Math.max(5, Number(candidateOptions.pageSize) || 15));
    const total = filteredCandidates.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(totalPages, Math.max(1, Number(candidateOptions.page) || 1));
    const start = (page - 1) * pageSize;
    pagedCandidates = filteredCandidates.slice(start, start + pageSize);
    candidatePagination = { page, pageSize, total, totalPages };
  }

  return {
    disabled: false,
    config: {
      ...selectedLeague,
      notices: normalizeNoticesList(selectedLeague.notices, selectedLeague.lastNotice),
    },
    period,
    joinDeadline,
    deletion,
    leagues: leagueSummaries,
    enrolledSeasonId,
    enrolledSeasonName: enrolledLeague?.seasonName || null,
    serverNow: new Date(nowMs).toISOString(),
    schedule: getScheduleState(selectedLeague.scheduledAt, nowMs),
    qualification,
    candidates: pagedCandidates,
    candidatePagination,
    readyCandidatesCount,
    inProgressCandidatesCount,
    leaderboard: seasonLeaderboard,
    attempts: userAttempts,
    archives,
  };
}

export interface AdminStudentQueryOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  filter?: "all" | "qualified" | "in_progress" | "not_joined" | "winners";
  exportAll?: boolean;
}

export async function getAdminNavoLeagueWorkspace(
  adminSupabase: SupabaseClient,
  requestedSeasonId?: string,
  studentOptions?: AdminStudentQueryOptions
) {
  const nowMs = Date.now();
  const [snapshot, profilesRes, archives] = await Promise.all([
    loadRawActivitySnapshot(adminSupabase),
    adminSupabase
      .from("user_profiles")
      .select(
        "id, full_name, first_name, last_name, username, email, phone_number, avatar_url, role, banned"
      )
      .order("created_at", { ascending: false }),
    readNavoLeagueArchives(adminSupabase),
  ]);

  const leagues = snapshot.leagues;
  const selectedLeague =
    (requestedSeasonId ? leagues.find((l) => l.seasonId === requestedSeasonId) : null) ||
    leagues[0] ||
    normalizeLeagueConfig(DEFAULT_NAVO_LEAGUE_CONFIG);

  const period = getParticipationPeriodState(selectedLeague, nowMs);
  const joinDeadline = getJoinDeadlineState(selectedLeague.joinDeadlineAt, nowMs);
  const deletion = getDeletionWarningState(selectedLeague, nowMs);
  const seasonUnlocks = snapshot.allUnlocks[selectedLeague.seasonId] || {};

  const profiles = Array.isArray(profilesRes.data) ? profilesRes.data : [];
  const allStudents: NavoLeagueAdminStudentRow[] = profiles.map((p: any) => {
    const q = buildQualificationFromSnapshot(p.id, selectedLeague, period, snapshot, nowMs, {
      maskUnjoined: false,
    });
    const displayName =
      p.full_name?.trim() ||
      [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
      p.username?.trim() ||
      p.email?.split("@")[0] ||
      "Student";

    return {
      userId: p.id,
      displayName,
      initials: getDisplayInitials(displayName),
      username: p.username || null,
      email: p.email || null,
      phoneNumber: p.phone_number || null,
      avatarUrl: p.avatar_url || null,
      hasJoined: q.hasJoined,
      joinedAt: q.joinedAt,
      quitAt: q.quitAt,
      coursesPassed: q.coursesPassed,
      requiredCourses: q.requiredCourses,
      studyDays: q.studyDays,
      requiredDays: q.requiredDays,
      examsPassed: q.examsPassed,
      requiredExams: q.requiredExams,
      readinessPercent: q.readinessPercent,
      autoQualified: q.autoQualified,
      adminUnlocked: q.adminUnlocked,
      requirementsMet: q.requirementsMet,
      isQualified: q.isQualified,
      isWinner: q.isWinner,
      status: q.status,
      bestScore: q.bestScore,
      bestDurationSeconds: q.bestDurationSeconds,
      attemptsCount: q.attemptsCount,
      lastAttemptAt: q.lastAttemptAt,
      unlockNote: seasonUnlocks[p.id]?.note || null,
    };
  });

  const filterKey = studentOptions?.filter || "all";
  const searchLower = (studentOptions?.search || "").trim().toLowerCase();
  const matchingStudents = allStudents.filter((s) => {
    if (filterKey === "qualified" && !s.isQualified) return false;
    if (filterKey === "in_progress" && !(s.hasJoined && !s.isQualified)) return false;
    if (filterKey === "not_joined" && s.hasJoined) return false;
    if (filterKey === "winners" && !s.isWinner) return false;
    if (!searchLower) return true;
    return (
      s.displayName.toLowerCase().includes(searchLower) ||
      Boolean(s.username && s.username.toLowerCase().includes(searchLower)) ||
      Boolean(s.email && s.email.toLowerCase().includes(searchLower)) ||
      Boolean(s.phoneNumber && s.phoneNumber.toLowerCase().includes(searchLower))
    );
  });

  const shouldPaginate = Boolean(studentOptions && !studentOptions.exportAll);
  const pageSize = Math.min(100, Math.max(5, Number(studentOptions?.pageSize) || 20));
  const totalFiltered = matchingStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(Math.max(1, Number(studentOptions?.page) || 1), totalPages);
  const students = shouldPaginate
    ? matchingStudents.slice((safePage - 1) * pageSize, safePage * pageSize)
    : matchingStudents;

  const seasonLeaderboard = sortLeaderboardEntries(
    snapshot.allLeaderboard.filter((e) => e.seasonId === selectedLeague.seasonId)
  );

  const leagueSummaries = leagues.map((l) => {
    const lp = getParticipationPeriodState(l, nowMs);
    const jd = getJoinDeadlineState(l.joinDeadlineAt, nowMs);
    const ds = getDeletionWarningState(l, nowMs);
    const joinedCount = Object.values(snapshot.allMemberships[l.seasonId] || {}).filter(
      (m) => m?.joined
    ).length;
    return {
      seasonId: l.seasonId,
      seasonName: l.seasonName,
      enabled: l.enabled,
      requiredCourses: l.requiredCourses,
      requiredDays: l.requiredDays,
      requiredExams: l.requiredExams,
      qualificationMonths: l.qualificationMonths,
      periodStartAt: lp.periodStartAt,
      periodEndAt: lp.periodEndAt,
      joinDeadlineAt: jd.joinDeadlineAt,
      countingMode: l.countingMode,
      scheduledAt: l.scheduledAt,
      joinedCount,
      pendingDeletion: ds.pendingDeletion,
      scheduledDeleteAt: ds.scheduledDeleteAt,
      deleteDelayLabel: ds.deleteDelayLabel,
      lastNotice: l.lastNotice,
      notices: normalizeNoticesList(l.notices, l.lastNotice),
      periodEnded: lp.isEnded,
      joinExpired: jd.isExpired,
    };
  });

  return {
    config: {
      ...selectedLeague,
      notices: normalizeNoticesList(selectedLeague.notices, selectedLeague.lastNotice),
    },
    hasAnyLeagues: leagues.length > 0,
    leagues: leagueSummaries,
    period,
    joinDeadline,
    deletion,
    archives,
    serverNow: new Date(nowMs).toISOString(),
    students,
    studentPagination: {
      page: safePage,
      pageSize: shouldPaginate ? pageSize : totalFiltered || pageSize,
      total: totalFiltered,
      totalPages: shouldPaginate ? totalPages : 1,
    },
    leaderboard: seasonLeaderboard,
    counts: {
      total: allStudents.length,
      joined: allStudents.filter((s) => s.hasJoined).length,
      notJoined: allStudents.filter((s) => !s.hasJoined).length,
      qualified: allStudents.filter((s) => s.isQualified).length,
      inProgress: allStudents.filter((s) => s.hasJoined && !s.isQualified).length,
      winners: allStudents.filter((s) => s.isWinner).length,
      adminUnlocked: allStudents.filter((s) => s.adminUnlocked).length,
    },
  };
}

async function buildCompetitionQuestions(
  adminSupabase: SupabaseClient,
  count: number,
  language: string
): Promise<ServerQuizQuestion[]> {
  const targetLang = resolveTargetLang(language);
  const pool: ServerQuizQuestion[] = [];

  try {
    const extSb = await getExternalAdminClient();
    if (extSb) {
      const { data: extQs } = await extSb.from("questions").select("*").limit(200);
      for (const row of extQs || []) {
        const rawChoices = Array.isArray(row.choice)
          ? row.choice
          : typeof row.choice === "string"
          ? (() => {
              try {
                const parsed = JSON.parse(row.choice);
                return Array.isArray(parsed) ? parsed : [];
              } catch {
                return [];
              }
            })()
          : [];
        const ansIdx =
          typeof row.choice_answer === "number"
            ? row.choice_answer
            : Number(row.choice_answer) || 0;
        const ansLetter: "A" | "B" | "C" | "D" =
          ansIdx === 1 ? "B" : ansIdx === 2 ? "C" : ansIdx === 3 ? "D" : "A";
        if (row.title && rawChoices.length >= 2) {
          pool.push({
            id: `ext-q-${row.id}`,
            question: String(row.title),
            option_a: String(rawChoices[0] || "Option A"),
            option_b: String(rawChoices[1] || "Option B"),
            option_c: String(rawChoices[2] || "Option C"),
            option_d: String(rawChoices[3] || "Option D"),
            correct_answer: ansLetter,
            image_url: row.question_image || null,
            explanation: row.explanation || null,
          });
        }
      }
    }
  } catch {}

  if (pool.length < count) {
    const [examQsRes, modQsRes] = await Promise.allSettled([
      adminSupabase.from("exam_questions").select("*").limit(150),
      adminSupabase.from("module_exam_questions").select("*").is("deleted_at", null).limit(150),
    ]);

    const addPrimaryRows = (rows: any[]) => {
      for (const q of rows) {
        const norm = normalizeExamQuestion(q);
        const ans = String(norm.correct_answer || "A").toUpperCase();
        const letter: "A" | "B" | "C" | "D" =
          ans === "B" || ans === "C" || ans === "D" ? ans : "A";
        if (norm.question) {
          pool.push({
            id: String(norm.id),
            question: norm.question,
            option_a: norm.option_a,
            option_b: norm.option_b,
            option_c: norm.option_c,
            option_d: norm.option_d,
            correct_answer: letter,
            image_url: norm.question_image || null,
            explanation: norm.explanation || null,
          });
        }
      }
    };

    if (examQsRes.status === "fulfilled" && Array.isArray(examQsRes.value.data)) {
      addPrimaryRows(examQsRes.value.data);
    }
    if (modQsRes.status === "fulfilled" && Array.isArray(modQsRes.value.data)) {
      addPrimaryRows(modQsRes.value.data);
    }
  }

  if (pool.length < count) {
    const fallbacks = getBuiltinFallbackQuestions("navo-league", count);
    for (const fb of fallbacks) {
      const ans = String(fb.correct_answer || "A").toUpperCase();
      const letter: "A" | "B" | "C" | "D" =
        ans === "B" || ans === "C" || ans === "D" ? ans : "A";
      pool.push({
        id: String(fb.id),
        question: fb.question,
        option_a: fb.option_a,
        option_b: fb.option_b,
        option_c: fb.option_c,
        option_d: fb.option_d,
        correct_answer: letter,
        image_url: fb.question_image || null,
        explanation: fb.explanation || null,
      });
    }
  }

  const shuffled = seededShuffleArray(pool, String(Date.now())).slice(0, count);

  if (targetLang !== "Kinyarwanda") {
    const extItems = shuffled.filter(
      (q) => isExternalModuleId(q.id) || q.id.startsWith("ext-q-")
    );
    if (extItems.length > 0) {
      try {
        const translated = await translateQuestionBatch(
          adminSupabase,
          extItems as any[],
          targetLang,
          "Kinyarwanda"
        );
        const tMap = new Map(translated.map((item: any) => [String(item.id), item]));
        return shuffled.map((q) => {
          const t = tMap.get(q.id);
          if (!t) return q;
          return {
            ...q,
            question: t.question || q.question,
            option_a: t.option_a || q.option_a,
            option_b: t.option_b || q.option_b,
            option_c: t.option_c || q.option_c,
            option_d: t.option_d || q.option_d,
            explanation: t.explanation || q.explanation,
          };
        });
      } catch {
        // Keep base language on translation error
      }
    }
  }

  return shuffled;
}

export async function startNavoLeagueExamSession(
  adminSupabase: SupabaseClient,
  userId: string,
  language: string,
  requestedSeasonId?: string
) {
  const nowMs = Date.now();
  const snapshot = await loadRawActivitySnapshot(adminSupabase);
  const enrolledId = findStudentActiveSeasonId(
    snapshot.leagues,
    snapshot.allMemberships,
    userId
  );
  const config =
    (requestedSeasonId ? snapshot.leagues.find((l) => l.seasonId === requestedSeasonId) : null) ||
    (enrolledId ? snapshot.leagues.find((l) => l.seasonId === enrolledId) : null) ||
    snapshot.leagues[0];

  if (!config) {
    throw new Error("No active Navo League found");
  }
  if (!config.enabled) {
    throw new Error("This Navo League competition is currently paused by Admin");
  }

  const deletion = getDeletionWarningState(config, nowMs);
  if (deletion.pendingDeletion || deletion.isExpiredForRemoval) {
    throw new Error("This league is scheduled for removal and its competition exam is closed.");
  }

  const period = getParticipationPeriodState(config, nowMs);
  if (period.isEnded) {
    throw new Error("Participation for this Navo League period has ended.");
  }

  const schedule = getScheduleState(config.scheduledAt, nowMs);
  if (schedule.hasSchedule && !schedule.isOpen) {
    throw new Error("Navo League competition has not opened yet. Please wait for the countdown.");
  }

  const qualification = buildQualificationFromSnapshot(
    userId,
    config,
    period,
    snapshot,
    nowMs,
    { maskUnjoined: true }
  );
  if (!qualification.hasJoined) {
    throw new Error("You must join this league before qualifying or entering the competition exam.");
  }
  if (!qualification.isQualified) {
    const examMsg =
      config.requiredExams > 0 ? `, ${config.requiredExams} passed practice exams` : "";
    throw new Error(
      `You need at least ${config.requiredCourses} passed courses, ${config.requiredDays} study days${examMsg} (or Admin unlock) to enter.`
    );
  }

  const questions = await buildCompetitionQuestions(
    adminSupabase,
    config.questionCount,
    language
  );

  const sessionId = `nl-sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const startedAt = new Date().toISOString();

  const existingSessions = await readSystemJson<Record<string, StoredQuizSession>>(
    adminSupabase,
    SESSIONS_KEY,
    {}
  );

  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const pruned: Record<string, StoredQuizSession> = {};
  for (const [k, s] of Object.entries(existingSessions || {})) {
    if (s && new Date(s.startedAt).getTime() >= cutoffMs && !s.submitted) {
      pruned[k] = s;
    }
  }

  pruned[sessionId] = {
    sessionId,
    userId,
    seasonId: config.seasonId,
    startedAt,
    durationMinutes: config.durationMinutes,
    passingPercentage: config.passingPercentage,
    questions,
    submitted: false,
  };

  await writeSystemJson(
    adminSupabase,
    SESSIONS_KEY,
    pruned,
    "Active server-side Navo League timed quiz sessions"
  );

  return {
    sessionId,
    seasonId: config.seasonId,
    durationMinutes: config.durationMinutes,
    passingPercentage: config.passingPercentage,
    startedAt,
    questions: questions.map(
      ({ correct_answer: _ans, explanation: _exp, ...clientQ }) => clientQ
    ) as NavoLeagueClientQuestion[],
  };
}

export async function submitNavoLeagueExamSession(
  adminSupabase: SupabaseClient,
  userId: string,
  payload: {
    sessionId: string;
    answers: Record<string, string>;
    durationSeconds?: number;
  }
) {
  const sessions = await readSystemJson<Record<string, StoredQuizSession>>(
    adminSupabase,
    SESSIONS_KEY,
    {}
  );
  const session = sessions?.[payload.sessionId];
  if (!session || session.userId !== userId) {
    throw new Error("Competition session not found or expired");
  }
  if (session.submitted) {
    throw new Error("This competition exam session has already been submitted");
  }

  const config = await readNavoLeagueConfig(adminSupabase, session.seasonId);
  const period = getParticipationPeriodState(config);
  if (period.isEnded) {
    throw new Error("Participation for this Navo League period has ended.");
  }

  const memberships = await readNavoLeagueMemberships(adminSupabase);
  if (!memberships[session.seasonId]?.[userId]?.joined) {
    throw new Error("You are no longer enrolled in this Navo League");
  }

  const now = new Date().toISOString();
  const elapsedServerSec = Math.max(
    1,
    Math.round((Date.now() - new Date(session.startedAt).getTime()) / 1000)
  );
  const maxDurationSec = session.durationMinutes * 60;
  const rawDuration = Number(payload.durationSeconds);
  const durationSeconds =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.min(maxDurationSec, Math.round(rawDuration))
      : Math.min(maxDurationSec, elapsedServerSec);

  let correctAnswers = 0;
  const breakdown = session.questions.map((q) => {
    const selected = payload.answers?.[q.id]
      ? String(payload.answers[q.id]).toUpperCase()
      : null;
    const isCorrect = selected === q.correct_answer;
    if (isCorrect) correctAnswers += 1;
    return {
      questionId: q.id,
      question: q.question,
      selectedAnswer: selected,
      correctAnswer: q.correct_answer,
      isCorrect,
      explanation: q.explanation || null,
    };
  });

  const totalQuestions = Math.max(1, session.questions.length);
  const scorePercentage = Math.round((correctAnswers / totalQuestions) * 100);
  const passed = scorePercentage >= session.passingPercentage;

  const attempt: NavoLeagueAttemptResult = {
    id: `nl-att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    seasonId: session.seasonId,
    scorePercentage,
    correctAnswers,
    totalQuestions,
    durationSeconds,
    passed,
    completedAt: now,
    breakdown,
  };

  session.submitted = true;
  sessions[payload.sessionId] = session;
  await writeSystemJson(
    adminSupabase,
    SESSIONS_KEY,
    sessions,
    "Active server-side Navo League timed quiz sessions"
  );

  const attemptsMap = await readNavoLeagueAttempts(adminSupabase);
  const prevUserAttempts = Array.isArray(attemptsMap[userId]) ? attemptsMap[userId] : [];
  attemptsMap[userId] = [attempt, ...prevUserAttempts].slice(0, 30);
  await writeSystemJson(
    adminSupabase,
    ATTEMPTS_KEY,
    attemptsMap,
    "Navo League student competition exam attempts"
  );

  await recordStudyActivity(adminSupabase, userId).catch(() => {});

  const { data: profile } = await adminSupabase
    .from("user_profiles")
    .select("full_name, first_name, last_name, username, avatar_url")
    .eq("id", userId)
    .maybeSingle();

  const displayName =
    profile?.full_name?.trim() ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim() ||
    profile?.username?.trim() ||
    "Candidate";

  const rawLb = await readSystemJson<NavoLeagueLeaderboardEntry[]>(
    adminSupabase,
    LEADERBOARD_KEY,
    []
  );
  const lb = Array.isArray(rawLb) ? [...rawLb] : [];
  const existingIdx = lb.findIndex(
    (e) => e.userId === userId && e.seasonId === session.seasonId
  );

  if (existingIdx >= 0) {
    const prev = lb[existingIdx];
    const isBetter =
      scorePercentage > prev.bestScore ||
      (scorePercentage === prev.bestScore && durationSeconds < prev.bestDurationSeconds);
    lb[existingIdx] = {
      ...prev,
      displayName,
      initials: getDisplayInitials(displayName),
      avatarUrl: profile?.avatar_url || prev.avatarUrl || null,
      bestScore: isBetter ? scorePercentage : prev.bestScore,
      bestDurationSeconds: isBetter ? durationSeconds : prev.bestDurationSeconds,
      correctAnswers: isBetter ? correctAnswers : prev.correctAnswers,
      totalQuestions: isBetter ? totalQuestions : prev.totalQuestions,
      passed: prev.passed || passed,
      attemptsCount: (prev.attemptsCount || 0) + 1,
      achievedAt: isBetter ? now : prev.achievedAt,
    };
  } else {
    lb.push({
      id: `nl-lb-${userId}-${session.seasonId}`,
      userId,
      seasonId: session.seasonId,
      displayName,
      initials: getDisplayInitials(displayName),
      avatarUrl: profile?.avatar_url || null,
      bestScore: scorePercentage,
      bestDurationSeconds: durationSeconds,
      correctAnswers,
      totalQuestions,
      passed,
      attemptsCount: 1,
      achievedAt: now,
    });
  }

  await writeSystemJson(
    adminSupabase,
    LEADERBOARD_KEY,
    sortLeaderboardEntries(lb),
    "Navo League season leaderboard entries"
  );

  const overview = await getStudentNavoLeagueOverview(adminSupabase, userId, session.seasonId);
  return { attempt, overview };
}

export interface PlatformQualificationData {
  snapshot: RawActivitySnapshot;
  nowMs: number;
}

export async function computePlatformQualificationData(
  adminSupabase: SupabaseClient
): Promise<PlatformQualificationData> {
  const snapshot = await loadRawActivitySnapshot(adminSupabase);
  return {
    snapshot,
    nowMs: Date.now(),
  };
}

export function buildQualificationForUser(
  userId: string,
  data: PlatformQualificationData,
  requestedSeasonId?: string
): NavoLeagueQualification {
  const leagues = data.snapshot.leagues;
  const enrolledId = findStudentActiveSeasonId(
    leagues,
    data.snapshot.allMemberships,
    userId
  );
  const config =
    (requestedSeasonId ? leagues.find((l) => l.seasonId === requestedSeasonId) : null) ||
    (enrolledId ? leagues.find((l) => l.seasonId === enrolledId) : null) ||
    leagues[0] ||
    normalizeLeagueConfig(DEFAULT_NAVO_LEAGUE_CONFIG);
  const period = getParticipationPeriodState(config, data.nowMs);
  return buildQualificationFromSnapshot(userId, config, period, data.snapshot, data.nowMs);
}

