import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readStudyLedger, recordStudyActivity } from "@/lib/study-ledger";
import { parseJsonBody } from "@/lib/safe-request";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await parseJsonBody<Record<string, any>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const {
      lessonId,
      moduleId,
      completed = false,
      timeSpentSeconds = 0,
      exceededTimeSeconds = 0,
    } = body;

    if (!lessonId || !moduleId) {
      return NextResponse.json({ error: "lessonId and moduleId are required" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();

    // External course modules/lessons use string prefixes (e.g., ext-mod-*, ext-les-*)
    if (String(lessonId).startsWith("ext-") || String(moduleId).startsWith("ext-")) {
      await recordStudyActivity(adminSupabase, user.id, {
        extModuleId: String(moduleId),
        extLessonId: String(lessonId),
        lessonCompleted: Boolean(completed),
      }).catch((err) => {
        console.warn("Failed to update external study ledger:", err);
      });
      return NextResponse.json({ success: true, external: true });
    }

    // Try admin client cleanly for reliable progress updates
    const client = adminSupabase;

    // 1. Upsert student_lesson_progress
    const { data: existingLesson } = await client
      .from("student_lesson_progress")
      .select("id, time_spent_seconds, exceeded_time_seconds, completed")
      .eq("user_id", user.id)
      .eq("lesson_id", lessonId)
      .maybeSingle();

    const isNowCompleted = completed || (existingLesson?.completed ?? false);

    if (existingLesson) {
      await client
        .from("student_lesson_progress")
        .update({
          completed: isNowCompleted,
          completed_at: isNowCompleted ? new Date().toISOString() : null,
          time_spent_seconds: (existingLesson.time_spent_seconds || 0) + Number(timeSpentSeconds || 0),
          exceeded_time_seconds: (existingLesson.exceeded_time_seconds || 0) + Number(exceededTimeSeconds || 0),
          updated_at: new Date().toISOString(),
        })
        .eq("id", existingLesson.id);
    } else {
      await client
        .from("student_lesson_progress")
        .insert({
          user_id: user.id,
          lesson_id: lessonId,
          module_id: moduleId,
          completed: completed,
          completed_at: completed ? new Date().toISOString() : null,
          time_spent_seconds: Number(timeSpentSeconds || 0),
          exceeded_time_seconds: Number(exceededTimeSeconds || 0),
        });
    }

    // 2. Count total completed lessons in this module
    const { count: completedLessonsCount } = await adminSupabase
      .from("student_lesson_progress")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("module_id", moduleId)
      .eq("completed", true);

    const { count: totalLessonsCount } = await adminSupabase
      .from("course_lessons")
      .select("*", { count: "exact", head: true })
      .eq("module_id", moduleId)
      .is("deleted_at", null);

    // 3. Check if module has an active exam (settings + >0 questions)
    let autoPassNoExam = false;
    if ((totalLessonsCount || 0) > 0 && (completedLessonsCount || 0) >= (totalLessonsCount || 0)) {
      const [{ data: modExamSettings }, { count: modExamQuestionsCount }] = await Promise.all([
        adminSupabase
          .from("module_exam_settings")
          .select("id, status")
          .eq("module_id", moduleId)
          .is("deleted_at", null)
          .maybeSingle(),
        adminSupabase
          .from("module_exam_questions")
          .select("*", { count: "exact", head: true })
          .eq("module_id", moduleId)
          .is("deleted_at", null),
      ]);
      const hasExam =
        Boolean(modExamSettings && modExamSettings.status !== "draft") &&
        (modExamQuestionsCount || 0) > 0;
      if (!hasExam) {
        autoPassNoExam = true;
      }
    }

    // 4. Upsert student_module_progress
    const { data: existingMod } = await adminSupabase
      .from("student_module_progress")
      .select("id, time_spent_seconds, exceeded_time_seconds, lessons_completed, exam_passed, completed_at")
      .eq("user_id", user.id)
      .eq("module_id", moduleId)
      .maybeSingle();

    const nowIso = new Date().toISOString();

    if (existingMod) {
      await adminSupabase
        .from("student_module_progress")
        .update({
          lessons_completed: completedLessonsCount || 0,
          total_lessons: totalLessonsCount || 0,
          exam_passed: existingMod.exam_passed || autoPassNoExam,
          completed_at: existingMod.completed_at || (autoPassNoExam ? nowIso : null),
          time_spent_seconds: (existingMod.time_spent_seconds || 0) + Number(timeSpentSeconds || 0),
          exceeded_time_seconds: (existingMod.exceeded_time_seconds || 0) + Number(exceededTimeSeconds || 0),
          updated_at: nowIso,
        })
        .eq("id", existingMod.id);
    } else {
      await adminSupabase
        .from("student_module_progress")
        .insert({
          user_id: user.id,
          module_id: moduleId,
          lessons_completed: completedLessonsCount || 0,
          total_lessons: totalLessonsCount || 0,
          exam_passed: autoPassNoExam,
          exam_attempts: 0,
          completed_at: autoPassNoExam ? nowIso : null,
          time_spent_seconds: Number(timeSpentSeconds || 0),
          exceeded_time_seconds: Number(exceededTimeSeconds || 0),
        });
    }

    // Record study day in ledger
    await recordStudyActivity(adminSupabase, user.id).catch(() => {});

    return NextResponse.json({
      success: true,
      completedCount: completedLessonsCount,
      autoPassed: autoPassNoExam,
    });
  } catch (error: any) {
    console.error("Error updating course progress:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const moduleId = searchParams.get("moduleId");

    const adminSupabase = createAdminClient();

    let lessonQuery = adminSupabase
      .from("student_lesson_progress")
      .select("*")
      .eq("user_id", user.id);

    let moduleQuery = adminSupabase
      .from("student_module_progress")
      .select("*")
      .eq("user_id", user.id);

    if (moduleId && !moduleId.startsWith("ext-")) {
      lessonQuery = lessonQuery.eq("module_id", moduleId);
      moduleQuery = moduleQuery.eq("module_id", moduleId);
    }

    const [lessonRes, moduleRes, ledger] = await Promise.all([
      lessonQuery,
      moduleQuery,
      readStudyLedger(adminSupabase),
    ]);

    const userLedger = ledger[user.id];
    const extLessons = userLedger
      ? Object.entries(userLedger.extLessons || {})
          .filter(([, l]) => !moduleId || l.moduleId === moduleId)
          .map(([lessonKey, l]) => ({
            lesson_id: lessonKey,
            module_id: l.moduleId,
            completed: Boolean(l.completed),
            updated_at: l.updatedAt,
          }))
      : [];
    const extModules = userLedger
      ? Object.entries(userLedger.extPassedModules || {})
          .filter(([modKey]) => !moduleId || modKey === moduleId)
          .map(([modKey, m]) => ({
            module_id: modKey,
            exam_passed: Boolean(m.passed),
            best_score: m.bestScore ?? null,
            completed_at: m.passedAt,
          }))
      : [];

    return NextResponse.json({
      lessons: [...(lessonRes.data || []), ...extLessons],
      modules: [...(moduleRes.data || []), ...extModules],
    });
  } catch (error: any) {
    console.error("Error fetching course progress:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
