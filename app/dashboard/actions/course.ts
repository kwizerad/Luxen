"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getExternalAdminClient, EXTERNAL_COURSE_ID } from "@/lib/supabase/external";
import { readStudyLedger } from "@/lib/study-ledger";
import { translateTextSnippets, type TargetLanguage } from "@/lib/ai/tiptap-translator";
import { getCached } from "@/lib/server-cache";
import crypto from "crypto";
import type {
  CourseLanguageCourse,
  CourseModule,
  CourseLesson,
  ModuleExamSettings,
} from "@/lib/database.types";

export interface ModuleWithLessons extends CourseModule {
  lessons: CourseLesson[];
  examSettings?: ModuleExamSettings | null;
}

export interface CourseWithModules extends CourseLanguageCourse {
  modules: ModuleWithLessons[];
}

export interface LoadCourseResult {
  course: CourseWithModules | null;
  sequentialUnlockEnabled?: boolean;
}

function formatExternalLessonHtml(rawTitle: string, lessonImage: string | null): { shortTitle: string; htmlContent: string } {
  const lines = String(rawTitle || "").trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  const firstLine = lines[0] || "Lesson";
  const shortTitle = firstLine.length > 90 ? firstLine.slice(0, 87) + "..." : firstLine;

  const paragraphsHtml = String(rawTitle || "")
    .trim()
    .split(/\r?\n\r?\n|\r?\n/)
    .filter((p) => p.trim().length > 0)
    .map((p) => `<p class="mb-3 leading-relaxed">${p.trim()}</p>`)
    .join("");

  const imageHtml =
    lessonImage && lessonImage.startsWith("http")
      ? `<div class="my-4 flex justify-center"><img src="${lessonImage}" alt="${shortTitle.replace(/"/g, "&quot;")}" loading="eager" decoding="async" referrerpolicy="no-referrer" class="max-h-72 rounded-xl object-contain border border-border/60 p-2 bg-white" /></div>`
      : "";

  return {
    shortTitle,
    htmlContent: `${imageHtml}${paragraphsHtml || `<p>${shortTitle}</p>`}`,
  };
}

async function loadPublishedExternalCourse(language: string): Promise<CourseWithModules | null> {
  return getCached(`course:external:${language}`, 15_000, async () => {
    try {
      const adminSb = createAdminClient();
    const { data: cfgRows } = await adminSb
      .from("system_config")
      .select("key, value")
      .in("key", [
        "external_course_published",
        "external_course_title",
        "external_course_quiz_settings",
      ]);

    const cfgMap = new Map<string, string>();
    for (const r of cfgRows || []) {
      if (r.key && r.value !== undefined && r.value !== null) {
        cfgMap.set(String(r.key), String(r.value));
      }
    }

    if (cfgMap.get("external_course_published") !== "true") {
      return null;
    }

    const extSb = await getExternalAdminClient();
    if (!extSb) return null;

    const [chaptersRes, sectionsRes, lessonsRes, questionsRes] = await Promise.all([
      extSb.from("chapters").select("*").order("chapter_number", { ascending: true }).order("id", { ascending: true }),
      extSb.from("sections").select("*").order("section_number", { ascending: true }).order("id", { ascending: true }),
      extSb.from("lessons").select("*").order("lesson_number", { ascending: true }).order("id", { ascending: true }),
      extSb.from("questions").select("id, chapter_id"),
    ]);

    const chapters = chaptersRes.data || [];
    const sections = sectionsRes.data || [];
    const lessons = lessonsRes.data || [];
    const questions = questionsRes.data || [];

    if (chapters.length === 0) return null;

    const targetLang: TargetLanguage =
      language === "English" || language === "en"
        ? "English"
        : language === "French" || language === "fr"
        ? "French"
        : "Kinyarwanda";

    // Translate chapter titles and lesson content if targetLang is English or French
    const translatedChapterTitles = new Map<string, string>();
    const translatedLessonTexts = new Map<string, string>();

    if (targetLang !== "Kinyarwanda") {
      try {
        const chapEntityIds = chapters.map((c: any) => `ext_chap_${c.id}`);
        const lesEntityIds = lessons.map((l: any) => `ext_lesson_${l.id}`);
        const allEntityIds = [...chapEntityIds, ...lesEntityIds];

        const { data: cachedRows } = await adminSb
          .from("course_ai_cache")
          .select("entity_id, content_hash, cached_data")
          .in("entity_id", allEntityIds)
          .eq("target_language", targetLang)
          .eq("feature_type", "external_translation");

        const cachedMap = new Map<string, { hash: string; text: string }>();
        for (const row of cachedRows || []) {
          if (row.cached_data?.text) {
            cachedMap.set(row.entity_id, {
              hash: row.content_hash,
              text: row.cached_data.text,
            });
          }
        }

        const missingChapters: { id: string; text: string; hash: string }[] = [];
        for (const c of chapters) {
          const text = String(c.title || "").trim();
          if (!text) continue;
          const hash = crypto.createHash("md5").update(text).digest("hex");
          const cached = cachedMap.get(`ext_chap_${c.id}`);
          if (cached && cached.hash === hash) {
            translatedChapterTitles.set(c.id, cached.text);
          } else {
            missingChapters.push({ id: c.id, text, hash });
          }
        }

        const missingLessons: { id: string; text: string; hash: string }[] = [];
        for (const l of lessons) {
          const text = String(l.title || "").trim();
          if (!text) continue;
          const hash = crypto.createHash("md5").update(text).digest("hex");
          const cached = cachedMap.get(`ext_lesson_${l.id}`);
          if (cached && cached.hash === hash) {
            translatedLessonTexts.set(l.id, cached.text);
          } else {
            missingLessons.push({ id: l.id, text, hash });
          }
        }

        const nowStr = new Date().toISOString();
        const upserts: any[] = [];

        if (missingChapters.length > 0) {
          try {
            const snippets = missingChapters.map((m, idx) => ({ id: idx, text: m.text }));
            const translatedMap = await translateTextSnippets(snippets, "Kinyarwanda", targetLang);
            for (let i = 0; i < missingChapters.length; i++) {
              const item = missingChapters[i];
              const tText = translatedMap.get(i) || item.text;
              translatedChapterTitles.set(item.id, tText);
              upserts.push({
                entity_id: `ext_chap_${item.id}`,
                target_language: targetLang,
                feature_type: "external_translation",
                content_hash: item.hash,
                cached_data: { text: tText, updatedAt: nowStr },
                updated_at: nowStr,
              });
            }
          } catch (cErr) {
            console.warn("Could not translate chapters on the fly:", cErr);
          }
        }

        if (missingLessons.length > 0) {
          // Process missing lessons in chunks of 15 to stay within token limits and maintain fast responses
          const CHUNK_SIZE = 15;
          for (let start = 0; start < missingLessons.length; start += CHUNK_SIZE) {
            const chunk = missingLessons.slice(start, start + CHUNK_SIZE);
            try {
              const snippets = chunk.map((m, idx) => ({ id: idx, text: m.text }));
              const translatedMap = await translateTextSnippets(snippets, "Kinyarwanda", targetLang);
              for (let i = 0; i < chunk.length; i++) {
                const item = chunk[i];
                const tText = translatedMap.get(i) || item.text;
                translatedLessonTexts.set(item.id, tText);
                upserts.push({
                  entity_id: `ext_lesson_${item.id}`,
                  target_language: targetLang,
                  feature_type: "external_translation",
                  content_hash: item.hash,
                  cached_data: { text: tText, updatedAt: nowStr },
                  updated_at: nowStr,
                });
              }
            } catch (lErr) {
              console.warn(`Could not translate lessons chunk ${start}:`, lErr);
            }
          }
        }

        if (upserts.length > 0) {
          await adminSb
            .from("course_ai_cache")
            .upsert(upserts, { onConflict: "entity_id,target_language,feature_type" })
            .then(() => {}, () => {});
        }
      } catch (tErr) {
        console.warn("Could not translate external course titles:", tErr);
      }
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

    const rawQuiz = cfgMap.get("external_course_quiz_settings");
    if (rawQuiz) {
      try {
        const parsed = JSON.parse(rawQuiz);
        if (parsed && typeof parsed === "object") {
          quizSettings = {
            globalDurationMinutes: Number(parsed.globalDurationMinutes) || 20,
            globalQuestionCount: Number(parsed.globalQuestionCount) || 20,
            perCourse: parsed.perCourse && typeof parsed.perCourse === "object" ? parsed.perCourse : {},
          };
        }
      } catch {}
    }

    // Group sections by chapter_id
    const sectionsByChapter = new Map<string, any[]>();
    for (const s of sections) {
      const list = sectionsByChapter.get(s.chapter_id) || [];
      list.push(s);
      sectionsByChapter.set(s.chapter_id, list);
    }

    // Group lessons by section_id
    const lessonsBySection = new Map<string, any[]>();
    for (const l of lessons) {
      const list = lessonsBySection.get(l.section_id) || [];
      list.push(l);
      lessonsBySection.set(l.section_id, list);
    }

    // Count questions per chapter_id
    const questionCountByChapter = new Map<string, number>();
    for (const q of questions) {
      if (q.chapter_id) {
        questionCountByChapter.set(q.chapter_id, (questionCountByChapter.get(q.chapter_id) || 0) + 1);
      }
    }

    const courseWord =
      targetLang === "French" ? "Cours" : targetLang === "Kinyarwanda" ? "Isomo" : "Course";
    const lessonsWord =
      targetLang === "French" ? "Leçons" : targetLang === "Kinyarwanda" ? "Amasomo" : "Lessons";
    const quizQuestionsWord =
      targetLang === "French"
        ? "Questions de Quiz"
        : targetLang === "Kinyarwanda"
        ? "Ibibazo by'umwitozo"
        : "Quiz Questions";

    const now = new Date().toISOString();
    const modules: ModuleWithLessons[] = chapters.map((chap: any, chapIdx: number) => {
      const modId = `ext-mod-${chap.id}`;
      const chapSections = sectionsByChapter.get(chap.id) || [];
      const chapLessonsRaw: any[] = [];
      for (const sec of chapSections) {
        const secLessons = lessonsBySection.get(sec.id) || [];
        for (const l of secLessons) {
          chapLessonsRaw.push({ ...l, _sectionTitle: sec.title });
        }
      }
      chapLessonsRaw.sort((a, b) => (a.lesson_number || 0) - (b.lesson_number || 0));

      // Map each external lesson directly to a CourseLesson with topics: [] so there is only (Course/Module -> Lesson)
      const mappedLessons: CourseLesson[] = chapLessonsRaw.map((l: any, lIdx: number) => {
        const rawText = translatedLessonTexts.get(l.id) || l.title;
        const { shortTitle, htmlContent } = formatExternalLessonHtml(rawText, l.lesson_image);
        return {
          id: `ext-les-${l.id}`,
          module_id: modId,
          title: shortTitle,
          content: htmlContent,
          content_type: "text",
          media_url: l.lesson_image || null,
          image_url: l.lesson_image || null,
          order_index: lIdx,
          is_published: true,
          status: "published",
          topics: [],
          estimated_minutes: 3,
          created_at: l.created_at || now,
          updated_at: l.updated_at || now,
          deleted_at: null,
        } as unknown as CourseLesson;
      });

      const courseOverride = quizSettings.perCourse?.[chap.id];
      const chapSpecificQ = questionCountByChapter.get(chap.id) || 0;
      const hasExternalQuestions = questions.length > 0;
      const durMins = Number(courseOverride?.durationMinutes) || Number(quizSettings.globalDurationMinutes) || 20;
      const reqQCount =
        courseOverride?.questionCount !== undefined
          ? Number(courseOverride.questionCount)
          : Number(quizSettings.globalQuestionCount) || 20;
      const hasExam = hasExternalQuestions && reqQCount > 0;
      const availableQ = chapSpecificQ > 0 ? chapSpecificQ : questions.length;
      const finalQCount = hasExam ? Math.min(reqQCount, Math.max(1, availableQ)) : 0;
      const displayChapTitle = translatedChapterTitles.get(chap.id) || chap.title;

      const examSettings: ModuleExamSettings | null = hasExam
        ? ({
            id: `ext-exam-settings-${chap.id}`,
            module_id: modId,
            title: `Quiz: ${courseWord} ${chap.chapter_number || chapIdx + 1} - ${displayChapTitle}`,
            question_count: finalQCount,
            duration_minutes: durMins,
            passing_percentage: 70,
            randomize_questions: true,
            randomize_answers: false,
            max_attempts: 10,
            retake_limit: 10,
            allow_review: true,
            show_results_immediately: true,
            show_explanations: true,
            status: "published",
            created_at: now,
            updated_at: now,
          } as unknown as ModuleExamSettings)
        : null;

      return {
        id: modId,
        language_id: EXTERNAL_COURSE_ID,
        title: `${courseWord} ${chap.chapter_number || chapIdx + 1}: ${displayChapTitle}`,
        description: hasExam
          ? `${mappedLessons.length} ${lessonsWord} • ${finalQCount} ${quizQuestionsWord} (${durMins} min)`
          : `${mappedLessons.length} ${lessonsWord}`,
        order_index: chapIdx,
        is_published: true,
        status: "published",
        created_at: chap.created_at || now,
        updated_at: chap.updated_at || now,
        deleted_at: null,
        lessons: mappedLessons,
        examSettings,
      } as unknown as ModuleWithLessons;
    });

    const rawCourseTitle = cfgMap.get("external_course_title") || "Official Traffic Rules & Road Signs Course";
    const defaultCourseTitle =
      targetLang === "Kinyarwanda" && rawCourseTitle === "Official Traffic Rules & Road Signs Course"
        ? "Amategeko y'Umuhanda n'Ibyapa by'Umuhanda"
        : targetLang === "French" && rawCourseTitle === "Official Traffic Rules & Road Signs Course"
        ? "Cours Officiel du Code de la Route et des Panneaux"
        : rawCourseTitle;

    return {
      id: EXTERNAL_COURSE_ID,
      language: targetLang as any,
      title: defaultCourseTitle,
      description:
        targetLang === "Kinyarwanda"
          ? "Porogaramu yuzuye y'amategeko y'umuhanda, ibyapa n'ibibazo by'imyitozo."
          : targetLang === "French"
          ? "Programme complet du code de la route avec modules interactifs, panneaux et quiz."
          : "Complete traffic code curriculum with interactive modules, visual road sign lessons, and quizzes.",
      is_published: true,
      status: "published",
      order_index: 0,
      midterm_enabled: false,
      midterm_interval: 3,
      midterm_question_count: quizSettings.globalQuestionCount || 20,
      midterm_duration_minutes: quizSettings.globalDurationMinutes || 20,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      modules,
    } as unknown as CourseWithModules;
    } catch (err) {
      console.warn("Failed to load published external course:", err);
      return null;
    }
  });
}

export async function loadCourseByLanguage(
  language: string,
  preResolvedUserId?: string
): Promise<LoadCourseResult> {
  const supabase = await createClient();
  const [userId, sequentialUnlockEnabled] = await Promise.all([
    preResolvedUserId
      ? Promise.resolve(preResolvedUserId)
      : supabase.auth.getUser().then((res) => res.data.user?.id || null),
    getCached("course:sequential_unlock_flag", 30_000, async () => {
      try {
        const adminSb = createAdminClient();
        const { data: seqRow } = await adminSb
          .from("system_config")
          .select("value")
          .eq("key", "course_sequential_unlock")
          .maybeSingle();
        if (seqRow && seqRow.value !== undefined && seqRow.value !== null) {
          return String(seqRow.value).toLowerCase() !== "false";
        }
      } catch {}
      return true;
    }),
  ]);

  if (!userId) {
    return { course: null, sequentialUnlockEnabled };
  }

  // Check if External Course is published — when enabled, serve it as the single course
  // with External Courses mapped to Modules and External Lessons mapped to Lessons
  const extCourse = await loadPublishedExternalCourse(language);
  if (extCourse) {
    return { course: extCourse, sequentialUnlockEnabled };
  }

  const course = await getCached<CourseWithModules | null>(
    `course:internal:${language}`,
    20_000,
    async () => {
      const adminSb = createAdminClient();
      let { data: courseData, error: courseError } = await adminSb
        .from("course_languages")
        .select("*")
        .eq("language", language)
        .neq("status", "draft")
        .is("deleted_at", null)
        .order("order_index", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!courseData) {
        const { data: fallbackCourse } = await adminSb
          .from("course_languages")
          .select("*")
          .eq("status", "published")
          .is("deleted_at", null)
          .order("order_index", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (fallbackCourse) {
          courseData = fallbackCourse;
          courseError = null;
        }
      }

      if (courseError || !courseData) {
        console.error("Failed to load course:", courseError);
        return null;
      }

      const { data: modulesData, error: modulesError } = await adminSb
        .from("course_modules")
        .select("*, lessons:course_lessons(*)")
        .eq("language_id", courseData.id)
        .is("deleted_at", null)
        .order("order_index", { ascending: true });

      if (modulesError || !modulesData) {
        console.error("Failed to load modules:", modulesError);
        return { ...courseData, modules: [] } as CourseWithModules;
      }

      const typedModules = modulesData as Array<CourseModule & { lessons: CourseLesson[] }>;
      const moduleIds = typedModules.map((m) => m.id);

      const examSettingsMap = new Map<string, ModuleExamSettings>();
      const questionCountByModule = new Map<string, number>();
      if (moduleIds.length > 0) {
        const [{ data: examSettings }, { data: examQuestionRows }] = await Promise.all([
          adminSb
            .from("module_exam_settings")
            .select("*")
            .in("module_id", moduleIds)
            .is("deleted_at", null),
          adminSb
            .from("module_exam_questions")
            .select("id, module_id")
            .in("module_id", moduleIds)
            .is("deleted_at", null),
        ]);
        for (const qRow of examQuestionRows || []) {
          if (qRow.module_id) {
            questionCountByModule.set(
              qRow.module_id,
              (questionCountByModule.get(qRow.module_id) || 0) + 1
            );
          }
        }
        (examSettings || []).forEach((es: ModuleExamSettings) => {
          if (es.status !== "draft" && (questionCountByModule.get(es.module_id) || 0) > 0) {
            examSettingsMap.set(es.module_id, es);
          }
        });
      }

      const modules: ModuleWithLessons[] = typedModules.map((module) => {
        const lessons = (module.lessons || [])
          .filter((lesson) => !lesson.deleted_at)
          .sort((a, b) => a.order_index - b.order_index);
        return {
          ...module,
          lessons,
          examSettings: examSettingsMap.get(module.id) || null,
        };
      });

      return { ...courseData, modules } as CourseWithModules;
    }
  );

  return {
    course,
    sequentialUnlockEnabled,
  };
}

// ============================================================================
// COMBINED DASHBOARD DATA (single server action, shared course fetch)
// ============================================================================

export interface ContinueLearningData {
  courseTitle: string;
  courseLanguage: string;
  moduleTitle: string;
  moduleId: string;
  lessonId: string;
  lessonTitle: string;
  topicId?: string;
  topicTitle?: string;
  topicIndex?: number;
  totalTopics?: number;
}

export interface DashboardStats {
  lessonsCompleted: number;
  totalLessons: number;
  modulesCompleted: number;
  totalModules: number;
  progressPercent: number;
}

const LEARNING_LANGUAGES = ["English", "French", "Kinyarwanda"] as const;
type LearningLanguage = (typeof LEARNING_LANGUAGES)[number];

const LANG_MAP: Record<string, LearningLanguage> = {
  rw: "Kinyarwanda",
  en: "English",
  fr: "French",
  kinyarwanda: "Kinyarwanda",
  english: "English",
  french: "French",
  Kinyarwanda: "Kinyarwanda",
  English: "English",
  French: "French",
};

function normalizeLearningLanguage(lang?: string | null): LearningLanguage | null {
  if (!lang) return null;
  return LANG_MAP[lang.toLowerCase()] || (LEARNING_LANGUAGES.includes(lang as LearningLanguage) ? (lang as LearningLanguage) : null);
}

function isLearningLanguage(language: string): language is LearningLanguage {
  return (LEARNING_LANGUAGES as readonly string[]).includes(language);
}

async function resolveLearningLanguage(
  supabase: Awaited<ReturnType<typeof createClient>>,
  user: { id: string },
  interfaceLanguage?: string
): Promise<LearningLanguage | null> {
  // Fetch cached enabled languages & external course publish status
  const { disabledLanguages, isExternalCoursePublished } = await getCached(
    "course:lang_configs",
    30_000,
    async () => {
      const adminSb = createAdminClient();
      const { data: langConfigs } = await adminSb
        .from("system_config")
        .select("key, value")
        .in("key", [
          "learning_language_english_enabled",
          "learning_language_french_enabled",
          "learning_language_kinyarwanda_enabled",
          "external_course_published",
        ]);

      const disabled = new Set<string>();
      let externalPublished = false;
      for (const row of langConfigs || []) {
        if (row.key === "external_course_published" && String(row.value).toLowerCase() === "true") {
          externalPublished = true;
        } else if (row.value === "false") {
          const match = row.key.match(/^learning_language_(.+)_enabled$/);
          if (match) {
            const lang = match[1].charAt(0).toUpperCase() + match[1].slice(1);
            disabled.add(lang);
          }
        }
      }
      return {
        disabledLanguages: Array.from(disabled),
        isExternalCoursePublished: externalPublished,
      };
    }
  );

  const disabledSet = new Set(disabledLanguages);
  const isLanguageEnabled = (lang: string): boolean => !disabledSet.has(lang);

  const normalizedInterface = normalizeLearningLanguage(interfaceLanguage);
  if (normalizedInterface && isLanguageEnabled(normalizedInterface)) {
    return normalizedInterface;
  }

  // Fetch user profile (uncached per-user) and cached published courses in parallel
  const [profileResult, publishedLanguagesList] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("learning_language")
      .eq("id", user.id)
      .maybeSingle(),
    getCached("course:published_languages", 30_000, async () => {
      const adminSb = createAdminClient();
      const { data } = await adminSb
        .from("course_languages")
        .select("language")
        .eq("status", "published")
        .is("deleted_at", null);
      return (data || []).map((c: { language: string }) => c.language);
    }),
  ]);

  const saved = normalizeLearningLanguage(profileResult.data?.learning_language);
  if (saved && isLanguageEnabled(saved)) {
    return saved;
  }

  // Find the first matching enabled learning language from published courses
  const publishedLanguages = new Set(publishedLanguagesList);
  for (const lang of LEARNING_LANGUAGES) {
    if (isLanguageEnabled(lang) && publishedLanguages.has(lang)) {
      return lang;
    }
  }

  // If external course is published, default to Kinyarwanda (or first enabled language)
  if (isExternalCoursePublished) {
    return isLanguageEnabled("Kinyarwanda") ? "Kinyarwanda" : "English";
  }

  return null;
}

export interface DashboardData {
  continueLearning: ContinueLearningData | null;
  stats: DashboardStats;
}

export async function getDashboardData(
  interfaceLanguage?: string
): Promise<DashboardData> {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return {
      continueLearning: null,
      stats: {
        lessonsCompleted: 0,
        totalLessons: 0,
        modulesCompleted: 0,
        totalModules: 0,
        progressPercent: 0,
      },
    };
  }

  // If interfaceLanguage is already a valid learning language, skip the profile lookup
  let effectiveLanguage: LearningLanguage | null = null;
  if (interfaceLanguage && isLearningLanguage(interfaceLanguage)) {
    effectiveLanguage = interfaceLanguage;
  } else {
    effectiveLanguage = await resolveLearningLanguage(supabase, user, interfaceLanguage);
  }
  if (!effectiveLanguage) {
    return {
      continueLearning: null,
      stats: {
        lessonsCompleted: 0,
        totalLessons: 0,
        modulesCompleted: 0,
        totalModules: 0,
        progressPercent: 0,
      },
    };
  }

  // Single course fetch — shared by both continue-learning and stats (pass user.id to skip duplicate getUser)
  const { course } = await loadCourseByLanguage(effectiveLanguage, user.id);
  if (!course || course.modules.length === 0) {
    return {
      continueLearning: null,
      stats: {
        lessonsCompleted: 0,
        totalLessons: 0,
        modulesCompleted: 0,
        totalModules: 0,
        progressPercent: 0,
      },
    };
  }

  const moduleIds = course.modules.map((m) => m.id);
  const isExternalCourse = course.id === EXTERNAL_COURSE_ID || moduleIds.some((id) => id.startsWith("ext-mod-"));

  // Parallel: lesson progress + module progress (skip UUID-typed tables when external course IDs are used)
  const [lessonProgressResult, moduleProgressResult] = isExternalCourse
    ? [{ data: [] as any[] }, { data: [] as any[] }]
    : await Promise.all([
        supabase
          .from("student_lesson_progress")
          .select("*")
          .eq("user_id", user.id)
          .in("module_id", moduleIds)
          .order("updated_at", { ascending: false }),
        supabase
          .from("student_module_progress")
          .select("module_id, exam_attempts, exam_passed")
          .eq("user_id", user.id)
          .in("module_id", moduleIds),
      ]);

  const lessonProgress = lessonProgressResult.data || [];
  const moduleProgress = moduleProgressResult.data || [];

  // --- Stats (matching course-view calculation) ---
  const totalModules = course.modules.length;

  // Build lesson progress map: lessonId -> completed
  const lessonCompletedMap = new Map<string, boolean>();
  for (const p of lessonProgress) {
    lessonCompletedMap.set(p.lesson_id, p.completed);
  }

  // Build module progress map: moduleId -> { examPassed }
  const moduleExamPassedMap = new Map<string, boolean>();
  for (const p of moduleProgress) {
    const row = p as { module_id: string; exam_passed?: boolean | null };
    moduleExamPassedMap.set(row.module_id, Boolean(row.exam_passed));
  }

  if (isExternalCourse) {
    try {
      const { readStudyLedger } = await import("@/lib/study-ledger");
      const ledger = await readStudyLedger(createAdminClient());
      const userLedger = ledger[user.id];
      if (userLedger) {
        for (const [lid, entry] of Object.entries(userLedger.extLessons || {})) {
          if (entry?.completed) {
            lessonCompletedMap.set(lid, true);
          }
        }
        for (const [mid, entry] of Object.entries(userLedger.extPassedModules || {})) {
          if (entry?.passed) {
            moduleExamPassedMap.set(mid, true);
          }
        }
      }
    } catch {}
  }

  // Calculate progress matching course-view's buildFlatList logic:
  // - Lessons with topics are split into topic items (+ 1 content item if content exists)
  // - Exam items are added for modules with examSettings
  let totalItems = 0;
  let completedItems = 0;
  let totalLessons = 0;
  let lessonsCompleted = 0;
  let modulesCompleted = 0;

  for (const mod of course.modules) {
    const allLessonsDone =
      mod.lessons.length > 0
        ? mod.lessons.every((l) => lessonCompletedMap.get(l.id) === true)
        : true;
    const examPassed = moduleExamPassedMap.get(mod.id) === true;
    const isComplete = mod.examSettings
      ? examPassed
      : mod.lessons.length > 0 && allLessonsDone;
    if (isComplete) modulesCompleted++;

    for (const lesson of mod.lessons) {
      totalLessons++;
      const isLessonCompleted = lessonCompletedMap.get(lesson.id) === true;
      if (isLessonCompleted) lessonsCompleted++;

      const topics = Array.isArray(lesson.topics) ? lesson.topics : [];
      if (topics.length > 0) {
        // Content page item (only if content exists)
        if (lesson.content && lesson.content.trim()) {
          totalItems++;
          if (isLessonCompleted) completedItems++;
        }
        // Topic items
        for (const _topic of topics) {
          totalItems++;
          if (isLessonCompleted) completedItems++;
        }
      } else {
        // Single lesson item
        totalItems++;
        if (isLessonCompleted) completedItems++;
      }
    }

    // Exam item
    if (mod.examSettings) {
      totalItems++;
      if (examPassed) completedItems++;
    }
  }

  const progressPercent = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  // --- Continue learning ---
  const progressMap = new Map<string, { completed: boolean; updated_at: string }>();
  for (const p of lessonProgress) {
    progressMap.set(p.lesson_id, {
      completed: p.completed,
      updated_at: p.updated_at,
    });
  }

  function parseTopicsList(raw: unknown): { id: string; title: string }[] {
    if (!raw) return [];
    if (Array.isArray(raw)) {
      return raw.map((t, idx) => {
        if (typeof t === "string") {
          try {
            const p = JSON.parse(t);
            if (p && typeof p === "object") {
              return { id: p.id || `topic-${idx}`, title: p.title || "" };
            }
          } catch {}
          return { id: `topic-${idx}`, title: t };
        }
        if (typeof t === "object" && t !== null) {
          const obj = t as { id?: string; title?: string };
          return { id: obj.id || `topic-${idx}`, title: obj.title || "" };
        }
        return { id: `topic-${idx}`, title: "" };
      });
    }
    if (typeof raw === "string") {
      try {
        const p = JSON.parse(raw);
        if (Array.isArray(p)) return parseTopicsList(p);
      } catch {}
    }
    return [];
  }

  const allLessons: {
    moduleId: string;
    moduleTitle: string;
    lessonId: string;
    lessonTitle: string;
    topics: { id: string; title: string }[];
  }[] = [];

  for (const mod of course.modules) {
    for (const lesson of mod.lessons) {
      allLessons.push({
        moduleId: mod.id,
        moduleTitle: mod.title,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        topics: parseTopicsList(lesson.topics),
      });
    }
  }

  let continueLearning: ContinueLearningData | null = null;

  if (allLessons.length > 0) {
    // Strategy 1: most recently updated incomplete lesson
    const incompleteStarted = lessonProgress
      .filter((p: { completed: boolean }) => !p.completed)
      .sort((a: { updated_at: string }, b: { updated_at: string }) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );

    if (incompleteStarted.length > 0) {
      const target = incompleteStarted[0];
      const lessonInfo = allLessons.find((l) => l.lessonId === target.lesson_id);
      if (lessonInfo) {
        const firstTopic = lessonInfo.topics.length > 0 ? lessonInfo.topics[0] : undefined;
        continueLearning = {
          courseTitle: course.title,
          courseLanguage: course.language,
          moduleTitle: lessonInfo.moduleTitle,
          moduleId: lessonInfo.moduleId,
          lessonId: lessonInfo.lessonId,
          lessonTitle: lessonInfo.lessonTitle,
          topicId: firstTopic?.id,
          topicTitle: firstTopic?.title,
          topicIndex: firstTopic ? 0 : undefined,
          totalTopics: lessonInfo.topics.length > 0 ? lessonInfo.topics.length : undefined,
        };
      }
    }

    if (!continueLearning) {
      // Strategy 2: first unstarted lesson
      const firstUnstarted = allLessons.find((l) => !progressMap.has(l.lessonId));
      if (firstUnstarted) {
        const firstTopic = firstUnstarted.topics.length > 0 ? firstUnstarted.topics[0] : undefined;
        continueLearning = {
          courseTitle: course.title,
          courseLanguage: course.language,
          moduleTitle: firstUnstarted.moduleTitle,
          moduleId: firstUnstarted.moduleId,
          lessonId: firstUnstarted.lessonId,
          lessonTitle: firstUnstarted.lessonTitle,
          topicId: firstTopic?.id,
          topicTitle: firstTopic?.title,
          topicIndex: firstTopic ? 0 : undefined,
          totalTopics: firstUnstarted.topics.length > 0 ? firstUnstarted.topics.length : undefined,
        };
      }
    }

    if (!continueLearning) {
      // Strategy 3: last lesson (all completed)
      const last = allLessons[allLessons.length - 1];
      const firstTopic = last.topics.length > 0 ? last.topics[0] : undefined;
      continueLearning = {
        courseTitle: course.title,
        courseLanguage: course.language,
        moduleTitle: last.moduleTitle,
        moduleId: last.moduleId,
        lessonId: last.lessonId,
        lessonTitle: last.lessonTitle,
        topicId: firstTopic?.id,
        topicTitle: firstTopic?.title,
        topicIndex: firstTopic ? 0 : undefined,
        totalTopics: last.topics.length > 0 ? last.topics.length : undefined,
      };
    }
  }

  return {
    continueLearning,
    stats: {
      lessonsCompleted,
      totalLessons,
      modulesCompleted,
      totalModules,
      progressPercent,
    },
  };
}

// Keep old function signatures for backward compatibility but delegate to getDashboardData
export async function getContinueLearningData(
  interfaceLanguage?: string
): Promise<ContinueLearningData | null> {
  const data = await getDashboardData(interfaceLanguage);
  return data.continueLearning;
}

// Keep old function signature for backward compatibility but delegate to getDashboardData
export async function getDashboardStats(
  interfaceLanguage?: string
): Promise<DashboardStats> {
  const data = await getDashboardData(interfaceLanguage);
  return data.stats;
}
