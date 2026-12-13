import { NextRequest, NextResponse } from "next/server";
import { createClient, getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getExternalAdminClient, EXTERNAL_EXAM_CATEGORY_ID, isExternalModuleId } from "@/lib/supabase/external";
import { isAdmin, isPrimaryAdmin } from "@/lib/permissions";
import { DEFAULT_ADMIN_EMAIL } from "@/lib/server-config";

function isExternalExamCategoryId(categoryId?: string | null): boolean {
  if (!categoryId) return false;
  return categoryId === EXTERNAL_EXAM_CATEGORY_ID || categoryId.startsWith("ext-exam-");
}
import type { TargetLanguage } from "@/lib/ai/tiptap-translator";
import {
  resolveTargetLang,
  translateQuestionBatch,
  translateQuestionBatchProgressive,
} from "@/lib/ai/exam-translator";
import { decryptPayload, encryptPayload, isEncryptedEnvelope } from "@/lib/e2e-crypto";
import { CACHE_KEYS, getCached } from "@/lib/server-cache";
import {
  isWithinAvailabilityWindow,
  normalizeCanonicalExamLanguage,
  normalizeExamLanguage,
} from "@/lib/exam-settings";
import {
  getChallengeLanguage,
  getChallengeQuestionIds,
  setChallengeQuestionIds,
} from "@/lib/group-exam-privacy";
import {
  getBuiltinFallbackQuestions,
  normalizeExamQuestion,
  sanitizeImageUrl,
  seededShuffleArray,
} from "@/lib/exam-question-utils";
import { isUUID } from "@/lib/utils";
import { recordStudyActivity } from "@/lib/study-ledger";

export const dynamic = "force-dynamic";

async function secureJsonResponse(data: unknown, status = 200) {
  const encrypted = await encryptPayload(data);
  return NextResponse.json(encrypted, { status });
}



const DEFAULT_EXAM_SETTINGS = {
  question_count: 20,
  duration_minutes: 20,
  sorting_mode: "random",
  passing_percentage: 70,
  available_from: null as string | null,
  available_to: null as string | null,
};

function mapExternalChoiceToLetter(idx: number): "A" | "B" | "C" | "D" {
  if (idx === 1) return "B";
  if (idx === 2) return "C";
  if (idx === 3) return "D";
  return "A";
}

function parseExternalChoices(choice: any): string[] {
  if (Array.isArray(choice)) {
    return choice.map((c) => String(c ?? ""));
  }
  if (typeof choice === "string") {
    try {
      const parsed = JSON.parse(choice);
      if (Array.isArray(parsed)) return parsed.map((c) => String(c ?? ""));
    } catch {}
    return [choice];
  }
  return [];
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json();
    const body = isEncryptedEnvelope(rawBody) ? await decryptPayload(rawBody) : rawBody;
    const { action, language } = body || {};

    const user = await getAuthUserFromRequest(req, body?.accessToken);
    const isSubmissionAction = action === "submit_exam" || action === "submit_module_exam";

    if (!user && !isSubmissionAction) {
      return secureJsonResponse(
        { error: "Authentication required to access exam questions." },
        401
      );
    }

    const adminSb = createAdminClient();
    const extSb = await getExternalAdminClient();

    if (action === "translate_questions" && Array.isArray(body.questions)) {
      const inputQuestions = body.questions as Array<Record<string, any>>;
      const questionIds = inputQuestions.map((q) => String(q.id || "")).filter(Boolean);
      const numericIds = questionIds.filter((id) => /^\d+$/.test(id));
      const canonicalById = new Map<string, { item: Record<string, any>; sourceLang: TargetLanguage | "auto" }>();

      if (extSb && numericIds.length > 0) {
        try {
          const { data: extRows } = await extSb
            .from("questions")
            .select("*")
            .in("id", numericIds);
          for (const row of extRows || []) {
            const choices = parseExternalChoices(row.choice);
            canonicalById.set(String(row.id), {
              sourceLang: "Kinyarwanda",
              item: {
                question: String(row.title || ""),
                option_a: choices[0] || "Option A",
                option_b: choices[1] || "Option B",
                option_c: choices[2] || "Option C",
                option_d: choices[3] || "Option D",
              },
            });
          }
        } catch {}
      }

      const missingIds = questionIds.filter((id) => !canonicalById.has(id));
      if (missingIds.length > 0) {
        const uuidIds = missingIds.filter((id) => isUUID(id));
        if (uuidIds.length > 0) {
          const { data: primaryRows } = await adminSb
            .from("exam_questions")
            .select("id, question, option_a, option_b, option_c, option_d, explanation")
            .in("id", uuidIds);
          for (const row of primaryRows || []) {
            canonicalById.set(String(row.id), {
              sourceLang: "auto",
              item: {
                question: row.question,
                option_a: row.option_a,
                option_b: row.option_b,
                option_c: row.option_c,
                option_d: row.option_d,
                explanation: row.explanation,
              },
            });
          }

          const stillMissingUuid = uuidIds.filter((id) => !canonicalById.has(id));
          if (stillMissingUuid.length > 0) {
            const { data: moduleRows } = await adminSb
              .from("module_exam_questions")
              .select("id, question, option_a, option_b, option_c, option_d, explanation")
              .in("id", stillMissingUuid);
            for (const row of moduleRows || []) {
              canonicalById.set(String(row.id), {
                sourceLang: "auto",
                item: {
                  question: row.question,
                  option_a: row.option_a,
                  option_b: row.option_b,
                  option_c: row.option_c,
                  option_d: row.option_d,
                  explanation: row.explanation,
                },
              });
            }
          }
        }
        const builtinFallback = getBuiltinFallbackQuestions("fallback", 20);
        for (const fb of builtinFallback) {
          if (!canonicalById.has(String(fb.id))) {
            canonicalById.set(String(fb.id), {
              sourceLang: "English",
              item: fb,
            });
          }
        }
      }

      const dbSourced: any[] = [];
      const primaryAutoSourced: any[] = [];
      const fallbackSourced: any[] = [];
      const builtinEnglishSourced: any[] = [];
      const orderIndex = new Map<string, number>();

      inputQuestions.forEach((q, idx) => {
        const idStr = String(q.id || `q-${idx}`);
        orderIndex.set(idStr, idx);
        const canonical = canonicalById.get(idStr);
        if (canonical) {
          const merged = {
            ...q,
            question: canonical.item.question ?? q.question,
            option_a: canonical.item.option_a ?? q.option_a,
            option_b: canonical.item.option_b ?? q.option_b,
            option_c: canonical.item.option_c ?? q.option_c,
            option_d: canonical.item.option_d ?? q.option_d,
            explanation: canonical.item.explanation ?? q.explanation,
          };
          if (canonical.sourceLang === "English") {
            builtinEnglishSourced.push(merged);
          } else if (canonical.sourceLang === "auto") {
            primaryAutoSourced.push(merged);
          } else {
            dbSourced.push(merged);
          }
        } else {
          fallbackSourced.push(q);
        }
      });

      const [tDb, tPrimary, tBuiltin, tFallback] = await Promise.all([
        dbSourced.length > 0
          ? translateQuestionBatch(adminSb, dbSourced, language, "Kinyarwanda")
          : Promise.resolve([]),
        primaryAutoSourced.length > 0
          ? translateQuestionBatch(adminSb, primaryAutoSourced, language, "auto")
          : Promise.resolve([]),
        builtinEnglishSourced.length > 0
          ? translateQuestionBatch(adminSb, builtinEnglishSourced, language, "English")
          : Promise.resolve([]),
        fallbackSourced.length > 0
          ? translateQuestionBatch(
              adminSb,
              fallbackSourced,
              language,
              "auto"
            )
          : Promise.resolve([]),
      ]);

      const mergedOut = [...tDb, ...tPrimary, ...tBuiltin, ...tFallback].sort(
        (a, b) => (orderIndex.get(String(a.id)) ?? 0) - (orderIndex.get(String(b.id)) ?? 0)
      );
      return secureJsonResponse({ questions: mergedOut });
    }

    const getCachedSystemConfigMap = async () => {
      const rows = await getCached(CACHE_KEYS.SYSTEM_CONFIG_ALL, 60_000, async () => {
        const { data } = await adminSb.from("system_config").select("key, value").order("key");
        return data || [];
      }).catch(() => []);
      const map = new Map<string, string>();
      for (const row of rows || []) {
        if (row.key && row.value !== undefined && row.value !== null) {
          map.set(String(row.key), String(row.value));
        }
      }
      return map;
    };

    const getCachedExternalQuestions = async (): Promise<any[]> => {
      if (!extSb) return [];
      return getCached(CACHE_KEYS.EXTERNAL_QUESTIONS_POOL, 120_000, async () => {
        const { data: qData, error: qErr } = await extSb
          .from("questions")
          .select("*")
          .order("question_numbers", { ascending: true, nullsFirst: false })
          .order("id", { ascending: true });
        if (qErr) {
          console.warn("[ExamAPI] External questions query error:", qErr.message);
          return [];
        }
        return Array.isArray(qData) ? qData : [];
      }).catch((err) => {
        console.warn("[ExamAPI] External questions fetch exception:", err);
        return [];
      });
    };

    const configMap = await getCachedSystemConfigMap();

    // ------------------------------------------------------------------------
    // 0b. FETCH & TRANSLATE QUESTIONS BY IDS (FOR INDIVIDUAL & GROUP EXAM REVIEW)
    // ------------------------------------------------------------------------
    if (action === "get_questions_by_ids" && Array.isArray(body?.questionIds)) {
      const requestedIds: string[] = Array.from(
        new Set(
          (body.questionIds as unknown[])
            .map((id) => String(id || "").trim())
            .filter(Boolean)
        )
      ).slice(0, 100);

      if (requestedIds.length === 0) {
        return secureJsonResponse({ questions: [] });
      }

      const targetLang = normalizeCanonicalExamLanguage(language || "Kinyarwanda");
      const rawById = new Map<
        string,
        { question: any; sourceLang: TargetLanguage | "auto" }
      >();

      const allExt = await getCachedExternalQuestions();
      const requestedSet = new Set(requestedIds);
      for (const q of allExt) {
        const qId = String(q?.id || "");
        if (!qId || !requestedSet.has(qId)) continue;
        const choices = parseExternalChoices(q.choice);
        const ansIdx =
          typeof q.choice_answer === "number"
            ? q.choice_answer
            : Number(q.choice_answer) || 0;
        rawById.set(qId, {
          sourceLang: "Kinyarwanda",
          question: normalizeExamQuestion(
            {
              id: qId,
              category_id: EXTERNAL_EXAM_CATEGORY_ID,
              question: String(q.title || ""),
              question_image: sanitizeImageUrl(q.image),
              option_a: choices[0] || "Option A",
              option_a_image: null,
              option_b: choices[1] || "Option B",
              option_b_image: null,
              option_c: choices[2] || "Option C",
              option_c_image: null,
              option_d: choices[3] || "Option D",
              option_d_image: null,
              correct_answer: mapExternalChoiceToLetter(ansIdx),
              explanation: null,
              created_at: q.created_at || new Date().toISOString(),
            },
            0,
            EXTERNAL_EXAM_CATEGORY_ID
          ),
        });
      }

      const missingUuidIds = requestedIds.filter(
        (id) => !rawById.has(id) && isUUID(id)
      );
      if (missingUuidIds.length > 0) {
        const { data: primaryRows } = await adminSb
          .from("exam_questions")
          .select("*")
          .in("id", missingUuidIds);
        for (const row of primaryRows || []) {
          const rId = String(row.id);
          rawById.set(rId, {
            sourceLang: "auto",
            question: normalizeExamQuestion(row, 0, row.category_id),
          });
        }

        const stillMissingUuid = missingUuidIds.filter((id) => !rawById.has(id));
        if (stillMissingUuid.length > 0) {
          const { data: moduleRows } = await adminSb
            .from("module_exam_questions")
            .select("*")
            .in("id", stillMissingUuid);
          for (const row of moduleRows || []) {
            const rId = String(row.id);
            rawById.set(rId, {
              sourceLang: "auto",
              question: normalizeExamQuestion(row, 0, row.module_id),
            });
          }
        }
      }

      const builtinFallback = getBuiltinFallbackQuestions("fallback", 20);
      for (const fb of builtinFallback) {
        const fbId = String(fb.id);
        if (requestedSet.has(fbId) && !rawById.has(fbId)) {
          rawById.set(fbId, {
            sourceLang: "English",
            question: normalizeExamQuestion(fb, 0),
          });
        }
      }

      const extGroup: any[] = [];
      const autoGroup: any[] = [];
      const enGroup: any[] = [];
      const orderIndex = new Map<string, number>();

      requestedIds.forEach((id, idx) => {
        orderIndex.set(id, idx);
        const entry = rawById.get(id);
        if (!entry) return;
        if (entry.sourceLang === "Kinyarwanda") extGroup.push(entry.question);
        else if (entry.sourceLang === "English") enGroup.push(entry.question);
        else autoGroup.push(entry.question);
      });

      const [tExt, tAuto, tEn] = await Promise.all([
        extGroup.length > 0
          ? translateQuestionBatch(adminSb, extGroup, targetLang, "Kinyarwanda")
          : Promise.resolve([]),
        autoGroup.length > 0
          ? translateQuestionBatch(adminSb, autoGroup, targetLang, "auto")
          : Promise.resolve([]),
        enGroup.length > 0
          ? translateQuestionBatch(adminSb, enGroup, targetLang, "English")
          : Promise.resolve([]),
      ]);

      const mergedQuestions = [...tExt, ...tAuto, ...tEn]
        .map((q, idx) => normalizeExamQuestion(q, idx, q.category_id))
        .sort(
          (a, b) =>
            (orderIndex.get(String(a.id)) ?? 0) -
            (orderIndex.get(String(b.id)) ?? 0)
        );

      return secureJsonResponse({ questions: mergedQuestions });
    }

    let quizSettings: {
      globalDurationMinutes: number;
      globalQuestionCount: number;
      perCourse: Record<string, { durationMinutes?: number; questionCount?: number }>;
    } = {
      globalDurationMinutes: 20,
      globalQuestionCount: 20,
      perCourse: {},
    };

    const rawQuizSettings = configMap.get("external_course_quiz_settings");
    if (rawQuizSettings) {
      try {
        const parsed = JSON.parse(rawQuizSettings);
        if (parsed && typeof parsed === "object") {
          quizSettings = {
            globalDurationMinutes: Number(parsed.globalDurationMinutes) || 20,
            globalQuestionCount: Number(parsed.globalQuestionCount) || 20,
            perCourse: parsed.perCourse && typeof parsed.perCourse === "object" ? parsed.perCourse : {},
          };
        }
      } catch {}
    }

    // ------------------------------------------------------------------------
    // 0. GET ALL EXTERNAL QUESTIONS FOR ADMIN / MANAGEMENT
    // ------------------------------------------------------------------------
    if (action === "get_external_questions") {
      if (!user) {
        return secureJsonResponse({ error: "Unauthorized" }, 401);
      }
      const email = (user.email || "").toLowerCase();
      let isAdminUser =
        email === DEFAULT_ADMIN_EMAIL.toLowerCase() ||
        isPrimaryAdmin(user as any) ||
        isAdmin(user as any);
      if (!isAdminUser) {
        const { data: profile } = await adminSb
          .from("user_profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();
        if (profile?.role && String(profile.role).toLowerCase() === "admin") {
          isAdminUser = true;
        }
      }
      if (!isAdminUser) {
        return secureJsonResponse({ error: "Admin authorization required" }, 403);
      }

      const allExtQuestions = await getCachedExternalQuestions();

      let formattedPool: any[] = [];
      if (allExtQuestions.length > 0) {
        formattedPool = allExtQuestions.map((q: any, idx: number) => {
          const choices = parseExternalChoices(q.choice);
          const ansIdx = typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0;
          return normalizeExamQuestion(
            {
              id: String(q.id),
              category_id: body.categoryId || EXTERNAL_EXAM_CATEGORY_ID,
              question: String(q.title || ""),
              question_image: sanitizeImageUrl(q.image),
              option_a: choices[0] || "Option A",
              option_a_image: null,
              option_b: choices[1] || "Option B",
              option_b_image: null,
              option_c: choices[2] || "Option C",
              option_c_image: null,
              option_d: choices[3] || "Option D",
              option_d_image: null,
              correct_answer: mapExternalChoiceToLetter(ansIdx),
              explanation: null,
              created_at: q.created_at || new Date().toISOString(),
            },
            idx
          );
        });
      } else {
        const { data: primaryQ } = await adminSb
          .from("exam_questions")
          .select("*")
          .order("id", { ascending: true });
        formattedPool = (primaryQ || []).map((q: any, idx: number) => normalizeExamQuestion(q, idx));
      }

      return secureJsonResponse({ questions: formattedPool });
    }

    // ------------------------------------------------------------------------
    // 1. TAKE STANDALONE / GROUP MOCK EXAM FROM EXTERNAL QUESTIONS
    // ------------------------------------------------------------------------
    if (action === "take_exam") {
      const { categoryId, challengeId } = body;
      let durationMinutes = Number(configMap.get("external_exam_duration_minutes")) || 20;
      let questionCount = Number(configMap.get("external_exam_question_count")) || 20;
      let sortingMode = "RANDOM";
      let passingPercentage = Number(configMap.get("universal_passing_percentage")) || 60;
      let availableFrom = null;
      let availableTo = null;

      const targetCatId = categoryId || EXTERNAL_EXAM_CATEGORY_ID;
      const [dbSettingsRes, allExtQuestions] = await Promise.all([
        (async () => {
          const { data } = await adminSb
            .from("exam_settings")
            .select("*")
            .eq("category_id", targetCatId)
            .maybeSingle();
          if (data || !isExternalExamCategoryId(targetCatId)) return data;
          const { data: fb } = await adminSb
            .from("exam_settings")
            .select("*")
            .eq("category_id", EXTERNAL_EXAM_CATEGORY_ID)
            .maybeSingle();
          return fb;
        })(),
        getCachedExternalQuestions(),
      ]);

      const catPassingOverride = Number(
        configMap.get(`exam_category_passing_percentage_${targetCatId}`) ??
          (isExternalExamCategoryId(targetCatId)
            ? configMap.get(`exam_category_passing_percentage_${EXTERNAL_EXAM_CATEGORY_ID}`)
            : undefined)
      );
      if (Number.isFinite(catPassingOverride) && catPassingOverride >= 1 && catPassingOverride <= 100) {
        passingPercentage = catPassingOverride;
      }

      const dbSettings = dbSettingsRes;
      if (dbSettings) {
        if (dbSettings.question_count != null) questionCount = dbSettings.question_count;
        if (dbSettings.duration_minutes != null) durationMinutes = dbSettings.duration_minutes;
        if (dbSettings.sorting_mode != null) sortingMode = dbSettings.sorting_mode;
        if (dbSettings.passing_percentage != null) passingPercentage = dbSettings.passing_percentage;
        availableFrom = dbSettings.available_from;
        availableTo = dbSettings.available_to;
      }

      if (!challengeId && !isWithinAvailabilityWindow(new Date(), availableFrom, availableTo)) {
        return secureJsonResponse(
          { error: "Exam is not available at this time." },
          403
        );
      }

      let formattedPool: any[] = [];
      let sourceOrigin: "external" | "auto" = "external";

      // If student selected a specific non-external category (e.g. Test Mock), check its own exam_questions first
      if (!isExternalExamCategoryId(targetCatId) && isUUID(targetCatId)) {
        const { data: catQ } = await adminSb
          .from("exam_questions")
          .select("*")
          .eq("category_id", targetCatId)
          .order("id", { ascending: true });

        if (catQ && catQ.length > 0) {
          sourceOrigin = "auto";
          formattedPool = catQ.map((q: any, idx: number) =>
            normalizeExamQuestion({ ...q, category_id: targetCatId }, idx, targetCatId)
          );
        }
      }

      if (formattedPool.length === 0 && allExtQuestions.length > 0) {
        sourceOrigin = "external";
        formattedPool = allExtQuestions.map((q: any, idx: number) => {
          const choices = parseExternalChoices(q.choice);
          const ansIdx = typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0;
          return normalizeExamQuestion(
            {
              id: String(q.id),
              category_id: targetCatId,
              question: String(q.title || ""),
              question_image: sanitizeImageUrl(q.image),
              option_a: choices[0] || "Option A",
              option_a_image: null,
              option_b: choices[1] || "Option B",
              option_b_image: null,
              option_c: choices[2] || "Option C",
              option_c_image: null,
              option_d: choices[3] || "Option D",
              option_d_image: null,
              correct_answer: mapExternalChoiceToLetter(ansIdx),
              explanation: null,
              created_at: q.created_at || new Date().toISOString(),
            },
            idx,
            targetCatId
          );
        });
      }

      if (formattedPool.length === 0) {
        // Fallback to any primary database exam_questions rows
        const { data: primaryQ } = await adminSb
          .from("exam_questions")
          .select("*")
          .order("id", { ascending: true });

        if (primaryQ && primaryQ.length > 0) {
          sourceOrigin = "auto";
          formattedPool = primaryQ.map((q: any, idx: number) =>
            normalizeExamQuestion({ ...q, category_id: targetCatId }, idx, targetCatId)
          );
        }
      }

      if (formattedPool.length === 0) {
        sourceOrigin = "auto";
        formattedPool = getBuiltinFallbackQuestions(targetCatId, questionCount);
      }

      const hasImg = (img: any) => typeof img === "string" && img.trim().length > 0 && img.trim() !== "null" && img.trim() !== "undefined";
      const typedQuestions = formattedPool;
      const withPic = typedQuestions.filter((q) => hasImg(q.question_image));
      const textOnly = typedQuestions.filter((q) => !hasImg(q.question_image));

      const doShuffle = <T>(arr: T[]): T[] => [...arr].sort(() => Math.random() - 0.5);

      let picked: typeof formattedPool = [];
      if (sortingMode === "TEXT_ONLY") {
        const primary = doShuffle(textOnly);
        picked = primary.slice(0, questionCount);
        if (picked.length < questionCount) {
          const remainder = doShuffle(withPic).slice(0, questionCount - picked.length);
          picked = [...picked, ...remainder];
        }
      } else if (sortingMode === "WITH_PICTURE") {
        const primary = doShuffle(withPic);
        picked = primary.slice(0, questionCount);
        if (picked.length < questionCount) {
          const remainder = doShuffle(textOnly).slice(0, questionCount - picked.length);
          picked = [...picked, ...remainder];
        }
      } else if (sortingMode === "MIXED_50") {
        const half = Math.floor(questionCount / 2);
        const p1 = doShuffle(withPic).slice(0, half);
        const p2 = doShuffle(textOnly).slice(0, questionCount - p1.length);
        picked = doShuffle([...p1, ...p2]).slice(0, questionCount);
        if (picked.length < questionCount) {
          const usedIds = new Set(picked.map((p) => p.id));
          const remainder = doShuffle(typedQuestions.filter((q) => !usedIds.has(q.id))).slice(0, questionCount - picked.length);
          picked = [...picked, ...remainder];
        }
      } else {
        picked = doShuffle(typedQuestions).slice(0, questionCount);
      }

      let selectedQuestions = picked;

      let effectiveLanguage = language;

      // Support shared question order and shared language for group challenges
      if (challengeId) {
        let challengeData: any = null;
        let canPersistQuestionIds = true;
        const { data: cWithLang, error: cErr } = await adminSb
          .from("exam_challenges")
          .select("id, question_ids, language")
          .eq("id", challengeId)
          .maybeSingle();

        if (cErr && (cErr.code === "42703" || /language|question_ids/i.test(cErr.message || ""))) {
          const { data: cOnlyQIds, error: cErr2 } = await adminSb
            .from("exam_challenges")
            .select("id, question_ids")
            .eq("id", challengeId)
            .maybeSingle();
          if (cErr2 && (cErr2.code === "42703" || /question_ids/i.test(cErr2.message || ""))) {
            canPersistQuestionIds = false;
            const { data: cMinimal } = await adminSb
              .from("exam_challenges")
              .select("*")
              .eq("id", challengeId)
              .maybeSingle();
            challengeData = cMinimal;
          } else {
            challengeData = cOnlyQIds;
          }
        } else {
          challengeData = cWithLang;
        }

        const [storedChallengeLang, storedChallengeQIds] = await Promise.all([
          challengeData?.language ? Promise.resolve(null) : getChallengeLanguage(adminSb, challengeId),
          Array.isArray(challengeData?.question_ids) && challengeData.question_ids.length > 0
            ? Promise.resolve([])
            : getChallengeQuestionIds(adminSb, challengeId),
        ]);

        if (challengeData?.language || storedChallengeLang) {
          effectiveLanguage = challengeData?.language || storedChallengeLang;
        }

        const existingQIds: string[] =
          Array.isArray(challengeData?.question_ids) && challengeData.question_ids.length > 0
            ? challengeData.question_ids.map(String)
            : storedChallengeQIds;

        if (existingQIds.length > 0) {
          const byId = new Map(formattedPool.map((q) => [String(q.id), q]));
          const ordered = existingQIds
            .map((id: string) => byId.get(id))
            .filter(Boolean) as typeof formattedPool;
          if (ordered.length > 0) {
            selectedQuestions = ordered;
          }
        } else {
          selectedQuestions = seededShuffleArray(formattedPool, challengeId).slice(0, questionCount);
          const selectedIds = selectedQuestions.map((q) => String(q.id));
          await setChallengeQuestionIds(adminSb, challengeId, selectedIds);
          if (canPersistQuestionIds) {
            await adminSb
              .from("exam_challenges")
              .update({ question_ids: selectedIds })
              .eq("id", challengeId)
              .then(() => {}, () => {});
          }
        }
      }

      // Translate questions into requested UI/challenge language if needed
      const srcOriginLang = sourceOrigin === "external" ? "Kinyarwanda" : "auto";
      let translatedSelected = selectedQuestions;
      let pendingTranslationIds: string[] = [];

      if (Boolean(body?.progressive)) {
        const progRes = await translateQuestionBatchProgressive(
          adminSb,
          selectedQuestions,
          effectiveLanguage,
          srcOriginLang,
          4
        );
        translatedSelected = progRes.questions;
        pendingTranslationIds = progRes.pendingIds;
      } else {
        translatedSelected = await translateQuestionBatch(
          adminSb,
          selectedQuestions,
          effectiveLanguage,
          srcOriginLang
        );
      }

      // Strip correct_answer before sending to client and enforce strict shape
      const safeQuestions = translatedSelected.map((item, idx) => {
        const { correct_answer: _c, explanation: _e, ...rest } = normalizeExamQuestion(item, idx, targetCatId);
        return rest;
      });

      return secureJsonResponse({
        categoryId: categoryId || EXTERNAL_EXAM_CATEGORY_ID,
        settings: {
          question_count: safeQuestions.length || questionCount,
          duration_minutes: durationMinutes,
          sorting_mode: sortingMode,
          passing_percentage: passingPercentage,
          available_from: availableFrom,
          available_to: availableTo,
        },
        questions: safeQuestions,
        pendingTranslationIds,
        serverTime: new Date().toISOString(),
      });
    }

    // ------------------------------------------------------------------------
    // 2. SUBMIT STANDALONE / GROUP MOCK EXAM FROM EXTERNAL QUESTIONS
    // ------------------------------------------------------------------------
    if (action === "submit_exam") {
      const { attemptData } = body;
      const rawAnswers: Array<{
        question_id: string;
        selected_answer: "A" | "B" | "C" | "D" | null;
        time_spent_seconds: number;
      }> = Array.isArray(attemptData?.answers) ? attemptData.answers : [];

      const questionIds = rawAnswers.map((a) => a.question_id).filter(Boolean);
      const nonFallbackIds = questionIds.filter((id) => !String(id).startsWith("fallback-"));
      const extQuestions =
        extSb && nonFallbackIds.length > 0
          ? (
              await extSb
                .from("questions")
                .select("id, choice_answer")
                .in("id", nonFallbackIds)
            ).data
          : [];

      const correctByQuestionId = new Map<string, "A" | "B" | "C" | "D">();
      const questionDetails: Record<string, { correct_answer: string; explanation?: string }> = {};

      for (const q of extQuestions || []) {
        const ansIdx = typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0;
        const letter = mapExternalChoiceToLetter(ansIdx);
        correctByQuestionId.set(String(q.id), letter);
        questionDetails[String(q.id)] = {
          correct_answer: letter,
          explanation: undefined,
        };
      }

      if (correctByQuestionId.size < questionIds.length) {
        const missingUuidIds = questionIds.filter((id) => !correctByQuestionId.has(id) && isUUID(id));
        if (missingUuidIds.length > 0) {
          const { data: primaryQ } = await adminSb
            .from("exam_questions")
            .select("id, correct_answer, explanation")
            .in("id", missingUuidIds);
          for (const q of primaryQ || []) {
            if (q.correct_answer) {
              correctByQuestionId.set(String(q.id), q.correct_answer as any);
              questionDetails[String(q.id)] = {
                correct_answer: q.correct_answer,
                explanation: q.explanation || undefined,
              };
            }
          }
        }
      }

      if (correctByQuestionId.size < questionIds.length) {
        for (const fb of getBuiltinFallbackQuestions("fallback", 20)) {
          if (!correctByQuestionId.has(fb.id)) {
            correctByQuestionId.set(fb.id, fb.correct_answer as "A" | "B" | "C" | "D");
            questionDetails[fb.id] = {
              correct_answer: fb.correct_answer,
              explanation: fb.explanation,
            };
          }
        }
      }

      const gradedAnswers = rawAnswers.map((a) => {
        const realCorrect = correctByQuestionId.get(a.question_id);
        const isCorrect =
          Boolean(realCorrect) && Boolean(a.selected_answer) && a.selected_answer === realCorrect;
        return {
          question_id: a.question_id,
          selected_answer: a.selected_answer,
          is_correct: isCorrect,
          time_spent_seconds: a.time_spent_seconds,
        };
      });

      const totalQuestions = Number(attemptData.total_questions) || gradedAnswers.length || 20;
      const correctAnswers = gradedAnswers.filter((a) => a.is_correct).length;
      const scorePercentage = totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;

      const catId = attemptData.category_id || EXTERNAL_EXAM_CATEGORY_ID;
      const examLanguage = normalizeCanonicalExamLanguage(
        attemptData?.exam_language || body?.language
      );

      const now = new Date().toISOString();
      const startedAtIso = new Date(
        Date.now() - Math.max(0, Number(attemptData.duration_seconds) || 0) * 1000
      ).toISOString();
      const userId = user?.id;
      const isValidUser = Boolean(userId && isUUID(userId));

      // Query fresh persistence toggle directly (bypassing 60s cache)
      let saveIndividual = configMap.get("save_individual_exams_enabled") !== "false";
      let saveGroup = configMap.get("save_group_exams_enabled") !== "false";
      try {
        const { data: freshRows } = await adminSb
          .from("system_config")
          .select("key, value")
          .in("key", ["save_individual_exams_enabled", "save_group_exams_enabled"]);
        for (const r of freshRows || []) {
          if (r.key === "save_individual_exams_enabled") {
            saveIndividual = String(r.value).toLowerCase() !== "false";
          } else if (r.key === "save_group_exams_enabled") {
            saveGroup = String(r.value).toLowerCase() !== "false";
          }
        }
      } catch {}

      const shouldSave = attemptData?.is_group_challenge ? saveGroup : saveIndividual;

      if (shouldSave && isValidUser && userId) {
        let validDbCategoryId = isUUID(String(catId))
          ? String(catId)
          : EXTERNAL_EXAM_CATEGORY_ID;

        try {
          const { data: existingCat } = await adminSb
            .from("exam_categories")
            .select("id")
            .eq("id", validDbCategoryId)
            .maybeSingle();

          if (!existingCat) {
            const { error: upsertErr } = await adminSb
              .from("exam_categories")
              .upsert(
                {
                  id: validDbCategoryId,
                  name: String(attemptData?.category_name || "Rwanda PVS Exam"),
                  description: "Official Driving Exam",
                },
                { onConflict: "id", ignoreDuplicates: true }
              );
            if (upsertErr) {
              const { data: fallbackCat } = await adminSb
                .from("exam_categories")
                .select("id")
                .limit(1)
                .maybeSingle();
              if (fallbackCat?.id) validDbCategoryId = fallbackCat.id;
            }
          }

          const insertPayload: Record<string, any> = {
            user_id: userId,
            category_id: validDbCategoryId,
            category_name: examLanguage,
            exam_language: examLanguage,
            started_at: startedAtIso,
            completed_at: attemptData.status === "abandoned" ? null : now,
            duration_seconds: Math.max(0, Number(attemptData.duration_seconds) || 0),
            total_questions: totalQuestions,
            correct_answers: correctAnswers,
            score_percentage: scorePercentage,
            answers: gradedAnswers,
            status: attemptData.status || "completed",
            submission_reason: attemptData.submission_reason || "manual",
            violation_summary: attemptData.violation_summary || null,
            soft_deleted: false,
          };

          let { data: inserted, error: insertErr } = await adminSb
            .from("exam_attempts")
            .insert(insertPayload)
            .select()
            .single();

          if (
            insertErr &&
            (insertErr.code === "42703" || /exam_language/i.test(insertErr.message || ""))
          ) {
            const { exam_language: _dropLang, ...fallbackPayload } = insertPayload;
            const retry = await adminSb
              .from("exam_attempts")
              .insert(fallbackPayload)
              .select()
              .single();
            inserted = retry.data;
            insertErr = retry.error;
          }

          if (!insertErr && inserted) {
            return secureJsonResponse({
              success: true,
              attempt: {
                ...inserted,
                exam_language: (inserted as any).exam_language || examLanguage,
              },
              questionDetails,
              should_save: true,
              is_saved: true,
              storage: "database+browser",
            });
          }
          if (insertErr) {
            console.error("[ExamAPI submit_exam] DB insert error, falling back to browser:", insertErr.message);
          }
        } catch (dbErr) {
          console.error("[ExamAPI submit_exam] DB persistence error:", dbErr);
        }
      }

      const browserAttempt = {
        id: `browser-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        user_id: isValidUser ? userId : "guest",
        category_id: catId,
        category_name: examLanguage,
        exam_language: examLanguage,
        started_at: startedAtIso,
        completed_at: attemptData.status === "abandoned" ? null : now,
        duration_seconds: Math.max(0, Number(attemptData.duration_seconds) || 0),
        total_questions: totalQuestions,
        correct_answers: correctAnswers,
        score_percentage: scorePercentage,
        answers: gradedAnswers,
        status: attemptData.status || "completed",
        submission_reason: attemptData.submission_reason || "manual",
        violation_summary: attemptData.violation_summary || null,
        created_at: now,
      };

      return secureJsonResponse({
        success: true,
        attempt: browserAttempt,
        questionDetails,
        should_save: shouldSave,
        is_saved: false,
        storage: "browser",
      });
    }

    // ------------------------------------------------------------------------
    // 3. TAKE MODULE / MIDTERM / FINAL QUIZ FOR EXTERNAL COURSE
    // ------------------------------------------------------------------------
    if (action === "take_module_exam") {
      const { moduleId, examType = "module" } = body;

      const rawChapterId = String(moduleId || "").replace(/^ext-mod-/, "");
      const courseOverride = quizSettings.perCourse?.[rawChapterId];
      const durationMinutes =
        Number(courseOverride?.durationMinutes) ||
        (examType === "final" ? 45 : examType === "midterm" ? 30 : Number(quizSettings.globalDurationMinutes) || 20);
      const questionCount =
        Number(courseOverride?.questionCount) ||
        (examType === "final" ? 50 : examType === "midterm" ? 30 : Number(quizSettings.globalQuestionCount) || 20);

      const allCachedExt = await getCachedExternalQuestions();
      let pool =
        examType === "module" && rawChapterId
          ? allCachedExt.filter((q: any) => String(q.chapter_id || "") === rawChapterId)
          : allCachedExt;

      // If a specific chapter has 0 questions, gracefully fall back to the full external pool
      if (pool.length === 0) {
        pool = allCachedExt;
      }

      let formatted = pool.map((q: any, idx: number) => {
        const choices = parseExternalChoices(q.choice);
        const ansIdx = typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0;
        return normalizeExamQuestion(
          {
            id: String(q.id),
            module_id: moduleId || rawChapterId,
            question: String(q.title || ""),
            question_image: sanitizeImageUrl(q.image),
            option_a: choices[0] || "Option A",
            option_a_image: null,
            option_b: choices[1] || "Option B",
            option_b_image: null,
            option_c: choices[2] || "Option C",
            option_c_image: null,
            option_d: choices[3] || "Option D",
            option_d_image: null,
            correct_answer: mapExternalChoiceToLetter(ansIdx),
            explanation: null,
            order_index: idx,
            is_published: true,
            created_at: q.created_at || new Date().toISOString(),
            updated_at: q.updated_at || new Date().toISOString(),
          },
          idx
        );
      });

      if (formatted.length === 0) {
        const { data: primaryModQ } = await adminSb
          .from("module_exam_questions")
          .select("*")
          .limit(60);
        if (primaryModQ && primaryModQ.length > 0) {
          formatted = primaryModQ.map((q: any, idx: number) => normalizeExamQuestion(q, idx));
        }
      }

      if (formatted.length === 0) {
        formatted = getBuiltinFallbackQuestions(moduleId || "ext-module", questionCount).map((q, idx) => ({
          ...q,
          module_id: moduleId || rawChapterId,
          order_index: idx,
          is_published: true,
          updated_at: q.created_at,
        })) as any[];
      }

      const shuffled = [...formatted].sort(() => Math.random() - 0.5);
      const selected = shuffled.slice(0, Math.min(questionCount, shuffled.length));
      const translatedSelected = (
        await translateQuestionBatch(adminSb, selected, language, "auto")
      ).map((q, idx) => normalizeExamQuestion(q, idx));

      return secureJsonResponse({
        settings: {
          id: `ext-settings-${rawChapterId || examType}`,
          module_id: moduleId || rawChapterId,
          question_count: translatedSelected.length,
          duration_minutes: durationMinutes,
          passing_percentage: 70,
          randomize_questions: true,
          randomize_answers: false,
          allow_review: true,
          show_results_immediately: true,
          show_explanations: true,
          max_attempts: 10,
          retake_limit: 10,
          status: "published",
        },
        questions: translatedSelected,
      });
    }

    // ------------------------------------------------------------------------
    // 4. SUBMIT MODULE QUIZ FOR EXTERNAL COURSE (SERVER-LEDGER + BROWSER)
    // ------------------------------------------------------------------------
    if (action === "submit_module_exam") {
      const { attemptData } = body;
      const now = new Date().toISOString();

      const isExtMod = isExternalModuleId(attemptData?.module_id);
      const userId = user?.id;
      const isValidUser = Boolean(userId && isUUID(userId));

      const rawAnswers = Array.isArray(attemptData?.answers) ? attemptData.answers : [];
      let totalQuestions = Number(attemptData?.total_questions) || rawAnswers.length || 0;
      let correctAnswers = Number(attemptData?.correct_answers) || 0;
      let scorePercentage = Number(attemptData?.score_percentage) || 0;
      let passed = Boolean(attemptData?.passed);

      // Re-verify answers on the server against external/primary/fallback pools whenever question_ids match
      if (rawAnswers.length > 0) {
        try {
          const allCachedExt = await getCachedExternalQuestions();
          const answerKey = new Map<string, string>();
          for (const q of allCachedExt || []) {
            const ansIdx = typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0;
            answerKey.set(String(q.id), mapExternalChoiceToLetter(ansIdx));
          }
          for (const fb of getBuiltinFallbackQuestions("ext-module", 50)) {
            if (!answerKey.has(String(fb.id))) {
              answerKey.set(String(fb.id), String(fb.correct_answer));
            }
          }

          const uuidIds = rawAnswers
            .map((a: any) => String(a?.question_id || ""))
            .filter((id: string) => isUUID(id) && !answerKey.has(id));
          if (uuidIds.length > 0) {
            const { data: modQs } = await adminSb
              .from("module_exam_questions")
              .select("id, correct_answer")
              .in("id", uuidIds);
            for (const mq of modQs || []) {
              if (mq.correct_answer) answerKey.set(String(mq.id), String(mq.correct_answer));
            }
          }

          const matchedCount = rawAnswers.filter((a: any) => answerKey.has(String(a?.question_id || ""))).length;
          if (matchedCount > 0) {
            let verifiedCorrect = 0;
            for (const a of rawAnswers) {
              const expected = answerKey.get(String(a?.question_id || ""));
              if (expected && a?.selected_answer && String(a.selected_answer) === expected) {
                verifiedCorrect += 1;
              }
            }
            const denom = Math.max(totalQuestions, rawAnswers.length);
            totalQuestions = denom;
            correctAnswers = verifiedCorrect;
            scorePercentage = denom > 0 ? Math.round((verifiedCorrect / denom) * 100) : 0;
            passed = scorePercentage >= 70;
          }
        } catch {
          // keep client summary if server question lookup fails
        }
      }

      if (isValidUser && userId) {
        await recordStudyActivity(adminSb, userId, {
          extPassedModuleId: passed && attemptData?.module_id ? String(attemptData.module_id) : null,
        }).catch(() => {});
      }

      const resolvedModuleLang = normalizeExamLanguage(attemptData?.exam_language || language);

      const browserModAttempt = {
        id: `browser-mod-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        user_id: isValidUser ? userId : "guest",
        module_id: attemptData?.module_id,
        module_title: attemptData?.module_title || (isExtMod ? `External Module (${attemptData?.module_id})` : null),
        exam_type: attemptData?.exam_type || "module",
        exam_language: resolvedModuleLang,
        started_at: new Date(Date.now() - (Number(attemptData?.duration_seconds) || 0) * 1000).toISOString(),
        completed_at: now,
        duration_seconds: Number(attemptData?.duration_seconds) || 0,
        total_questions: totalQuestions,
        correct_answers: correctAnswers,
        score_percentage: scorePercentage,
        passed,
        answers: rawAnswers,
        status: attemptData?.status || "completed",
        created_at: now,
      };

      return secureJsonResponse({
        success: true,
        attempt: browserModAttempt,
        is_saved: isValidUser,
        storage: isValidUser ? "database+browser" : "browser",
      });
    }

    return secureJsonResponse({ error: "Unsupported action" }, 400);
  } catch (error: any) {
    return secureJsonResponse(
      { error: error?.message || "Failed to process external exam action" },
      500
    );
  }
}
