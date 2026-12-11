"use client";

import { useEffect, useState, useCallback, Fragment } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BookOpen, MoreHorizontal, Check, Loader2, Globe, Lock, Layers, FileText, Pencil, ChevronDown, ChevronRight, Eye, FolderTree } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { createClient } from "@/lib/supabase/client";
import {
  updateCourse,
  updateModule,
  updateLesson,
  reorderModules,
  reorderLessons,
  moveLessonToModule,
  createModuleWithDefaults,
  createLesson,
} from "@/app/Admin/actions/courses";
import { toast } from "sonner";
import type { CourseLanguageCourse, CourseModule, CourseLesson } from "@/lib/database.types";
import { CoursePreviewDialog } from "@/components/course-preview-dialog";
import { CourseTreeBuilder } from "./CourseTreeBuilder";

const LANGUAGES: CourseLanguage[] = ["English", "Kinyarwanda", "French"];
type CourseLanguage = "English" | "Kinyarwanda" | "French";
type CourseStatus = "draft" | "published" | "archived";

interface CourseWithCounts extends CourseLanguageCourse {
  moduleCount: number;
  lessonCount: number;
}

interface ModuleWithLessons extends CourseModule {
  lessons: CourseLesson[];
}

let cachedCoursesWithCounts: CourseWithCounts[] | null = null;

export function CourseManagementView() {
  const { t } = useLanguage();
  const [courses, setCourses] = useState<CourseWithCounts[]>(cachedCoursesWithCounts || []);
  const [loading, setLoading] = useState(!cachedCoursesWithCounts);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(null);
  const [courseModules, setCourseModules] = useState<Record<string, ModuleWithLessons[]>>({});
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const [loadingModules, setLoadingModules] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ type: "course"; course: CourseWithCounts } | { type: "module"; course: CourseWithCounts; module: ModuleWithLessons } | { type: "lesson"; course: CourseWithCounts; module: ModuleWithLessons; lesson: CourseLesson } | null>(null);
  const [sequentialUnlock, setSequentialUnlock] = useState<boolean>(true);
  const [savingSeqUnlock, setSavingSeqUnlock] = useState<boolean>(false);
  const [structureViewMode, setStructureViewMode] = useState<"tree" | "table">("tree");
  const [isReordering, setIsReordering] = useState<boolean>(false);

  const load = async () => {
    const supabase = createClient();
    if (!cachedCoursesWithCounts) setLoading(true);
    try {
      const cfgRes = await fetch("/api/system-config?key=course_sequential_unlock", { cache: "no-store" });
      if (cfgRes.ok) {
        const cfgJson = await cfgRes.json();
        if (cfgJson?.config && cfgJson.config.value !== undefined) {
          setSequentialUnlock(String(cfgJson.config.value).toLowerCase() !== "false");
        }
      }
    } catch {}
    const [
      { data: coursesData, error: coursesError },
      { data: modulesData, error: modulesError },
    ] = await Promise.all([
      supabase
        .from("course_languages")
        .select("*")
        .in("language", LANGUAGES)
        .is("deleted_at", null)
        .order("order_index", { ascending: true }),
      supabase
        .from("course_modules")
        .select("id, language_id, lessons:course_lessons(id, deleted_at)")
        .is("deleted_at", null),
    ]);
    if (coursesError || modulesError) {
      setLoading(false);
      return;
    }
    const lessonCounts = new Map<string, number>();
    const moduleCounts = new Map<string, number>();
    for (const mod of modulesData || []) {
      moduleCounts.set(mod.language_id, (moduleCounts.get(mod.language_id) || 0) + 1);
      const lessonData = (mod as { lessons?: { id: string; deleted_at: string | null }[] }).lessons;
      const activeLessons = (lessonData || []).filter((l) => !l.deleted_at);
      lessonCounts.set(mod.language_id, (lessonCounts.get(mod.language_id) || 0) + activeLessons.length);
    }
    const enriched = (coursesData || []).map((c: CourseLanguageCourse) => ({
      ...c,
      moduleCount: moduleCounts.get(c.id) || 0,
      lessonCount: lessonCounts.get(c.id) || 0,
    }));
    cachedCoursesWithCounts = enriched;
    setCourses(enriched);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const handleStatusChange = async (courseId: string, status: CourseStatus) => {
    if (status === "archived") return;
    setUpdatingId(courseId);
    try {
      const result = await updateCourse(courseId, { status });
      if (result.success) {
        setCourses((prev) =>
          prev.map((c) =>
            c.id === courseId
              ? { ...c, status, is_published: status === "published" }
              : c
          )
        );
        toast.success(
          status === "published"
            ? t("coursePublished") || "Course published."
            : t("courseDrafted") || "Course moved to draft."
        );
      } else {
        toast.error(result.error || t("failedToUpdate") || "Failed to update course.");
      }
    } catch {
      toast.error(t("failedToUpdate") || "Failed to update course.");
    } finally {
      setUpdatingId(null);
    }
  };

  const togglePublish = (course: CourseWithCounts) => {
    const newStatus: CourseStatus = course.is_published ? "draft" : "published";
    handleStatusChange(course.id, newStatus);
  };

  const handleToggleSequentialUnlock = async (nextVal: boolean) => {
    setSequentialUnlock(nextVal);
    setSavingSeqUnlock(true);
    try {
      const res = await fetch("/api/system-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: "course_sequential_unlock",
          value: String(nextVal),
          description: "Require students to complete courses/modules sequentially starting from Course 1",
        }),
      });
      if (!res.ok) throw new Error("Failed to update setting");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("system-config-updated"));
      }
      toast.success(
        nextVal
          ? "Sequential Lock ON: Students must pass each course exam (or finish lessons if no exam) to unlock the next course."
          : "Sequential Lock Paused: Students can open any course freely."
      );
    } catch {
      setSequentialUnlock(!nextVal);
      toast.error("Failed to update course progression mode.");
    } finally {
      setSavingSeqUnlock(false);
    }
  };

  const loadModules = useCallback(async (courseId: string) => {
    setLoadingModules(courseId);
    const supabase = createClient();
    const { data: modulesData, error } = await supabase
      .from("course_modules")
      .select("*, lessons:course_lessons(*)")
      .eq("language_id", courseId)
      .is("deleted_at", null)
      .order("order_index", { ascending: true });
    if (error) {
      toast.error(t("failedToUpdate") || "Failed to load modules.");
      setLoadingModules(null);
      return;
    }
    const sorted = (modulesData || []).map((m: any) => ({
      ...m,
      lessons: (m.lessons || [])
        .filter((l: any) => !l.deleted_at)
        .sort((a: CourseLesson, b: CourseLesson) => a.order_index - b.order_index),
    }));
    setCourseModules((prev) => ({ ...prev, [courseId]: sorted }));
    setExpandedModules((prev) => {
      const next = new Set(prev);
      for (const m of sorted) {
        next.add(m.id);
      }
      return next;
    });
    setLoadingModules(null);
  }, [t]);

  // Open the first course's visual tree builder automatically on initial load for immediate overview
  useEffect(() => {
    if (!loading && courses.length > 0 && expandedCourseId === null) {
      const firstId = courses[0].id;
      setExpandedCourseId(firstId);
      if (!courseModules[firstId]) {
        void loadModules(firstId);
      }
    }
  }, [loading, courses, expandedCourseId, courseModules, loadModules]);

  const toggleCourseExpand = (courseId: string) => {
    if (expandedCourseId === courseId) {
      setExpandedCourseId(null);
    } else {
      setExpandedCourseId(courseId);
      if (!courseModules[courseId]) void loadModules(courseId);
    }
  };

  const handlePreviewCourse = (course: CourseWithCounts) => {
    setPreview({ type: "course", course });
  };

  const handlePreviewModule = (course: CourseWithCounts, module: ModuleWithLessons) => {
    setPreview({ type: "module", course, module });
  };

  const handlePreviewLesson = (course: CourseWithCounts, module: ModuleWithLessons, lesson: CourseLesson) => {
    setPreview({ type: "lesson", course, module, lesson });
  };

  const toggleModuleExpand = (moduleId: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const handleModuleStatusChange = async (courseId: string, moduleId: string, status: CourseStatus) => {
    if (status === "archived") return;
    setUpdatingId(moduleId);
    try {
      const result = await updateModule(moduleId, { status });
      if (result.success) {
        setCourseModules((prev) => ({
          ...prev,
          [courseId]: (prev[courseId] || []).map((m) =>
            m.id === moduleId ? { ...m, status, is_published: status === "published" } : m
          ),
        }));
        toast.success(status === "published" ? t("modulePublished") || "Module published." : t("moduleDrafted") || "Module moved to draft.");
      } else {
        toast.error(result.error || t("failedToUpdate") || "Failed to update module.");
      }
    } catch {
      toast.error(t("failedToUpdate") || "Failed to update module.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleLessonStatusChange = async (courseId: string, moduleId: string, lessonId: string, status: CourseStatus) => {
    if (status === "archived") return;
    setUpdatingId(lessonId);
    try {
      const result = await updateLesson(lessonId, { status });
      if (result.success) {
        setCourseModules((prev) => ({
          ...prev,
          [courseId]: (prev[courseId] || []).map((m) =>
            m.id === moduleId
              ? { ...m, lessons: m.lessons.map((l) => l.id === lessonId ? { ...l, status, is_published: status === "published" } : l) }
              : m
          ),
        }));
        toast.success(status === "published" ? t("lessonPublished") || "Lesson published." : t("lessonDrafted") || "Lesson moved to draft.");
      } else {
        toast.error(result.error || t("failedToUpdate") || "Failed to update lesson.");
      }
    } catch {
      toast.error(t("failedToUpdate") || "Failed to update lesson.");
    } finally {
      setUpdatingId(null);
    }
  };

  const publishAllLessons = async (courseId: string, moduleId: string) => {
    const mod = (courseModules[courseId] || []).find((m) => m.id === moduleId);
    if (!mod || mod.lessons.length === 0) return;
    setUpdatingId(`all-${moduleId}`);
    try {
      await Promise.all(mod.lessons.map((l) => updateLesson(l.id, { status: "published" })));
      setCourseModules((prev) => ({
        ...prev,
        [courseId]: (prev[courseId] || []).map((m) =>
          m.id === moduleId ? { ...m, lessons: m.lessons.map((l) => ({ ...l, status: "published", is_published: true })) } : m
        ),
      }));
      toast.success(t("allLessonsPublished") || "All lessons published.");
    } catch {
      toast.error(t("failedToUpdate") || "Failed to publish lessons.");
    } finally {
      setUpdatingId(null);
    }
  };

  const draftAllLessons = async (courseId: string, moduleId: string) => {
    const mod = (courseModules[courseId] || []).find((m) => m.id === moduleId);
    if (!mod || mod.lessons.length === 0) return;
    setUpdatingId(`all-${moduleId}`);
    try {
      await Promise.all(mod.lessons.map((l) => updateLesson(l.id, { status: "draft" })));
      setCourseModules((prev) => ({
        ...prev,
        [courseId]: (prev[courseId] || []).map((m) =>
          m.id === moduleId ? { ...m, lessons: m.lessons.map((l) => ({ ...l, status: "draft", is_published: false })) } : m
        ),
      }));
      toast.success(t("allLessonsDrafted") || "All lessons moved to draft.");
    } catch {
      toast.error(t("failedToUpdate") || "Failed to draft lessons.");
    } finally {
      setUpdatingId(null);
    }
  };

  const expandModule = (moduleId: string) => {
    setExpandedModules((prev) => {
      if (prev.has(moduleId)) return prev;
      const next = new Set(prev);
      next.add(moduleId);
      return next;
    });
  };

  const expandAllModulesForCourse = (courseId: string) => {
    const mods = courseModules[courseId] || [];
    setExpandedModules(new Set(mods.map((m) => m.id)));
  };

  const collapseAllModules = () => {
    setExpandedModules(new Set());
  };

  const handleReorderModules = async (courseId: string, newModuleIds: string[]) => {
    const currentMods = courseModules[courseId];
    if (!currentMods) return;

    const moduleMap = new Map(currentMods.map((m) => [m.id, m]));
    const reordered = newModuleIds
      .map((id, idx) => {
        const mod = moduleMap.get(id);
        return mod ? { ...mod, order_index: idx } : null;
      })
      .filter((m): m is ModuleWithLessons => Boolean(m));

    if (reordered.length !== currentMods.length) return;

    const snapshot = currentMods;
    setCourseModules((prev) => ({ ...prev, [courseId]: reordered }));
    setIsReordering(true);
    try {
      const res = await reorderModules(newModuleIds);
      if (!res.success) {
        throw new Error(res.error || "Failed to reorder modules");
      }
      toast.success(t("modulesReordered") || "Module order updated.");
    } catch (err) {
      setCourseModules((prev) => ({ ...prev, [courseId]: snapshot }));
      toast.error(err instanceof Error ? err.message : "Failed to save module order.");
    } finally {
      setIsReordering(false);
    }
  };

  const handleReorderLessons = async (courseId: string, moduleId: string, newLessonIds: string[]) => {
    const currentMods = courseModules[courseId];
    if (!currentMods) return;
    const targetMod = currentMods.find((m) => m.id === moduleId);
    if (!targetMod) return;

    const lessonMap = new Map(targetMod.lessons.map((l) => [l.id, l]));
    const reorderedLessons = newLessonIds
      .map((id, idx) => {
        const lesson = lessonMap.get(id);
        return lesson ? { ...lesson, order_index: idx } : null;
      })
      .filter((l): l is CourseLesson => Boolean(l));

    if (reorderedLessons.length !== targetMod.lessons.length) return;

    const snapshot = currentMods;
    setCourseModules((prev) => ({
      ...prev,
      [courseId]: (prev[courseId] || []).map((m) =>
        m.id === moduleId ? { ...m, lessons: reorderedLessons } : m
      ),
    }));
    setIsReordering(true);
    try {
      const res = await reorderLessons(newLessonIds);
      if (!res.success) {
        throw new Error(res.error || "Failed to reorder lessons");
      }
      toast.success(t("lessonsReordered") || "Lesson order updated.");
    } catch (err) {
      setCourseModules((prev) => ({ ...prev, [courseId]: snapshot }));
      toast.error(err instanceof Error ? err.message : "Failed to save lesson order.");
    } finally {
      setIsReordering(false);
    }
  };

  const handleMoveLessonBetweenModules = async (
    courseId: string,
    lessonId: string,
    sourceModuleId: string,
    targetModuleId: string,
    targetIndex: number
  ) => {
    const currentMods = courseModules[courseId];
    if (!currentMods) return;
    const sourceMod = currentMods.find((m) => m.id === sourceModuleId);
    const targetMod = currentMods.find((m) => m.id === targetModuleId);
    if (!sourceMod || !targetMod) return;

    const movingLesson = sourceMod.lessons.find((l) => l.id === lessonId);
    if (!movingLesson) return;

    const nextSourceLessons = sourceMod.lessons
      .filter((l) => l.id !== lessonId)
      .map((l, idx) => ({ ...l, order_index: idx }));

    const clampedIndex = Math.max(0, Math.min(targetIndex, targetMod.lessons.length));
    const nextTargetLessonsRaw = [...targetMod.lessons];
    nextTargetLessonsRaw.splice(clampedIndex, 0, {
      ...movingLesson,
      module_id: targetModuleId,
    });
    const nextTargetLessons = nextTargetLessonsRaw.map((l, idx) => ({
      ...l,
      order_index: idx,
    }));

    const snapshot = currentMods;
    setCourseModules((prev) => ({
      ...prev,
      [courseId]: (prev[courseId] || []).map((m) => {
        if (m.id === sourceModuleId) return { ...m, lessons: nextSourceLessons };
        if (m.id === targetModuleId) return { ...m, lessons: nextTargetLessons };
        return m;
      }),
    }));

    setIsReordering(true);
    try {
      const res = await moveLessonToModule(
        lessonId,
        targetModuleId,
        nextTargetLessons.map((l) => l.id),
        nextSourceLessons.map((l) => l.id)
      );
      if (!res.success) {
        throw new Error(res.error || "Failed to move lesson");
      }
      toast.success(
        `Moved "${movingLesson.title}" to "${targetMod.title}".`
      );
    } catch (err) {
      setCourseModules((prev) => ({ ...prev, [courseId]: snapshot }));
      toast.error(err instanceof Error ? err.message : "Failed to move lesson between modules.");
    } finally {
      setIsReordering(false);
    }
  };

  const handleQuickCreateModule = async (courseId: string, title: string) => {
    const res = await createModuleWithDefaults(courseId, title);
    if (!res.success) {
      toast.error(res.error || "Failed to create module.");
      throw new Error(res.error || "Failed to create module");
    }
    const newMod: ModuleWithLessons = {
      ...res.data.module,
      lessons: [res.data.lesson],
    };
    setCourseModules((prev) => ({
      ...prev,
      [courseId]: [...(prev[courseId] || []), newMod],
    }));
    setCourses((prev) =>
      prev.map((c) =>
        c.id === courseId
          ? { ...c, moduleCount: c.moduleCount + 1, lessonCount: c.lessonCount + 1 }
          : c
      )
    );
    expandModule(newMod.id);
    toast.success(t("moduleCreated") || "Module created.");
  };

  const handleQuickCreateLesson = async (courseId: string, moduleId: string, title: string) => {
    const res = await createLesson(moduleId, title);
    if (!res.success) {
      toast.error(res.error || "Failed to create lesson.");
      throw new Error(res.error || "Failed to create lesson");
    }
    setCourseModules((prev) => ({
      ...prev,
      [courseId]: (prev[courseId] || []).map((m) =>
        m.id === moduleId ? { ...m, lessons: [...m.lessons, res.data] } : m
      ),
    }));
    setCourses((prev) =>
      prev.map((c) =>
        c.id === courseId ? { ...c, lessonCount: c.lessonCount + 1 } : c
      )
    );
    expandModule(moduleId);
    toast.success(t("lessonCreated") || "Lesson created.");
  };

  const languageLabel = (lang: CourseLanguage) =>
    lang === "Kinyarwanda" ? "Kinyarwanda" : lang === "French" ? "Français" : "English";

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="admin-card !rounded-[5px] p-4 sm:p-5 space-y-4">
            <div className="admin-skeleton h-6 w-40 rounded-[5px]" />
            <div className="admin-skeleton h-4 w-24 rounded-[5px]" />
            <div className="admin-skeleton h-20 w-full rounded-[5px]" />
          </div>
        ))}
      </div>
    );
  }

  if (courses.length === 0) {
    return (
      <div className="admin-card !rounded-[5px] p-8 sm:p-12 flex flex-col items-center justify-center text-center text-[var(--admin-muted)]">
        <BookOpen className="h-10 w-10 sm:h-12 sm:w-12 mb-3 sm:mb-4 opacity-40" />
        <p className="text-sm sm:text-base">{t("noCoursesFound") || "No courses found."}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Student Course Progression Mode Toggle (Sequential from Course 1 vs Choose Any Course) */}
      <div className="admin-card !rounded-[5px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[var(--admin-border)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Lock className="h-4 w-4 text-[var(--admin-primary)]" />
            <h3 className="text-sm sm:text-base font-bold text-[var(--admin-text)]">
              Student Course Progression Mode
            </h3>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                sequentialUnlock
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {sequentialUnlock ? "Start from Course 1 (Sequential Lock)" : "Choose Any Course Freely (Unlocked)"}
            </span>
          </div>
          <p className="text-xs text-[var(--admin-muted)] max-w-2xl">
            {sequentialUnlock
              ? "Students must start from Course 1 / Module 1 and complete previous courses and lessons in order before unlocking the next ones."
              : "Students can freely choose and study any course or lesson without completing previous courses first."}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
          <span className="text-xs font-medium text-[var(--admin-muted)]">
            {sequentialUnlock ? "Require Sequential Order" : "Allow Any Course"}
          </span>
          <button
            type="button"
            disabled={savingSeqUnlock}
            onClick={() => handleToggleSequentialUnlock(!sequentialUnlock)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              sequentialUnlock ? "bg-[var(--admin-primary)]" : "bg-emerald-600"
            }`}
            role="switch"
            aria-checked={sequentialUnlock}
            title="Toggle between starting from Course 1 sequentially or allowing students to choose any course"
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                sequentialUnlock ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      {/* Course cards — responsive grid with curved corners */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
        {courses.map((course) => {
          const isPublished = course.status === "published";
          const isDraft = course.status === "draft";
          const titleColor = isPublished ? "text-green-600 dark:text-green-400" : "text-[var(--admin-text)]";
          const mutedColor = isPublished ? "text-green-500/80 dark:text-green-300/80" : "text-[var(--admin-muted)]";
          const isActive = expandedCourseId === course.id;

          return (
            <div
              key={course.id}
              className={
                "admin-card !rounded-[5px] p-4 sm:p-5 flex flex-col gap-3 sm:gap-4 cursor-pointer transition-[border-color,box-shadow] duration-250 " +
                (isActive ? "!border-[var(--admin-primary)] ring-1 ring-[var(--admin-primary)] " : "") +
                (isPublished
                  ? "!border-green-500/40 hover:!border-green-500/60 shadow-[0_0_24px_rgba(34,197,94,0.15)]"
                  : isDraft
                  ? "opacity-60 hover:opacity-90"
                  : "")
              }
              onClick={() => toggleCourseExpand(course.id)}
            >
              {/* Header: title + status badge + actions */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <h3 className={`text-base sm:text-lg font-semibold flex items-center gap-2 ${titleColor}`}>
                    <BookOpen className={`h-4 w-4 sm:h-5 sm:w-5 flex-shrink-0 ${isPublished ? "text-green-600 dark:text-green-400" : "text-[var(--admin-primary)]"}`} />
                    <span className="truncate">{course.title}</span>
                  </h3>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span
                      className={
                        "inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full " +
                        (isPublished
                          ? "bg-green-500/15 text-green-600 dark:text-green-400"
                          : "bg-[var(--admin-hover-bg)] text-[var(--admin-muted)]")
                      }
                    >
                      {isPublished ? (
                        <><Globe className="h-3 w-3" /> {t("published") || "Published"}</>
                      ) : (
                        <><Lock className="h-3 w-3" /> {t("draft") || "Draft"}</>
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                  {/* Publish toggle */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => togglePublish(course)}
                    disabled={updatingId === course.id}
                    className={isPublished ? "text-green-600 dark:text-green-400 hover:text-green-700 dark:hover:text-green-300" : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"}
                    title={isPublished ? t("unpublishCategory") || "Unpublish" : t("publishCategory") || "Publish"}
                  >
                    {updatingId === course.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : isPublished ? (
                      <Globe className="h-4 w-4" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                  </Button>

                  {/* Actions dropdown */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-input-bg)] hover:bg-[var(--admin-hover-bg)] text-[var(--admin-text)] transition-colors disabled:opacity-50"
                        disabled={updatingId === course.id}
                        aria-label={t("actions") || "Actions"}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuLabel>{t("status") || "Status"}</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => handleStatusChange(course.id, "published")}
                        disabled={isPublished}
                        className="gap-2 cursor-pointer"
                      >
                        <Check className={`h-4 w-4 ${isPublished ? "text-green-600 dark:text-green-400" : "opacity-0"}`} />
                        {t("published") || "Published"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => handleStatusChange(course.id, "draft")}
                        disabled={isDraft}
                        className="gap-2 cursor-pointer"
                      >
                        <Check className={`h-4 w-4 ${isDraft ? "text-slate-400" : "opacity-0"}`} />
                        {t("draft") || "Draft"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Description + stats row */}
              <div className="flex flex-col gap-2.5 sm:gap-3">
                <p className={`text-xs sm:text-sm line-clamp-2 ${mutedColor}`}>
                  {course.description || t("noDescription") || "No description"}
                </p>
                <div className="flex items-center gap-2 sm:gap-3 text-[11px] text-[var(--admin-muted)] flex-wrap">
                  <span className="flex items-center gap-1"><Layers className="h-3.5 w-3.5 text-[var(--admin-primary)]" />{course.moduleCount} {t("modules") || "Modules"}</span>
                  <span className="flex items-center gap-1"><FileText className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />{course.lessonCount} {t("lessons") || "Lessons"}</span>
                  <span className="flex items-center gap-1"><Globe className="h-3.5 w-3.5" />{languageLabel(course.language as CourseLanguage)}</span>
                </div>
              </div>

              {/* Action buttons row */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--admin-border)]" onClick={(e) => e.stopPropagation()}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => toggleCourseExpand(course.id)}
                  className="gap-1.5 flex-1 sm:flex-none justify-center sm:justify-start"
                >
                  {isActive ? <ChevronDown className="h-4 w-4" /> : <FolderTree className="h-4 w-4" />}
                  <span className="truncate">{isActive ? (t("hideTree") || "Hide Tree") : (t("courseTree") || "Course Tree")}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handlePreviewCourse(course)}
                  className="gap-1.5 flex-1 sm:flex-none justify-center sm:justify-start"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {t("preview") || "Preview"}
                </Button>
                <Link href={`/Admin/course?tab=studio&courseId=${course.id}`} className="flex-1 sm:flex-none">
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 w-full justify-center sm:justify-start">
                    <Pencil className="h-3.5 w-3.5 flex-shrink-0" />
                    {t("manage") || "Manage"}
                  </Button>
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {/* Visual Course Tree Builder & Optional Table View for selected course */}
      {expandedCourseId && (() => {
        const course = courses.find((c) => c.id === expandedCourseId);
        if (!course) return null;
        const modules = courseModules[expandedCourseId] || [];

        const legacyTableContent = (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--admin-border)] text-[var(--admin-muted)] text-xs">
                  <th className="text-left font-medium px-3 sm:px-4 py-2.5">{t("moduleName") || "Module / Lesson Name"}</th>
                  <th className="text-center font-medium px-3 py-2.5 hidden sm:table-cell">{t("totalLessons") || "Lessons / Topics"}</th>
                  <th className="text-center font-medium px-2 sm:px-3 py-2.5">{t("status") || "Status"}</th>
                  <th className="text-left font-medium px-3 py-2.5 hidden md:table-cell">{t("createdAt") || "Created At"}</th>
                  <th className="text-right font-medium px-3 sm:px-4 py-2.5">{t("actions") || "Actions"}</th>
                </tr>
              </thead>
              <tbody>
                {modules.map((mod) => {
                  const modPublished = mod.status === "published";
                  const isModExpanded = expandedModules.has(mod.id);
                  const allLessonsPublished = mod.lessons.length > 0 && mod.lessons.every((l) => l.status === "published");
                  const allLessonsDraft = mod.lessons.length > 0 && mod.lessons.every((l) => l.status === "draft");

                  return (
                    <Fragment key={mod.id}>
                      {/* Module row */}
                      <tr
                        className="border-b border-[var(--admin-border)] hover:bg-[var(--admin-hover-bg)] transition-colors cursor-pointer"
                        onClick={() => toggleModuleExpand(mod.id)}
                      >
                        <td className="px-3 sm:px-4 py-3">
                          <div className="flex items-center gap-2">
                            {isModExpanded ? (
                              <ChevronDown className="h-4 w-4 text-[var(--admin-muted)] flex-shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-[var(--admin-muted)] flex-shrink-0" />
                            )}
                            <Layers className={`h-4 w-4 flex-shrink-0 ${modPublished ? "text-green-600 dark:text-green-400" : "text-[var(--admin-primary)]"}`} />
                            <span className="font-medium truncate text-[var(--admin-text)]">{mod.title}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center hidden sm:table-cell">
                          <span className="text-xs text-[var(--admin-muted)] tabular-nums">{mod.lessons.length} {t("lessons") || "lessons"}</span>
                        </td>
                        <td className="px-2 sm:px-3 py-3 text-center">
                          <span className={`text-xs font-medium ${modPublished ? "text-green-600 dark:text-green-400" : "text-[var(--admin-muted)]"}`}>
                            {modPublished ? (t("published") || "Published") : (t("draft") || "Draft")}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs text-[var(--admin-muted)] hidden md:table-cell tabular-nums">
                          {new Date(mod.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-3 sm:px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleModuleStatusChange(expandedCourseId, mod.id, modPublished ? "draft" : "published")}
                              disabled={updatingId === mod.id}
                              className={modPublished ? "text-green-600 dark:text-green-400 hover:text-green-700 dark:hover:text-green-300" : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"}
                              title={modPublished ? (t("draftModule") || "Move to Draft") : (t("publishModule") || "Publish Module")}
                            >
                              {updatingId === mod.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : modPublished ? (
                                <Globe className="h-3.5 w-3.5" />
                              ) : (
                                <Lock className="h-3.5 w-3.5" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handlePreviewModule(course, mod)}
                              className="text-[var(--admin-primary)] hover:text-[var(--admin-primary)] hover:bg-[var(--admin-primary)]/10"
                              title={t("preview") || "Preview"}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {mod.lessons.length > 0 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => publishAllLessons(expandedCourseId, mod.id)}
                                disabled={updatingId === `all-${mod.id}` || allLessonsPublished}
                                className="text-green-600 dark:text-green-400 hover:text-green-700 dark:hover:text-green-300 disabled:opacity-30"
                                title={t("publishAllLessons") || "Publish All Lessons"}
                              >
                                {updatingId === `all-${mod.id}` ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            )}
                            {mod.lessons.length > 0 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => draftAllLessons(expandedCourseId, mod.id)}
                                disabled={updatingId === `all-${mod.id}` || allLessonsDraft}
                                className="text-[var(--admin-muted)] hover:text-[var(--admin-text)] disabled:opacity-30"
                                title={t("draftAllLessons") || "Draft All Lessons"}
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expanded lesson rows */}
                      {isModExpanded && (
                        mod.lessons.length === 0 ? (
                          <tr className="border-b border-[var(--admin-border)]">
                            <td colSpan={5} className="px-4 py-3 text-center text-xs text-[var(--admin-muted)]">
                              {t("noLessonsYet") || "No lessons yet."}
                            </td>
                          </tr>
                        ) : (
                          mod.lessons.map((lesson) => {
                            const lessonPublished = lesson.status === "published";
                            const topicCount = Array.isArray(lesson.topics) ? lesson.topics.length : 0;
                            return (
                              <tr
                                key={lesson.id}
                                className="border-b border-[var(--admin-border)] last:border-b-0 hover:bg-[var(--admin-hover-bg)] transition-colors"
                              >
                                <td className="px-3 sm:px-4 py-2.5 pl-8 sm:pl-10">
                                  <div className="flex items-center gap-2">
                                    <FileText className={`h-3.5 w-3.5 flex-shrink-0 ${lessonPublished ? "text-green-600 dark:text-green-400" : "text-[var(--admin-muted)]"}`} />
                                    <span className="text-xs truncate text-[var(--admin-text)]">{lesson.title}</span>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-center hidden sm:table-cell">
                                  <span className="text-xs text-[var(--admin-muted)] tabular-nums">{topicCount} {t("topics") || "topics"}</span>
                                </td>
                                <td className="px-2 sm:px-3 py-2.5 text-center">
                                  <span className={`text-xs font-medium ${lessonPublished ? "text-green-600 dark:text-green-400" : "text-[var(--admin-muted)]"}`}>
                                    {lessonPublished ? (t("published") || "Published") : (t("draft") || "Draft")}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-xs text-[var(--admin-muted)] hidden md:table-cell tabular-nums">
                                  {new Date(lesson.created_at).toLocaleDateString()}
                                </td>
                                <td className="px-3 sm:px-4 py-2.5">
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleLessonStatusChange(expandedCourseId, mod.id, lesson.id, lessonPublished ? "draft" : "published")}
                                      disabled={updatingId === lesson.id}
                                      className={lessonPublished ? "text-green-600 dark:text-green-400 hover:text-green-700" : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"}
                                      title={lessonPublished ? (t("draftLesson") || "Move to Draft") : (t("publishLesson") || "Publish Lesson")}
                                    >
                                      {updatingId === lesson.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : lessonPublished ? (
                                        <Globe className="h-3.5 w-3.5" />
                                      ) : (
                                        <Lock className="h-3.5 w-3.5" />
                                      )}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handlePreviewLesson(course, mod, lesson)}
                                      className="text-[var(--admin-primary)] hover:text-[var(--admin-primary)] hover:bg-[var(--admin-primary)]/10"
                                      title={t("preview") || "Preview"}
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        );

        return (
          <CourseTreeBuilder
            course={course}
            modules={modules}
            loading={loadingModules === expandedCourseId}
            updatingId={updatingId}
            isReordering={isReordering}
            expandedModules={expandedModules}
            viewMode={structureViewMode}
            onViewModeChange={setStructureViewMode}
            onToggleModule={toggleModuleExpand}
            onExpandModule={expandModule}
            onExpandAll={() => expandAllModulesForCourse(expandedCourseId)}
            onCollapseAll={collapseAllModules}
            onReorderModules={(ids) => handleReorderModules(expandedCourseId, ids)}
            onReorderLessons={(modId, ids) => handleReorderLessons(expandedCourseId, modId, ids)}
            onMoveLessonToModule={(lessonId, sourceModId, targetModId, targetIdx) =>
              handleMoveLessonBetweenModules(expandedCourseId, lessonId, sourceModId, targetModId, targetIdx)
            }
            onModuleStatusChange={(modId, status) => handleModuleStatusChange(expandedCourseId, modId, status)}
            onLessonStatusChange={(modId, lessonId, status) =>
              handleLessonStatusChange(expandedCourseId, modId, lessonId, status)
            }
            onPublishAllLessons={(modId) => publishAllLessons(expandedCourseId, modId)}
            onDraftAllLessons={(modId) => draftAllLessons(expandedCourseId, modId)}
            onPreviewCourse={() => handlePreviewCourse(course)}
            onPreviewModule={(mod) => handlePreviewModule(course, mod)}
            onPreviewLesson={(mod, lesson) => handlePreviewLesson(course, mod, lesson)}
            onCreateModule={(title) => handleQuickCreateModule(expandedCourseId, title)}
            onCreateLesson={(modId, title) => handleQuickCreateLesson(expandedCourseId, modId, title)}
            onClose={() => setExpandedCourseId(null)}
            tableContent={legacyTableContent}
          />
        );
      })()}

      {preview && (
        <CoursePreviewDialog
          open={!!preview}
          onOpenChange={(open) => !open && setPreview(null)}
          type={preview.type}
          course={preview.course}
          moduleId={preview.type !== "course" ? preview.module.id : undefined}
          lessonId={preview.type === "lesson" ? preview.lesson.id : undefined}
        />
      )}
    </div>
  );
}
