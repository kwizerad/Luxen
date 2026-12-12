import type { SupabaseClient } from "@supabase/supabase-js";
import { CACHE_KEYS, invalidateCache } from "@/lib/server-cache";

const LEDGER_KEY = "navo_study_ledger_v1";

export interface StudyLedgerRecord {
  days: Record<string, boolean>;
  extLessons: Record<string, { completed: boolean; moduleId: string; updatedAt: string }>;
  extPassedModules: Record<string, { passed: boolean; passedAt: string; bestScore?: number | null }>;
}

export type StudyLedgerStore = Record<string, StudyLedgerRecord>;

export function toKigaliDateKey(input?: string | number | Date | null): string | null {
  try {
    const d = input ? new Date(input) : new Date();
    if (Number.isNaN(d.getTime())) return null;
    // Africa/Kigali is permanently UTC+2 (no DST)
    const kigali = new Date(d.getTime() + 2 * 60 * 60 * 1000);
    return kigali.toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

export async function readStudyLedger(
  adminSupabase: SupabaseClient
): Promise<StudyLedgerStore> {
  try {
    const { data, error } = await adminSupabase
      .from("system_config")
      .select("value")
      .eq("key", LEDGER_KEY)
      .maybeSingle();
    if (error || !data?.value) return {};
    const parsed = JSON.parse(String(data.value));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as StudyLedgerStore;
  } catch {
    return {};
  }
}

async function writeStudyLedger(
  adminSupabase: SupabaseClient,
  store: StudyLedgerStore
): Promise<void> {
  const { error } = await adminSupabase.from("system_config").upsert(
    {
      key: LEDGER_KEY,
      value: JSON.stringify(store),
      description: "Per-student Kigali study-day ledger and external course progress",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  if (error) throw error;
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
}

function ensureUserRecord(store: StudyLedgerStore, userId: string): StudyLedgerRecord {
  const cur = store[userId];
  if (cur && typeof cur === "object") {
    return {
      days: cur.days && typeof cur.days === "object" ? cur.days : {},
      extLessons: cur.extLessons && typeof cur.extLessons === "object" ? cur.extLessons : {},
      extPassedModules:
        cur.extPassedModules && typeof cur.extPassedModules === "object"
          ? cur.extPassedModules
          : {},
    };
  }
  return { days: {}, extLessons: {}, extPassedModules: {} };
}

export async function recordStudyActivity(
  adminSupabase: SupabaseClient,
  userId: string,
  opts?: {
    dateKey?: string | null;
    extModuleId?: string | null;
    extLessonId?: string | null;
    lessonCompleted?: boolean;
    extPassedModuleId?: string | null;
    bestScore?: number | null;
  }
): Promise<void> {
  if (!userId) return;
  const store = await readStudyLedger(adminSupabase);
  const rec = ensureUserRecord(store, userId);

  const dayKey = opts?.dateKey || toKigaliDateKey();
  if (dayKey) {
    rec.days[dayKey] = true;
  }

  const now = new Date().toISOString();
  if (opts?.extLessonId && opts?.extModuleId) {
    const prev = rec.extLessons[opts.extLessonId];
    rec.extLessons[opts.extLessonId] = {
      completed: Boolean(opts.lessonCompleted) || Boolean(prev?.completed),
      moduleId: String(opts.extModuleId),
      updatedAt: now,
    };
  }

  if (opts?.extPassedModuleId) {
    const prevMod = rec.extPassedModules[opts.extPassedModuleId];
    const nextScore =
      typeof opts.bestScore === "number"
        ? Math.max(Number(prevMod?.bestScore ?? 0), opts.bestScore)
        : prevMod?.bestScore ?? null;
    rec.extPassedModules[opts.extPassedModuleId] = {
      passed: true,
      passedAt: prevMod?.passedAt || now,
      ...(nextScore !== null ? { bestScore: nextScore } : {}),
    };
  }

  store[userId] = rec;
  await writeStudyLedger(adminSupabase, store);
}

export async function syncExternalStudyData(
  adminSupabase: SupabaseClient,
  userId: string,
  payload: {
    completedLessons?: Array<{ lessonId: string; moduleId: string }>;
    passedModuleIds?: string[];
  }
): Promise<void> {
  if (!userId) return;
  const completedLessons = Array.isArray(payload.completedLessons) ? payload.completedLessons : [];
  const passedModuleIds = Array.isArray(payload.passedModuleIds) ? payload.passedModuleIds : [];
  if (completedLessons.length === 0 && passedModuleIds.length === 0) return;

  const store = await readStudyLedger(adminSupabase);
  const rec = ensureUserRecord(store, userId);
  let changed = false;
  const now = new Date().toISOString();
  const todayKey = toKigaliDateKey();

  for (const item of completedLessons) {
    if (!item?.lessonId || !item?.moduleId) continue;
    const prev = rec.extLessons[item.lessonId];
    if (!prev?.completed) {
      rec.extLessons[item.lessonId] = {
        completed: true,
        moduleId: String(item.moduleId),
        updatedAt: now,
      };
      if (todayKey) rec.days[todayKey] = true;
      changed = true;
    }
  }

  for (const modId of passedModuleIds) {
    if (!modId) continue;
    if (!rec.extPassedModules[modId]?.passed) {
      rec.extPassedModules[modId] = { passed: true, passedAt: now };
      if (todayKey) rec.days[todayKey] = true;
      changed = true;
    }
  }

  if (changed) {
    store[userId] = rec;
    await writeStudyLedger(adminSupabase, store);
  }
}

export interface StudyDaysWindowFilter {
  startMs: number;
  endMs: number;
  startDayKey: string;
  endDayKey: string;
}

export async function computeStudyDaysMap(
  adminSupabase: SupabaseClient,
  ledgerInput?: StudyLedgerStore,
  rows?: {
    lessonProgressRows?: Array<{
      user_id?: string | null;
      completed_at?: string | null;
      updated_at?: string | null;
      created_at?: string | null;
    }>;
    moduleProgressRows?: Array<{
      user_id?: string | null;
      completed_at?: string | null;
      updated_at?: string | null;
    }>;
    examAttemptsRows?: Array<{
      user_id?: string | null;
      completed_at?: string | null;
      started_at?: string | null;
      created_at?: string | null;
    }>;
    moduleExamAttemptsRows?: Array<{
      user_id?: string | null;
      completed_at?: string | null;
      started_at?: string | null;
      created_at?: string | null;
    }>;
  },
  windowFilter?: StudyDaysWindowFilter | null
): Promise<Map<string, Set<string>>> {
  const ledger = ledgerInput ?? (await readStudyLedger(adminSupabase));
  const map = new Map<string, Set<string>>();

  const isTsInWindow = (ts?: string | number | null): boolean => {
    if (!windowFilter) return Boolean(ts);
    if (!ts) return false;
    const ms = new Date(ts).getTime();
    if (!Number.isFinite(ms)) return false;
    return ms >= windowFilter.startMs && ms <= windowFilter.endMs;
  };

  const addDay = (uid: string | null | undefined, dateKey: string | null) => {
    if (!uid || !dateKey) return;
    if (
      windowFilter &&
      (dateKey < windowFilter.startDayKey || dateKey > windowFilter.endDayKey)
    ) {
      return;
    }
    let set = map.get(uid);
    if (!set) {
      set = new Set<string>();
      map.set(uid, set);
    }
    set.add(dateKey);
  };

  for (const [uid, rec] of Object.entries(ledger)) {
    for (const [dayKey, flag] of Object.entries(rec?.days || {})) {
      if (flag) addDay(uid, dayKey);
    }
    for (const les of Object.values(rec?.extLessons || {})) {
      if (les?.updatedAt && isTsInWindow(les.updatedAt)) {
        addDay(uid, toKigaliDateKey(les.updatedAt));
      }
    }
    for (const mod of Object.values(rec?.extPassedModules || {})) {
      if (mod?.passedAt && isTsInWindow(mod.passedAt)) {
        addDay(uid, toKigaliDateKey(mod.passedAt));
      }
    }
  }

  for (const lp of rows?.lessonProgressRows || []) {
    const ts = lp.completed_at || lp.updated_at || lp.created_at;
    if (isTsInWindow(ts)) addDay(lp.user_id, toKigaliDateKey(ts));
  }
  for (const mp of rows?.moduleProgressRows || []) {
    const ts = mp.completed_at || mp.updated_at;
    if (isTsInWindow(ts)) addDay(mp.user_id, toKigaliDateKey(ts));
  }
  for (const ex of rows?.examAttemptsRows || []) {
    const ts = ex.completed_at || ex.started_at || ex.created_at;
    if (isTsInWindow(ts)) addDay(ex.user_id, toKigaliDateKey(ts));
  }
  for (const mex of rows?.moduleExamAttemptsRows || []) {
    const ts = mex.completed_at || mex.started_at || mex.created_at;
    if (isTsInWindow(ts)) addDay(mex.user_id, toKigaliDateKey(ts));
  }

  return map;
}
