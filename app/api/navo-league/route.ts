import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncExternalStudyData } from "@/lib/study-ledger";
import {
  getStudentNavoLeagueOverview,
  joinNavoLeagueSeason,
  quitNavoLeagueSeason,
  startNavoLeagueExamSession,
  submitNavoLeagueExamSession,
} from "@/lib/navo-league-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const overview = await getStudentNavoLeagueOverview(adminSupabase, user.id);

    return NextResponse.json(overview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Navo League overview";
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

    const action = String((body as any).action || "").trim();
    const adminSupabase = createAdminClient();

    if (action === "join") {
      await joinNavoLeagueSeason(adminSupabase, user.id);
      const overview = await getStudentNavoLeagueOverview(adminSupabase, user.id);
      return NextResponse.json({ success: true, overview });
    }

    if (action === "quit") {
      await quitNavoLeagueSeason(adminSupabase, user.id);
      const overview = await getStudentNavoLeagueOverview(adminSupabase, user.id);
      return NextResponse.json({ success: true, overview });
    }

    if (action === "sync_external") {
      await syncExternalStudyData(adminSupabase, user.id, {
        completedLessons: Array.isArray((body as any).completedLessons)
          ? (body as any).completedLessons
          : [],
        passedModuleIds: Array.isArray((body as any).passedModuleIds)
          ? (body as any).passedModuleIds
          : [],
      });
      const overview = await getStudentNavoLeagueOverview(adminSupabase, user.id);
      return NextResponse.json({ success: true, overview });
    }

    if (action === "start") {
      const language = String((body as any).language || "Kinyarwanda");
      const session = await startNavoLeagueExamSession(adminSupabase, user.id, language);
      return NextResponse.json({ success: true, ...session });
    }

    if (action === "submit") {
      const sessionId = String((body as any).sessionId || "").trim();
      if (!sessionId) {
        return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
      }
      const answers =
        (body as any).answers && typeof (body as any).answers === "object"
          ? ((body as any).answers as Record<string, string>)
          : {};
      const durationSeconds = Number((body as any).durationSeconds || 0);

      const result = await submitNavoLeagueExamSession(adminSupabase, user.id, {
        sessionId,
        answers,
        durationSeconds,
      });
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process Navo League request";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
