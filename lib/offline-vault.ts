"use client";

import { useCallback, useEffect, useState } from "react";
import type { CourseLesson, CourseModule, ExamAttempt, ExamQuestion } from "@/lib/database.types";
import type { RoadSignCard } from "@/lib/offline-study";
import { saveCourseForOfflineStudy } from "@/lib/offline-study";
import { studentCache } from "@/lib/student-cache";
import { getIsOfflineNow } from "@/lib/offline-status";
import { getBrowserExamRecordsAsync } from "@/lib/browser-exam-history";
import { preloadOSAppModules } from "@/components/os/os-view-preload";
import { createClient } from "@/lib/supabase/client";
import { authFetch, secureApiPost } from "@/lib/e2e-crypto";
import { loadCourseByLanguage } from "@/app/dashboard/actions/course";
import { isUUID } from "@/lib/utils";

export const OFFLINE_MIN_VIEWED_QUESTIONS = 50;
export const MAX_VAULT_QUESTIONS = 1500;
const VAULT_CACHE_KEY = "offline_viewed_vault_v1";
const VAULT_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
const OFFLINE_STUDY_CACHE_NAME = "navo-offline-study-v1";
export const OFFLINE_VAULT_UPDATED_EVENT = "navo-offline-vault-updated";

export interface OfflineVaultQuestion extends ExamQuestion {
  language?: string;
  viewedAt: number;
}

export interface OfflineViewedVault {
  version: 1;
  userId: string;
  updatedAt: number;
  lastBackgroundSyncAt?: number;
  questionIds: string[];
  questions: Record<string, OfflineVaultQuestion>;
  viewedModuleIds: string[];
  viewedLessonIds: string[];
  viewedTopicKeys: string[];
  viewedRoadSignIds: string[];
}

export interface OfflineVaultSummary {
  viewedQuestionsCount: number;
  gradableQuestionsCount: number;
  viewedModulesCount: number;
  viewedLessonsCount: number;
  viewedTopicsCount: number;
  viewedRoadSignsCount: number;
  isQuestionsUnlocked: boolean;
  minQuestionsRequired: number;
  remainingQuestionsToUnlock: number;
  lastSyncedAt: number | null;
}

export interface ViewedOfflineCourse {
  language: string;
  courseTitle: string;
  modules: Array<
    CourseModule & {
      lessons: Array<
        CourseLesson & {
          viewedTopicsOnly?: Array<{
            id: string;
            title: string;
            content: string;
            estimated_minutes?: number;
            audioUrl?: string;
          }>;
        }
      >;
    }
  >;
  totalViewedLessons: number;
}

const DEFAULT_SUMMARY: OfflineVaultSummary = {
  viewedQuestionsCount: 0,
  gradableQuestionsCount: 0,
  viewedModulesCount: 0,
  viewedLessonsCount: 0,
  viewedTopicsCount: 0,
  viewedRoadSignsCount: 0,
  isQuestionsUnlocked: false,
  minQuestionsRequired: OFFLINE_MIN_VIEWED_QUESTIONS,
  remainingQuestionsToUnlock: OFFLINE_MIN_VIEWED_QUESTIONS,
  lastSyncedAt: null,
};

function createEmptyVault(userId: string): OfflineViewedVault {
  return {
    version: 1,
    userId,
    updatedAt: Date.now(),
    questionIds: [],
    questions: {},
    viewedModuleIds: [],
    viewedLessonIds: [],
    viewedTopicKeys: [],
    viewedRoadSignIds: [],
  };
}

function normalizeVault(raw: OfflineViewedVault | null | undefined, userId: string): OfflineViewedVault {
  if (!raw || raw.userId !== userId) {
    return createEmptyVault(userId);
  }
  const questions = raw.questions && typeof raw.questions === "object" ? { ...raw.questions } : {};
  const questionIds = Array.isArray(raw.questionIds)
    ? Array.from(new Set(raw.questionIds.filter((id) => Boolean(id && questions[id]))))
    : Object.keys(questions);

  return {
    version: 1,
    userId,
    updatedAt: Number(raw.updatedAt) || Date.now(),
    lastBackgroundSyncAt: typeof raw.lastBackgroundSyncAt === "number" ? raw.lastBackgroundSyncAt : undefined,
    questionIds,
    questions,
    viewedModuleIds: Array.isArray(raw.viewedModuleIds) ? Array.from(new Set(raw.viewedModuleIds.map(String))) : [],
    viewedLessonIds: Array.isArray(raw.viewedLessonIds) ? Array.from(new Set(raw.viewedLessonIds.map(String))) : [],
    viewedTopicKeys: Array.isArray(raw.viewedTopicKeys) ? Array.from(new Set(raw.viewedTopicKeys.map(String))) : [],
    viewedRoadSignIds: Array.isArray(raw.viewedRoadSignIds) ? Array.from(new Set(raw.viewedRoadSignIds.map(String))) : [],
  };
}

function buildSummary(vault: OfflineViewedVault | null): OfflineVaultSummary {
  if (!vault) return DEFAULT_SUMMARY;
  const viewedQuestionsCount = vault.questionIds.length;
  const gradableQuestionsCount = vault.questionIds.filter((id) => {
    const ans = vault.questions[id]?.correct_answer;
    return ans === "A" || ans === "B" || ans === "C" || ans === "D";
  }).length;

  return {
    viewedQuestionsCount,
    gradableQuestionsCount,
    viewedModulesCount: vault.viewedModuleIds.length,
    viewedLessonsCount: vault.viewedLessonIds.length,
    viewedTopicsCount: vault.viewedTopicKeys.length,
    viewedRoadSignsCount: vault.viewedRoadSignIds.length,
    isQuestionsUnlocked: viewedQuestionsCount >= OFFLINE_MIN_VIEWED_QUESTIONS,
    minQuestionsRequired: OFFLINE_MIN_VIEWED_QUESTIONS,
    remainingQuestionsToUnlock: Math.max(0, OFFLINE_MIN_VIEWED_QUESTIONS - viewedQuestionsCount),
    lastSyncedAt: vault.lastBackgroundSyncAt ?? null,
  };
}

function dispatchVaultUpdated(userId: string) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(OFFLINE_VAULT_UPDATED_EVENT, { detail: { userId } }));
  } catch {}
}

async function cacheMediaUrlsSilently(urls: string[]): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window) || getIsOfflineNow()) return;
  const cleanUrls = Array.from(
    new Set(
      urls
        .filter((u): u is string => typeof u === "string" && u.trim().length > 0 && !u.startsWith("data:"))
        .map((u) => u.trim())
    )
  ).slice(0, 60);

  if (cleanUrls.length === 0) return;

  try {
    const cache = await caches.open(OFFLINE_STUDY_CACHE_NAME);
    await Promise.allSettled(
      cleanUrls.map(async (url) => {
        const existing = await cache.match(url);
        if (existing) return;
        const isSameOrigin = url.startsWith("/") || url.startsWith(window.location.origin);
        const res = await fetch(url, {
          mode: isSameOrigin ? "same-origin" : "no-cors",
          cache: "force-cache",
        });
        if (res && (res.ok || res.type === "opaque")) {
          await cache.put(url, res);
        }
      })
    );
  } catch {}
}

// Per-user async write queue to prevent concurrent vault mutations from clobbering each other
const writeQueueByUser = new Map<string, Promise<unknown>>();

function enqueueVaultWrite<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeQueueByUser.get(userId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  writeQueueByUser.set(userId, next);
  return next;
}

export async function getOfflineVault(userId?: string | null): Promise<OfflineViewedVault | null> {
  if (!userId || typeof window === "undefined") return null;
  try {
    const res = await studentCache.read<OfflineViewedVault>(VAULT_CACHE_KEY, {
      tier: "private",
      userId,
      maxAgeMs: VAULT_MAX_AGE_MS,
    });
    if (!res?.data) return null;
    return normalizeVault(res.data, userId);
  } catch {
    return null;
  }
}

export async function getOfflineVaultSummary(userId?: string | null): Promise<OfflineVaultSummary> {
  const vault = await getOfflineVault(userId);
  return buildSummary(vault);
}

export async function recordViewedQuestions(
  userId: string | null | undefined,
  questions: Array<Partial<ExamQuestion> & { id?: string; language?: string }>,
  extraMediaUrls: string[] = []
): Promise<OfflineVaultSummary | null> {
  if (!userId || !Array.isArray(questions) || questions.length === 0) return null;

  return enqueueVaultWrite(userId, async () => {
    const existing = await getOfflineVault(userId);
    const vault = existing ? { ...existing, questions: { ...existing.questions } } : createEmptyVault(userId);
    const now = Date.now();
    const mediaUrls = [...extraMediaUrls];
    let mutated = false;

    for (const rawQ of questions) {
      const qId = String(rawQ?.id || "").trim();
      if (!qId) continue;

      const prev = vault.questions[qId];
      const incomingCorrect =
        rawQ.correct_answer === "A" ||
        rawQ.correct_answer === "B" ||
        rawQ.correct_answer === "C" ||
        rawQ.correct_answer === "D"
          ? rawQ.correct_answer
          : undefined;

      const merged: OfflineVaultQuestion = {
        id: qId,
        category_id: rawQ.category_id || prev?.category_id || "general",
        question: rawQ.question ?? prev?.question,
        question_image: rawQ.question_image ?? prev?.question_image,
        option_a: rawQ.option_a ?? prev?.option_a,
        option_a_image: rawQ.option_a_image ?? prev?.option_a_image,
        option_b: rawQ.option_b ?? prev?.option_b,
        option_b_image: rawQ.option_b_image ?? prev?.option_b_image,
        option_c: rawQ.option_c ?? prev?.option_c,
        option_c_image: rawQ.option_c_image ?? prev?.option_c_image,
        option_d: rawQ.option_d ?? prev?.option_d,
        option_d_image: rawQ.option_d_image ?? prev?.option_d_image,
        correct_answer: (incomingCorrect || prev?.correct_answer || "A") as "A" | "B" | "C" | "D",
        explanation: rawQ.explanation ?? prev?.explanation,
        language: rawQ.language ?? prev?.language,
        created_at: rawQ.created_at || prev?.created_at || new Date(now).toISOString(),
        created_by: rawQ.created_by || prev?.created_by || "system",
        viewedAt: now,
      };

      // Only persist the explicit correct_answer if we actually received one or had one before;
      // mark unverified questions without overriding real answer checks
      if (!incomingCorrect && !prev?.correct_answer) {
        (merged as Partial<OfflineVaultQuestion>).correct_answer = undefined;
      }

      if (merged.question_image) mediaUrls.push(merged.question_image);
      if (merged.option_a_image) mediaUrls.push(merged.option_a_image);
      if (merged.option_b_image) mediaUrls.push(merged.option_b_image);
      if (merged.option_c_image) mediaUrls.push(merged.option_c_image);
      if (merged.option_d_image) mediaUrls.push(merged.option_d_image);

      vault.questions[qId] = merged;
      mutated = true;
    }

    if (!mutated) {
      return buildSummary(vault);
    }

    let orderedIds = Object.keys(vault.questions).sort(
      (a, b) => (vault.questions[b]?.viewedAt || 0) - (vault.questions[a]?.viewedAt || 0)
    );
    if (orderedIds.length > MAX_VAULT_QUESTIONS) {
      const keepSet = new Set(orderedIds.slice(0, MAX_VAULT_QUESTIONS));
      for (const id of orderedIds) {
        if (!keepSet.has(id)) {
          delete vault.questions[id];
        }
      }
      orderedIds = orderedIds.slice(0, MAX_VAULT_QUESTIONS);
    }

    vault.questionIds = orderedIds;
    vault.updatedAt = now;

    await studentCache.write(VAULT_CACHE_KEY, vault, {
      tier: "private",
      userId,
      category: "offline_vault",
    });

    if (mediaUrls.length > 0) {
      void cacheMediaUrlsSilently(mediaUrls);
    }
    dispatchVaultUpdated(userId);
    return buildSummary(vault);
  });
}

export async function recordViewedCourseItem(
  userId: string | null | undefined,
  item: {
    moduleId?: string | null;
    lessonId?: string | null;
    topicKey?: string | null;
    roadSignId?: string | null;
    language?: string | null;
    imageUrls?: string[];
  }
): Promise<OfflineVaultSummary | null> {
  if (!userId) return null;

  return enqueueVaultWrite(userId, async () => {
    const existing = await getOfflineVault(userId);
    const vault = existing ? { ...existing } : createEmptyVault(userId);
    let changed = false;

    if (item.moduleId && !vault.viewedModuleIds.includes(item.moduleId)) {
      vault.viewedModuleIds = [...vault.viewedModuleIds, item.moduleId];
      changed = true;
    }
    if (item.lessonId && !vault.viewedLessonIds.includes(item.lessonId)) {
      vault.viewedLessonIds = [...vault.viewedLessonIds, item.lessonId];
      changed = true;
    }
    if (item.topicKey && !vault.viewedTopicKeys.includes(item.topicKey)) {
      vault.viewedTopicKeys = [...vault.viewedTopicKeys, item.topicKey];
      changed = true;
    }
    if (item.roadSignId && !vault.viewedRoadSignIds.includes(item.roadSignId)) {
      vault.viewedRoadSignIds = [...vault.viewedRoadSignIds, item.roadSignId];
      changed = true;
    }

    if (item.imageUrls && item.imageUrls.length > 0) {
      void cacheMediaUrlsSilently(item.imageUrls);
    }

    if (changed) {
      vault.updatedAt = Date.now();
      await studentCache.write(VAULT_CACHE_KEY, vault, {
        tier: "private",
        userId,
        category: "offline_vault",
      });
      dispatchVaultUpdated(userId);
    }

    return buildSummary(vault);
  });
}

export function isModuleViewedInVault(
  vault: OfflineViewedVault | null,
  moduleId: string,
  lessonIdsInModule: string[] = [],
  completedKeys?: Set<string>
): boolean {
  if (!moduleId) return false;
  if (vault?.viewedModuleIds.includes(moduleId)) return true;
  for (const lId of lessonIdsInModule) {
    if (isLessonViewedInVault(vault, lId, completedKeys)) return true;
  }
  return false;
}

export function isLessonViewedInVault(
  vault: OfflineViewedVault | null,
  lessonId: string,
  completedKeys?: Set<string>
): boolean {
  if (!lessonId) return false;
  if (vault?.viewedLessonIds.includes(lessonId)) return true;
  if (completedKeys) {
    if (completedKeys.has(lessonId)) return true;
    const prefix = `${lessonId}:`;
    for (const k of completedKeys) {
      if (k.startsWith(prefix)) return true;
    }
  }
  return false;
}

export function isTopicViewedInVault(
  vault: OfflineViewedVault | null,
  lessonId: string,
  topicId?: string | null,
  completedKeys?: Set<string>
): boolean {
  if (!lessonId) return false;
  const composite = topicId ? `${lessonId}:${topicId}` : lessonId;
  if (vault?.viewedTopicKeys.includes(composite)) return true;
  if (!topicId && vault?.viewedLessonIds.includes(lessonId)) return true;
  if (completedKeys) {
    if (completedKeys.has(composite)) return true;
    if (!topicId && completedKeys.has(lessonId)) return true;
  }
  return false;
}

export function filterViewedRoadSignsFromVault(
  cards: RoadSignCard[],
  vault: OfflineViewedVault | null,
  completedKeys?: Set<string>
): RoadSignCard[] {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  if (!vault && (!completedKeys || completedKeys.size === 0)) return [];

  const signSet = new Set(vault?.viewedRoadSignIds || []);
  const topicSet = new Set(vault?.viewedTopicKeys || []);
  const lessonSet = new Set(vault?.viewedLessonIds || []);

  return cards.filter((card) => {
    if (signSet.has(card.id) || signSet.has(card.lessonId)) return true;
    if (topicSet.has(card.id)) return true;
    if (lessonSet.has(card.lessonId)) return true;
    if (completedKeys && (completedKeys.has(card.id) || completedKeys.has(card.lessonId))) return true;
    return false;
  });
}

export async function getOfflineRepeatQuestions(
  userId: string | null | undefined,
  options: { language?: string; limit?: number; onlyGradable?: boolean } = {}
): Promise<OfflineVaultQuestion[]> {
  const vault = await getOfflineVault(userId);
  if (!vault || vault.questionIds.length < OFFLINE_MIN_VIEWED_QUESTIONS) {
    return [];
  }

  let pool = vault.questionIds
    .map((id) => vault.questions[id])
    .filter((q): q is OfflineVaultQuestion => Boolean(q));

  if (options.onlyGradable) {
    pool = pool.filter(
      (q) =>
        q.correct_answer === "A" ||
        q.correct_answer === "B" ||
        q.correct_answer === "C" ||
        q.correct_answer === "D"
    );
  }

  if (options.language) {
    const reqLang = options.language.toLowerCase();
    const langFiltered = pool.filter((q) => (q.language || "").toLowerCase() === reqLang);
    if (langFiltered.length >= 10) {
      pool = langFiltered;
    }
  }

  // Fisher-Yates shuffle
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  if (options.limit && options.limit > 0) {
    return copy.slice(0, options.limit);
  }
  return copy;
}

export async function clearOfflineViewedVault(userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  await enqueueVaultWrite(userId, async () => {
    await studentCache.remove(VAULT_CACHE_KEY, { tier: "private", userId });
    dispatchVaultUpdated(userId);
  });
}

function parseTopicsSafe(
  raw: unknown
): Array<{ id: string; title: string; content: string; estimated_minutes?: number; audioUrl?: string }> {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {}
  }

  return arr
    .map((entry, idx) => {
      if (typeof entry === "string") {
        try {
          const parsed = JSON.parse(entry);
          if (parsed && typeof parsed === "object") {
            return {
              id: String(parsed.id || `topic-${idx}`),
              title: String(parsed.title || ""),
              content:
                typeof parsed.content === "object"
                  ? JSON.stringify(parsed.content)
                  : String(parsed.content || ""),
              estimated_minutes: Number(parsed.estimated_minutes) || 0,
              audioUrl: parsed.audioUrl || parsed.audio_url || undefined,
            };
          }
        } catch {}
        return { id: `topic-${idx}`, title: entry, content: "", estimated_minutes: 0 };
      }
      const obj = entry as Record<string, unknown>;
      return {
        id: String(obj?.id || `topic-${idx}`),
        title: String(obj?.title || ""),
        content:
          typeof obj?.content === "object"
            ? JSON.stringify(obj.content)
            : String(obj?.content || ""),
        estimated_minutes: Number(obj?.estimated_minutes) || 0,
        audioUrl: (obj?.audioUrl || obj?.audio_url) as string | undefined,
      };
    })
    .filter((t) => Boolean(t.id));
}

export async function getViewedOfflineCourses(
  userId: string | null | undefined
): Promise<ViewedOfflineCourse[]> {
  if (!userId || typeof window === "undefined") return [];
  const vault = await getOfflineVault(userId);
  const results: ViewedOfflineCourse[] = [];

  for (const lang of ["Kinyarwanda", "English", "French"]) {
    try {
      const [catalogRes, progressRes] = await Promise.all([
        studentCache.read<{
          course?: {
            title?: string;
            language?: string;
            modules?: Array<CourseModule & { lessons?: CourseLesson[] }>;
          };
        }>(`course_catalog_${lang}`, { tier: "public", maxAgeMs: VAULT_MAX_AGE_MS }),
        studentCache.read<{ completedKeys?: string[] }>(`course_progress_${lang}`, {
          tier: "private",
          userId,
          maxAgeMs: VAULT_MAX_AGE_MS,
        }),
      ]);

      const course = catalogRes?.data?.course;
      if (!course || !Array.isArray(course.modules)) continue;
      const completedKeys = new Set(progressRes?.data?.completedKeys || []);

      const filteredModules: ViewedOfflineCourse["modules"] = [];
      let totalViewedLessons = 0;

      for (const mod of course.modules) {
        const lessons = mod.lessons || [];
        const viewedLessons: ViewedOfflineCourse["modules"][number]["lessons"] = [];

        for (const lesson of lessons) {
          const lessonViewed = isLessonViewedInVault(vault, lesson.id, completedKeys);
          const topics = parseTopicsSafe(lesson.topics);

          if (topics.length > 0) {
            const viewedTopics = topics.filter((tp) =>
              isTopicViewedInVault(vault, lesson.id, tp.id, completedKeys)
            );
            if (viewedTopics.length > 0) {
              viewedLessons.push({ ...lesson, viewedTopicsOnly: viewedTopics });
            } else if (lessonViewed) {
              viewedLessons.push({ ...lesson, viewedTopicsOnly: [topics[0]] });
            }
          } else if (lessonViewed) {
            viewedLessons.push({ ...lesson });
          }
        }

        if (viewedLessons.length > 0) {
          totalViewedLessons += viewedLessons.length;
          filteredModules.push({ ...mod, lessons: viewedLessons });
        }
      }

      if (filteredModules.length > 0) {
        results.push({
          language: lang,
          courseTitle: course.title || `Rwanda Highway Code (${lang})`,
          modules: filteredModules,
          totalViewedLessons,
        });
      }
    } catch {}
  }

  return results;
}

const syncInFlightByUser = new Map<string, Promise<OfflineVaultSummary | null>>();
const SYNC_THROTTLE_MS = 15 * 60 * 1000;

export async function syncOfflineVaultInBackground(
  userId: string | null | undefined,
  preferredLanguage?: string,
  options: { force?: boolean } = {}
): Promise<OfflineVaultSummary | null> {
  if (!userId || typeof window === "undefined" || getIsOfflineNow()) return null;

  const existingPromise = syncInFlightByUser.get(userId);
  if (existingPromise) return existingPromise;

  const runner = (async (): Promise<OfflineVaultSummary | null> => {
    try {
      const currentVault = await getOfflineVault(userId);
      const now = Date.now();
      if (
        !options.force &&
        currentVault?.lastBackgroundSyncAt &&
        now - currentVault.lastBackgroundSyncAt < SYNC_THROTTLE_MS
      ) {
        return buildSummary(currentVault);
      }

      // 1. Quietly warm OS view chunks & app shell pages
      void preloadOSAppModules();
      if ("caches" in window) {
        void Promise.allSettled([
          fetch("/offline", { cache: "no-store" }),
          fetch("/dashboard", { cache: "no-store" }),
        ]);
      }

      // 2. Backfill already-viewed exam questions from local browser history & cached history
      const collectedQuestions: Array<Partial<ExamQuestion> & { id: string; language?: string }> = [];
      const collectedIdsToFetch = new Set<string>();
      const collectedModuleIds = new Set<string>();
      const collectedLessonIds = new Set<string>();
      const collectedTopicKeys = new Set<string>();

      const browserRecords = await getBrowserExamRecordsAsync(userId).catch(() => []);
      for (const rec of browserRecords) {
        const lang = rec.attempt?.exam_language || undefined;
        if (Array.isArray(rec.questions)) {
          for (const q of rec.questions) {
            if (q?.id) collectedQuestions.push({ ...q, language: lang });
          }
        }
        if (Array.isArray(rec.attempt?.answers)) {
          for (const ans of rec.attempt.answers) {
            if (ans?.question_id) collectedIdsToFetch.add(String(ans.question_id));
          }
        }
      }

      const historyCache = await studentCache
        .read<{ attempts?: Array<ExamAttempt & { is_module?: boolean }> }>("exam_history_v3", {
          tier: "private",
          userId,
          maxAgeMs: VAULT_MAX_AGE_MS,
        })
        .catch(() => null);

      const cachedAttempts = historyCache?.data?.attempts || [];
      for (const att of cachedAttempts) {
        if (Array.isArray(att?.answers)) {
          for (const ans of att.answers) {
            if (ans?.question_id) collectedIdsToFetch.add(String(ans.question_id));
          }
        }
      }

      // 3. Query Supabase attempts & course progress while online
      if (!getIsOfflineNow()) {
        const supabase = createClient();
        const [attemptsRes, modAttemptsRes, modProgRes, lesProgRes, apiProgRes] = await Promise.allSettled([
          supabase
            .from("exam_attempts")
            .select("answers, exam_language")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(40),
          supabase
            .from("module_exam_attempts")
            .select("answers, exam_language")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(40),
          supabase.from("student_module_progress").select("module_id").eq("user_id", userId),
          supabase.from("student_lesson_progress").select("lesson_id, module_id").eq("user_id", userId),
          authFetch("/api/course/progress", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
        ]);

        if (attemptsRes.status === "fulfilled" && Array.isArray(attemptsRes.value?.data)) {
          for (const row of attemptsRes.value.data) {
            if (Array.isArray(row?.answers)) {
              for (const ans of row.answers) {
                if (ans?.question_id) collectedIdsToFetch.add(String(ans.question_id));
              }
            }
          }
        }
        if (modAttemptsRes.status === "fulfilled" && Array.isArray(modAttemptsRes.value?.data)) {
          for (const row of modAttemptsRes.value.data) {
            if (Array.isArray(row?.answers)) {
              for (const ans of row.answers) {
                if (ans?.question_id) collectedIdsToFetch.add(String(ans.question_id));
              }
            }
          }
        }
        if (modProgRes.status === "fulfilled" && Array.isArray(modProgRes.value?.data)) {
          for (const row of modProgRes.value.data) {
            if (row?.module_id) collectedModuleIds.add(String(row.module_id));
          }
        }
        if (lesProgRes.status === "fulfilled" && Array.isArray(lesProgRes.value?.data)) {
          for (const row of lesProgRes.value.data) {
            if (row?.lesson_id) collectedLessonIds.add(String(row.lesson_id));
            if (row?.module_id) collectedModuleIds.add(String(row.module_id));
          }
        }
        if (apiProgRes.status === "fulfilled" && apiProgRes.value) {
          for (const m of apiProgRes.value.modules || []) {
            if (m?.module_id) collectedModuleIds.add(String(m.module_id));
          }
          for (const l of apiProgRes.value.lessons || []) {
            if (l?.lesson_id) collectedLessonIds.add(String(l.lesson_id));
            if (l?.module_id) collectedModuleIds.add(String(l.module_id));
          }
        }

        // Hydrate any missing question details by ID (only questions already in the user's past attempts!)
        const alreadyHaveSet = new Set<string>([
          ...(currentVault?.questionIds || []),
          ...collectedQuestions.map((q) => q.id),
        ]);
        const missingIds = Array.from(collectedIdsToFetch).filter((id) => !alreadyHaveSet.has(id));

        if (missingIds.length > 0 && !getIsOfflineNow()) {
          const uuidMissing = missingIds.filter((id) => isUUID(id)).slice(0, 100);
          if (uuidMissing.length > 0) {
            const { data: dbQs } = await supabase
              .from("exam_questions")
              .select("*")
              .in("id", uuidMissing);
            for (const q of dbQs || []) {
              if (q?.id) collectedQuestions.push(q as ExamQuestion);
            }
          }

          const stillMissing = missingIds
            .filter((id) => !collectedQuestions.some((cq) => cq.id === id))
            .slice(0, 100);
          if (stillMissing.length > 0) {
            const { ok, data: extRes } = await secureApiPost("/api/external-courses/exam", {
              action: "get_questions_by_ids",
              questionIds: stillMissing,
              language: preferredLanguage || "Kinyarwanda",
            });
            if (ok && Array.isArray(extRes?.questions)) {
              for (const q of extRes.questions) {
                if (q?.id) {
                  collectedQuestions.push({
                    ...q,
                    language: preferredLanguage || "Kinyarwanda",
                  });
                }
              }
            }
          }
        }

        // Silently cache full course catalogs in background (gating ensures unviewed items stay locked offline)
        const langsToWarm = Array.from(
          new Set([preferredLanguage, "Kinyarwanda", "English", "French"].filter(Boolean) as string[])
        ).slice(0, 3);
        for (const lang of langsToWarm) {
          if (getIsOfflineNow()) break;
          try {
            const existingCat = await studentCache
              .read(`course_catalog_${lang}`, { tier: "public", maxAgeMs: 12 * 60 * 60 * 1000 })
              .catch(() => null);
            if (!existingCat?.data || options.force) {
              const res = await loadCourseByLanguage(lang as "English" | "French" | "Kinyarwanda");
              if (res?.course) {
                await saveCourseForOfflineStudy(
                  res.course,
                  lang,
                  res.sequentialUnlockEnabled !== false
                );
              }
            }
          } catch {}
        }
      }

      if (collectedQuestions.length > 0) {
        await recordViewedQuestions(userId, collectedQuestions);
      }

      await enqueueVaultWrite(userId, async () => {
        const latest = await getOfflineVault(userId);
        const vault = latest ? { ...latest } : createEmptyVault(userId);

        for (const mId of collectedModuleIds) {
          if (!vault.viewedModuleIds.includes(mId)) vault.viewedModuleIds.push(mId);
        }
        for (const lId of collectedLessonIds) {
          if (!vault.viewedLessonIds.includes(lId)) vault.viewedLessonIds.push(lId);
        }
        for (const tk of collectedTopicKeys) {
          if (!vault.viewedTopicKeys.includes(tk)) vault.viewedTopicKeys.push(tk);
        }

        vault.lastBackgroundSyncAt = Date.now();
        vault.updatedAt = Date.now();
        await studentCache.write(VAULT_CACHE_KEY, vault, {
          tier: "private",
          userId,
          category: "offline_vault",
        });
        dispatchVaultUpdated(userId);
      });

      return await getOfflineVaultSummary(userId);
    } catch {
      return await getOfflineVaultSummary(userId).catch(() => null);
    } finally {
      syncInFlightByUser.delete(userId);
    }
  })();

  syncInFlightByUser.set(userId, runner);
  return runner;
}

export function useOfflineVault(userId?: string | null) {
  const [vault, setVault] = useState<OfflineViewedVault | null>(null);
  const [summary, setSummary] = useState<OfflineVaultSummary>(DEFAULT_SUMMARY);
  const [loading, setLoading] = useState<boolean>(Boolean(userId));

  const refresh = useCallback(async () => {
    if (!userId) {
      setVault(null);
      setSummary(DEFAULT_SUMMARY);
      setLoading(false);
      return;
    }
    try {
      const nextVault = await getOfflineVault(userId);
      setVault(nextVault);
      setSummary(buildSummary(nextVault));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();

    const onUpdated = () => {
      void refresh();
    };

    window.addEventListener(OFFLINE_VAULT_UPDATED_EVENT, onUpdated);
    window.addEventListener("navo-cache-invalidated", onUpdated);
    return () => {
      window.removeEventListener(OFFLINE_VAULT_UPDATED_EVENT, onUpdated);
      window.removeEventListener("navo-cache-invalidated", onUpdated);
    };
  }, [refresh]);

  return { vault, summary, loading, refresh };
}
