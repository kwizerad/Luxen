import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/app/Admin/actions/_shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { getExternalAdminClient } from "@/lib/supabase/external";

export const dynamic = "force-dynamic";

function extractPlainText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw !== "string") {
    return extractFromNode(raw).trim();
  }
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      return extractFromNode(parsed).replace(/\n{3,}/g, "\n\n").trim();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function extractFromNode(node: any): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map(extractFromNode).filter(Boolean).join("\n");
  }
  if (typeof node === "object") {
    if (typeof node.text === "string") return node.text;
    if (Array.isArray(node.content)) {
      const inner = node.content.map(extractFromNode).join(
        node.type === "paragraph" || node.type === "heading" ? "" : "\n"
      );
      if (node.type === "paragraph" || node.type === "heading" || node.type === "listItem") {
        return inner + "\n";
      }
      return inner;
    }
  }
  return "";
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function parseJsonArray(val: unknown): any[] {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json(
      { error: "Unauthorized. Administrator access required." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const formatParam = (searchParams.get("format") || "json").toLowerCase();
  const format: "json" | "md" | "csv" =
    formatParam === "md" || formatParam === "markdown"
      ? "md"
      : formatParam === "csv"
      ? "csv"
      : "json";
  const sourceParam = (searchParams.get("source") || "all").toLowerCase();
  const courseIdFilter = (searchParams.get("course_id") || "").trim();

  const includeStudio = sourceParam === "all" || sourceParam === "studio";
  const includeExternal = sourceParam === "all" || sourceParam === "external";

  const studioCourses: any[] = [];
  const externalCatalog: {
    available: boolean;
    chapters: any[];
    questionSets: any[];
    standaloneQuestions: any[];
  } = {
    available: false,
    chapters: [],
    questionSets: [],
    standaloneQuestions: [],
  };

  try {
    if (includeStudio) {
      const supabase = createAdminClient();
      let coursesQuery = supabase
        .from("course_languages")
        .select("*")
        .is("deleted_at", null)
        .order("order_index", { ascending: true });
      if (courseIdFilter) {
        coursesQuery = coursesQuery.eq("id", courseIdFilter);
      }

      const [
        { data: courses },
        { data: modules },
        { data: lessons },
        { data: examSettings },
        { data: examQuestions },
      ] = await Promise.all([
        coursesQuery,
        supabase
          .from("course_modules")
          .select("*")
          .is("deleted_at", null)
          .order("order_index", { ascending: true }),
        supabase
          .from("course_lessons")
          .select("*")
          .is("deleted_at", null)
          .order("order_index", { ascending: true }),
        supabase
          .from("module_exam_settings")
          .select("*"),
        supabase
          .from("module_exam_questions")
          .select("*")
          .is("deleted_at", null)
          .order("order_index", { ascending: true }),
      ]);

      const moduleList = modules || [];
      const lessonList = lessons || [];
      const examList = examSettings || [];
      const questionList = examQuestions || [];

      for (const course of courses || []) {
        const courseModules = moduleList
          .filter((m: any) => m.language_id === course.id)
          .map((mod: any) => {
            const modLessons = lessonList
              .filter((l: any) => l.module_id === mod.id)
              .map((l: any) => {
                const rawTopics = parseJsonArray(l.topics);
                return {
                  id: l.id,
                  title: l.title,
                  status: l.status || "draft",
                  content_text: extractPlainText(l.content),
                  topics: rawTopics.map((tp: any) => ({
                    id: tp.id,
                    title: tp.title || "",
                    estimated_minutes: tp.estimated_minutes || null,
                    content_text: extractPlainText(tp.content),
                  })),
                };
              });

            const modExam = examList.find((e: any) => e.module_id === mod.id) || null;
            const modQuestions = questionList
              .filter((q: any) => q.module_id === mod.id)
              .map((q: any) => ({
                id: q.id,
                type: q.type || "multiple_choice",
                question: extractPlainText(q.question),
                question_image: q.question_image || "",
                option_a: q.option_a || "",
                option_a_image: q.option_a_image || "",
                option_b: q.option_b || "",
                option_b_image: q.option_b_image || "",
                option_c: q.option_c || "",
                option_c_image: q.option_c_image || "",
                option_d: q.option_d || "",
                option_d_image: q.option_d_image || "",
                correct_answer: q.correct_answer || "",
                explanation: extractPlainText(q.explanation),
                points: q.points ?? 1,
                tags: Array.isArray(q.tags) ? q.tags : [],
              }));

            return {
              id: mod.id,
              title: mod.title,
              description: mod.description || "",
              status: mod.status || "draft",
              lessons: modLessons,
              exam: modExam
                ? {
                    id: modExam.id,
                    title: modExam.title || `${mod.title} Exam`,
                    passing_percentage: modExam.passing_percentage ?? null,
                    duration_minutes: modExam.duration_minutes ?? null,
                    question_count: modQuestions.length,
                    questions: modQuestions,
                  }
                : modQuestions.length > 0
                ? {
                    id: null,
                    title: `${mod.title} Exam`,
                    passing_percentage: null,
                    duration_minutes: null,
                    question_count: modQuestions.length,
                    questions: modQuestions,
                  }
                : null,
            };
          });

        studioCourses.push({
          id: course.id,
          title: course.title || course.name || "Untitled Course",
          language: course.language || course.code || "",
          description: course.description || "",
          status: course.status || "draft",
          modules: courseModules,
        });
      }
    }

    if (includeExternal) {
      const extSb = await getExternalAdminClient();
      if (extSb) {
        externalCatalog.available = true;
        const [chaptersRes, sectionsRes, lessonsRes, questionsRes, setsRes] =
          await Promise.all([
            extSb
              .from("chapters")
              .select("*")
              .order("chapter_number", { ascending: true })
              .order("id", { ascending: true }),
            extSb
              .from("sections")
              .select("*")
              .order("section_number", { ascending: true })
              .order("id", { ascending: true }),
            extSb
              .from("lessons")
              .select("*")
              .order("lesson_number", { ascending: true })
              .order("id", { ascending: true }),
            extSb
              .from("questions")
              .select("*")
              .order("question_numbers", { ascending: true, nullsFirst: false })
              .order("id", { ascending: true }),
            extSb
              .from("question_sets")
              .select("*")
              .order("set_number", { ascending: true })
              .order("id", { ascending: true }),
          ]);

        const chapters = chaptersRes.data || [];
        const sections = sectionsRes.data || [];
        const lessons = lessonsRes.data || [];
        const questions = (questionsRes.data || []).map((q: any) => ({
          id: q.id,
          question_number: q.question_numbers ?? null,
          chapter_id: q.chapter_id ?? null,
          section_id: q.section_id ?? null,
          lesson_id: q.lesson_id ?? null,
          set_id: q.set_id ?? q.question_set_id ?? null,
          question: q.question || q.title || "",
          image: q.image || q.image_url || q.question_image || "",
          choices: parseJsonArray(q.choice),
          correct_index:
            typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0,
          explanation: extractPlainText(q.explanation || q.description || ""),
        }));
        const sets = setsRes.data || [];

        const usedQuestionIds = new Set<string>();
        externalCatalog.chapters = chapters.map((ch: any) => {
          const chSections = sections
            .filter((s: any) => s.chapter_id === ch.id)
            .map((sec: any) => {
                const secLessons = lessons
                  .filter((l: any) => l.section_id === sec.id)
                  .map((l: any) => ({
                    id: l.id,
                    lesson_number: l.lesson_number ?? null,
                    title: l.title || "",
                    lesson_image: l.lesson_image || "",
                    content_text: extractPlainText(l.content || l.body || ""),
                  }));
                const secQuestions = questions.filter((q: any) => q.section_id === sec.id);
                secQuestions.forEach((q: any) => usedQuestionIds.add(String(q.id)));
                return {
                  id: sec.id,
                  section_number: sec.section_number ?? null,
                  title: sec.title || "",
                  lessons: secLessons,
                  exam_questions: secQuestions,
                };
              });

            const chQuestions = questions.filter(
              (q: any) => q.chapter_id === ch.id && !usedQuestionIds.has(String(q.id))
            );
            chQuestions.forEach((q: any) => usedQuestionIds.add(String(q.id)));

            return {
              id: ch.id,
              chapter_number: ch.chapter_number ?? null,
              title: ch.title || "",
              image: ch.image || "",
              description: ch.description || "",
              sections: chSections,
              exam_questions: chQuestions,
            };
        });

        externalCatalog.questionSets = sets.map((set: any) => {
          const setQs = questions.filter(
            (q: any) => String(q.set_id || "") === String(set.id)
          );
          setQs.forEach((q: any) => usedQuestionIds.add(String(q.id)));
          return {
            id: set.id,
            set_number: set.set_number ?? null,
            title: set.title || `Exam Set ${set.set_number ?? set.id}`,
            questions: setQs,
          };
        });

        externalCatalog.standaloneQuestions = questions.filter(
          (q: any) => !usedQuestionIds.has(String(q.id))
        );
      }
    }

    const exportedAt = new Date().toISOString();
    const dateStamp = exportedAt.slice(0, 10);

    if (format === "json") {
      const payload = {
        exported_at: exportedAt,
        studio_courses: studioCourses,
        external_courses: externalCatalog,
      };
      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="courses-and-exams-${dateStamp}.json"`,
          "Cache-Control": "no-store, max-age=0",
        },
      });
    }

    if (format === "md") {
      const lines: string[] = [
        "# Courses & Belonging Exam Tests Export",
        "",
        `Exported: ${exportedAt}`,
        "",
      ];

      if (studioCourses.length > 0) {
        lines.push("## Course Studio Courses", "");
        for (const course of studioCourses) {
          lines.push(`### Course: ${course.title}${course.language ? ` (${course.language})` : ""}`);
          if (course.description) lines.push(course.description);
          lines.push("");
          for (const mod of course.modules || []) {
            lines.push(`#### Module: ${mod.title}`);
            if (mod.description) lines.push(mod.description);
            lines.push("");
            for (const lesson of mod.lessons || []) {
              lines.push(`##### Lesson: ${lesson.title}`);
              if (lesson.content_text) lines.push(lesson.content_text, "");
              for (const topic of lesson.topics || []) {
                lines.push(`- **${topic.title}**`);
                if (topic.content_text) lines.push(`  ${topic.content_text.replace(/\n/g, "\n  ")}`);
              }
              lines.push("");
            }
            if (mod.exam && mod.exam.questions?.length > 0) {
              lines.push(`##### Exam Test: ${mod.exam.title} (${mod.exam.questions.length} questions)`, "");
              mod.exam.questions.forEach((q: any, idx: number) => {
                lines.push(`${idx + 1}. **${q.question}**`);
                if (q.option_a) lines.push(`   - A: ${q.option_a}`);
                if (q.option_b) lines.push(`   - B: ${q.option_b}`);
                if (q.option_c) lines.push(`   - C: ${q.option_c}`);
                if (q.option_d) lines.push(`   - D: ${q.option_d}`);
                if (q.correct_answer) lines.push(`   - **Answer:** ${q.correct_answer}`);
                if (q.explanation) lines.push(`   - **Explanation:** ${q.explanation}`);
                lines.push("");
              });
            }
          }
          lines.push("---", "");
        }
      }

      if (externalCatalog.available && (externalCatalog.chapters.length > 0 || externalCatalog.questionSets.length > 0 || externalCatalog.standaloneQuestions.length > 0)) {
        lines.push("## External Course Catalog", "");
        for (const ch of externalCatalog.chapters) {
          lines.push(`### Chapter ${ch.chapter_number ?? ""}: ${ch.title}`);
          if (ch.image) lines.push(`- *Chapter Image:* ${ch.image}`);
          if (ch.description) lines.push(ch.description);
          lines.push("");
          for (const sec of ch.sections || []) {
            lines.push(`#### Section ${sec.section_number ?? ""}: ${sec.title}`);
            for (const l of sec.lessons || []) {
              lines.push(`- **Lesson ${l.lesson_number ?? ""}: ${l.title}**`);
              if (l.lesson_image) lines.push(`  - *Image:* ${l.lesson_image}`);
              if (l.content_text) lines.push(`  ${l.content_text.replace(/\n/g, "\n  ")}`);
            }
            if (sec.exam_questions?.length) {
              lines.push("", `**Section Exam Questions (${sec.exam_questions.length}):**`);
              sec.exam_questions.forEach((q: any, idx: number) => {
                lines.push(`${idx + 1}. ${q.question}`);
                if (q.image) lines.push(`   - *Image:* ${q.image}`);
                q.choices.forEach((c: any, ci: number) => {
                  const mark = ci === q.correct_index ? " ✓" : "";
                  lines.push(`   - ${typeof c === "string" ? c : c?.text || JSON.stringify(c)}${mark}`);
                });
                if (q.explanation) lines.push(`   - *Explanation:* ${q.explanation}`);
              });
            }
            lines.push("");
          }
          if (ch.exam_questions?.length) {
            lines.push(`#### Chapter Exam Questions (${ch.exam_questions.length})`, "");
            ch.exam_questions.forEach((q: any, idx: number) => {
              const qNum = q.question_number ?? idx + 1;
              lines.push(`${qNum}. ${q.question}`);
              if (q.image) lines.push(`   - *Image:* ${q.image}`);
              q.choices.forEach((c: any, ci: number) => {
                const mark = ci === q.correct_index ? " ✓" : "";
                lines.push(`   - ${typeof c === "string" ? c : c?.text || JSON.stringify(c)}${mark}`);
              });
              if (q.explanation) lines.push(`   - *Explanation:* ${q.explanation}`);
            });
            lines.push("");
          }
        }
        for (const set of externalCatalog.questionSets || []) {
          lines.push(`### Exam Set: ${set.title} (${set.questions.length} questions)`, "");
          set.questions.forEach((q: any, idx: number) => {
            lines.push(`${idx + 1}. ${q.question}`);
            if (q.image) lines.push(`   - *Image:* ${q.image}`);
            q.choices.forEach((c: any, ci: number) => {
              const mark = ci === q.correct_index ? " ✓" : "";
              lines.push(`   - ${typeof c === "string" ? c : c?.text || JSON.stringify(c)}${mark}`);
            });
            if (q.explanation) lines.push(`   - *Explanation:* ${q.explanation}`);
          });
          lines.push("");
        }
        if (externalCatalog.standaloneQuestions.length > 0) {
          lines.push(`### Unassigned External Exam Questions (${externalCatalog.standaloneQuestions.length})`, "");
          externalCatalog.standaloneQuestions.forEach((q: any, idx: number) => {
            lines.push(`${idx + 1}. ${q.question}`);
            if (q.image) lines.push(`   - *Image:* ${q.image}`);
            q.choices.forEach((c: any, ci: number) => {
              const mark = ci === q.correct_index ? " ✓" : "";
              lines.push(`   - ${typeof c === "string" ? c : c?.text || JSON.stringify(c)}${mark}`);
            });
            if (q.explanation) lines.push(`   - *Explanation:* ${q.explanation}`);
          });
          lines.push("");
        }
      }

      return new NextResponse(lines.join("\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="courses-and-exams-${dateStamp}.md"`,
          "Cache-Control": "no-store, max-age=0",
        },
      });
    }

    // CSV format
    const csvHeaders = [
      "source",
      "course_or_chapter",
      "module_or_section",
      "item_type",
      "title_or_question",
      "option_a",
      "option_b",
      "option_c",
      "option_d",
      "correct_answer",
      "explanation_or_content",
      "image_url",
    ];
    const rows: string[][] = [];

    for (const course of studioCourses) {
      for (const mod of course.modules || []) {
        for (const lesson of mod.lessons || []) {
          const lessonContent = [
            lesson.content_text,
            ...(lesson.topics || []).map((t: any) => `${t.title}: ${t.content_text}`),
          ]
            .filter(Boolean)
            .join(" | ");
          rows.push([
            "studio",
            course.title,
            mod.title,
            "lesson",
            lesson.title,
            "",
            "",
            "",
            "",
            "",
            lessonContent,
            "",
          ]);
        }
        for (const q of mod.exam?.questions || []) {
          rows.push([
            "studio",
            course.title,
            mod.title,
            "exam_question",
            q.question,
            q.option_a,
            q.option_b,
            q.option_c,
            q.option_d,
            q.correct_answer,
            q.explanation,
            q.question_image,
          ]);
        }
      }
    }

    for (const ch of externalCatalog.chapters) {
      for (const sec of ch.sections || []) {
        for (const l of sec.lessons || []) {
          rows.push([
            "external",
            ch.title,
            sec.title,
            "lesson",
            l.title,
            "",
            "",
            "",
            "",
            "",
            l.content_text,
            l.lesson_image || ch.image || "",
          ]);
        }
        for (const q of sec.exam_questions || []) {
          rows.push([
            "external",
            ch.title,
            sec.title,
            "exam_question",
            q.question,
            q.choices[0] ?? "",
            q.choices[1] ?? "",
            q.choices[2] ?? "",
            q.choices[3] ?? "",
            typeof q.choices[q.correct_index] === "string" ? q.choices[q.correct_index] : String(q.correct_index),
            q.explanation,
            q.image,
          ]);
        }
      }
      for (const q of ch.exam_questions || []) {
        rows.push([
          "external",
          ch.title,
          "",
          "exam_question",
          q.question,
          q.choices[0] ?? "",
          q.choices[1] ?? "",
          q.choices[2] ?? "",
          q.choices[3] ?? "",
          typeof q.choices[q.correct_index] === "string" ? q.choices[q.correct_index] : String(q.correct_index),
          q.explanation,
          q.image,
        ]);
      }
    }

    for (const set of externalCatalog.questionSets) {
      for (const q of set.questions || []) {
        rows.push([
          "external_set",
          set.title,
          "",
          "exam_question",
          q.question,
          q.choices[0] ?? "",
          q.choices[1] ?? "",
          q.choices[2] ?? "",
          q.choices[3] ?? "",
          typeof q.choices[q.correct_index] === "string" ? q.choices[q.correct_index] : String(q.correct_index),
          q.explanation,
          q.image,
        ]);
      }
    }

    for (const q of externalCatalog.standaloneQuestions || []) {
      rows.push([
        "external_unassigned",
        "",
        "",
        "exam_question",
        q.question,
        q.choices[0] ?? "",
        q.choices[1] ?? "",
        q.choices[2] ?? "",
        q.choices[3] ?? "",
        typeof q.choices[q.correct_index] === "string" ? q.choices[q.correct_index] : String(q.correct_index),
        q.explanation,
        q.image,
      ]);
    }

    const csvText = [
      csvHeaders.join(","),
      ...rows.map((r) => r.map(escapeCsvCell).join(",")),
    ].join("\n");

    return new NextResponse("\uFEFF" + csvText, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="courses-and-exams-${dateStamp}.csv"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to export courses.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
