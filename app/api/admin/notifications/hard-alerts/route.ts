import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { canRead, canWrite, isPrimaryAdmin, type User as PermUser } from "@/lib/permissions";
import { parseJsonBody } from "@/lib/safe-request";
import {
  createHardAlert,
  deleteHardAlert,
  getAdminHardAlertsOverview,
  setHardAlertActiveState,
} from "@/lib/hard-notifications-server";
import type { HardAlertSeverity, HardAlertTarget } from "@/lib/hard-notifications";

export const dynamic = "force-dynamic";

function hasReadAccess(user: PermUser) {
  return isPrimaryAdmin(user) || canRead(user, "notifications");
}

function hasWriteAccess(user: PermUser) {
  return isPrimaryAdmin(user) || canWrite(user, "notifications");
}

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasReadAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminSupabase = createAdminClient();
    const overview = await getAdminHardAlertsOverview(adminSupabase);

    return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load hard alerts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await parseJsonBody<Record<string, unknown>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!title || !message) {
      return NextResponse.json(
        { error: "Title and message are required." },
        { status: 400 }
      );
    }

    const rawSeverity = String(body.severity || "warning");
    const severity: HardAlertSeverity =
      rawSeverity === "critical" || rawSeverity === "info" ? rawSeverity : "warning";

    const rawTarget = String(body.target || "all");
    const target: HardAlertTarget =
      rawTarget === "student" || rawTarget === "admin" || rawTarget === "specific"
        ? rawTarget
        : "all";

    const targetUserIds = Array.isArray(body.targetUserIds)
      ? body.targetUserIds.map((id) => String(id || "").trim()).filter(Boolean)
      : undefined;

    if (target === "specific" && (!targetUserIds || targetUserIds.length === 0)) {
      return NextResponse.json(
        { error: "Select at least one recipient for targeted hard alerts." },
        { status: 400 }
      );
    }

    const adminSupabase = createAdminClient();
    const { alert, pushResult } = await createHardAlert(adminSupabase, {
      title,
      message,
      severity,
      target,
      targetUserIds,
      actionUrl: typeof body.actionUrl === "string" ? body.actionUrl : null,
      actionLabel: typeof body.actionLabel === "string" ? body.actionLabel : null,
      playSound: body.playSound !== false,
      sendPush: Boolean(body.sendPush),
      createdBy: user.email || user.id,
    });

    const overview = await getAdminHardAlertsOverview(adminSupabase);
    return NextResponse.json({ success: true, alert, pushResult, overview });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create hard alert";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await parseJsonBody<{ alertId?: unknown; active?: unknown }>(request);
    const alertId = typeof body?.alertId === "string" ? body.alertId.trim() : "";
    if (!alertId || typeof body?.active !== "boolean") {
      return NextResponse.json({ error: "alertId and active boolean are required" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const updated = await setHardAlertActiveState(adminSupabase, alertId, body.active);
    if (!updated) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    const overview = await getAdminHardAlertsOverview(adminSupabase);
    return NextResponse.json({ success: true, alert: updated, overview });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update hard alert";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser || !hasWriteAccess(user as PermUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const alertId = searchParams.get("id")?.trim() || "";
    if (!alertId) {
      return NextResponse.json({ error: "id query parameter is required" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const deleted = await deleteHardAlert(adminSupabase, alertId);
    if (!deleted) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    const overview = await getAdminHardAlertsOverview(adminSupabase);
    return NextResponse.json({ success: true, overview });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete hard alert";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
