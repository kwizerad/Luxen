import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { canRead, canWrite, isPrimaryAdmin, type User as PermUser } from "@/lib/permissions";
import {
  deleteNavoLeagueLeaderboardEntry,
  getAdminNavoLeagueWorkspace,
  resetNavoLeagueSeason,
  saveNavoLeagueConfig,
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

    const adminSupabase = createAdminClient();
    const workspace = await getAdminNavoLeagueWorkspace(adminSupabase);

    return NextResponse.json(workspace, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load Admin Navo League workspace";
    return NextResponse.json({ error: message }, { status: 500 });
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

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const updatedConfig = await saveNavoLeagueConfig(adminSupabase, body as Record<string, unknown>);
    const workspace = await getAdminNavoLeagueWorkspace(adminSupabase);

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

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const userId = String((body as any).userId || "").trim();
    if (!userId) {
      return NextResponse.json({ error: "userId is required" }, { status: 400 });
    }
    const unlocked = Boolean((body as any).unlocked);
    const note = typeof (body as any).note === "string" ? (body as any).note : null;

    const adminSupabase = createAdminClient();
    await setStudentNavoUnlock(adminSupabase, userId, unlocked, user.id, note);
    const workspace = await getAdminNavoLeagueWorkspace(adminSupabase);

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
    const newSeasonName = searchParams.get("seasonName")?.trim() || undefined;

    const adminSupabase = createAdminClient();

    if (resetSeason) {
      await resetNavoLeagueSeason(adminSupabase, newSeasonName);
      const workspace = await getAdminNavoLeagueWorkspace(adminSupabase);
      return NextResponse.json({ success: true, workspace });
    }

    if (entryId) {
      await deleteNavoLeagueLeaderboardEntry(adminSupabase, entryId);
      const workspace = await getAdminNavoLeagueWorkspace(adminSupabase);
      return NextResponse.json({ success: true, workspace });
    }

    return NextResponse.json(
      { error: "Provide entryId or resetSeason=true" },
      { status: 400 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update Navo League leaderboard";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
