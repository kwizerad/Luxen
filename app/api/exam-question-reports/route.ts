import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { CACHE_KEYS, invalidateCache } from "@/lib/server-cache";
import type { ExamQuestionReport, ExamQuestionReportStatus } from "@/lib/navo-features";

export const dynamic = "force-dynamic";

const CONFIG_KEY = "exam_question_reports";

async function readReports(): Promise<ExamQuestionReport[]> {
  const adminClient = createAdminClient();
  const { data, error } = await adminClient
    .from("system_config")
    .select("value")
    .eq("key", CONFIG_KEY)
    .maybeSingle();

  if (error || !data?.value) return [];
  try {
    const parsed = JSON.parse(data.value);
    return Array.isArray(parsed) ? (parsed as ExamQuestionReport[]) : [];
  } catch {
    return [];
  }
}

async function writeReports(reports: ExamQuestionReport[]) {
  const adminClient = createAdminClient();
  const now = new Date().toISOString();
  const { error } = await adminClient.from("system_config").upsert(
    {
      key: CONFIG_KEY,
      value: JSON.stringify(reports),
      description: "Student-flagged exam questions and descriptions",
      updated_at: now,
    },
    { onConflict: "key" }
  );
  if (error) throw error;
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
}

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const reports = await readReports();
    const sorted = [...reports].sort((a, b) => {
      if (a.status === "open" && b.status !== "open") return -1;
      if (a.status !== "open" && b.status === "open") return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return NextResponse.json({ reports: sorted }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load question reports";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const questionId = typeof body.question_id === "string" ? body.question_id.trim() : "";
    const categoryId = typeof body.category_id === "string" ? body.category_id.trim() : "";
    const questionText = typeof body.question_text === "string" ? body.question_text.trim().slice(0, 500) : "";
    const examLanguage = typeof body.exam_language === "string" ? body.exam_language.trim().slice(0, 60) : "Kinyarwanda";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 1000) : "";

    if (!questionId) {
      return NextResponse.json({ error: "Question ID is required" }, { status: 400 });
    }
    if (!description) {
      return NextResponse.json({ error: "Description is required" }, { status: 400 });
    }

    const adminClient = createAdminClient();
    const { data: profile } = await adminClient
      .from("user_profiles")
      .select("full_name, username, email")
      .eq("id", user.id)
      .maybeSingle();

    const reporterName =
      profile?.full_name?.trim() ||
      profile?.username?.trim() ||
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "Student";

    const newReport: ExamQuestionReport = {
      id: `qrep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      question_id: questionId,
      category_id: categoryId,
      question_text: questionText,
      exam_language: examLanguage,
      description,
      reporter_id: user.id,
      reporter_name: reporterName,
      reporter_email: profile?.email || user.email || undefined,
      status: "open",
      created_at: new Date().toISOString(),
    };

    const existing = await readReports();
    const updated = [newReport, ...existing].slice(0, 500);
    await writeReports(updated);

    // Emit Admin notification so Admin sees the reported question immediately
    try {
      await adminClient.from("notifications").insert({
        target_role: "admin",
        type: "question_report",
        title: "Reported Exam Question",
        message: `${reporterName}: ${description.slice(0, 140)}`,
        sender_id: user.id,
        sender_name: reporterName,
        action_url: `/Admin/exams?edit=${encodeURIComponent(questionId)}`,
        related_entity_type: "exam_question",
        related_entity_id: questionId,
        priority: "urgent",
        data: {
          report_id: newReport.id,
          question_id: questionId,
          category_id: categoryId,
          exam_language: examLanguage,
        },
      });
    } catch (notifErr) {
      console.error("Failed to create admin notification for question report:", notifErr);
    }

    return NextResponse.json({ report: newReport, status: "success" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to submit question report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const reportId = typeof body.id === "string" ? body.id.trim() : "";
    const questionId = typeof body.question_id === "string" ? body.question_id.trim() : "";
    const nextStatus = body.status as ExamQuestionReportStatus;

    if (!["open", "resolved", "dismissed"].includes(nextStatus)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    if (!reportId && !questionId) {
      return NextResponse.json({ error: "Report ID or Question ID required" }, { status: 400 });
    }

    const reports = await readReports();
    const now = new Date().toISOString();
    const updated = reports.map((r) => {
      const matches = reportId ? r.id === reportId : r.question_id === questionId && r.status === "open";
      if (!matches) return r;
      return {
        ...r,
        status: nextStatus,
        resolved_at: nextStatus === "open" ? undefined : now,
        resolved_by: nextStatus === "open" ? undefined : user.id,
      };
    });

    await writeReports(updated);
    return NextResponse.json({ reports: updated, status: "success" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update question report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
