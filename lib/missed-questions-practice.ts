"use client";

import type { ExamAttempt, ExamQuestion } from "@/lib/database.types";
import { getBrowserExamRecordsAsync } from "@/lib/browser-exam-history";
import { studentCache } from "@/lib/student-cache";
import { createClient } from "@/lib/supabase/client";
import { secureApiPost } from "@/lib/e2e-crypto";
import { isUUID } from "@/lib/utils";
import {
  getExamResultLanguageName,
  inferCanonicalLanguageFromQuestions,
  normalizeCanonicalExamLanguage,
  type CanonicalExamLanguage,
} from "@/lib/exam-settings";

export interface MistakeBankEntry {
  questionId: string;
  question: ExamQuestion;
  missCount: number;
  lastMissedAt: string;
  lastSelectedAnswer: string | null;
  examLanguage: CanonicalExamLanguage;
  sourceAttemptIds: string[];
  mastered: boolean;
  masteredAt?: number;
}

export interface MistakeBankSnapshot {
  entries: MistakeBankEntry[];
  activeCount: number;
  masteredCount: number;
  totalCount: number;
  sourceAttemptCount: number;
}

export interface MissedQuestionPoolSummary {
  questions: ExamQuestion[];
  totalMissedCount: number;
  activeMissedCount: number;
  masteredCount: number;
  sourceAttemptCount: number;
}

type MasteredMap = Record<string, number>; // questionId -> timestamp ms when mastered

const MASTERED_CACHE_KEY = "mistake_bank_mastered_v1";

function getMasteredStorageKey(userId: string): string {
  return `navo_mistake_mastered_${userId}`;
}

export async function getMasteredMistakeMap(userId: string): Promise<MasteredMap> {
  if (!userId || typeof window === "undefined") return {};

  let localMap: MasteredMap = {};
  try {
    const raw = localStorage.getItem(getMasteredStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        localMap = parsed as MasteredMap;
      }
    }
  } catch {}

  try {
    const cached = await studentCache.read<MasteredMap>(MASTERED_CACHE_KEY, {
      tier: "private",
      userId,
      maxAgeMs: 14 * 24 * 60 * 60 * 1000,
    });
    if (cached?.data) {
      const merged: MasteredMap = { ...cached.data };
      for (const [qId, ts] of Object.entries(localMap)) {
        if (typeof ts === "number" && (!merged[qId] || ts > merged[qId])) {
          merged[qId] = ts;
        }
      }
      return merged;
    }
  } catch {}

  return localMap;
}

async function saveMasteredMistakeMap(userId: string, map: MasteredMap): Promise<void> {
  if (!userId || typeof window === "undefined") return;
  try {
    localStorage.setItem(getMasteredStorageKey(userId), JSON.stringify(map));
  } catch {}
  try {
    await studentCache.write<MasteredMap>(MASTERED_CACHE_KEY, map, {
      tier: "private",
      userId,
      category: "exam_meta",
    });
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent("navo-mistake-bank-updated", { detail: { userId } }));
  } catch {}
}

export async function recordMistakePracticeOutcome(
  userId: string | null | undefined,
  gradedAnswers: Array<{ question_id: string; selected_answer: string | null; is_correct: boolean }>
): Promise<void> {
  if (!userId || !Array.isArray(gradedAnswers) || gradedAnswers.length === 0) return;
  const current = await getMasteredMistakeMap(userId);
  const now = Date.now();
  const next: MasteredMap = { ...current };

  for (const ans of gradedAnswers) {
    const qId = String(ans.question_id || "");
    if (!qId) continue;
    if (ans.is_correct) {
      next[qId] = now;
    } else if (ans.selected_answer !== null) {
      // Answered wrong again during Mistake Practice: un-master so it stays active
      delete next[qId];
    }
  }

  await saveMasteredMistakeMap(userId, next);
}

export async function toggleMistakeMastered(
  userId: string | null | undefined,
  questionId: string,
  mastered: boolean
): Promise<MasteredMap> {
  if (!userId || !questionId) return {};
  const current = await getMasteredMistakeMap(userId);
  const next: MasteredMap = { ...current };
  if (mastered) {
    next[questionId] = Date.now();
  } else {
    delete next[questionId];
  }
  await saveMasteredMistakeMap(userId, next);
  return next;
}

export async function resetMasteredMistakes(userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  await saveMasteredMistakeMap(userId, {});
}

interface RawAttemptCandidate {
  attempt: ExamAttempt & { is_module?: boolean };
  questionsById: Map<string, ExamQuestion>;
}

/**
 * Aggregates unique missed questions from both local browser exam records AND
 * cached/Supabase DB exam history, resolving missing question bodies when online.
 */
export async function getMistakeBankSnapshot(
  userId?: string | null,
  options: { hydrateRemote?: boolean } = {}
): Promise<MistakeBankSnapshot> {
  if (!userId) {
    return {
      entries: [],
      activeCount: 0,
      masteredCount: 0,
      totalCount: 0,
      sourceAttemptCount: 0,
    };
  }

  const hydrateRemote = options.hydrateRemote !== false;
  const [browserRecords, masteredMap, cachedHistory] = await Promise.all([
    getBrowserExamRecordsAsync(userId).catch(() => []),
    getMasteredMistakeMap(userId).catch(() => ({} as MasteredMap)),
    studentCache
      .read<{ attempts: Array<ExamAttempt & { is_module?: boolean }> }>("exam_history_v3", {
        tier: "private",
        userId,
        maxAgeMs: 14 * 24 * 60 * 60 * 1000,
      })
      .catch(() => null),
  ]);

  const candidatesByAttemptId = new Map<string, RawAttemptCandidate>();

  // 1. Seed from durable browser exam records (richest local source with full questions)
  for (const rec of browserRecords || []) {
    if (!rec?.attempt?.id) continue;
    const qMap = new Map<string, ExamQuestion>();
    for (const q of rec.questions || []) {
      if (q?.id) qMap.set(String(q.id), q);
    }
    candidatesByAttemptId.set(String(rec.attempt.id), {
      attempt: rec.attempt as ExamAttempt & { is_module?: boolean },
      questionsById: qMap,
    });
  }

  // 2. Merge cached DB attempts (and fetch lightweight DB history if none cached yet and online)
  let dbAttempts: Array<ExamAttempt & { is_module?: boolean }> =
    cachedHistory?.data?.attempts || [];

  if (
    dbAttempts.length === 0 &&
    hydrateRemote &&
    typeof navigator !== "undefined" &&
    navigator.onLine
  ) {
    try {
      const supabase = createClient();
      const [stdRes, modRes] = await Promise.allSettled([
        supabase
          .from("exam_attempts")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(30),
        supabase
          .from("module_exam_attempts")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      const std = stdRes.status === "fulfilled" ? stdRes.value.data || [] : [];
      const mod =
        modRes.status === "fulfilled"
          ? (modRes.value.data || []).map((m: any) => ({ ...m, is_module: true }))
          : [];
      dbAttempts = [...std, ...mod] as Array<ExamAttempt & { is_module?: boolean }>;
    } catch {}
  }

  for (const att of dbAttempts) {
    if (!att?.id) continue;
    const idStr = String(att.id);
    if (!candidatesByAttemptId.has(idStr)) {
      candidatesByAttemptId.set(idStr, {
        attempt: att,
        questionsById: new Map<string, ExamQuestion>(),
      });
    } else {
      const existing = candidatesByAttemptId.get(idStr)!;
      if (
        (!existing.attempt.answers || existing.attempt.answers.length === 0) &&
        Array.isArray(att.answers) &&
        att.answers.length > 0
      ) {
        existing.attempt = { ...existing.attempt, answers: att.answers };
      }
    }
  }

  // 3. Hydrate any missing questions from private exam_review_* caches
  const reviewReadJobs: Array<Promise<void>> = [];
  for (const [attemptId, cand] of candidatesByAttemptId.entries()) {
    const answers = Array.isArray(cand.attempt.answers) ? cand.attempt.answers : [];
    const answered = answers.filter((a) => Boolean(a?.selected_answer));
    if (cand.attempt.status === "abandoned" || answered.length === 0) continue;

    const needsHydration = answers.some(
      (a) => a?.question_id && !cand.questionsById.has(String(a.question_id))
    );
    if (needsHydration) {
      reviewReadJobs.push(
        studentCache
          .read<ExamQuestion[]>(`exam_review_${attemptId}`, {
            tier: "private",
            userId,
            maxAgeMs: 14 * 24 * 60 * 60 * 1000,
          })
          .then((res) => {
            for (const q of res?.data || []) {
              if (q?.id && !cand.questionsById.has(String(q.id))) {
                cand.questionsById.set(String(q.id), q);
              }
            }
          })
          .catch(() => {})
      );
    }
  }
  await Promise.all(reviewReadJobs);

  // 4. Identify wrong/unanswered question IDs across valid attempts
  interface AggregatedMiss {
    questionId: string;
    question?: ExamQuestion;
    missCount: number;
    lastMissedAt: string;
    lastMissedMs: number;
    lastSelectedAnswer: string | null;
    examLanguage: CanonicalExamLanguage;
    sourceAttemptIds: Set<string>;
    isModuleSource: boolean;
  }

  const aggMap = new Map<string, AggregatedMiss>();
  const unresolvedExtIdsByLang = new Map<CanonicalExamLanguage, Set<string>>();
  const unresolvedStdUuids = new Set<string>();
  const unresolvedModUuids = new Set<string>();
  let sourceAttemptCount = 0;

  for (const [attemptId, cand] of candidatesByAttemptId.entries()) {
    const attempt = cand.attempt;
    if (attempt.category_id === "missed-practice") continue;
    const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
    const answeredCount = answers.filter((a) => Boolean(a?.selected_answer)).length;
    if (attempt.status === "abandoned" || answeredCount === 0) continue;

    const attemptDateStr =
      attempt.completed_at || attempt.created_at || attempt.started_at || new Date(0).toISOString();
    const attemptMs = new Date(attemptDateStr).getTime() || 0;

    const answerByQId = new Map(answers.map((a) => [String(a.question_id), a]));
    const attemptLang =
      inferCanonicalLanguageFromQuestions(Array.from(cand.questionsById.values())) ||
      normalizeCanonicalExamLanguage(
        (attempt as any).exam_language || getExamResultLanguageName(attempt)
      );

    let attemptHadMiss = false;

    // First scan known questions in this attempt
    const processedQIds = new Set<string>();
    for (const [qId, q] of cand.questionsById.entries()) {
      processedQIds.add(qId);
      if (!q?.correct_answer) continue;
      const ans = answerByQId.get(qId);
      const isCorrect =
        ans &&
        (ans.is_correct === true ||
          (Boolean(ans.selected_answer) && ans.selected_answer === q.correct_answer));

      if (!isCorrect) {
        attemptHadMiss = true;
        const prev = aggMap.get(qId);
        if (!prev) {
          aggMap.set(qId, {
            questionId: qId,
            question: q,
            missCount: 1,
            lastMissedAt: attemptDateStr,
            lastMissedMs: attemptMs,
            lastSelectedAnswer: ans?.selected_answer || null,
            examLanguage: attemptLang,
            sourceAttemptIds: new Set([attemptId]),
            isModuleSource: Boolean(attempt.is_module),
          });
        } else {
          prev.missCount += 1;
          prev.sourceAttemptIds.add(attemptId);
          if (attemptMs >= prev.lastMissedMs) {
            prev.lastMissedMs = attemptMs;
            prev.lastMissedAt = attemptDateStr;
            prev.lastSelectedAnswer = ans?.selected_answer || null;
            prev.question = q;
            prev.examLanguage = attemptLang;
          }
        }
      }
    }

    // Also scan answers whose question object wasn't cached locally (e.g. cross-device DB history)
    for (const ans of answers) {
      const qId = String(ans?.question_id || "");
      if (!qId || processedQIds.has(qId)) continue;
      if (ans.is_correct === true) continue;

      attemptHadMiss = true;
      const prev = aggMap.get(qId);
      if (!prev) {
        aggMap.set(qId, {
          questionId: qId,
          missCount: 1,
          lastMissedAt: attemptDateStr,
          lastMissedMs: attemptMs,
          lastSelectedAnswer: ans.selected_answer || null,
          examLanguage: attemptLang,
          sourceAttemptIds: new Set([attemptId]),
          isModuleSource: Boolean(attempt.is_module),
        });
      } else {
        prev.missCount += 1;
        prev.sourceAttemptIds.add(attemptId);
        if (attemptMs >= prev.lastMissedMs) {
          prev.lastMissedMs = attemptMs;
          prev.lastMissedAt = attemptDateStr;
          prev.lastSelectedAnswer = ans.selected_answer || null;
          prev.examLanguage = attemptLang;
        }
      }

      if (isUUID(qId)) {
        if (attempt.is_module) unresolvedModUuids.add(qId);
        else unresolvedStdUuids.add(qId);
      } else {
        if (!unresolvedExtIdsByLang.has(attemptLang)) {
          unresolvedExtIdsByLang.set(attemptLang, new Set());
        }
        unresolvedExtIdsByLang.get(attemptLang)!.add(qId);
      }
    }

    if (attemptHadMiss) {
      sourceAttemptCount++;
    }
  }

  // 5. Optionally hydrate unresolved cross-device question bodies (capped cleanly for speed)
  if (
    hydrateRemote &&
    typeof navigator !== "undefined" &&
    navigator.onLine &&
    (unresolvedExtIdsByLang.size > 0 || unresolvedStdUuids.size > 0 || unresolvedModUuids.size > 0)
  ) {
    const hydrateJobs: Array<Promise<void>> = [];

    for (const [lang, idSet] of unresolvedExtIdsByLang.entries()) {
      const ids = Array.from(idSet).slice(0, 35);
      if (ids.length === 0) continue;
      hydrateJobs.push(
        secureApiPost("/api/external-courses/exam", {
          action: "get_questions_by_ids",
          questionIds: ids,
          language: lang,
        })
          .then(({ ok, data }) => {
            if (ok && Array.isArray(data?.questions)) {
              for (const q of data.questions) {
                const entry = q?.id ? aggMap.get(String(q.id)) : undefined;
                if (entry) entry.question = q as ExamQuestion;
              }
            }
          })
          .catch(() => {})
      );
    }

    if (unresolvedStdUuids.size > 0) {
      const ids = Array.from(unresolvedStdUuids).slice(0, 35);
      hydrateJobs.push(
        Promise.resolve(createClient().from("exam_questions").select("*").in("id", ids))
          .then(({ data }) => {
            for (const q of data || []) {
              const entry = q?.id ? aggMap.get(String(q.id)) : undefined;
              if (entry) entry.question = q as ExamQuestion;
            }
          })
          .catch(() => {})
      );
    }

    if (unresolvedModUuids.size > 0) {
      const ids = Array.from(unresolvedModUuids).slice(0, 35);
      hydrateJobs.push(
        Promise.resolve(createClient().from("module_exam_questions").select("*").in("id", ids))
          .then(({ data }) => {
            for (const q of data || []) {
              const entry = q?.id ? aggMap.get(String(q.id)) : undefined;
              if (entry) entry.question = q as ExamQuestion;
            }
          })
          .catch(() => {})
      );
    }

    await Promise.allSettled(hydrateJobs);
  }

  // 6. Build final sorted entries with mastered status (re-missed newer than masteredAt un-masters)
  const entries: MistakeBankEntry[] = [];
  for (const item of aggMap.values()) {
    if (!item.question || !item.question.question || !item.question.correct_answer) continue;
    const masteredTs = masteredMap[item.questionId];
    const isMastered = Boolean(masteredTs && masteredTs >= item.lastMissedMs);

    entries.push({
      questionId: item.questionId,
      question: item.question,
      missCount: item.missCount,
      lastMissedAt: item.lastMissedAt,
      lastSelectedAnswer: item.lastSelectedAnswer,
      examLanguage: item.examLanguage,
      sourceAttemptIds: Array.from(item.sourceAttemptIds),
      mastered: isMastered,
      masteredAt: isMastered ? masteredTs : undefined,
    });
  }

  // Sort: unmastered first, then highest miss count, then most recently missed
  entries.sort((a, b) => {
    if (a.mastered !== b.mastered) return a.mastered ? 1 : -1;
    if (b.missCount !== a.missCount) return b.missCount - a.missCount;
    return new Date(b.lastMissedAt).getTime() - new Date(a.lastMissedAt).getTime();
  });

  const activeCount = entries.filter((e) => !e.mastered).length;
  const masteredCount = entries.filter((e) => e.mastered).length;

  return {
    entries,
    activeCount,
    masteredCount,
    totalCount: entries.length,
    sourceAttemptCount,
  };
}

/**
 * Collects unique missed questions for a targeted practice drill.
 * Excludes mastered questions unless `includeMastered` is true.
 */
export async function collectMissedQuestionsForUser(
  userId?: string | null,
  maxQuestions = 20,
  options: {
    language?: CanonicalExamLanguage | "all";
    includeMastered?: boolean;
    questionIds?: string[];
    hydrateRemote?: boolean;
  } = {}
): Promise<MissedQuestionPoolSummary> {
  if (!userId) {
    return {
      questions: [],
      totalMissedCount: 0,
      activeMissedCount: 0,
      masteredCount: 0,
      sourceAttemptCount: 0,
    };
  }

  const snapshot = await getMistakeBankSnapshot(userId, {
    hydrateRemote: options.hydrateRemote,
  });

  let filtered = snapshot.entries;
  if (!options.includeMastered) {
    filtered = filtered.filter((e) => !e.mastered);
  }
  if (options.language && options.language !== "all") {
    filtered = filtered.filter((e) => e.examLanguage === options.language);
  }
  if (options.questionIds && options.questionIds.length > 0) {
    const idSet = new Set(options.questionIds.map(String));
    filtered = filtered.filter((e) => idSet.has(e.questionId));
  }

  const selected = filtered.slice(0, maxQuestions).map((e) => e.question);
  return {
    questions: selected,
    totalMissedCount: snapshot.activeCount,
    activeMissedCount: snapshot.activeCount,
    masteredCount: snapshot.masteredCount,
    sourceAttemptCount: snapshot.sourceAttemptCount,
  };
}
