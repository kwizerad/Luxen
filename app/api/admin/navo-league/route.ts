import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { canRead, canWrite, isPrimaryAdmin, type User as PermUser } from "@/lib/permissions";
import { parseJsonBody } from "@/lib/safe-request";
import {
  archiveNavoLeagueNow,
  cancelDeleteNavoLeague,
  createNavoLeague,
  deleteNavoLeagueLeaderboardEntry,
  getAdminNavoLeagueWorkspace,
  readAllNavoLeagueConfigs,
  resetNavoLeagueSeason,
  saveNavoLeagueConfig,
  scheduleDeleteNavoLeague,
  setStudentNavoUnlock,
} from "@/lib/navo-league-server";

export const dynamic = "force-dynamic";

function hasLeagueReadAccess(user: PermUser) {
  return isPrimaryAdmin(user) || canRead(user, "exams") || canRead(user, "students");
}

function hasLeagueWriteAccess(user: PermUser) {
  return isPrimaryAdmin(user) || canWrite(user, "exams") || canWrite(user, "students");
}

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasLeagueReadAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const seasonId = searchParams.get("seasonId")?.trim() || undefined;
    const rawPage = searchParams.get("studentPage");
    const rawPageSize = searchParams.get("studentPageSize");
    const studentSearch = searchParams.get("studentSearch")?.trim() || undefined;
    const rawFilter = searchParams.get("studentFilter")?.trim();
    const studentFilter:
      | "all"
      | "qualified"
      | "in_progress"
      | "not_joined"
      | "winners"
      | undefined =
      rawFilter === "all" ||
      rawFilter === "qualified" ||
      rawFilter === "in_progress" ||
      rawFilter === "not_joined" ||
      rawFilter === "winners"
        ? rawFilter
        : undefined;
    const exportAll = searchParams.get("exportAll") === "true";

    const studentOptions =
      rawPage || rawPageSize || studentSearch || studentFilter || exportAll
        ? {
            page: rawPage ? Math.max(1, Number(rawPage) || 1) : 1,
            pageSize: rawPageSize
              ? Math.min(100, Math.max(5, Number(rawPageSize) || 20))
              : 20,
            search: studentSearch,
            filter: studentFilter,
            exportAll,
          }
        : undefined;

    const adminSupabase = createAdminClient();
    const workspace = await getAdminNavoLeagueWorkspace(
      adminSupabase,
      seasonId,
      studentOptions
    );

    return NextResponse.json(workspace, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Admin Navo League workspace";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasLeagueWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await parseJsonBody<Record<string, unknown>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const created = await createNavoLeague(adminSupabase, body as Record<string, unknown>);
    const workspace = await getAdminNavoLeagueWorkspace(adminSupabase, created.seasonId);

    return NextResponse.json({
      success: true,
      config: created,
      workspace,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create Navo League";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasLeagueWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await parseJsonBody<Record<string, unknown>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const updatedConfig = await saveNavoLeagueConfig(
      adminSupabase,
      body as Record<string, unknown>
    );
    const workspace = await getAdminNavoLeagueWorkspace(
      adminSupabase,
      updatedConfig.seasonId
    );

    return NextResponse.json({
      success: true,
      config: updatedConfig,
      workspace,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save Navo League configuration";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasLeagueWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await parseJsonBody<Record<string, unknown>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const leagues = await readAllNavoLeagueConfigs(adminSupabase);
    const seasonId =
      typeof (body as any).seasonId === "string" && (body as any).seasonId.trim()
        ? (body as any).seasonId.trim()
        : leagues[0]?.seasonId || "season-1";

    if ((body as any).action === "cancel_deletion") {
      const changeNotice =
        typeof (body as any).changeNotice === "string" ? (body as any).changeNotice : null;
      await cancelDeleteNavoLeague(adminSupabase, seasonId, changeNotice);
      const workspace = await getAdminNavoLeagueWorkspace(adminSupabase, seasonId);
      return NextResponse.json({ success: true, workspace });
    }

    if ((body as any).action === "archive_now") {
      const note = typeof (body as any).note === "string" ? (body as any).note : null;
      await archiveNavoLeagueNow(adminSupabase, seasonId, note);
      const workspace = await getAdminNavoLeagueWorkspace(adminSupabase);
      return NextResponse.json({ success: true, workspace });
    }

    const userId = String((body as any).userId || "").trim();
    if (!userId) {
      return NextResponse.json({ error: "userId is required" }, { status: 400 });
    }
    const unlocked = Boolean((body as any).unlocked);
    const note = typeof (body as any).note === "string" ? (body as any).note : null;

    await setStudentNavoUnlock(adminSupabase, seasonId, userId, unlocked, user.id, note);
    const workspace = await getAdminNavoLeagueWorkspace(adminSupabase, seasonId);

    return NextResponse.json({
      success: true,
      workspace,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update student Navo League unlock";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasLeagueWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const resetSeason = searchParams.get("resetSeason") === "true";
    const entryId = searchParams.get("entryId")?.trim() || "";
    const querySeasonId = searchParams.get("seasonId")?.trim() || undefined;
    const newSeasonName = searchParams.get("seasonName")?.trim() || undefined;

    const adminSupabase = createAdminClient();

    if (resetSeason) {
      const created = await resetNavoLeagueSeason(adminSupabase, newSeasonName, querySeasonId);
      const workspace = await getAdminNavoLeagueWorkspace(adminSupabase, created.seasonId);
      return NextResponse.json({ success: true, workspace });
    }

    if (entryId) {
      await deleteNavoLeagueLeaderboardEntry(adminSupabase, entryId);
      const workspace = await getAdminNavoLeagueWorkspace(adminSupabase, querySeasonId);
      return NextResponse.json({ success: true, workspace });
    }

    // Scheduled deletion of a league with mandatory notice + delay hours/days
    const body = await parseJsonBody<Record<string, unknown>>(request);
    const targetSeasonId =
      (typeof body?.seasonId === "string" && body.seasonId.trim()) || querySeasonId;
    if (!targetSeasonId) {
      return NextResponse.json(
        { error: "Provide seasonId, entryId, or resetSeason=true" },
        { status: 400 }
      );
    }

    const messageText = String(body?.deletionMessage || "").trim();
    const delayValue = Number(body?.delayValue || 0);
    const delayUnit = body?.delayUnit === "days" ? "days" : "hours";

    const updated = await scheduleDeleteNavoLeague(adminSupabase, targetSeasonId, {
      message: messageText,
      delayValue,
      delayUnit,
    });
    const workspace = await getAdminNavoLeagueWorkspace(adminSupabase, updated.seasonId);
    return NextResponse.json({ success: true, config: updated, workspace });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update Navo League";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
