import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import {
  EXTERNAL_EXAM_CATEGORY_ID,
  getExternalAdminClient,
  isExternalExamCategoryId,
} from "@/lib/supabase/external";
import { CACHE_KEYS, getCached } from "@/lib/server-cache";
import { normalizeExamQuestion, sanitizeImageUrl } from "@/lib/exam-question-utils";
import {
  canAddQuestions,
  canManageExamSettings,
  canViewQuestions,
  hasReadOnlyQuestionAccess,
  hasReadWriteQuestionAccess,
} from "@/lib/permissions";
import { isUUID } from "@/lib/utils";
import type { ExamQuestion } from "@/lib/database.types";

export const dynamic = "force-dynamic";

type SortField = "created_at" | "question" | "correct_answer";
type SortDirection = "asc" | "desc";
type ImageFilter = "all" | "with" | "without";

function mapExternalChoiceToLetter(idx: number): "A" | "B" | "C" | "D" {
  if (idx === 1) return "B";
  if (idx === 2) return "C";
  if (idx === 3) return "D";
  return "A";
}

function parseExternalChoices(choice: unknown): string[] {
  if (Array.isArray(choice)) {
    return choice.map((c) => String(c ?? ""));
  }
  if (typeof choice === "string") {
    try {
      const parsed = JSON.parse(choice);
      if (Array.isArray(parsed)) return parsed.map((c) => String(c ?? ""));
    } catch {
      // ignore parse failure
    }
    return [choice];
  }
  return [];
}

function normalizeExternalRow(q: any, idx: number, categoryId: string): ExamQuestion {
  const choices = parseExternalChoices(q.choice);
  const ansIdx =
    typeof q.choice_answer === "number" ? q.choice_answer : Number(q.choice_answer) || 0;

  return normalizeExamQuestion(
    {
      id: String(q.id),
      category_id: categoryId || EXTERNAL_EXAM_CATEGORY_ID,
      question: String(q.title || ""),
      question_image: sanitizeImageUrl(q.image) ?? undefined,
      option_a: choices[0] || "Option A",
      option_a_image: undefined,
      option_b: choices[1] || "Option B",
      option_b_image: undefined,
      option_c: choices[2] || "Option C",
      option_c_image: undefined,
      option_d: choices[3] || "Option D",
      option_d_image: undefined,
      correct_answer: mapExternalChoiceToLetter(ansIdx),
      explanation: undefined,
      created_by: "system",
      created_at: q.created_at || new Date(0).toISOString(),
      updated_at: q.updated_at || q.created_at || new Date(0).toISOString(),
    },
    idx,
    categoryId || EXTERNAL_EXAM_CATEGORY_ID
  ) as ExamQuestion;
}

function escapePostgrestIlike(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/[,()]/g, " ")
    .trim();
}

function hasAnyQuestionImage(q: Partial<ExamQuestion>): boolean {
  return Boolean(
    q.question_image ||
      q.option_a_image ||
      q.option_b_image ||
      q.option_c_image ||
      q.option_d_image
  );
}

async function getExternalPool() {
  const extSb = await getExternalAdminClient();
  if (!extSb) return [];
  return getCached(CACHE_KEYS.EXTERNAL_QUESTIONS_POOL, 120_000, async () => {
    const { data, error } = await extSb
      .from("questions")
      .select("*")
      .order("question_numbers", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true });
    if (error) {
      console.warn("[AdminExamQuestions] External query error:", error.message);
      return [];
    }
    return Array.isArray(data) ? data : [];
  }).catch(() => []);
}

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const hasQuestionAccess =
      isAdminUser &&
      (canViewQuestions(user as any) ||
        canAddQuestions(user as any) ||
        hasReadWriteQuestionAccess(user as any) ||
        hasReadOnlyQuestionAccess(user as any) ||
        canManageExamSettings(user as any));

    if (!hasQuestionAccess) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminSb = createAdminClient();
    const { searchParams } = new URL(request.url);

    // Optional single-question lookup for fast Edit Question modal opening
    const questionId = searchParams.get("question_id")?.trim() || "";
    if (questionId) {
      if (isUUID(questionId)) {
        const { data: primaryQuestion, error } = await adminSb
          .from("exam_questions")
          .select("*")
          .eq("id", questionId)
          .maybeSingle();

        if (error) throw error;
        if (primaryQuestion) {
          return NextResponse.json(
            {
              question: normalizeExamQuestion(primaryQuestion, 0, primaryQuestion.category_id),
            },
            { headers: { "Cache-Control": "no-store" } }
          );
        }
      }

      const extPool = await getExternalPool();
      const extMatchIdx = extPool.findIndex((row: any) => String(row?.id || "") === questionId);
      if (extMatchIdx >= 0) {
        return NextResponse.json(
          {
            question: normalizeExternalRow(
              extPool[extMatchIdx],
              extMatchIdx,
              EXTERNAL_EXAM_CATEGORY_ID
            ),
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      return NextResponse.json({ error: "Question not found" }, { status: 404 });
    }

    const categoryId = searchParams.get("category_id")?.trim() || "";
    const rawPage = Number.parseInt(searchParams.get("page") || "1", 10);
    const rawPageSize = Number.parseInt(searchParams.get("page_size") || "20", 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const pageSize = Number.isFinite(rawPageSize)
      ? Math.min(100, Math.max(5, rawPageSize))
      : 20;

    const search = (searchParams.get("search") || "").trim().slice(0, 200);
    const rawImageFilter = (searchParams.get("image_filter") || "all").trim();
    const imageFilter: ImageFilter =
      rawImageFilter === "with" || rawImageFilter === "without" ? rawImageFilter : "all";

    const rawSortField = (searchParams.get("sort_field") || "created_at").trim();
    const sortField: SortField =
      rawSortField === "question" || rawSortField === "correct_answer"
        ? rawSortField
        : "created_at";

    const rawSortDir = (searchParams.get("sort_direction") || "desc").trim();
    const sortDirection: SortDirection = rawSortDir === "asc" ? "asc" : "desc";

    if (!categoryId) {
      return NextResponse.json(
        { error: "category_id is required" },
        { status: 400 }
      );
    }

    // 1. External Rwanda PVS Question Bank (cached server-side, filtered/sorted/sliced per page)
    if (isExternalExamCategoryId(categoryId)) {
      const extPool = await getExternalPool();
      if (extPool.length > 0) {
        const formattedPool = extPool.map((q: any, idx: number) =>
          normalizeExternalRow(q, idx, categoryId)
        );

        let filtered = formattedPool;
        if (search) {
          const qLower = search.toLowerCase();
          filtered = filtered.filter(
            (q) =>
              q.question?.toLowerCase().includes(qLower) ||
              q.option_a?.toLowerCase().includes(qLower) ||
              q.option_b?.toLowerCase().includes(qLower) ||
              q.option_c?.toLowerCase().includes(qLower) ||
              q.option_d?.toLowerCase().includes(qLower) ||
              q.explanation?.toLowerCase().includes(qLower)
          );
        }

        if (imageFilter === "with") {
          filtered = filtered.filter((q) => hasAnyQuestionImage(q));
        } else if (imageFilter === "without") {
          filtered = filtered.filter((q) => !hasAnyQuestionImage(q));
        }

        const sorted = [...filtered].sort((a, b) => {
          let cmp = 0;
          if (sortField === "question") {
            cmp = (a.question || "").localeCompare(b.question || "");
          } else if (sortField === "correct_answer") {
            cmp = (a.correct_answer || "A").localeCompare(b.correct_answer || "A");
          } else {
            cmp =
              new Date(a.created_at || 0).getTime() -
              new Date(b.created_at || 0).getTime();
          }
          if (cmp === 0) {
            return String(a.id).localeCompare(String(b.id));
          }
          return sortDirection === "asc" ? cmp : -cmp;
        });

        const total = sorted.length;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const safePage = Math.min(page, totalPages);
        const from = (safePage - 1) * pageSize;
        const pagedQuestions = sorted.slice(from, from + pageSize);

        return NextResponse.json(
          {
            questions: pagedQuestions,
            total,
            categoryTotal: formattedPool.length,
            page: safePage,
            pageSize,
            totalPages,
            source: "external",
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    // 2. Primary Database Question Bank (SQL count + range pagination)
    if (!isUUID(categoryId) && !isExternalExamCategoryId(categoryId)) {
      return NextResponse.json(
        {
          questions: [],
          total: 0,
          categoryTotal: 0,
          page: 1,
          pageSize,
          totalPages: 1,
          source: "primary",
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const buildPrimaryQuery = (targetPage: number) => {
      let query = adminSb.from("exam_questions").select("*", { count: "exact" });

      if (!isExternalExamCategoryId(categoryId)) {
        query = query.eq("category_id", categoryId);
      }

      if (search) {
        const escaped = escapePostgrestIlike(search);
        if (escaped) {
          query = query.or(
            `question.ilike.%${escaped}%,option_a.ilike.%${escaped}%,option_b.ilike.%${escaped}%,option_c.ilike.%${escaped}%,option_d.ilike.%${escaped}%,explanation.ilike.%${escaped}%`
          );
        }
      }

      if (imageFilter === "with") {
        query = query.or(
          "question_image.like.%_%,option_a_image.like.%_%,option_b_image.like.%_%,option_c_image.like.%_%,option_d_image.like.%_%"
        );
      } else if (imageFilter === "without") {
        query = query
          .or('question_image.is.null,question_image.eq.""')
          .or('option_a_image.is.null,option_a_image.eq.""')
          .or('option_b_image.is.null,option_b_image.eq.""')
          .or('option_c_image.is.null,option_c_image.eq.""')
          .or('option_d_image.is.null,option_d_image.eq.""');
      }

      const from = (targetPage - 1) * pageSize;
      const to = from + pageSize - 1;

      return query
        .order(sortField, { ascending: sortDirection === "asc" })
        .order("id", { ascending: true })
        .range(from, to);
    };

    const { data, error, count } = await buildPrimaryQuery(page);
    if (error) throw error;

    const total = count ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    let safePage = page;
    let rows = data || [];

    if (page > totalPages && total > 0) {
      safePage = totalPages;
      const retry = await buildPrimaryQuery(safePage);
      if (retry.error) throw retry.error;
      rows = retry.data || [];
    }

    let categoryTotal = total;
    if (search || imageFilter !== "all") {
      let countQuery = adminSb
        .from("exam_questions")
        .select("id", { count: "exact", head: true });
      if (!isExternalExamCategoryId(categoryId)) {
        countQuery = countQuery.eq("category_id", categoryId);
      }
      const { count: unfilteredCount } = await countQuery;
      categoryTotal = unfilteredCount ?? total;
    }

    const normalized = rows.map((row: any, idx: number) =>
      normalizeExamQuestion(row, (safePage - 1) * pageSize + idx, row.category_id || categoryId)
    );

    return NextResponse.json(
      {
        questions: normalized,
        total,
        categoryTotal,
        page: safePage,
        pageSize,
        totalPages,
        source: "primary",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load questions";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
