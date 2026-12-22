import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncExternalStudyData } from "@/lib/study-ledger";
import { parseJsonBody } from "@/lib/safe-request";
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

    const { searchParams } = new URL(request.url);
    const seasonId = searchParams.get("seasonId")?.trim() || undefined;
    const rawPage = searchParams.get("candidatePage");
    const rawPageSize = searchParams.get("candidatePageSize");
    const candidateSearch = searchParams.get("candidateSearch")?.trim() || undefined;
    const rawTab = searchParams.get("candidateTab")?.trim();
    const candidateTab: "ready" | "studying" | undefined =
      rawTab === "ready" || rawTab === "studying" ? rawTab : undefined;

    const candidateOptions =
      rawPage || rawPageSize || candidateSearch || candidateTab
        ? {
            page: rawPage ? Math.max(1, Number(rawPage) || 1) : 1,
            pageSize: rawPageSize
              ? Math.min(100, Math.max(5, Number(rawPageSize) || 15))
              : 15,
            search: candidateSearch,
            tab: candidateTab,
          }
        : undefined;

    const adminSupabase = createAdminClient();
    const overview = await getStudentNavoLeagueOverview(
      adminSupabase,
      user.id,
      seasonId,
      candidateOptions
    );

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

    const body = await parseJsonBody<Record<string, any>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const action = String((body as any).action || "").trim();
    const seasonId =
      typeof (body as any).seasonId === "string" && (body as any).seasonId.trim()
        ? (body as any).seasonId.trim()
        : undefined;
    const adminSupabase = createAdminClient();

    if (action === "join") {
      const switchActive = Boolean((body as any).switchActive);
      const result = await joinNavoLeagueSeason(adminSupabase, user.id, seasonId, {
        switchActive,
      });
      const overview = await getStudentNavoLeagueOverview(
        adminSupabase,
        user.id,
        result.seasonId
      );
      return NextResponse.json({ success: true, seasonId: result.seasonId, overview });
    }

    if (action === "quit") {
      const result = await quitNavoLeagueSeason(adminSupabase, user.id, seasonId);
      const overview = await getStudentNavoLeagueOverview(
        adminSupabase,
        user.id,
        result.seasonId
      );
      return NextResponse.json({ success: true, seasonId: result.seasonId, overview });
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
      const overview = await getStudentNavoLeagueOverview(adminSupabase, user.id, seasonId);
      return NextResponse.json({ success: true, overview });
    }

    if (action === "start") {
      const language = String((body as any).language || "Kinyarwanda");
      const session = await startNavoLeagueExamSession(
        adminSupabase,
        user.id,
        language,
        seasonId
      );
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
