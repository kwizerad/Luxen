import type { SupabaseClient } from "@supabase/supabase-js";
import { CACHE_KEYS, getCached, invalidateCache } from "@/lib/server-cache";
import { getExternalAdminClient, isExternalModuleId } from "@/lib/supabase/external";
import {
  DEFAULT_NAVO_LEAGUE_CONFIG,
  computeReadinessPercent,
  getCurrentKigaliMonthStartIso,
  getDisplayInitials,
  getParticipationPeriodState,
  getScheduleState,
  sortLeaderboardEntries,
  type NavoLeagueAdminStudentRow,
  type NavoLeagueAttemptResult,
  type NavoLeagueCandidatePublic,
  type NavoLeagueClientQuestion,
  type NavoLeagueConfig,
  type NavoLeagueLeaderboardEntry,
  type NavoLeagueManualUnlock,
  type NavoLeagueMembership,
  type NavoLeaguePeriodState,
  type NavoLeagueQualification,
} from "@/lib/navo-league";
import {
  computeStudyDaysMap,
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
const UNLOCKS_KEY = "navo_league_unlocks_v1";
const MEMBERSHIPS_KEY = "navo_league_memberships_v1";
const LEADERBOARD_KEY = "navo_league_entries_v1";
const ATTEMPTS_KEY = "navo_league_attempts_v1";
const SESSIONS_KEY = "navo_league_sessions_v1";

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

async function readSystemJson<T>(
  adminSupabase: SupabaseClient,
  key: string,
  fallback: T
): Promise<T> {
  try {
    const { data, error } = await adminSupabase
      .from("system_config")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error || !data?.value) return fallback;
    const parsed = JSON.parse(String(data.value));
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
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

export async function readNavoLeagueConfig(
  adminSupabase: SupabaseClient
): Promise<NavoLeagueConfig> {
  const raw = await readSystemJson<Partial<NavoLeagueConfig>>(
    adminSupabase,
    CONFIG_KEY,
    {}
  );
  const rawStartValid =
    typeof raw.periodStartAt === "string" &&
    !Number.isNaN(new Date(raw.periodStartAt).getTime());
  const periodStartAt = rawStartValid
    ? new Date(raw.periodStartAt as string).toISOString()
    : getCurrentKigaliMonthStartIso();

  const normalized: NavoLeagueConfig = {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_NAVO_LEAGUE_CONFIG.enabled,
    seasonId:
      typeof raw.seasonId === "string" && raw.seasonId.trim()
        ? raw.seasonId.trim()
        : DEFAULT_NAVO_LEAGUE_CONFIG.seasonId,
    seasonName:
      typeof raw.seasonName === "string" && raw.seasonName.trim()
        ? raw.seasonName.trim().slice(0, 120)
        : DEFAULT_NAVO_LEAGUE_CONFIG.seasonName,
    requiredCourses: Math.min(
      50,
      Math.max(1, Number(raw.requiredCourses) || DEFAULT_NAVO_LEAGUE_CONFIG.requiredCourses)
    ),
    requiredDays: Math.min(
      365,
      Math.max(1, Number(raw.requiredDays) || DEFAULT_NAVO_LEAGUE_CONFIG.requiredDays)
    ),
    qualificationMonths: Math.min(
      24,
      Math.max(
        1,
        Math.round(
          Number(raw.qualificationMonths) || DEFAULT_NAVO_LEAGUE_CONFIG.qualificationMonths
        )
      )
    ),
    periodStartAt,
    customMessage:
      typeof raw.customMessage === "string" && raw.customMessage.trim()
        ? raw.customMessage.trim().slice(0, 320)
        : null,
    scheduledAt:
      typeof raw.scheduledAt === "string" && !Number.isNaN(new Date(raw.scheduledAt).getTime())
        ? new Date(raw.scheduledAt).toISOString()
        : null,
    questionCount: Math.min(
      50,
      Math.max(5, Number(raw.questionCount) || DEFAULT_NAVO_LEAGUE_CONFIG.questionCount)
    ),
    durationMinutes: Math.min(
      180,
      Math.max(5, Number(raw.durationMinutes) || DEFAULT_NAVO_LEAGUE_CONFIG.durationMinutes)
    ),
    passingPercentage: Math.min(
      100,
      Math.max(40, Number(raw.passingPercentage) || DEFAULT_NAVO_LEAGUE_CONFIG.passingPercentage)
    ),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : DEFAULT_NAVO_LEAGUE_CONFIG.updatedAt,
  };

  // Persist initial periodStartAt once so the 1-month window stays anchored across month boundaries
  if (!rawStartValid) {
    await writeSystemJson(
      adminSupabase,
      CONFIG_KEY,
      normalized,
      "Navo League qualification thresholds, schedule, and competition settings"
    ).catch(() => {});
  }

  return normalized;
}

export async function saveNavoLeagueConfig(
  adminSupabase: SupabaseClient,
  patch: Partial<NavoLeagueConfig>
): Promise<NavoLeagueConfig> {
  const current = await readNavoLeagueConfig(adminSupabase);

  let nextScheduledAt = current.scheduledAt;
  if (patch.scheduledAt !== undefined) {
    if (!patch.scheduledAt) {
      nextScheduledAt = null;
    } else {
      const parsed = new Date(patch.scheduledAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error("Invalid competition date and time");
      }
      nextScheduledAt = parsed.toISOString();
    }
  }

  let nextPeriodStartAt = current.periodStartAt || getCurrentKigaliMonthStartIso();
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

  const nextCustomMessage =
    patch.customMessage !== undefined
      ? typeof patch.customMessage === "string" && patch.customMessage.trim()
        ? patch.customMessage.trim().slice(0, 320)
        : null
      : current.customMessage;

  const next: NavoLeagueConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : current.enabled,
    seasonId:
      typeof patch.seasonId === "string" && patch.seasonId.trim()
        ? patch.seasonId.trim()
        : current.seasonId,
    seasonName:
      typeof patch.seasonName === "string" && patch.seasonName.trim()
        ? patch.seasonName.trim().slice(0, 120)
        : current.seasonName,
    requiredCourses:
      patch.requiredCourses !== undefined
        ? Math.min(50, Math.max(1, Math.round(Number(patch.requiredCourses) || 6)))
        : current.requiredCourses,
    requiredDays:
      patch.requiredDays !== undefined
        ? Math.min(365, Math.max(1, Math.round(Number(patch.requiredDays) || 6)))
        : current.requiredDays,
    qualificationMonths:
      patch.qualificationMonths !== undefined
        ? Math.min(24, Math.max(1, Math.round(Number(patch.qualificationMonths) || 1)))
        : current.qualificationMonths,
    periodStartAt: nextPeriodStartAt,
    customMessage: nextCustomMessage,
    scheduledAt: nextScheduledAt,
    questionCount:
      patch.questionCount !== undefined
        ? Math.min(50, Math.max(5, Math.round(Number(patch.questionCount) || 20)))
        : current.questionCount,
    durationMinutes:
      patch.durationMinutes !== undefined
        ? Math.min(180, Math.max(5, Math.round(Number(patch.durationMinutes) || 20)))
        : current.durationMinutes,
    passingPercentage:
      patch.passingPercentage !== undefined
        ? Math.min(100, Math.max(40, Math.round(Number(patch.passingPercentage) || 70)))
        : current.passingPercentage,
    updatedAt: new Date().toISOString(),
  };

  await writeSystemJson(
    adminSupabase,
    CONFIG_KEY,
    next,
    "Navo League qualification thresholds, schedule, and competition settings"
  );
  return next;
}

export async function readNavoLeagueUnlocks(
  adminSupabase: SupabaseClient
): Promise<Record<string, NavoLeagueManualUnlock>> {
  const raw = await readSystemJson<Record<string, NavoLeagueManualUnlock>>(
    adminSupabase,
    UNLOCKS_KEY,
    {}
  );
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export async function setStudentNavoUnlock(
  adminSupabase: SupabaseClient,
  userId: string,
  unlocked: boolean,
  adminUserId: string,
  note?: string | null
): Promise<Record<string, NavoLeagueManualUnlock>> {
  const unlocks = await readNavoLeagueUnlocks(adminSupabase);
  if (unlocked) {
    unlocks[userId] = {
      unlocked: true,
      unlockedBy: adminUserId,
      note: note ? String(note).trim().slice(0, 200) : null,
      updatedAt: new Date().toISOString(),
    };
  } else {
    delete unlocks[userId];
  }
  await writeSystemJson(
    adminSupabase,
    UNLOCKS_KEY,
    unlocks,
    "Admin manual Navo League qualification overrides"
  );
  return unlocks;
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

export async function joinNavoLeagueSeason(
  adminSupabase: SupabaseClient,
  userId: string
): Promise<NavoLeagueMembership> {
  const config = await readNavoLeagueConfig(adminSupabase);
  if (!config.enabled) {
    throw new Error("Navo League is currently disabled by Admin");
  }
  const period = getParticipationPeriodState(config);
  if (period.isEnded) {
    throw new Error("Participation for this Navo League month period has ended.");
  }

  const all = await readNavoLeagueMemberships(adminSupabase);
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
  return membership;
}

export async function quitNavoLeagueSeason(
  adminSupabase: SupabaseClient,
  userId: string
): Promise<NavoLeagueMembership> {
  const config = await readNavoLeagueConfig(adminSupabase);
  const all = await readNavoLeagueMemberships(adminSupabase);
  const seasonMap =
    all[config.seasonId] && typeof all[config.seasonId] === "object"
      ? { ...all[config.seasonId] }
      : {};
  const prev = seasonMap[userId];
  const now = new Date().toISOString();
  const membership: NavoLeagueMembership = {
    joined: false,
    joinedAt: prev?.joinedAt || null,
    quitAt: now,
  };
  seasonMap[userId] = membership;
  all[config.seasonId] = seasonMap;

  await writeSystemJson(
    adminSupabase,
    MEMBERSHIPS_KEY,
    all,
    "Per-season student Navo League opt-in memberships"
  );
  return membership;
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
  newSeasonName?: string
): Promise<NavoLeagueConfig> {
  const current = await readNavoLeagueConfig(adminSupabase);
  const numMatch = current.seasonId.match(/(\d+)$/);
  const nextNum = numMatch ? Number(numMatch[1]) + 1 : 2;
  const nextSeasonId = `season-${nextNum}`;

  return saveNavoLeagueConfig(adminSupabase, {
    seasonId: nextSeasonId,
    seasonName: newSeasonName?.trim() || `Navo League Season ${nextNum}`,
    periodStartAt: getCurrentKigaliMonthStartIso(),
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

  const settingsByMod = new Map<string, { status?: string | null; question_count?: number | null }>();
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

export interface ComputedNavoUserData {
  config: NavoLeagueConfig;
  period: NavoLeaguePeriodState;
  studyDaysMap: Map<string, Set<string>>;
  passedCoursesMap: Map<string, number>;
  unlocks: Record<string, NavoLeagueManualUnlock>;
  memberships: Record<string, NavoLeagueMembership>;
  leaderboard: NavoLeagueLeaderboardEntry[];
  attemptsByUser: Record<string, NavoLeagueAttemptResult[]>;
}

export async function computePlatformQualificationData(
  adminSupabase: SupabaseClient
): Promise<ComputedNavoUserData> {
  const [
    config,
    ledger,
    unlocks,
    allMemberships,
    leaderboard,
    attemptsByUser,
    curriculum,
    lessonProgRes,
    moduleProgRes,
    examAttRes,
    modExamAttRes,
  ] = await Promise.all([
    readNavoLeagueConfig(adminSupabase),
    readStudyLedger(adminSupabase),
    readNavoLeagueUnlocks(adminSupabase),
    readNavoLeagueMemberships(adminSupabase),
    readNavoLeagueLeaderboard(adminSupabase),
    readNavoLeagueAttempts(adminSupabase),
    loadCurriculumSnapshot(adminSupabase),
    adminSupabase
      .from("student_lesson_progress")
      .select("user_id, lesson_id, module_id, completed, updated_at, completed_at, created_at"),
    adminSupabase
      .from("student_module_progress")
      .select("user_id, module_id, exam_passed, lessons_completed, total_lessons, completed_at, updated_at"),
    adminSupabase
      .from("exam_attempts")
      .select("user_id, completed_at, started_at, created_at"),
    adminSupabase
      .from("module_exam_attempts")
      .select("user_id, module_id, passed, score_percentage, completed_at, started_at, created_at"),
  ]);

  const nowMs = Date.now();
  const period = getParticipationPeriodState(config, nowMs);
  const effectiveEndMs = Math.min(nowMs, period.periodEndMs);
  const startDayKey = toKigaliDateKey(period.periodStartMs) || "0000-00-00";
  const endDayKey = toKigaliDateKey(effectiveEndMs) || "9999-12-31";

  const isTsInPeriod = (ts?: string | number | null): boolean => {
    if (!ts) return false;
    const ms = new Date(ts).getTime();
    if (!Number.isFinite(ms)) return false;
    return ms >= period.periodStartMs && ms <= effectiveEndMs;
  };

  const lessonRows = Array.isArray(lessonProgRes.data) ? lessonProgRes.data : [];
  const moduleRows = Array.isArray(moduleProgRes.data) ? moduleProgRes.data : [];
  const examRows = Array.isArray(examAttRes.data) ? examAttRes.data : [];
  const modExamRows = Array.isArray(modExamAttRes.data) ? modExamAttRes.data : [];

  const studyDaysMap = await computeStudyDaysMap(
    adminSupabase,
    ledger,
    {
      lessonProgressRows: lessonRows,
      moduleProgressRows: moduleRows,
      examAttemptsRows: examRows,
      moduleExamAttemptsRows: modExamRows,
    },
    {
      startMs: period.periodStartMs,
      endMs: effectiveEndMs,
      startDayKey,
      endDayKey,
    }
  );

  // Track all completed lessons & their latest completion timestamp per user
  const completedLessonsByUser = new Map<string, Map<string, number>>();
  for (const row of lessonRows) {
    if (!row.user_id || !row.completed || !row.lesson_id) continue;
    const tsRaw = row.completed_at || row.updated_at || row.created_at;
    const tsMs = tsRaw ? new Date(tsRaw).getTime() : NaN;
    let map = completedLessonsByUser.get(row.user_id);
    if (!map) {
      map = new Map<string, number>();
      completedLessonsByUser.set(row.user_id, map);
    }
    map.set(String(row.lesson_id), Number.isFinite(tsMs) ? tsMs : 0);
  }

  const passedModuleIdsByUser = new Map<string, Set<string>>();
  const addPassedModule = (uid: string | null | undefined, modId: string | null | undefined) => {
    if (!uid || !modId) return;
    let set = passedModuleIdsByUser.get(uid);
    if (!set) {
      set = new Set<string>();
      passedModuleIdsByUser.set(uid, set);
    }
    set.add(modId);
  };

  const moduleMetaMap = new Map(curriculum.internalModules.map((m) => [m.id, m]));

  for (const mp of moduleRows) {
    if (!mp.user_id || !mp.module_id) continue;
    if (!isTsInPeriod(mp.completed_at || mp.updated_at)) continue;
    const modMeta = moduleMetaMap.get(String(mp.module_id));
    if (mp.exam_passed) {
      addPassedModule(mp.user_id, String(mp.module_id));
    } else if (modMeta && !modMeta.hasExam) {
      const totalL = Number(mp.total_lessons || modMeta.lessonIds.length || 0);
      const doneL = Number(mp.lessons_completed || 0);
      if (mp.completed_at || (totalL > 0 && doneL >= totalL)) {
        addPassedModule(mp.user_id, String(mp.module_id));
      }
    }
  }

  for (const att of modExamRows) {
    if (!att.user_id || !att.module_id) continue;
    if (!isTsInPeriod(att.completed_at || att.started_at || att.created_at)) continue;
    if (att.passed || Number(att.score_percentage || 0) >= 70) {
      addPassedModule(att.user_id, String(att.module_id));
    }
  }

  for (const [uid, doneLessonMap] of completedLessonsByUser.entries()) {
    for (const mod of curriculum.internalModules) {
      if (!mod.hasExam && mod.lessonIds.length > 0) {
        if (mod.lessonIds.every((lid) => doneLessonMap.has(lid))) {
          const latestLessonMs = mod.lessonIds.reduce(
            (max, lid) => Math.max(max, doneLessonMap.get(lid) || 0),
            0
          );
          if (latestLessonMs >= period.periodStartMs && latestLessonMs <= effectiveEndMs) {
            addPassedModule(uid, mod.id);
          }
        }
      }
    }
  }

  for (const [uid, record] of Object.entries(ledger as StudyLedgerStore)) {
    for (const [modId, passInfo] of Object.entries(record.extPassedModules || {})) {
      if (passInfo?.passed && isTsInPeriod(passInfo.passedAt)) {
        addPassedModule(uid, modId);
      }
    }
    for (const extCh of curriculum.extChapters) {
      if (!extCh.hasExam && extCh.lessonIds.length > 0) {
        const allDone = extCh.lessonIds.every((lid) => record.extLessons?.[lid]?.completed);
        if (allDone) {
          const latestExtMs = extCh.lessonIds.reduce((max, lid) => {
            const ms = record.extLessons?.[lid]?.updatedAt
              ? new Date(record.extLessons[lid].updatedAt).getTime()
              : 0;
            return Number.isFinite(ms) ? Math.max(max, ms) : max;
          }, 0);
          if (latestExtMs >= period.periodStartMs && latestExtMs <= effectiveEndMs) {
            addPassedModule(uid, extCh.id);
          }
        }
      }
    }
  }

  const passedCoursesMap = new Map<string, number>();
  for (const [uid, modSet] of passedModuleIdsByUser.entries()) {
    passedCoursesMap.set(uid, modSet.size);
  }

  const seasonLeaderboard = leaderboard.filter((e) => e.seasonId === config.seasonId);
  const memberships = allMemberships[config.seasonId] || {};

  return {
    config,
    period,
    studyDaysMap,
    passedCoursesMap,
    unlocks,
    memberships,
    leaderboard: sortLeaderboardEntries(seasonLeaderboard),
    attemptsByUser,
  };
}

export function buildQualificationForUser(
  userId: string,
  data: ComputedNavoUserData
): NavoLeagueQualification {
  const {
    config,
    studyDaysMap,
    passedCoursesMap,
    unlocks,
    memberships,
    leaderboard,
    attemptsByUser,
  } = data;
  const membership = memberships[userId];
  const hasJoined = Boolean(membership?.joined);
  const coursesPassed = passedCoursesMap.get(userId) || 0;
  const studyDays = studyDaysMap.get(userId)?.size || 0;
  const autoQualified =
    coursesPassed >= config.requiredCourses && studyDays >= config.requiredDays;
  const adminUnlocked = Boolean(unlocks[userId]?.unlocked);
  const requirementsMet = autoQualified || adminUnlocked;
  // User must join Navo League before getting qualified
  const isQualified = hasJoined && requirementsMet;
  const readinessPercent = adminUnlocked
    ? 100
    : computeReadinessPercent(
        coursesPassed,
        config.requiredCourses,
        studyDays,
        config.requiredDays
      );

  const lbEntry = leaderboard.find((e) => e.userId === userId);
  const userAttempts = (attemptsByUser[userId] || []).filter((a) => a.seasonId === config.seasonId);
  const isWinner = Boolean(lbEntry?.passed);

  return {
    userId,
    hasJoined,
    joinedAt: membership?.joinedAt || null,
    quitAt: membership?.quitAt || null,
    coursesPassed,
    requiredCourses: config.requiredCourses,
    studyDays,
    requiredDays: config.requiredDays,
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

export async function getStudentNavoLeagueOverview(
  adminSupabase: SupabaseClient,
  userId: string
) {
  const config = await readNavoLeagueConfig(adminSupabase);
  const period = getParticipationPeriodState(config);
  if (!config.enabled) {
    return {
      disabled: true,
      config,
      period,
      serverNow: new Date().toISOString(),
      schedule: getScheduleState(config.scheduledAt),
      qualification: {
        userId,
        hasJoined: false,
        joinedAt: null,
        quitAt: null,
        coursesPassed: 0,
        requiredCourses: config.requiredCourses,
        studyDays: 0,
        requiredDays: config.requiredDays,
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
      readyCandidatesCount: 0,
      inProgressCandidatesCount: 0,
      leaderboard: [],
      attempts: [],
    };
  }

  const [data, profilesRes] = await Promise.all([
    computePlatformQualificationData(adminSupabase),
    adminSupabase
      .from("user_profiles")
      .select("id, full_name, first_name, last_name, username, avatar_url, role, banned")
      .eq("banned", false),
  ]);

  const profiles = Array.isArray(profilesRes.data) ? profilesRes.data : [];
  const qualification = buildQualificationForUser(userId, data);

  const candidates: NavoLeagueCandidatePublic[] = [];
  for (const p of profiles) {
    if (!p?.id) continue;
    const roleStr = String(p.role || "Student").toLowerCase();
    const q = buildQualificationForUser(p.id, data);
    // Only students who actively joined Navo League appear in the competition candidate list
    if (!q.hasJoined) {
      continue;
    }
    if (roleStr === "admin" && q.coursesPassed === 0 && q.studyDays === 0 && p.id !== userId) {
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

  const userAttempts = (data.attemptsByUser[userId] || [])
    .filter((a) => a.seasonId === data.config.seasonId)
    .slice(0, 10);

  return {
    config: data.config,
    period: data.period,
    serverNow: new Date().toISOString(),
    schedule: getScheduleState(data.config.scheduledAt),
    qualification,
    candidates: candidates.slice(0, 80),
    readyCandidatesCount: candidates.filter((c) => c.isReady).length,
    inProgressCandidatesCount: candidates.filter((c) => !c.isReady).length,
    leaderboard: data.leaderboard,
    attempts: userAttempts,
  };
}

export async function getAdminNavoLeagueWorkspace(adminSupabase: SupabaseClient) {
  const [data, profilesRes] = await Promise.all([
    computePlatformQualificationData(adminSupabase),
    adminSupabase
      .from("user_profiles")
      .select("id, full_name, first_name, last_name, username, email, phone_number, avatar_url, role, banned")
      .order("created_at", { ascending: false }),
  ]);

  const profiles = Array.isArray(profilesRes.data) ? profilesRes.data : [];
  const students: NavoLeagueAdminStudentRow[] = profiles.map((p: any) => {
    const q = buildQualificationForUser(p.id, data);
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
      unlockNote: data.unlocks[p.id]?.note || null,
    };
  });

  return {
    config: data.config,
    period: data.period,
    serverNow: new Date().toISOString(),
    schedule: getScheduleState(data.config.scheduledAt),
    students,
    leaderboard: data.leaderboard,
    counts: {
      total: students.length,
      joined: students.filter((s) => s.hasJoined).length,
      notJoined: students.filter((s) => !s.hasJoined).length,
      qualified: students.filter((s) => s.isQualified).length,
      inProgress: students.filter((s) => s.hasJoined && !s.isQualified).length,
      winners: students.filter((s) => s.isWinner).length,
      adminUnlocked: students.filter((s) => s.adminUnlocked).length,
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
          typeof row.choice_answer === "number" ? row.choice_answer : Number(row.choice_answer) || 0;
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
    const extItems = shuffled.filter((q) => isExternalModuleId(q.id) || q.id.startsWith("ext-q-"));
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
  language: string
) {
  const data = await computePlatformQualificationData(adminSupabase);
  if (!data.config.enabled) {
    throw new Error("Navo League competition is currently paused by Admin");
  }

  if (data.period.isEnded) {
    throw new Error("Participation for this Navo League month period has ended.");
  }

  const schedule = getScheduleState(data.config.scheduledAt);
  if (schedule.hasSchedule && !schedule.isOpen) {
    throw new Error("Navo League competition has not opened yet. Please wait for the countdown.");
  }

  const qualification = buildQualificationForUser(userId, data);
  if (!qualification.hasJoined) {
    throw new Error("You must join Navo League before qualifying or entering the competition exam.");
  }
  if (!qualification.isQualified) {
    throw new Error(
      `You need at least ${data.config.requiredCourses} passed courses and ${data.config.requiredDays} study days (or Admin unlock) to enter Navo League.`
    );
  }

  const questions = await buildCompetitionQuestions(
    adminSupabase,
    data.config.questionCount,
    language
  );

  const sessionId = `nl-sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const startedAt = new Date().toISOString();

  const existingSessions = await readSystemJson<Record<string, StoredQuizSession>>(
    adminSupabase,
    SESSIONS_KEY,
    {}
  );

  // Prune old sessions (> 24h) to keep system_config compact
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
    seasonId: data.config.seasonId,
    startedAt,
    durationMinutes: data.config.durationMinutes,
    passingPercentage: data.config.passingPercentage,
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
    seasonId: data.config.seasonId,
    durationMinutes: data.config.durationMinutes,
    passingPercentage: data.config.passingPercentage,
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
  const config = await readNavoLeagueConfig(adminSupabase);
  const period = getParticipationPeriodState(config);
  if (period.isEnded) {
    throw new Error("Participation for this Navo League month period has ended.");
  }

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

  const memberships = await readNavoLeagueMemberships(adminSupabase);
  if (!memberships[session.seasonId]?.[userId]?.joined) {
    throw new Error("You are no longer enrolled in Navo League for this season");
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

  // Record attempt
  const attemptsMap = await readNavoLeagueAttempts(adminSupabase);
  const prevUserAttempts = Array.isArray(attemptsMap[userId]) ? attemptsMap[userId] : [];
  attemptsMap[userId] = [attempt, ...prevUserAttempts].slice(0, 30);
  await writeSystemJson(
    adminSupabase,
    ATTEMPTS_KEY,
    attemptsMap,
    "Navo League student competition exam attempts"
  );

  // Record study activity day
  await recordStudyActivity(adminSupabase, userId).catch(() => {});

  // Update leaderboard with best score (ties broken by fastest duration)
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

  const overview = await getStudentNavoLeagueOverview(adminSupabase, userId);

  return { attempt, overview };
}
