"use client";

import { createClient } from "./client";
import { isAdmin, isPrimaryAdmin, canAddQuestions, hasReadWriteQuestionAccess, canManageExamSettings, PRIMARY_ADMIN_EMAIL } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth-utils";
import { normalizeExamSettings, isWithinAvailabilityWindow, questionHasAnyImage, shuffle, applyExamCategoryOrder, prioritizeRwandaPvsCategories, EXAM_CATEGORY_ORDER_CONFIG_KEY, normalizeCanonicalExamLanguage } from "@/lib/exam-settings";
import { EXTERNAL_EXAM_CATEGORY_ID, isExternalExamCategoryId, isExternalModuleId, isExternalLessonId } from "@/lib/supabase/external";
import { secureApiPost, authFetch } from "@/lib/e2e-crypto";
import { invalidateServicesConfigCache } from "@/lib/feature-flags";
import { getBrowserExamSavingConfig, saveBrowserExamSavingConfig } from "@/lib/browser-exam-history";
import { normalizeExamQuestion, getBuiltinFallbackQuestions } from "@/lib/exam-question-utils";
import { isUUID } from "@/lib/utils";
import type { ExamCategory, ExamQuestion, ExamAnswer, ExamAttempt, ExamQuestionSortingMode, ModuleExamSettings, ModuleExamQuestion, ModuleExamAttempt, ModuleExamAnswer, ExamRetakeRequest, ExamRetakeType, ExamRetakeStatus } from "@/lib/database.types";

// Helper function to handle Supabase auth lock errors and enrich user profile role
async function getAuthUser() {
  try {
    const user = await getCurrentUser();
    if (user) return user;
  } catch (error: any) {
    if (error?.message?.includes("lock") || error?.message?.includes("Lock")) {
      console.warn("Supabase auth lock error (non-critical):", error.message);
      throw new Error("Auth temporarily unavailable, please try again");
    }
  }
  const supabase = createClient();
  try {
    const result = await supabase.auth.getUser();
    if (result.data.user) return result.data.user;
  } catch (error: any) {
    // Suppress lock errors - they're internal Supabase timing issues
    if (error?.message?.includes("lock") || error?.message?.includes("Lock")) {
      console.warn("Supabase auth lock error (non-critical):", error.message);
      throw new Error("Auth temporarily unavailable, please try again");
    }
  }
  try {
    const { data: sessData } = await supabase.auth.getSession();
    return sessData?.session?.user ?? null;
  } catch {
    return null;
  }
}

// ============================================================================
// EXAM CATEGORIES QUERIES
// ============================================================================

export async function getExamCategories(): Promise<{
  categories: ExamCategory[];
  question_counts: Record<string, number>;
  is_admin: boolean;
}> {
  const user = await getAuthUser().catch(() => null);
  const isUserAdmin = Boolean(user && isAdmin(user));

  console.log("[ExamCategories] Fetching exam categories, isUserAdmin:", isUserAdmin);

  if (typeof window !== "undefined") {
    try {
      const res = await authFetch("/api/exam-categories", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.categories) && json.categories.length > 0) {
          console.log("[ExamCategories] Loaded categories via /api/exam-categories:", json.categories);
          const questionCounts: Record<string, number> = {};
          for (const c of json.categories) {
            questionCounts[c.id] =
              typeof json.question_counts?.[c.id] === "number"
                ? json.question_counts[c.id]
                : c.question_count || 0;
          }
          return {
            categories: prioritizeRwandaPvsCategories<ExamCategory>(json.categories as ExamCategory[]),
            question_counts: questionCounts,
            is_admin: isUserAdmin,
          };
        }
      }
    } catch (apiCatErr) {
      console.warn("[ExamCategories] /api/exam-categories fetch error, using Supabase client fallback:", apiCatErr);
    }
  }

  const supabase = createClient();

  let query = supabase
    .from("exam_categories")
    .select("*")
    .order("created_at", { ascending: false });

  if (!isUserAdmin) {
    query = query.eq("is_published", true);
  }

  const fetchPromise = Promise.all([
    query,
    supabase.from("exam_settings").select("category_id,duration_minutes,question_count"),
    supabase.from("exam_questions").select("category_id"),
  ]);

  const timeoutPromise = new Promise<any>((_, reject) =>
    setTimeout(() => reject(new Error("Exam categories fetch timeout")), 5000)
  );

  let categories: any[] = [];
  let settingsData: any[] = [];
  let questionCategoryRows: any[] = [];

  try {
    const results: any = await Promise.race([fetchPromise, timeoutPromise]);
    categories = results[0].data || [];
    const error = results[0].error;
    settingsData = results[1].data || [];
    const settingsError = results[1].error;
    questionCategoryRows = results[2].data || [];

    if (error) {
      console.warn("Exam categories fetch error:", error);
      return { categories: [], question_counts: {}, is_admin: isUserAdmin };
    }

    if (settingsError && !settingsError.message.toLowerCase().includes("does not exist")) {
      console.error("Error fetching exam settings:", settingsError);
    }
  } catch (err) {
    console.warn("Exam categories fetch timeout or error:", err);
  }

  const settingsMap = new Map<string, { duration_minutes?: number; question_count?: number }>();
  for (const s of settingsData || []) {
    settingsMap.set(s.category_id, { duration_minutes: s.duration_minutes, question_count: s.question_count });
  }

  const questionCounts: Record<string, number> = {};
  for (const c of categories || []) {
    questionCounts[c.id] = 0;
  }
  for (const q of questionCategoryRows || []) {
    if (q.category_id) {
      questionCounts[q.category_id] = (questionCounts[q.category_id] || 0) + 1;
    }
  }

  const categoriesWithSettings: ExamCategory[] = (categories || []).map((c: ExamCategory) => ({
    ...c,
    duration_minutes: settingsMap.get(c.id)?.duration_minutes ?? undefined,
    question_count: settingsMap.get(c.id)?.question_count ?? undefined,
  }));

  let customOrderIds: string[] = [];
  // Also check if External DB Exam is published (or if admin is viewing categories)
  try {
    const extKeys = [
      "external_exam_published",
      "external_exam_title",
      "external_exam_duration_minutes",
      "external_exam_question_count",
      EXAM_CATEGORY_ORDER_CONFIG_KEY,
    ];
    let extCfgRows: Array<{ key: string; value: string }> | null = null;

    if (typeof window !== "undefined") {
      try {
        const res = await fetch(
          `/api/system-config?keys=${encodeURIComponent(extKeys.join(","))}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json.configs)) {
            extCfgRows = json.configs;
          }
        }
      } catch {}
    }

    if (!extCfgRows) {
      const { data } = await supabase
        .from("system_config")
        .select("key, value")
        .in("key", extKeys);
      extCfgRows = data || [];
    }

    const extMap = new Map<string, string>();
    for (const r of extCfgRows || []) {
      if (r.key && r.value !== undefined && r.value !== null) {
        extMap.set(String(r.key), String(r.value));
      }
    }
    const orderRaw = extMap.get(EXAM_CATEGORY_ORDER_CONFIG_KEY);
    if (orderRaw) {
      try {
        const parsedOrder = JSON.parse(orderRaw);
        if (Array.isArray(parsedOrder)) {
          customOrderIds = parsedOrder.map((id) => String(id));
        }
      } catch {}
    }
    const extPublished = extMap.get("external_exam_published") === "true";
    const rawExtTitle = extMap.get("external_exam_title") || "Rwanda PVS Exam";
    const isDefaultExtTitle =
      rawExtTitle === "Navo's Mock Exam (External DB)" ||
      rawExtTitle === "Navo's Mock Exam (External Question Bank)";
    const extTitle = isDefaultExtTitle ? "Rwanda PVS Exam" : rawExtTitle;
    const activeUiLang = typeof window !== "undefined" ? localStorage.getItem("luxen_lang") || "rw" : "rw";
    const extDesc =
      activeUiLang === "fr"
        ? "Examen blanc officiel des règles de circulation et des panneaux routiers"
        : activeUiLang === "en"
        ? "Official Traffic Rules & Road Signs Mock Exam from Question Bank"
        : "Ikizamini cy'imyitozo cy'amategeko y'umuhanda n'ibyapa by'umuhanda";
    const extDuration = Number(extMap.get("external_exam_duration_minutes")) || 20;
    const extQuestions = Number(extMap.get("external_exam_question_count")) || 20;

    const existingIdx = categoriesWithSettings.findIndex((c) => c.id === EXTERNAL_EXAM_CATEGORY_ID);
    if (extPublished || isUserAdmin) {
      const extCategoryObj: ExamCategory = {
        id: EXTERNAL_EXAM_CATEGORY_ID,
        name: extTitle,
        description: extDesc,
        created_by: user?.id || "system",
        is_published: extPublished,
        duration_minutes: extDuration,
        question_count: extQuestions,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      if (existingIdx >= 0) {
        categoriesWithSettings[existingIdx] = {
          ...categoriesWithSettings[existingIdx],
          ...extCategoryObj,
        };
      } else if (extPublished || isUserAdmin) {
        categoriesWithSettings.unshift(extCategoryObj);
      }
      if (!questionCounts[EXTERNAL_EXAM_CATEGORY_ID]) {
        questionCounts[EXTERNAL_EXAM_CATEGORY_ID] = 451;
      }
    } else if (existingIdx >= 0 && !isUserAdmin) {
      categoriesWithSettings.splice(existingIdx, 1);
    }
  } catch (err) {
    console.error("getExamCategories inner error:", err);
  }

  // Guarantee at least 1 exam category is available for students so exam never blocks
  if (categoriesWithSettings.length === 0) {
    const fallbackCategory: ExamCategory = {
      id: EXTERNAL_EXAM_CATEGORY_ID,
      name: "Rwanda PVS Exam",
      description: "Ikizamini cyuzuye cy'ibibazo 20 by'amategeko y'umuhanda n'ibyapa mu Kinyarwanda cyimbitse.",
      created_by: "system",
      is_published: true,
      duration_minutes: 20,
      question_count: 20,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    categoriesWithSettings.push(fallbackCategory);
    questionCounts[EXTERNAL_EXAM_CATEGORY_ID] = 451;
  }

  return {
    categories: applyExamCategoryOrder<ExamCategory>(categoriesWithSettings, customOrderIds),
    question_counts: questionCounts,
    is_admin: isUserAdmin,
  };
}

export async function saveExamCategoryOrder(orderedIds: string[]) {
  const res = await authFetch("/api/admin/exam-categories/order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orderedIds }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to save category arrangement");
  }
  return data;
}

export async function createExamCategory(name: string, is_published = false) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized. Only admins can create categories.");
  }

  if (!name || name.trim() === "") {
    throw new Error("Category name is required");
  }

  const { data, error } = await supabase
    .from("exam_categories")
    .insert([{ name: name.trim(), created_by: user.id, is_published }])
    .select()
    .single();

  if (error) throw error;
  return { category: data };
}

export async function updateExamCategory(id: string, name: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized. Only admins can update categories.");
  }

  if (!id || !name || name.trim() === "") {
    throw new Error("Category ID and name are required");
  }

  const { data, error } = await supabase
    .from("exam_categories")
    .update({ name: name.trim(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return { category: data };
}

export async function deleteExamCategory(id: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized. Only admins can delete categories.");
  }

  if (!id) {
    throw new Error("Category ID is required");
  }

  // First, delete all questions in this category
  const { error: questionsError } = await supabase
    .from("exam_questions")
    .delete()
    .eq("category_id", id);

  if (questionsError) throw questionsError;

  // Then delete the category
  const { error } = await supabase
    .from("exam_categories")
    .delete()
    .eq("id", id);

  if (error) throw error;
  return { success: true };
}

export async function toggleCategoryPublishStatus(id: string, is_published: boolean) {
  const supabase = createClient();
  const user = await getAuthUser();

  const isUserAdmin = Boolean(user && isAdmin(user));

  if (!user || !isUserAdmin) {
    throw new Error("Unauthorized. Admin access required.");
  }

  if (!id || typeof is_published !== "boolean") {
    throw new Error("Category ID and is_published are required");
  }

  if (isExternalExamCategoryId(id)) {
    const res = await fetch("/api/external-courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_publish_settings",
        payload: { examPublished: is_published },
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Failed to update external exam publish status");
    }
    return {
      success: true,
      category: { id, is_published },
      message: is_published ? "External exam published" : "External exam unpublished",
    };
  }

  const { data, error } = await supabase
    .from("exam_categories")
    .update({ is_published, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  
  return { 
    success: true, 
    category: data,
    message: is_published ? "Category published" : "Category unpublished"
  };
}

// ============================================================================
// EXAM QUESTIONS QUERIES
// ============================================================================

export async function getExamQuestions(categoryId?: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized");
  }

  if (!categoryId || isExternalExamCategoryId(categoryId) || categoryId === EXTERNAL_EXAM_CATEGORY_ID) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "get_external_questions",
        categoryId: categoryId || EXTERNAL_EXAM_CATEGORY_ID,
      });
      if (ok && json && Array.isArray(json.questions) && json.questions.length > 0) {
        return { questions: json.questions };
      }
    } catch (e) {
      console.warn("[getExamQuestions] External questions fetch notice:", e);
    }
  }

  let query = supabase.from("exam_questions").select("*");

  if (categoryId) {
    query = query.eq("category_id", categoryId);
  }

  const { data: questions, error } = await query.order("created_at", { ascending: false });

  if (error) throw error;

  if ((!questions || questions.length === 0) && categoryId) {
    const { data: fallbackQuestions } = await supabase
      .from("exam_questions")
      .select("*")
      .order("created_at", { ascending: false });
    if (fallbackQuestions && fallbackQuestions.length > 0) {
      return { questions: fallbackQuestions };
    }
  }

  return { questions: questions || [] };
}

export async function getPublicExamQuestions(categoryId?: string, search?: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  let query = supabase
    .from("exam_questions")
    .select(
      "id, category_id, question, option_a, option_b, option_c, option_d, correct_answer, explanation, question_image, option_a_image, option_b_image, option_c_image, option_d_image, language, created_at"
    );

  if (categoryId) {
    query = query.eq("category_id", categoryId);
  }

  if (search) {
    query = query.or(`question.ilike.%${search}%,option_a.ilike.%${search}%,option_b.ilike.%${search}%,option_c.ilike.%${search}%,option_d.ilike.%${search}%,explanation.ilike.%${search}%`);
  }

  const { data: questions, error } = await query.order("created_at", { ascending: false }).limit(500);

  if (error) throw error;
  return { questions: questions || [] };
}

export async function createExamQuestion(questionData: {
  category_id: string;
  question?: string;
  question_image?: string;
  option_a?: string;
  option_a_image?: string;
  option_b?: string;
  option_b_image?: string;
  option_c?: string;
  option_c_image?: string;
  option_d?: string;
  option_d_image?: string;
  correct_answer: string;
  explanation?: string;
}) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized. You must be an admin to add questions.");
  }

  if (!canAddQuestions(user)) {
    throw new Error("You don't have permission to add questions");
  }

  const {
    category_id,
    question,
    question_image,
    option_a,
    option_a_image,
    option_b,
    option_b_image,
    option_c,
    option_c_image,
    option_d,
    option_d_image,
    correct_answer,
    explanation,
  } = questionData;

  if (!category_id || !correct_answer) {
    throw new Error("Missing required fields");
  }

  // Validate that question has at least text OR image
  if ((!question || question.trim() === "") && (!question_image || question_image.trim() === "")) {
    throw new Error("Question must have either text or an image");
  }

  // Validate that each option has at least text OR image
  const validateOption = (text: string | undefined, image: string | undefined, optionName: string) => {
    if ((!text || text.trim() === "") && (!image || image.trim() === "")) {
      return `${optionName} must have either text or an image`;
    }
    return null;
  };

  const optionErrors = [
    validateOption(option_a, option_a_image, "Option A"),
    validateOption(option_b, option_b_image, "Option B"),
    validateOption(option_c, option_c_image, "Option C"),
    validateOption(option_d, option_d_image, "Option D"),
  ].filter(Boolean);

  if (optionErrors.length > 0) {
    throw new Error(optionErrors.join("; "));
  }

  if (!['A', 'B', 'C', 'D'].includes(correct_answer)) {
    throw new Error("Invalid correct answer");
  }

  // Check for duplicate question
  const normalizedQuestion = question?.trim().toLowerCase() || "";
  const { data: existingQuestions, error: checkError } = await supabase
    .from("exam_questions")
    .select("id, question, option_a, option_b, option_c, option_d")
    .eq("category_id", category_id)
    .ilike("question", normalizedQuestion);

  if (checkError) {
    throw new Error("Error checking for duplicates");
  }

  const isDuplicate = existingQuestions?.some((q: { question: string | null; option_a: string | null; option_b: string | null; option_c: string | null; option_d: string | null }) => {
    const normalize = (str: string | null | undefined) => (str?.trim().toLowerCase() || "");
    const questionTextMatch = normalize(q.question) === normalizedQuestion;
    const optionAMatch = normalize(q.option_a) === normalize(option_a);
    const optionBMatch = normalize(q.option_b) === normalize(option_b);
    const optionCMatch = normalize(q.option_c) === normalize(option_c);
    const optionDMatch = normalize(q.option_d) === normalize(option_d);

    return questionTextMatch && optionAMatch && optionBMatch && optionCMatch && optionDMatch;
  });

  if (isDuplicate) {
    throw new Error("A question with the same text and identical options already exists in this category");
  }

  const { data, error } = await supabase
    .from("exam_questions")
    .insert([{
      category_id,
      question,
      question_image,
      option_a,
      option_a_image,
      option_b,
      option_b_image,
      option_c,
      option_c_image,
      option_d,
      option_d_image,
      correct_answer,
      explanation,
      created_by: user.id,
    }])
    .select()
    .single();

  if (error) throw error;
  return { question: data };
}

export async function updateExamQuestion(id: string, updateData: Partial<ExamQuestion>) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized");
  }

  if (!hasReadWriteQuestionAccess(user)) {
    throw new Error("You don't have permission to edit questions");
  }

  if (!id) {
    throw new Error("Question ID is required");
  }

  const { data, error } = await supabase
    .from("exam_questions")
    .update(updateData)
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return { question: data };
}

export async function deleteExamQuestion(id: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized");
  }

  if (!hasReadWriteQuestionAccess(user)) {
    throw new Error("You don't have permission to delete questions");
  }

  if (!id) {
    throw new Error("Question ID is required");
  }

  const { error } = await supabase
    .from("exam_questions")
    .delete()
    .eq("id", id);

  if (error) throw error;
  return { success: true };
}

// ============================================================================
// EXAM ATTEMPTS QUERIES
// ============================================================================

const EXAM_ATTEMPT_COLUMNS = "*";

export async function getExamAttempts(userId?: string, attemptId?: string) {
  const supabase = createClient();
  const user = await getAuthUser().catch(() => null);

  const isUserAdmin = Boolean(user && isAdmin(user));

  // If requesting specific attempt
  if (attemptId) {
    const { data: attempt, error } = await supabase
      .from("exam_attempts")
      .select(EXAM_ATTEMPT_COLUMNS)
      .eq("id", attemptId)
      .maybeSingle();

    if (error) {
      console.warn("Error fetching exam attempt by id:", error.message);
      return { attempt: null };
    }

    if (!attempt) return { attempt: null };

    // Users can only see their own attempts, admins can see all
    if (user && attempt.user_id !== user.id && !isUserAdmin) {
      throw new Error("Unauthorized");
    }

    return { attempt };
  }

  // If requesting user's attempts
  const targetId = userId || user?.id;

  if (targetId) {
    if (userId && user && userId !== user.id && !isUserAdmin) {
      throw new Error("Unauthorized");
    }

    if (!isUUID(targetId)) {
      return { attempts: [] };
    }

    const { data: attempts, error } = await supabase
      .from("exam_attempts")
      .select(EXAM_ATTEMPT_COLUMNS)
      .eq("user_id", targetId)
      .order("started_at", { ascending: false })
      .limit(50);

    if (error) {
      console.warn("Error fetching user attempts:", error.message);
      return { attempts: [] };
    }
    return { attempts: attempts || [] };
  }

  return { attempts: [] };
}

export async function deleteExamAttempt(attemptId: string) {
  if (!attemptId) {
    throw new Error("Attempt ID is required");
  }

  const supabase = createClient();
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();

  if (sessionError) {
    console.warn("Failed to get session before deleting exam attempt:", sessionError.message);
  }

  const accessToken = session?.access_token;

  const response = await fetch(`/api/exam-attempts/${attemptId}`, {
    method: "DELETE",
    credentials: "same-origin",
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result?.error || result?.details || "Failed to delete exam attempt");
  }

  return result;
}

export async function getExamAttemptsWithQuestions(attemptId?: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (attemptId) {
    // Get the specific attempt
    const { data: attempt, error: attemptError } = await supabase
      .from("exam_attempts")
      .select(EXAM_ATTEMPT_COLUMNS)
      .eq("id", attemptId)
      .single();

    if (attemptError) throw attemptError;

    // Users can only see their own attempts, admins can see all
    if (attempt.user_id !== user.id && !isAdmin(user)) {
      throw new Error("Unauthorized");
    }

    // Get all question IDs from the answers
    const questionIds = attempt.answers.map((answer: any) => answer.question_id);

    if (questionIds.length === 0) {
      return { attempt: { ...attempt, questions: [] } };
    }

    // Fetch the full question details
    const { data: questions, error: questionsError } = await supabase
      .from("exam_questions")
      .select("*")
      .in("id", questionIds);

    if (questionsError) throw questionsError;

    // Map questions to answers
    const questionsWithAnswers = attempt.answers.map((answer: any) => {
      const question = questions?.find((q: any) => q.id === answer.question_id);
      return {
        ...answer,
        question: question || null
      };
    });

    return { 
      attempt: { 
        ...attempt, 
        answers: questionsWithAnswers,
        questions: questions || []
      } 
    };
  }

  throw new Error("Attempt ID is required for detailed view");
}

export async function getExamSavingConfig(): Promise<{
  saveIndividualExams: boolean;
  saveGroupExams: boolean;
}> {
  const localMirror = getBrowserExamSavingConfig();
  try {
    let rows: Array<{ key: string; value: string; updated_at?: string }> | null = null;

    if (typeof window !== "undefined") {
      try {
        const res = await fetch(
          "/api/system-config?keys=save_individual_exams_enabled,save_group_exams_enabled&fresh=1",
          { cache: "no-store" }
        );
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json.configs)) {
            rows = json.configs;
          }
        }
      } catch {
        // Fallback below
      }
    }

    if (!rows) {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("system_config")
        .select("key, value, updated_at")
        .in("key", ["save_individual_exams_enabled", "save_group_exams_enabled"]);

      if (!error && data) {
        rows = data;
      }
    }

    if (!rows || rows.length === 0) {
      return {
        saveIndividualExams: localMirror.saveIndividualExams,
        saveGroupExams: localMirror.saveGroupExams,
      };
    }

    let saveIndividualExams = localMirror.saveIndividualExams;
    let saveGroupExams = localMirror.saveGroupExams;

    for (const row of rows) {
      if (row.key === "save_individual_exams_enabled") {
        saveIndividualExams = String(row.value).toLowerCase() !== "false";
      } else if (row.key === "save_group_exams_enabled") {
        saveGroupExams = String(row.value).toLowerCase() !== "false";
      }
    }

    // Keep local browser mirror aligned when server returns authoritative config
    if (typeof window !== "undefined") {
      try {
        if (
          localMirror.saveIndividualExams !== saveIndividualExams ||
          localMirror.saveGroupExams !== saveGroupExams ||
          !localStorage.getItem("exam_saving_config_v1")
        ) {
          localStorage.setItem(
            "exam_saving_config_v1",
            JSON.stringify({
              saveIndividualExams,
              saveGroupExams,
              updatedAt: new Date().toISOString(),
            })
          );
        }
      } catch {}
    }

    return { saveIndividualExams, saveGroupExams };
  } catch {
    return {
      saveIndividualExams: localMirror.saveIndividualExams,
      saveGroupExams: localMirror.saveGroupExams,
    };
  }
}

export async function updateExamSavingConfig(config: {
  saveIndividualExams?: boolean;
  saveGroupExams?: boolean;
}): Promise<void> {
  // Always persist immediately to browser storage so settings respond reliably
  saveBrowserExamSavingConfig(config);

  const items: Array<{ key: string; value: string; description: string }> = [];
  if (config.saveIndividualExams !== undefined) {
    items.push({
      key: "save_individual_exams_enabled",
      value: String(Boolean(config.saveIndividualExams)),
      description:
        "Allow or disallow saving individual exam attempts to browser storage and user history",
    });
  }
  if (config.saveGroupExams !== undefined) {
    items.push({
      key: "save_group_exams_enabled",
      value: String(Boolean(config.saveGroupExams)),
      description:
        "Allow or disallow saving group exam challenges and results to browser storage and history",
    });
  }

  if (items.length > 0) {
    await updateSystemConfigBatch(items);
  }
}

export async function createExamAttempt(attemptData: {
  category_id: string;
  category_name: string;
  total_questions: number;
  answers: ExamAnswer[];
  duration_seconds: number;
  status?: 'in_progress' | 'completed' | 'abandoned';
  submission_reason?: 'manual' | 'page_closed' | 'cheating_violation' | 'time_expired';
  violation_summary?: string;
  is_group_challenge?: boolean;
  challenge_id?: string;
  exam_language?: string;
}) {
  const supabase = createClient();
  let user = await getAuthUser().catch(() => null);

  if (!user && typeof window !== "undefined") {
    try {
      const { data: { user: clientUser } } = await supabase.auth.getUser();
      if (clientUser) user = clientUser;
    } catch {}
  }

  if (!user && typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem("navo_user") || sessionStorage.getItem("navo_user");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.id) user = parsed;
      }
    } catch {}
  }

  const { category_id, category_name, total_questions, answers, duration_seconds, status = 'completed', is_group_challenge, exam_language } = attemptData;

  if (!category_id || !category_name || !total_questions || !answers) {
    throw new Error("Missing required fields");
  }

  const resolvedExamLang = normalizeCanonicalExamLanguage(exam_language);
  const savingConfig = await getExamSavingConfig();
  const shouldSave = is_group_challenge
    ? savingConfig.saveGroupExams
    : savingConfig.saveIndividualExams;

  // Handle External DB Exam grading via server route
  if (isExternalExamCategoryId(category_id)) {
    const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
      action: "submit_exam",
      language: resolvedExamLang,
      attemptData: {
        ...attemptData,
        exam_language: resolvedExamLang,
      },
    });
    if (!ok) {
      throw new Error(json?.error || "Failed to submit external exam");
    }
    return {
      attempt: json.attempt,
      questionDetails: json.questionDetails || {},
      should_save: json?.should_save !== undefined ? Boolean(json.should_save) : shouldSave,
      is_saved: Boolean(json?.is_saved),
    };
  }

  // Handle primary category exams via server /api/exam-attempts (DB when enabled, browser-only when toggled off)
  try {
    const { ok, data: json } = await secureApiPost("/api/exam-attempts", {
      language: resolvedExamLang,
      attemptData: {
        ...attemptData,
        exam_language: resolvedExamLang,
      },
    });
    if (ok && json?.attempt) {
      return {
        attempt: json.attempt,
        questionDetails: json.questionDetails || {},
        should_save: json?.should_save !== undefined ? Boolean(json.should_save) : shouldSave,
        is_saved: Boolean(json?.is_saved),
      };
    }
  } catch (apiErr) {
    console.warn("Server /api/exam-attempts fallback to local grading:", apiErr);
  }

  // Fallback local grading if network call fails
  const questionIds = answers.map((ans) => ans.question_id).filter(Boolean);
  const uuidQuestionIds = questionIds.filter((id) => isUUID(id));
  let answerKeyRows: Array<{ id: string; correct_answer: string; explanation?: string }> = [];

  if (uuidQuestionIds.length > 0) {
    const { data, error: answerKeyError } = await supabase
      .from("exam_questions")
      .select("id, correct_answer, explanation")
      .in("id", uuidQuestionIds);

    if (answerKeyError) {
      console.warn("Answer key lookup warning:", answerKeyError.message);
    } else if (data) {
      answerKeyRows = data;
    }
  }

  const answerKey = new Map<string, { correct_answer: string; explanation?: string }>(
    answerKeyRows.map((q) => [
      q.id,
      { correct_answer: q.correct_answer, explanation: q.explanation },
    ])
  );

  for (const fb of getBuiltinFallbackQuestions("fallback", 20)) {
    if (!answerKey.has(fb.id)) {
      answerKey.set(fb.id, {
        correct_answer: fb.correct_answer,
        explanation: fb.explanation,
      });
    }
  }

  let correctAnswers = 0;
  const processedAnswers: ExamAnswer[] = answers.map((ans) => {
    const isCorrect = answerKey.get(ans.question_id)?.correct_answer === ans.selected_answer;
    if (isCorrect) correctAnswers++;
    return {
      question_id: ans.question_id,
      selected_answer: ans.selected_answer,
      is_correct: isCorrect,
      time_spent_seconds: ans.time_spent_seconds,
    };
  });

  const hasAnsweredAny = answers.some((ans) => Boolean(ans.selected_answer));
  const answersToPersist: ExamAnswer[] = hasAnsweredAny ? processedAnswers : [];

  const scorePercentage = Math.round((correctAnswers / total_questions) * 100);
  const questionDetails: Record<string, { correct_answer: string; explanation?: string }> = {};
  if (hasAnsweredAny) {
    answerKey.forEach((value, id) => {
      questionDetails[id] = { correct_answer: value.correct_answer as string, explanation: value.explanation };
    });
  }

  const hasValidUser = Boolean(user?.id && isUUID(user.id));
  const attemptUserId = hasValidUser ? user!.id : null;
  const nowIso = new Date().toISOString();

  const browserAttempt: ExamAttempt = {
    id: `browser-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    user_id: attemptUserId || "guest",
    category_id,
    category_name: resolvedExamLang,
    exam_language: resolvedExamLang,
    started_at: new Date(Date.now() - duration_seconds * 1000).toISOString(),
    completed_at: status === "abandoned" ? null : nowIso,
    duration_seconds,
    total_questions,
    correct_answers: correctAnswers,
    score_percentage: scorePercentage,
    answers: answersToPersist,
    status,
    submission_reason: attemptData.submission_reason || 'manual',
    violation_summary: attemptData.violation_summary || null,
    created_at: nowIso,
  };

  return {
    attempt: browserAttempt,
    questionDetails,
    should_save: shouldSave,
    is_saved: false,
  };
}

// ============================================================================
// EXAM SETTINGS QUERIES
// ============================================================================

export async function getExamSettings(categoryId: string) {
  if (typeof window !== "undefined") {
    try {
      const res = await authFetch(
        `/api/admin/exam-settings?categoryId=${encodeURIComponent(categoryId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const json = await res.json();
        return {
          categoryId,
          settings: normalizeExamSettings(json.settings),
        };
      }
      if (res.status === 401 || res.status === 403) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Unauthorized");
      }
    } catch (err: any) {
      if (err?.message?.includes("Unauthorized") || err?.message?.includes("Forbidden")) {
        throw err;
      }
    }
  }

  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  const { data, error } = await supabase
    .from("exam_settings")
    .select("*")
    .eq("category_id", categoryId)
    .maybeSingle();

  if (error) {
    const message = error.message || "";
    if (!message.toLowerCase().includes("does not exist") && 
        !message.toLowerCase().includes("could not find the table") &&
        !message.toLowerCase().includes("schema cache")) {
      throw error;
    }
  }

  return {
    categoryId,
    settings: normalizeExamSettings(data ?? undefined),
  };
}

export async function updateExamSettings(
  categoryId: string,
  settings: {
    question_count: number;
    duration_minutes: number;
    sorting_mode: ExamQuestionSortingMode;
    passing_percentage?: number;
    available_from?: string | null;
    available_to?: string | null;
  }
) {
  if (!categoryId) {
    throw new Error("categoryId is required");
  }

  const { question_count, duration_minutes, sorting_mode, passing_percentage, available_from, available_to } = settings;

  if (!Number.isFinite(question_count) || question_count < 1 || question_count > 200) {
    throw new Error("question_count must be between 1 and 200");
  }
  if (!Number.isFinite(duration_minutes) || duration_minutes < 1 || duration_minutes > 300) {
    throw new Error("duration_minutes must be between 1 and 300");
  }
  if (passing_percentage !== undefined && (!Number.isFinite(passing_percentage) || passing_percentage < 1 || passing_percentage > 100)) {
    throw new Error("passing_percentage must be between 1 and 100");
  }
  if (!["RANDOM", "TEXT_ONLY", "WITH_PICTURE", "MIXED_50"].includes(sorting_mode)) {
    throw new Error("Invalid sorting_mode");
  }

  if (typeof window !== "undefined") {
    const res = await authFetch("/api/admin/exam-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId,
        question_count,
        duration_minutes,
        sorting_mode,
        passing_percentage,
        available_from,
        available_to,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.success) {
      invalidateServicesConfigCache();
      window.dispatchEvent(new CustomEvent("system-config-updated", { detail: { key: "exam_settings" } }));
      return {
        categoryId,
        settings: normalizeExamSettings(json.settings),
      };
    }
    if (res.status >= 400 && res.status < 500) {
      throw new Error(json.error || "Failed to update exam settings");
    }
    if (json?.error) {
      throw new Error(json.error);
    }
  }

  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !canManageExamSettings(user)) {
    throw new Error("Unauthorized");
  }

  const payload: Record<string, any> = {
    category_id: categoryId,
    question_count,
    duration_minutes,
    sorting_mode,
    available_from,
    available_to,
    updated_by: user.id,
  };
  if (passing_percentage !== undefined) {
    payload.passing_percentage = passing_percentage;
  }

  let { data, error } = await supabase
    .from("exam_settings")
    .upsert([payload], { onConflict: "category_id" })
    .select("*")
    .single();

  if (error && error.message?.includes("passing_percentage")) {
    // If column doesn't exist yet, retry without passing_percentage
    delete payload.passing_percentage;
    const retry = await supabase
      .from("exam_settings")
      .upsert([payload], { onConflict: "category_id" })
      .select("*")
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    const message = error.message || "";
    if (message.toLowerCase().includes("does not exist") || 
        message.toLowerCase().includes("could not find the table") ||
        message.toLowerCase().includes("schema cache")) {
      throw new Error("Missing database table exam_settings. Create it in Supabase first.");
    }
    throw error;
  }

  return {
    categoryId,
    settings: normalizeExamSettings(data ? { ...data, passing_percentage: passing_percentage ?? data.passing_percentage } : undefined),
  };
}

// ============================================================================
// EXAM LIMITS QUERIES
// ============================================================================

export async function getExamLimits(userId?: string) {
  const supabase = createClient();
  const user = await getAuthUser().catch(() => null);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  // If userId provided, check permissions
  if (userId) {
    if (user && userId !== user.id && !isAdmin(user)) {
      throw new Error("Unauthorized");
    }

    if (!isUUID(userId)) {
      return {
        user_id: userId,
        daily_limit: 5,
        is_limited: false,
        attempts_today: 0,
        remaining_attempts: 999999,
        limit_exists: false,
        unlimited: true,
      };
    }

    const { data: limit, error } = await supabase
      .from("user_exam_limits")
      .select("*")
      .eq("user_id", userId)
      .single();

    if (error && error.code !== "PGRST116") throw error;

    const { count: attemptsToday, error: countError } = await supabase
      .from("exam_attempts")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("started_at", today.toISOString())
      .lt("started_at", tomorrow.toISOString());

    if (countError) console.warn("Error counting attempts:", countError);

    const isLimited = limit?.is_limited ?? true;
    const dailyLimit = limit?.daily_limit ?? 5;
    const remaining = isLimited ? Math.max(0, dailyLimit - (attemptsToday || 0)) : 999999;

    return {
      user_id: userId,
      daily_limit: dailyLimit,
      is_limited: isLimited,
      attempts_today: attemptsToday || 0,
      remaining_attempts: remaining,
      limit_exists: !!limit,
      unlimited: !isLimited,
    };
  }

  // If admin, return all limits
  if (user && isAdmin(user)) {
    const { data: limits, error } = await supabase
      .from("user_exam_limits")
      .select("*");

    if (error) throw error;
    return { limits: limits || [] };
  }

  // If no user or non-UUID user, return default limit
  if (!user || !isUUID(user.id)) {
    return {
      user_id: user?.id || "guest",
      daily_limit: 5,
      is_limited: false,
      attempts_today: 0,
      remaining_attempts: 999999,
      limit_exists: false,
      unlimited: true,
    };
  }

  // Return current user's limit
  const { data: limit, error } = await supabase
    .from("user_exam_limits")
    .select("*")
    .eq("user_id", user.id)
    .single();

  if (error && error.code !== "PGRST116") throw error;

  const { count: attemptsToday, error: countError } = await supabase
    .from("exam_attempts")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("started_at", today.toISOString())
    .lt("started_at", tomorrow.toISOString());

  if (countError) console.warn("Error counting attempts:", countError);

  const isLimited = limit?.is_limited ?? true;
  const dailyLimit = limit?.daily_limit ?? 5;
  const remaining = isLimited ? Math.max(0, dailyLimit - (attemptsToday || 0)) : 999999;

  return {
    user_id: user.id,
    daily_limit: dailyLimit,
    is_limited: isLimited,
    attempts_today: attemptsToday || 0,
    remaining_attempts: remaining,
    limit_exists: !!limit,
    unlimited: !isLimited,
  };
}

export async function updateExamLimit(user_id: string, daily_limit?: number, is_limited?: boolean) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (!isAdmin(user)) {
    throw new Error("Admin access required");
  }

  if (!user_id || (daily_limit !== undefined && typeof daily_limit !== "number")) {
    throw new Error("user_id is required, daily_limit must be a number if provided");
  }

  if (daily_limit !== undefined && (daily_limit < 1 || daily_limit > 100)) {
    throw new Error("daily_limit must be between 1 and 100");
  }

  const upsertData: Record<string, unknown> = {
    user_id,
    updated_at: new Date().toISOString(),
  };

  if (daily_limit !== undefined) {
    upsertData.daily_limit = daily_limit;
  }

  if (is_limited !== undefined) {
    upsertData.is_limited = is_limited;
  }

  // Use the regular client; RLS policies allow admins to manage exam limits.
  const { data, error } = await supabase
    .from("user_exam_limits")
    .upsert(upsertData, { onConflict: "user_id" })
    .select()
    .single();

  if (error) throw error;

  return {
    success: true,
    message: "Exam limit updated successfully",
    limit: data,
  };
}

export async function deleteExamLimit(userId: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (!isAdmin(user)) {
    throw new Error("Admin access required");
  }

  if (!userId) {
    throw new Error("userId is required");
  }

  // Use the regular client; RLS policies allow admins to manage exam limits.
  const { error } = await supabase
    .from("user_exam_limits")
    .delete()
    .eq("user_id", userId);

  if (error) throw error;

  return {
    success: true,
    message: "Exam limit removed. User will use default limit (5).",
  };
}

// ============================================================================
// EXAM TAKE QUERIES
// ============================================================================

function createSeededRng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(array: T[], seed: string): T[] {
  const rng = createSeededRng(seed);
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function getExamForTaking(categoryId: string, challengeId?: string, language?: string) {
  const supabase = createClient();
  let user = await getAuthUser().catch(() => null);

  if (!user && typeof window !== "undefined") {
    try {
      const { data: { user: clientUser } } = await supabase.auth.getUser();
      if (clientUser) user = clientUser;
    } catch {}
  }

  if (!user && typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem("navo_user") || sessionStorage.getItem("navo_user");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.id) user = parsed;
      }
    } catch {}
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const hasValidUser = Boolean(user?.id && isUUID(user.id));

  // Fetch universal limit, user override, and today's attempt count concurrently
  let universalExamLimit = 5;
  let isLimited = true;
  let dailyLimit = universalExamLimit;
  let attemptsCount = 0;

  const universalPromise = Promise.resolve(
    supabase
      .from("system_config")
      .select("value")
      .eq("key", "universal_exam_limit")
      .single()
  ).catch(() => ({ data: null, error: null }));

  const userLimitPromise =
    hasValidUser && user?.id
      ? Promise.resolve(
          supabase
            .from("user_exam_limits")
            .select("daily_limit, is_limited")
            .eq("user_id", user.id)
            .single()
        ).catch(() => ({ data: null, error: null }))
      : Promise.resolve({ data: null, error: null });

  const attemptsCountPromise =
    hasValidUser && user?.id
      ? Promise.resolve(
          supabase
            .from("exam_attempts")
            .select("*", { count: "exact", head: true })
            .eq("user_id", user.id)
            .gte("started_at", today.toISOString())
            .lt("started_at", tomorrow.toISOString())
        ).catch(() => ({ count: 0, error: null }))
      : Promise.resolve({ count: 0, error: null });

  const [universalRes, userLimitRes, attemptsRes] = await Promise.all([
    universalPromise,
    userLimitPromise,
    attemptsCountPromise,
  ]);

  if ((universalRes as any)?.data?.value) {
    universalExamLimit = parseInt((universalRes as any).data.value, 10) || 5;
  }
  const userLimitData = (userLimitRes as any)?.data;
  const userLimitError = (userLimitRes as any)?.error;
  if (userLimitError && userLimitError.code !== "PGRST116") {
    console.warn("Could not fetch user limit:", userLimitError.message);
  }
  isLimited = userLimitData?.is_limited ?? true;
  const userLimitValue = userLimitData?.daily_limit ?? universalExamLimit;
  dailyLimit = Math.min(userLimitValue, universalExamLimit);

  if ((attemptsRes as any)?.error) {
    console.warn("Could not count attempts:", (attemptsRes as any).error.message);
  } else {
    attemptsCount = (attemptsRes as any)?.count || 0;
  }

  // Only enforce limit if user is in limited mode
  if (hasValidUser && isLimited && attemptsCount >= dailyLimit) {
    throw new Error(`Daily exam limit reached. You can take ${dailyLimit} exam(s) per day. Please try again tomorrow.`);
  }

  const activeLang =
    language ||
    (typeof window !== "undefined" ? localStorage.getItem("luxen_lang") || undefined : undefined);

  // Validate and sanitize categoryId to guarantee a valid UUID matching DB records
  const resolvedCategoryId = (categoryId && isUUID(categoryId) && categoryId !== "fallback-id")
    ? categoryId
    : EXTERNAL_EXAM_CATEGORY_ID;

  console.log("[ExamTake] Initiating getExamForTaking:", {
    rawCategoryId: categoryId,
    resolvedCategoryId,
    challengeId,
    language: activeLang,
  });

  // Primary Fetch: Use secure server-side API endpoint (/api/external-courses/exam)
  // This uses admin service-role credentials to load real questions from the bank, handles translations,
  // strips answers ahead of time for anti-cheat security, and bypasses client-side RLS restrictions.
  try {
    const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
      action: "take_exam",
      categoryId: resolvedCategoryId,
      challengeId,
      language: activeLang,
      progressive: true,
    });

    if (ok && json && Array.isArray(json.questions) && json.questions.length > 0) {
      console.log("[ExamTake] Successfully fetched questions via secure server API:", {
        count: json.questions.length,
        categoryId: json.categoryId,
        settings: json.settings,
      });
      return json;
    } else {
      console.warn("[ExamTake] Secure API returned empty or non-ok response, attempting direct fallback:", json);
    }
  } catch (apiErr) {
    console.warn("[ExamTake] Error in secure server API, attempting direct database fallback:", apiErr);
  }

  // Load settings (direct fallback)
  let rawSettings: any = null;
  try {
    const { data: sData, error: settingsError } = await supabase
      .from("exam_settings")
      .select("*")
      .eq("category_id", resolvedCategoryId)
      .maybeSingle();

    if (!settingsError) {
      rawSettings = sData;
    } else {
      console.warn("[ExamTake] exam_settings query notice:", settingsError.message);
    }
  } catch (sErr) {
    console.warn("[ExamTake] exam_settings exception:", sErr);
  }

  const settings = normalizeExamSettings(rawSettings ?? undefined);
  const now = new Date();
  
  if (!isWithinAvailabilityWindow(now, settings.available_from, settings.available_to)) {
    throw new Error("Exam is not available at this time.");
  }

  let rawQuestions: any[] = [];
  try {
    const { data: questions, error: qError } = await supabase
      .from("exam_questions")
      .select("*")
      .eq("category_id", resolvedCategoryId);

    if (qError) {
      console.warn("[ExamTake] exam_questions query notice:", qError);
    } else if (questions && questions.length > 0) {
      rawQuestions = questions;
    }
  } catch (qErr) {
    console.warn("[ExamTake] exam_questions query exception:", qErr);
  }

  // Fallback 1: If category has 0 questions, query any available questions in exam_questions table
  if (rawQuestions.length === 0) {
    try {
      const { data: fallbackQuestions } = await supabase
        .from("exam_questions")
        .select("*")
        .limit(60);
      if (fallbackQuestions && fallbackQuestions.length > 0) {
        rawQuestions = fallbackQuestions;
      }
    } catch {}
  }

  // Fallback 3 (Bulletproof): If still 0 questions, use shared built-in mock exam questions
  if (rawQuestions.length === 0) {
    rawQuestions = getBuiltinFallbackQuestions(resolvedCategoryId, 20);
  }

  // Pick questions based on sorting mode
  // Sort deterministically first so that seeded shuffle produces the identical list across all clients
  const typedQuestions = (rawQuestions as ExamQuestion[])
    .map((q, idx) => normalizeExamQuestion(q, idx, resolvedCategoryId))
    .sort((a, b) => a.id.localeCompare(b.id));
  const withPic = typedQuestions.filter(questionHasAnyImage);
  const textOnly = typedQuestions.filter((q) => !questionHasAnyImage(q));

  const doShuffle = <T>(arr: T[]) => (challengeId ? seededShuffle(arr, challengeId) : shuffle(arr));

  let picked: ExamQuestion[] = [];
  const mode = settings.sorting_mode;
  const count = settings.question_count;

  if (mode === "TEXT_ONLY") {
    picked = doShuffle(textOnly).slice(0, count);
  } else if (mode === "WITH_PICTURE") {
    picked = doShuffle(withPic).slice(0, count);
  } else if (mode === "MIXED_50") {
    const half = Math.floor(count / 2);
    const first = doShuffle(withPic).slice(0, half);
    const second = doShuffle(textOnly).slice(0, count - first.length);
    picked = doShuffle([...first, ...second]).slice(0, count);
  } else {
    // RANDOM
    picked = doShuffle(typedQuestions).slice(0, count);
  }

  const remainingAttempts = isLimited ? dailyLimit - attemptsCount - 1 : 999999;

  // Never send correct_answer/explanation to the client before submission —
  // otherwise anyone can read the answer key straight from the network tab.
  let sanitizedQuestions = picked.map(({ correct_answer, explanation, ...rest }) => rest);

  if (activeLang) {
    try {
      const { ok, data: tJson } = await secureApiPost("/api/external-courses/exam", {
        action: "translate_questions",
        questions: sanitizedQuestions,
        language: activeLang,
        sourceLanguage: "auto",
      });
      if (ok && Array.isArray(tJson?.questions)) {
        sanitizedQuestions = tJson.questions;
      }
    } catch {}
  }

  return {
    categoryId,
    settings,
    totalAvailable: (rawQuestions || []).length,
    questions: sanitizedQuestions,
    serverTime: now.toISOString(),
    daily_limit: dailyLimit,
    is_limited: isLimited,
    unlimited: !isLimited,
    attempts_today: attemptsCount,
    remaining_attempts: remainingAttempts,
  };
}

// ============================================================================
// NOTIFICATIONS QUERIES
// ============================================================================

export async function getNotifications(unreadOnly = false, limit = 50) {
  const supabase = createClient();
  const user = await getAuthUser().catch(() => null);

  if (!user) {
    return { notifications: [], unread_count: 0 };
  }

  const isUserAdmin = isAdmin(user);
  const hasValidUser = Boolean(user.id && isUUID(user.id));

  // Build the OR conditions properly
  let orConditions = [`target_role.eq.all`];
  if (hasValidUser) {
    orConditions.push(`target_user_id.eq.${user.id}`);
  }
  
  if (isUserAdmin) {
    orConditions.push("target_role.eq.admin");
  } else {
    orConditions.push("target_role.eq.student");
  }

  // Use OR filter
  const targetFilter = orConditions.join(",");

  let query = supabase
    .from("notifications")
    .select("*")
    .or(targetFilter);

  query = query.order("created_at", { ascending: false });

  if (limit > 0) {
    query = query.limit(limit);
  }

  const { data: notifications, error } = await query;

  if (error) {
    console.warn('Notifications fetch error:', error.message);
    return { notifications: [], unread_count: 0 };
  }

  // Get read status for each notification
  let readNotificationIds = new Set<string>();
  if (hasValidUser && (notifications?.length || 0) > 0) {
    try {
      const { data: readStatuses, error: readError } = await supabase
        .from("notification_reads")
        .select("notification_id")
        .eq("user_id", user.id)
        .in("notification_id", notifications?.map((n: { id: string }) => n.id) || []);

      if (readError) {
        console.warn("Error fetching read statuses:", readError.message);
      } else if (readStatuses) {
        readNotificationIds = new Set(readStatuses.map((r: { notification_id: string }) => r.notification_id));
      }
    } catch {}
  }

  const notificationsWithReadStatus = notifications?.map((n: { id: string } & Record<string, unknown>) => ({
    ...n,
    is_read: readNotificationIds.has(n.id),
  })) || [];

  const result = unreadOnly
    ? notificationsWithReadStatus.filter((n: { is_read: boolean }) => !n.is_read)
    : notificationsWithReadStatus;

  return {
    notifications: result,
    unread_count: notificationsWithReadStatus.filter((n: { is_read: boolean }) => !n.is_read).length,
  };
}

export async function createNotification(notification: {
  title: string;
  message: string;
  type?: string;
  priority?: "urgent" | "normal" | "low";
  target_role?: string;
  target_user_id?: string;
  expires_at?: string;
  related_entity_type?: string;
  related_entity_id?: string;
  action_url?: string;
}) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (!isAdmin(user)) {
    throw new Error("Admin access required");
  }

  const {
    title,
    message,
    type = "info",
    priority = "normal",
    target_role = "all",
    target_user_id,
    expires_at,
    related_entity_type,
    related_entity_id,
    action_url,
  } = notification;

  if (!title || !message) {
    throw new Error("title and message are required");
  }

  const validRoles = ["all", "student", "admin"];
  if (!validRoles.includes(target_role)) {
    throw new Error(`target_role must be one of: ${validRoles.join(", ")}`);
  }

  const { data, error } = await supabase
    .from("notifications")
    .insert([{
      title,
      message,
      type,
      priority,
      target_role,
      target_user_id,
      sender_id: user.id,
      sender_name: user.user_metadata?.full_name || user.email,
      expires_at,
      related_entity_type,
      related_entity_id,
      action_url,
    }])
    .select()
    .single();

  if (error) throw error;

  return {
    success: true,
    message: "Notification created successfully",
    notification: data,
  };
}

export async function markNotificationAsRead(notificationId: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (!notificationId) {
    throw new Error("notificationId is required");
  }

  const { error } = await supabase
    .from("notification_reads")
    .upsert({
      notification_id: notificationId,
      user_id: user.id,
    }, { onConflict: "notification_id,user_id" });

  if (error) throw error;

  return {
    success: true,
    message: "Notification marked as read",
  };
}

export async function markAllNotificationsAsRead() {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  const { data: notifications } = await supabase
    .from("notifications")
    .select("id")
    .or(`target_user_id.eq.${user.id},target_role.eq.all`);

  if (!notifications || notifications.length === 0) {
    return { success: true, marked_count: 0 };
  }

  const readRecords = notifications.map((n: { id: string }) => ({
    notification_id: n.id,
    user_id: user.id,
  }));

  const { error } = await supabase
    .from("notification_reads")
    .upsert(readRecords, { onConflict: "notification_id,user_id" });

  if (error) throw error;

  return {
    success: true,
    marked_count: notifications.length,
  };
}

export async function deleteNotification(notificationId: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (!isAdmin(user)) {
    throw new Error("Admin access required");
  }

  if (!notificationId) {
    throw new Error("notificationId is required");
  }

  const { error } = await supabase
    .from("notifications")
    .delete()
    .eq("id", notificationId);

  if (error) throw error;

  return {
    success: true,
    message: "Notification deleted",
  };
}

// ============================================================================
// ADMIN STATS QUERIES
// ============================================================================

export async function getAdminStats() {
  const supabase = createClient();
  const user = await getAuthUser();

  const isUserAdmin = Boolean(user && isAdmin(user));

  if (!user || !isUserAdmin) {
    throw new Error("Unauthorized");
  }

  // Get user counts from Supabase Auth via a function or RPC if available
  // For now, we'll query from a user_profiles table or similar
  // Since we can't use admin client, we rely on RLS and user metadata
  
  // Get exam categories count
  const { count: categoryCount } = await supabase
    .from("exam_categories")
    .select("*", { count: "exact", head: true });

  // Get questions count
  const { count: questionCount } = await supabase
    .from("exam_questions")
    .select("*", { count: "exact", head: true });

  // Get attempts count for stats
  const { count: attemptsCount } = await supabase
    .from("exam_attempts")
    .select("*", { count: "exact", head: true });

  // Get recent categories
  const { data: recentCategories } = await supabase
    .from("exam_categories")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(5);

  // Get recent questions
  const { data: recentQuestions } = await supabase
    .from("exam_questions")
    .select("*, exam_categories(name)")
    .order("created_at", { ascending: false })
    .limit(5);

  // System status checks
  const systemStatus = {
    database: "healthy",
    supabase: "connected",
    lastUpdated: new Date().toISOString(),
  };

  return {
    stats: {
      totalCategories: categoryCount || 0,
      totalQuestions: questionCount || 0,
      totalAttempts: attemptsCount || 0,
    },
    recentActivity: {
      categories: recentCategories || [],
      questions: recentQuestions || [],
    },
    systemStatus,
  };
}

// ============================================================================
// USERS QUERIES
// ============================================================================

export async function getUsers(type: "students" | "admins" = "students") {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized - Admin access required");
  }

  // Get users from user_profiles table (explicit columns, bounded)
  const { data: profiles, error } = await supabase
    .from("user_profiles")
    .select(
      "id, email, username, full_name, first_name, last_name, phone_number, role, avatar_url, national_id, id_verified, provision_verified, banned, last_seen, created_at"
    )
    .eq("role", type === "admins" ? "Admin" : "Student")
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    console.error("Failed to fetch users from user_profiles:", error);
    return { users: [] };
  }

  return { users: profiles || [] };
}

// SYSTEM CONFIGURATION QUERIES
// ============================================================================

function isMissingTableError(error: any) {
  const message = error?.message?.toLowerCase() || "";
  return (
    message.includes("could not find the table") ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  );
}

export async function getSystemConfig(key?: string) {
  if (typeof window !== "undefined") {
    try {
      const url = key
        ? `/api/system-config?key=${encodeURIComponent(key)}&fresh=1`
        : "/api/system-config?fresh=1";
      const res = await authFetch(url, { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        if (key) {
          return { config: json.config ?? null };
        }
        return { configs: json.configs || [] };
      }
    } catch {
      // Fallback to direct Supabase query below
    }
  }

  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  // Only admins can access system config
  if (!isAdmin(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  if (key) {
    const { data, error } = await supabase
      .from("system_config")
      .select("*")
      .eq("key", key)
      .single();

    if (error && error.code !== "PGRST116") {
      if (isMissingTableError(error)) return { config: null };
      throw error;
    }
    return { config: data };
  }

  const { data, error } = await supabase
    .from("system_config")
    .select("*")
    .order("key");

  if (error) {
    if (isMissingTableError(error)) return { configs: [] };
    throw error;
  }

  return { configs: data || [] };
}

export async function updateSystemConfig(key: string, value: string, description?: string) {
  if (typeof window !== "undefined") {
    try {
      const res = await authFetch("/api/system-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value: String(value), description }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        invalidateServicesConfigCache();
        window.dispatchEvent(new CustomEvent("system-config-updated", { detail: { key, value: String(value) } }));
        return { config: json.config };
      } else {
        throw new Error(json.error || "Failed to update system config");
      }
    } catch (err: any) {
      if (err?.message) {
        throw err;
      }
    }
  }

  const supabase = createClient();
  const user = await getAuthUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  // Only admins can update system config
  if (!isAdmin(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  const { data, error } = await supabase
    .from("system_config")
    .upsert(
      {
        key,
        value,
        description,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    )
    .select()
    .single();

  if (error) throw error;
  return { config: data };
}

export async function updateSystemConfigBatch(
  items: Array<{ key: string; value: string; description?: string }>
) {
  if (!items || items.length === 0) return { configs: [] };

  if (typeof window !== "undefined") {
    const res = await authFetch("/api/system-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      invalidateServicesConfigCache();
      window.dispatchEvent(new CustomEvent("system-config-updated", { detail: { keys: items.map((i) => i.key) } }));
      return { configs: json.configs || [] };
    }
    throw new Error(json.error || "Failed to update system settings");
  }

  const results = [];
  for (const item of items) {
    const { config } = await updateSystemConfig(item.key, item.value, item.description);
    if (config) results.push(config);
  }
  return { configs: results };
}

// Get universal exam limit for all users
export async function getUniversalExamLimit(): Promise<number> {
  const supabase = createClient();
  
  const { data, error } = await supabase
    .from("system_config")
    .select("value")
    .eq("key", "universal_exam_limit")
    .single();

  if (error || !data) {
    return 5; // Default limit
  }

  return parseInt(data.value, 10) || 5;
}

// Check if violation measures are enabled
export async function areViolationMeasuresEnabled(): Promise<boolean> {
  const supabase = createClient();
  
  const { data, error } = await supabase
    .from("system_config")
    .select("value")
    .eq("key", "violation_measures_enabled")
    .single();

  if (error || !data) {
    return true; // Default to enabled
  }

  return data.value === "true";
}

export async function isStandaloneExamEnabled(): Promise<boolean> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("system_config")
    .select("value")
    .eq("key", "standalone_exam_enabled")
    .single();

  if (error || !data) {
    return false;
  }

  return data.value === "true";
}

export async function isServicesPageEnabled(): Promise<boolean> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("system_config")
    .select("value")
    .eq("key", "services_page_enabled")
    .single();

  if (error || !data) {
    return true; // Default to enabled
  }

  return data.value === "true";
}

export async function isServiceEnabled(serviceKey: string): Promise<boolean> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("system_config")
    .select("value")
    .eq("key", `service_${serviceKey}_enabled`)
    .single();

  if (error || !data) {
    return true; // Default to enabled
  }

  return data.value === "true";
}

export async function getServicesConfig(): Promise<{
  pageEnabled: boolean;
  services: Record<string, boolean>;
  idVerificationRequired: boolean;
}> {
  let rows: Array<{ key: string; value: string }> | null = null;

  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/system-config", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.configs)) {
          rows = json.configs;
        }
      }
    } catch {
      // Fallback to direct Supabase query below
    }
  }

  if (!rows) {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("system_config")
      .select("key, value");

    if (error) {
      return {
        pageEnabled: true,
        services: {
          "live-exam": true,
          "group-exam": true,
          "traffic-assistant": true,
        },
        idVerificationRequired: true,
      };
    }
    rows = data || [];
  }

  let pageEnabled = true;
  let idVerificationRequired = true;
  const services: Record<string, boolean> = {
    "live-exam": true,
    "group-exam": true,
    "traffic-assistant": true,
  };

  for (const row of rows) {
    if (row.key === "services_page_enabled") {
      pageEnabled = String(row.value).toLowerCase() !== "false";
    } else if (row.key === "live_exam_id_verification_required") {
      idVerificationRequired = String(row.value).toLowerCase() !== "false";
    } else {
      // Extract service key from "service_{key}_enabled"
      const match = row.key.match(/^service_(.+)_enabled$/);
      if (match) {
        services[match[1]] = String(row.value).toLowerCase() !== "false";
      }
    }
  }

  return { pageEnabled, services, idVerificationRequired };
}

// ============================================================================
// MODULE EXAM QUERIES (Module Journey System)
// ============================================================================

function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface ModuleExamTakeData {
  settings: ModuleExamSettings;
  questions: ModuleExamQuestion[];
}

function buildDefaultModuleSettings(moduleId: string): ModuleExamSettings {
  const now = new Date().toISOString();
  return {
    id: `default-${moduleId}`,
    module_id: moduleId,
    duration_minutes: 20,
    passing_percentage: 70,
    question_count: 20,
    randomize_questions: true,
    show_results_immediately: true,
    show_explanations: true,
    created_at: now,
    updated_at: now,
  } as ModuleExamSettings;
}

export async function getModuleExamForTaking(
  moduleId: string,
  language?: string
): Promise<ModuleExamTakeData> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  const activeLang =
    language ||
    (typeof window !== "undefined" ? localStorage.getItem("luxen_lang") || undefined : undefined);

  if (isExternalModuleId(moduleId)) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "take_module_exam",
        moduleId,
        examType: "module",
        language: activeLang,
      });
      if (ok && Array.isArray(json?.questions) && json.questions.length > 0) {
        return {
          settings: (json.settings || buildDefaultModuleSettings(moduleId)) as ModuleExamSettings,
          questions: json.questions.map((q: any, idx: number) =>
            normalizeExamQuestion(q, idx, moduleId)
          ) as ModuleExamQuestion[],
        };
      }
    } catch (err) {
      console.warn("[ModuleExam] External module exam API fallback triggered:", err);
    }

    const fallbackList = getBuiltinFallbackQuestions(moduleId, 20).map((q, idx) =>
      normalizeExamQuestion(
        { ...q, module_id: moduleId, order_index: idx, is_published: true },
        idx,
        moduleId
      )
    );
    return {
      settings: buildDefaultModuleSettings(moduleId),
      questions: fallbackList as unknown as ModuleExamQuestion[],
    };
  }

  const [{ data: settings, error: settingsError }, { data: questions, error: questionsError }] =
    await Promise.all([
      supabase
        .from("module_exam_settings")
        .select("*")
        .eq("module_id", moduleId)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("module_exam_questions")
        .select("*")
        .eq("module_id", moduleId)
        .is("deleted_at", null)
        .eq("is_published", true)
        .order("order_index", { ascending: true }),
    ]);

  if (settingsError) console.warn("[ModuleExam] settings notice:", settingsError.message);
  if (questionsError) console.warn("[ModuleExam] questions notice:", questionsError.message);

  let finalQuestions: any[] = questions || [];

  // Fallback 1: If no published rows found, query any non-deleted questions in this module
  if (finalQuestions.length === 0) {
    try {
      const { data: anyModQuestions } = await supabase
        .from("module_exam_questions")
        .select("*")
        .eq("module_id", moduleId)
        .is("deleted_at", null)
        .order("order_index", { ascending: true });
      if (anyModQuestions && anyModQuestions.length > 0) {
        finalQuestions = anyModQuestions;
      }
    } catch {}
  }

  // Fallback 2: Use secure server exam endpoint so student never lands on an empty module quiz
  if (finalQuestions.length === 0) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "take_module_exam",
        moduleId,
        examType: "module",
        language: activeLang,
      });
      if (ok && Array.isArray(json?.questions) && json.questions.length > 0) {
        return {
          settings: (settings || json.settings || buildDefaultModuleSettings(moduleId)) as ModuleExamSettings,
          questions: json.questions.map((q: any, idx: number) =>
            normalizeExamQuestion(q, idx, moduleId)
          ) as ModuleExamQuestion[],
        };
      }
    } catch {}
  }

  // Fallback 3: Built-in mock questions
  if (finalQuestions.length === 0) {
    finalQuestions = getBuiltinFallbackQuestions(moduleId, 20).map((q, idx) => ({
      ...q,
      module_id: moduleId,
      order_index: idx,
      is_published: true,
    }));
  }

  const resolvedSettings = (settings || buildDefaultModuleSettings(moduleId)) as ModuleExamSettings;
  if (resolvedSettings.randomize_questions) {
    finalQuestions = shuffleArray(finalQuestions);
  }
  const questionCount = resolvedSettings.question_count;
  if (questionCount && finalQuestions.length > questionCount) {
    finalQuestions = finalQuestions.slice(0, questionCount);
  }

  finalQuestions = finalQuestions.map((q, idx) => normalizeExamQuestion(q, idx, moduleId));

  if (activeLang && activeLang !== "rw" && activeLang !== "Kinyarwanda" && finalQuestions.length > 0) {
    try {
      const { ok, data: tJson } = await secureApiPost("/api/external-courses/exam", {
        action: "translate_questions",
        questions: finalQuestions,
        language: activeLang,
      });
      if (ok && Array.isArray(tJson?.questions) && tJson.questions.length > 0) {
        finalQuestions = tJson.questions.map((q: any, idx: number) =>
          normalizeExamQuestion(q, idx, moduleId)
        );
      }
    } catch {}
  }

  return {
    settings: resolvedSettings,
    questions: finalQuestions as ModuleExamQuestion[],
  };
}

export async function getMidtermExamForTaking(
  completedModuleIds: string[],
  questionCount: number,
  durationMinutes: number,
  language?: string
): Promise<{ questions: ModuleExamQuestion[]; durationMinutes: number; questionCount: number }> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  const activeLang =
    language ||
    (typeof window !== "undefined" ? localStorage.getItem("luxen_lang") || undefined : undefined);

  if (completedModuleIds.length === 0 || completedModuleIds.some((id) => isExternalModuleId(id))) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "take_module_exam",
        examType: "midterm",
        language: activeLang,
      });
      if (ok && Array.isArray(json?.questions) && json.questions.length > 0) {
        const sliced = json.questions
          .slice(0, questionCount)
          .map((q: any, idx: number) => normalizeExamQuestion(q, idx, "midterm"));
        return {
          questions: sliced as ModuleExamQuestion[],
          durationMinutes: json.settings?.duration_minutes || durationMinutes,
          questionCount: Math.min(questionCount, sliced.length),
        };
      }
    } catch (err) {
      console.warn("[MidtermExam] External API fallback triggered:", err);
    }
  }

  let rawQuestions: any[] = [];
  if (completedModuleIds.length > 0) {
    try {
      const { data: questions, error } = await supabase
        .from("module_exam_questions")
        .select("*")
        .in("module_id", completedModuleIds)
        .is("deleted_at", null)
        .eq("is_published", true);
      if (!error && questions && questions.length > 0) {
        rawQuestions = questions;
      }
    } catch {}
  }

  // Fallback to external question pool or built-in pool if internal query yielded 0 rows
  if (rawQuestions.length === 0) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "take_module_exam",
        examType: "midterm",
        language: activeLang,
      });
      if (ok && Array.isArray(json?.questions) && json.questions.length > 0) {
        const sliced = json.questions
          .slice(0, questionCount)
          .map((q: any, idx: number) => normalizeExamQuestion(q, idx, "midterm"));
        return {
          questions: sliced as ModuleExamQuestion[],
          durationMinutes: json.settings?.duration_minutes || durationMinutes,
          questionCount: Math.min(questionCount, sliced.length),
        };
      }
    } catch {}
  }

  if (rawQuestions.length === 0) {
    rawQuestions = getBuiltinFallbackQuestions("midterm", questionCount);
  }

  const shuffled = shuffleArray(rawQuestions);
  let sliced = shuffled
    .slice(0, questionCount)
    .map((q, idx) => normalizeExamQuestion(q, idx, "midterm"));

  if (activeLang && activeLang !== "rw" && activeLang !== "Kinyarwanda" && sliced.length > 0) {
    try {
      const { ok, data: tJson } = await secureApiPost("/api/external-courses/exam", {
        action: "translate_questions",
        questions: sliced,
        language: activeLang,
      });
      if (ok && Array.isArray(tJson?.questions) && tJson.questions.length > 0) {
        sliced = tJson.questions.map((q: any, idx: number) =>
          normalizeExamQuestion(q, idx, "midterm")
        );
      }
    } catch {}
  }

  return {
    questions: sliced as ModuleExamQuestion[],
    durationMinutes,
    questionCount: sliced.length,
  };
}

export async function getFinalExamForTaking(
  allModuleIds: string[],
  questionCount: number,
  durationMinutes: number,
  language?: string
): Promise<{ questions: ModuleExamQuestion[]; durationMinutes: number; questionCount: number }> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  const activeLang =
    language ||
    (typeof window !== "undefined" ? localStorage.getItem("luxen_lang") || undefined : undefined);

  if (allModuleIds.length === 0 || allModuleIds.some((id) => isExternalModuleId(id))) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "take_module_exam",
        examType: "final",
        language: activeLang,
      });
      if (ok && Array.isArray(json?.questions) && json.questions.length > 0) {
        const sliced = json.questions
          .slice(0, questionCount)
          .map((q: any, idx: number) => normalizeExamQuestion(q, idx, "final"));
        return {
          questions: sliced as ModuleExamQuestion[],
          durationMinutes: json.settings?.duration_minutes || durationMinutes,
          questionCount: Math.min(questionCount, sliced.length),
        };
      }
    } catch (err) {
      console.warn("[FinalExam] External API fallback triggered:", err);
    }
  }

  let rawQuestions: any[] = [];
  if (allModuleIds.length > 0) {
    try {
      const { data: questions, error } = await supabase
        .from("module_exam_questions")
        .select("*")
        .in("module_id", allModuleIds)
        .is("deleted_at", null)
        .eq("is_published", true);
      if (!error && questions && questions.length > 0) {
        rawQuestions = questions;
      }
    } catch {}
  }

  if (rawQuestions.length === 0) {
    try {
      const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
        action: "take_module_exam",
        examType: "final",
        language: activeLang,
      });
      if (ok && Array.isArray(json?.questions) && json.questions.length > 0) {
        const sliced = json.questions
          .slice(0, questionCount)
          .map((q: any, idx: number) => normalizeExamQuestion(q, idx, "final"));
        return {
          questions: sliced as ModuleExamQuestion[],
          durationMinutes: json.settings?.duration_minutes || durationMinutes,
          questionCount: Math.min(questionCount, sliced.length),
        };
      }
    } catch {}
  }

  if (rawQuestions.length === 0) {
    rawQuestions = getBuiltinFallbackQuestions("final", questionCount);
  }

  const shuffled = shuffleArray(rawQuestions);
  let sliced = shuffled
    .slice(0, questionCount)
    .map((q, idx) => normalizeExamQuestion(q, idx, "final"));

  if (activeLang && activeLang !== "rw" && activeLang !== "Kinyarwanda" && sliced.length > 0) {
    try {
      const { ok, data: tJson } = await secureApiPost("/api/external-courses/exam", {
        action: "translate_questions",
        questions: sliced,
        language: activeLang,
      });
      if (ok && Array.isArray(tJson?.questions) && tJson.questions.length > 0) {
        sliced = tJson.questions.map((q: any, idx: number) =>
          normalizeExamQuestion(q, idx, "final")
        );
      }
    } catch {}
  }

  return {
    questions: sliced as ModuleExamQuestion[],
    durationMinutes,
    questionCount: sliced.length,
  };
}

export async function createModuleExamAttempt(
  attemptData: {
    module_id: string | null;
    module_title: string | null;
    exam_type: "module" | "midterm" | "final";
    exam_language?: string | null;
    total_questions: number;
    correct_answers: number;
    score_percentage: number;
    passed: boolean;
    duration_seconds: number;
    answers: ModuleExamAnswer[];
    status: "completed" | "abandoned";
  }
): Promise<ModuleExamAttempt> {
  const supabase = createClient();
  let user = await getAuthUser().catch(() => null);
  if (!user) {
    try {
      const { data: sessData } = await supabase.auth.getSession();
      if (sessData?.session?.user) user = sessData.session.user;
    } catch {}
  }

  const hasAnsweredAny = (attemptData.answers || []).some((ans) => Boolean(ans.selected_answer));
  const answersToPersist: ModuleExamAnswer[] = hasAnsweredAny ? attemptData.answers : [];
  const resolvedExamLang = normalizeCanonicalExamLanguage(attemptData.exam_language);

  if (isExternalModuleId(attemptData.module_id)) {
    // Also save local progress so module completion unlocks next module immediately
    if (typeof window !== "undefined" && attemptData.module_id) {
      try {
        const raw = localStorage.getItem("luxen_external_module_exams") || "{}";
        const parsed = JSON.parse(raw);
        const prev = parsed[attemptData.module_id] || { exam_attempts: 0, best_score: 0, exam_passed: false };
        parsed[attemptData.module_id] = {
          module_id: attemptData.module_id,
          exam_attempts: (prev.exam_attempts || 0) + 1,
          best_score: Math.max(prev.best_score || 0, attemptData.score_percentage),
          exam_passed: Boolean(attemptData.passed || prev.exam_passed),
          updated_at: new Date().toISOString(),
        };
        localStorage.setItem("luxen_external_module_exams", JSON.stringify(parsed));
      } catch {}
    }

    const { ok, data: json } = await secureApiPost("/api/external-courses/exam", {
      action: "submit_module_exam",
      language: resolvedExamLang,
      attemptData: {
        ...attemptData,
        exam_language: resolvedExamLang,
        answers: answersToPersist,
      },
    });
    if (ok && json?.attempt) {
      if (typeof window !== "undefined" && attemptData.module_id) {
        try {
          const raw = localStorage.getItem("luxen_external_module_exams") || "{}";
          const parsed = JSON.parse(raw);
          const prev = parsed[attemptData.module_id] || { exam_attempts: 0, best_score: 0, exam_passed: false };
          parsed[attemptData.module_id] = {
            module_id: attemptData.module_id,
            exam_attempts: prev.exam_attempts || 1,
            best_score: Math.max(prev.best_score || 0, Number(json.attempt.score_percentage || 0)),
            exam_passed: Boolean(json.attempt.passed || prev.exam_passed),
            updated_at: new Date().toISOString(),
          };
          localStorage.setItem("luxen_external_module_exams", JSON.stringify(parsed));
          window.dispatchEvent(new CustomEvent("navo-study-updated"));
        } catch {}
      }
      return {
        ...json.attempt,
        exam_language: (json.attempt as ModuleExamAttempt).exam_language || resolvedExamLang,
      } as ModuleExamAttempt;
    }
  }

  const hasValidUser = Boolean(user?.id && isUUID(user.id));
  const nowIso = new Date().toISOString();
  const browserModAttempt: ModuleExamAttempt = {
    id: `browser-mod-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    user_id: hasValidUser && user?.id ? user.id : "guest",
    module_id: attemptData.module_id,
    module_title: attemptData.module_title,
    exam_type: attemptData.exam_type,
    exam_language: resolvedExamLang,
    started_at: new Date(Date.now() - attemptData.duration_seconds * 1000).toISOString(),
    completed_at: nowIso,
    duration_seconds: attemptData.duration_seconds,
    total_questions: attemptData.total_questions,
    correct_answers: attemptData.correct_answers,
    score_percentage: attemptData.score_percentage,
    passed: attemptData.passed,
    answers: answersToPersist,
    status: attemptData.status,
    created_at: nowIso,
  } as ModuleExamAttempt;

  // Keep course module progression tracking updated without storing exam attempt history in DB
  if (hasValidUser && user?.id && attemptData.exam_type === "module" && attemptData.module_id) {
    await updateModuleProgressAfterExam(
      attemptData.module_id,
      attemptData.passed,
      attemptData.score_percentage
    ).catch(() => {});
  }

  return browserModAttempt;
}

async function updateModuleProgressAfterExam(
  moduleId: string,
  passed: boolean,
  scorePercentage: number
): Promise<void> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) return;

  // Get existing progress
  const { data: existing } = await supabase
    .from("student_module_progress")
    .select("*")
    .eq("user_id", user.id)
    .eq("module_id", moduleId)
    .maybeSingle();

  const attempts = (existing?.exam_attempts || 0) + 1;
  const bestScore = Math.max(existing?.best_score || 0, scorePercentage);
  const examPassed = passed || existing?.exam_passed || false;

  if (existing) {
    await supabase
      .from("student_module_progress")
      .update({
        exam_attempts: attempts,
        best_score: bestScore,
        exam_passed: examPassed,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
  } else {
    await supabase.from("student_module_progress").insert({
      user_id: user.id,
      module_id: moduleId,
      lessons_completed: 0,
      total_lessons: 0,
      exam_passed: examPassed,
      exam_attempts: attempts,
      best_score: bestScore,
      time_spent_seconds: 0,
      completed_at: new Date().toISOString(),
    });
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("navo-study-updated"));
  }
}

export async function getModuleExamAttempts(
  moduleId?: string,
  examType?: "module" | "midterm" | "final"
): Promise<ModuleExamAttempt[]> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  let query = supabase
    .from("module_exam_attempts")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (moduleId) {
    query = query.eq("module_id", moduleId);
  }
  if (examType) {
    query = query.eq("exam_type", examType);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as ModuleExamAttempt[];
}

export async function getStudentModuleProgress(moduleIds: string[]) {
  if (moduleIds.some((id) => isExternalModuleId(id))) {
    const merged = new Map<string, any>();
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("luxen_external_module_exams") || "{}";
        const parsed = JSON.parse(raw);
        for (const id of moduleIds) {
          if (parsed[id]) merged.set(id, parsed[id]);
        }
      } catch {}
      try {
        const res = await authFetch("/api/course/progress", { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          const modSet = new Set(moduleIds);
          for (const row of json?.modules || []) {
            if (!row?.module_id || !modSet.has(row.module_id)) continue;
            const prev = merged.get(row.module_id) || {};
            merged.set(row.module_id, {
              ...prev,
              ...row,
              exam_passed: Boolean(prev.exam_passed || row.exam_passed),
              best_score: Math.max(Number(prev.best_score || 0), Number(row.best_score || 0)) || null,
            });
          }
        }
      } catch {}
    }
    return Array.from(merged.values());
  }

  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) return [];

  if (moduleIds.length === 0) return [];

  const { data, error } = await supabase
    .from("student_module_progress")
    .select("*")
    .eq("user_id", user.id)
    .in("module_id", moduleIds);

  if (error) return [];
  return data || [];
}

export async function getStudentLessonProgress(moduleIds: string[]) {
  if (moduleIds.some((id) => isExternalModuleId(id))) {
    const merged = new Map<string, any>();
    const modSet = new Set(moduleIds);
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("luxen_external_lesson_progress") || "{}";
        const parsed = JSON.parse(raw);
        for (const row of Object.values(parsed) as any[]) {
          if (row && modSet.has(row.module_id) && row.lesson_id) {
            merged.set(row.lesson_id, row);
          }
        }
      } catch {}
      try {
        const res = await authFetch("/api/course/progress", { cache: "no-store" });
        if (res.ok) {
          const json = await res.json();
          for (const row of json?.lessons || []) {
            if (!row?.lesson_id || !modSet.has(row.module_id)) continue;
            const prev = merged.get(row.lesson_id) || {};
            merged.set(row.lesson_id, {
              ...prev,
              ...row,
              completed: Boolean(prev.completed || row.completed),
            });
          }
        }
      } catch {}
    }
    return Array.from(merged.values());
  }

  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) return [];

  if (moduleIds.length === 0) return [];

  const { data, error } = await supabase
    .from("student_lesson_progress")
    .select("*")
    .eq("user_id", user.id)
    .in("module_id", moduleIds);

  if (error) return [];
  return data || [];
}

export async function upsertLessonProgress(
  lessonId: string,
  moduleId: string,
  completed: boolean,
  timeSpentSeconds: number,
  exceededTimeSeconds: number = 0
): Promise<void> {
  if (isExternalModuleId(moduleId) || isExternalLessonId(lessonId)) {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("luxen_external_lesson_progress") || "{}";
        const parsed = JSON.parse(raw);
        const prev = parsed[lessonId] || { completed: false, time_spent_seconds: 0, exceeded_time_seconds: 0 };
        parsed[lessonId] = {
          lesson_id: lessonId,
          module_id: moduleId,
          completed: Boolean(completed || prev.completed),
          time_spent_seconds: (prev.time_spent_seconds || 0) + timeSpentSeconds,
          exceeded_time_seconds: (prev.exceeded_time_seconds || 0) + exceededTimeSeconds,
          updated_at: new Date().toISOString(),
        };
        localStorage.setItem("luxen_external_lesson_progress", JSON.stringify(parsed));
      } catch {}
      authFetch("/api/course/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lessonId,
          moduleId,
          completed,
          timeSpentSeconds,
          exceededTimeSeconds,
        }),
      }).catch(() => {});
    }
    return;
  }

  // First try direct API endpoint for guaranteed server-side execution
  try {
    if (typeof window !== "undefined") {
      await fetch("/api/course/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lessonId,
          moduleId,
          completed,
          timeSpentSeconds,
          exceededTimeSeconds,
        }),
      });
      return;
    }
  } catch (err) {
    console.warn("API progress sync failed, attempting Supabase direct:", err);
  }

  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) return;

  const { data: existing } = await supabase
    .from("student_lesson_progress")
    .select("id, time_spent_seconds, exceeded_time_seconds, completed")
    .eq("user_id", user.id)
    .eq("lesson_id", lessonId)
    .maybeSingle();

  const isCompleted = completed || (existing?.completed ?? false);

  if (existing) {
    await supabase
      .from("student_lesson_progress")
      .update({
        completed: isCompleted,
        completed_at: isCompleted ? new Date().toISOString() : null,
        time_spent_seconds: (existing.time_spent_seconds || 0) + timeSpentSeconds,
        exceeded_time_seconds: (existing.exceeded_time_seconds || 0) + exceededTimeSeconds,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
  } else {
    await supabase.from("student_lesson_progress").insert({
      user_id: user.id,
      lesson_id: lessonId,
      module_id: moduleId,
      completed: isCompleted,
      completed_at: isCompleted ? new Date().toISOString() : null,
      time_spent_seconds: timeSpentSeconds,
      exceeded_time_seconds: exceededTimeSeconds,
    });
  }
}

export async function updateModuleTimeSpent(
  moduleId: string,
  additionalSeconds: number,
  exceededSeconds: number = 0
): Promise<void> {
  if (isExternalModuleId(moduleId)) {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("luxen_external_module_exams") || "{}";
        const parsed = JSON.parse(raw);
        const prev = parsed[moduleId] || {
          module_id: moduleId,
          lessons_completed: 0,
          total_lessons: 0,
          exam_passed: false,
          exam_attempts: 0,
          best_score: null,
          time_spent_seconds: 0,
          exceeded_time_seconds: 0,
        };
        parsed[moduleId] = {
          ...prev,
          module_id: moduleId,
          time_spent_seconds: (prev.time_spent_seconds || 0) + additionalSeconds,
          exceeded_time_seconds: (prev.exceeded_time_seconds || 0) + exceededSeconds,
          updated_at: new Date().toISOString(),
        };
        localStorage.setItem("luxen_external_module_exams", JSON.stringify(parsed));
      } catch {}
    }
    return;
  }
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) return;

  const { data: existing } = await supabase
    .from("student_module_progress")
    .select("id, time_spent_seconds, exceeded_time_seconds")
    .eq("user_id", user.id)
    .eq("module_id", moduleId)
    .maybeSingle();

  if (existing) {
    await supabase
      .from("student_module_progress")
      .update({
        time_spent_seconds: (existing.time_spent_seconds || 0) + additionalSeconds,
        exceeded_time_seconds: (existing.exceeded_time_seconds || 0) + exceededSeconds,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
  } else {
    // Need total_lessons — fetch from course_lessons
    const { count } = await supabase
      .from("course_lessons")
      .select("*", { count: "exact", head: true })
      .eq("module_id", moduleId)
      .is("deleted_at", null);

    await supabase.from("student_module_progress").insert({
      user_id: user.id,
      module_id: moduleId,
      lessons_completed: 0,
      total_lessons: count || 0,
      exam_passed: false,
      exam_attempts: 0,
      time_spent_seconds: additionalSeconds,
      exceeded_time_seconds: exceededSeconds,
    });
  }
}

export interface UserCourseProgressData {
  lessons: Array<{
    lesson_id: string;
    module_id: string;
    completed: boolean;
    time_spent_seconds: number;
    exceeded_time_seconds: number;
  }>;
  modules: Array<{
    module_id: string;
    time_spent_seconds: number;
    exceeded_time_seconds: number;
    lessons_completed: number;
    total_lessons: number;
  }>;
  totalExceededTime: number;
  totalTimeSpent: number;
}

export async function getUserCourseProgress(userId: string): Promise<UserCourseProgressData> {
  const supabase = createClient();
  const admin = await getAuthUser();
  if (!admin) throw new Error("Not authenticated");

  const [lessonResult, moduleResult] = await Promise.all([
    supabase
      .from("student_lesson_progress")
      .select("lesson_id, module_id, completed, time_spent_seconds, exceeded_time_seconds")
      .eq("user_id", userId),
    supabase
      .from("student_module_progress")
      .select("module_id, time_spent_seconds, exceeded_time_seconds, lessons_completed, total_lessons")
      .eq("user_id", userId),
  ]);

  const lessons = (lessonResult.data || []) as UserCourseProgressData["lessons"];
  const modules = (moduleResult.data || []) as UserCourseProgressData["modules"];

  const totalExceededTime = lessons.reduce((sum, l) => sum + (l.exceeded_time_seconds || 0), 0);
  const totalTimeSpent = lessons.reduce((sum, l) => sum + (l.time_spent_seconds || 0), 0);

  return { lessons, modules, totalExceededTime, totalTimeSpent };
}

export async function canRetakeExam(
  moduleId: string,
  examType: ExamRetakeType
): Promise<{ canRetake: boolean; needsApproval: boolean; reason?: string }> {
  if (isExternalModuleId(moduleId)) {
    return { canRetake: true, needsApproval: false };
  }
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  // Midterm and final exams have no retake limit
  if (examType === "midterm") {
    return { canRetake: true, needsApproval: false };
  }

  // For module exams, check retake_limit from exam settings
  if (examType === "module") {
    const { data: settings } = await supabase
      .from("module_exam_settings")
      .select("retake_limit, max_attempts")
      .eq("module_id", moduleId)
      .is("deleted_at", null)
      .maybeSingle();

    const retakeLimit = settings?.retake_limit ?? settings?.max_attempts ?? 2;

    // Count completed attempts
    const { count } = await supabase
      .from("module_exam_attempts")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("module_id", moduleId)
      .eq("exam_type", "module")
      .eq("status", "completed");

    const attempts = count || 0;

    if (attempts <= retakeLimit) {
      return { canRetake: true, needsApproval: false };
    }

    // Over limit — check for approved retake request
    const { data: approvedRequest } = await supabase
      .from("exam_retake_requests")
      .select("*")
      .eq("user_id", user.id)
      .eq("module_id", moduleId)
      .eq("exam_type", "module")
      .eq("status", "approved")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (approvedRequest) {
      return { canRetake: true, needsApproval: false };
    }

    // Check if there's already a pending request
    const { data: pendingRequest } = await supabase
      .from("exam_retake_requests")
      .select("*")
      .eq("user_id", user.id)
      .eq("module_id", moduleId)
      .eq("exam_type", "module")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingRequest) {
      return { canRetake: false, needsApproval: true, reason: "pending" };
    }

    return { canRetake: false, needsApproval: true, reason: "over_limit" };
  }

  // Final exam — similar to module exam but no module_id
  return { canRetake: true, needsApproval: false };
}

// ============================================================================
// RETAKE REQUEST QUERIES
// ============================================================================

export async function requestExamRetake(
  moduleId: string | null,
  examType: ExamRetakeType,
  reason: string
): Promise<ExamRetakeRequest> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  // Check for existing pending request
  let query = supabase
    .from("exam_retake_requests")
    .select("*")
    .eq("user_id", user.id)
    .eq("exam_type", examType)
    .eq("status", "pending");

  if (moduleId) {
    query = query.eq("module_id", moduleId);
  } else {
    query = query.is("module_id", null);
  }

  const { data: existing } = await query.maybeSingle();
  if (existing) {
    throw new Error("You already have a pending retake request");
  }

  const { data, error } = await supabase
    .from("exam_retake_requests")
    .insert({
      user_id: user.id,
      module_id: moduleId,
      exam_type: examType,
      reason,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as ExamRetakeRequest;
}

export async function getStudentRetakeRequests(): Promise<ExamRetakeRequest[]> {
  const supabase = createClient();
  const user = await getAuthUser();
  if (!user) throw new Error("Not authenticated");

  const { data, error } = await supabase
    .from("exam_retake_requests")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []) as ExamRetakeRequest[];
}

export async function getAllRetakeRequests(
  statusFilter?: ExamRetakeStatus
): Promise<(ExamRetakeRequest & { user_email?: string; user_name?: string })[]> {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized");
  }

  let query = supabase
    .from("exam_retake_requests")
    .select("*")
    .order("created_at", { ascending: false });

  if (statusFilter) {
    query = query.eq("status", statusFilter);
  }

  const { data, error } = await query;
  if (error) throw error;

  // Fetch user emails
  const requests = (data || []) as ExamRetakeRequest[];
  const userIds = [...new Set(requests.map((r: ExamRetakeRequest) => r.user_id).filter(Boolean))] as string[];
  if (userIds.length === 0) return requests as (ExamRetakeRequest & { user_email?: string; user_name?: string })[];

  const { data: profiles } = await supabase
    .from("user_profiles")
    .select("id, email, full_name, username")
    .in("id", userIds);

  type ProfileInfo = { id: string; email: string; full_name: string | null; username: string | null };
  const profileMap = new Map<string, ProfileInfo>((profiles || []).map((p: ProfileInfo) => [p.id, p]));

  return requests.map((r: ExamRetakeRequest) => ({
    ...r,
    user_email: profileMap.get(r.user_id)?.email,
    user_name: profileMap.get(r.user_id)?.full_name || profileMap.get(r.user_id)?.username || undefined,
  }));
}

export async function approveRetakeRequest(
  requestId: string,
  adminNote?: string
): Promise<void> {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized");
  }

  const { error } = await supabase
    .from("exam_retake_requests")
    .update({
      status: "approved",
      admin_id: user.id,
      admin_note: adminNote,
      updated_at: new Date().toISOString(),
    })
    .eq("id", requestId);

  if (error) throw error;
}

export async function denyRetakeRequest(
  requestId: string,
  adminNote?: string
): Promise<void> {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized");
  }

  const { error } = await supabase
    .from("exam_retake_requests")
    .update({
      status: "denied",
      admin_id: user.id,
      admin_note: adminNote,
      updated_at: new Date().toISOString(),
    })
    .eq("id", requestId);

  if (error) throw error;
}

export async function getPendingRetakeCount(): Promise<number> {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    return 0;
  }

  const { count, error } = await supabase
    .from("exam_retake_requests")
    .select("*", { count: "exact", head: true })
    .eq("status", "pending");

  if (error) return 0;
  return count || 0;
}


export async function getAllAnonymousVisits() {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  const { data, error } = await supabase
    .from("anonymous_visits")
    .select("*")
    .order("last_seen", { ascending: false });

  if (error) throw error;
  return { visits: data || [] };
}

export async function getAnonymousVisitsByUser(userId: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  const { data, error } = await supabase
    .from("anonymous_visits")
    .select("*")
    .eq("linked_user_id", userId)
    .order("last_seen", { ascending: false });

  if (error) throw error;
  return { visits: data || [] };
}

export async function getAnonymousVisitByFingerprint(fingerprint: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  const { data, error } = await supabase
    .from("anonymous_visits")
    .select("*")
    .eq("fingerprint", fingerprint)
    .single();

  if (error && error.code !== "PGRST116") throw error;
  return { visit: data };
}

export async function linkAnonymousVisitToUser(fingerprint: string, userId: string) {
  const supabase = createClient();
  const user = await getAuthUser();

  if (!user || !isAdmin(user)) {
    throw new Error("Unauthorized: Admin access required");
  }

  const { data, error } = await supabase
    .from("anonymous_visits")
    .update({ linked_user_id: userId, updated_at: new Date().toISOString() })
    .eq("fingerprint", fingerprint)
    .select()
    .single();

  if (error) throw error;
  return { visit: data };
}
